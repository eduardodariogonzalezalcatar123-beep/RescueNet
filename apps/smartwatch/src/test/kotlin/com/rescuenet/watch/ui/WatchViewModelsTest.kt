package com.rescuenet.watch.ui

import com.rescuenet.core.model.Availability
import com.rescuenet.core.network.RescueNetApi
import com.rescuenet.core.session.StoredSession
import com.rescuenet.watch.FakeServer
import com.rescuenet.watch.MemorySessions
import com.rescuenet.watch.TestApis
import com.rescuenet.watch.await
import com.rescuenet.watch.fixture
import com.rescuenet.watch.testScope
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

private const val CREATED_1 = """{"pairingId":"00000000-0000-4000-8000-0000000000a1","code":"123456","pollSecret":"s1","expiresAt":"2026-12-09T12:05:00.000Z"}"""
private const val CREATED_2 = """{"pairingId":"00000000-0000-4000-8000-0000000000a2","code":"654321","pollSecret":"s2","expiresAt":"2026-12-09T12:10:00.000Z"}"""
private const val PENDING = """{"status":"PENDING","expiresAt":"2026-12-09T12:05:00.000Z"}"""
private const val SERVER = "http://10.0.2.2:3000"

/** Emparejamiento por código (CU-01 en el reloj, docs/06 §5). */
class PairingViewModelTest {
    private val server = FakeServer()
    private val scope = testScope()

    @After
    fun tearDown() {
        scope.cancel()
        server.close()
    }

    private fun viewModel() = PairingViewModel(SERVER, RescueNetApi(server.url) { null }, scope, pollMillis = 20)

    @Test
    fun showsTheCodeWaitsForApprovalAndKeepsTheSession() = runBlocking {
        server.reply("POST", "/pairing", 201 to CREATED_1)
        server.reply("POST", "/pairing/[^/]+/claim", 202 to PENDING, 202 to PENDING, 200 to fixture("session-grant.watch"))
        val vm = viewModel()
        assertEquals("123456", vm.state.await("código") { it.code != null }.code)
        val paired = vm.state.await("vinculado") { it.paired != null }.paired!!
        assertEquals(StoredSession(SERVER, "token-de-ejemplo-normalizado", "B-01"), paired)
        assertTrue(server.requestsTo("/pairing/.*/claim").all { it.body == """{"pollSecret":"s1"}""" })
        assertEquals("sin token: todavía no hay sesión", null, server.requests.first().authorization)
    }

    @Test
    fun anExpiredCodeIsReplacedByANewOne() = runBlocking {
        server.reply("POST", "/pairing", 201 to CREATED_1, 201 to CREATED_2)
        server.reply("POST", "/pairing/00000000-0000-4000-8000-0000000000a1/claim", 410 to FakeServer.EXPIRED)
        server.reply("POST", "/pairing/00000000-0000-4000-8000-0000000000a2/claim", 202 to PENDING)
        val vm = viewModel()
        vm.state.await("código nuevo") { it.code == "654321" }
        Unit
    }

    @Test
    fun withoutNetworkItKeepsTryingAndSaysSo() = runBlocking {
        server.close() // nadie escucha en ese puerto
        val vm = viewModel()
        val state = vm.state.await("sin conexión") { it.message == PairingUiState.OFFLINE }
        assertNull(state.code)
    }
}

/** Navegación del reloj: aviso, permisos, sesión guardada y sesión perdida. */
class WatchAppViewModelTest {
    private val server = FakeServer()
    private val scope = testScope()
    private val session = StoredSession(SERVER, "token-del-reloj", "B-01")
    private var granted = true

    @After
    fun tearDown() {
        scope.cancel()
        server.close()
    }

    private fun viewModel(sessions: MemorySessions) =
        WatchAppViewModel(SERVER, sessions, TestApis(server), { granted }, scope = scope)

    private val watchPrincipal = fixture("session-grant.watch").substringAfter("\"principal\":").trim().removeSuffix("}").trim()

    @Test
    fun noticeFirstThenPermissionsThenPairing() = runBlocking {
        granted = false
        val vm = viewModel(MemorySessions())
        assertTrue(vm.screen.value is WatchScreen.Notice)
        vm.acknowledgeNotice()
        assertTrue(vm.screen.value is WatchScreen.Permissions)
        vm.onPermissionsResult() // denegados: se queda
        assertTrue(vm.screen.value is WatchScreen.Permissions)
        granted = true
        vm.onPermissionsResult()
        assertEquals(null, (vm.screen.value as WatchScreen.Pairing).notice)
    }

    @Test
    fun permissionsReturningOnTheNoticeDoNotSkipIt() {
        val vm = viewModel(MemorySessions(session))
        vm.onPermissionsResult()
        assertTrue(vm.screen.value is WatchScreen.Notice)
    }

    @Test
    fun aValidSessionOpensHome() = runBlocking {
        server.reply("GET", "/me", 200 to watchPrincipal)
        val vm = viewModel(MemorySessions(session))
        vm.acknowledgeNotice()
        val home = vm.screen.await("principal") { it is WatchScreen.Home } as WatchScreen.Home
        assertEquals("Bearer token-del-reloj", server.requestsTo("/me").single().authorization)
        assertEquals(session, home.session)
    }

    @Test
    fun aRevokedSessionIsClearedAndThePairingSaysWhy() = runBlocking {
        server.reply("GET", "/me", 401 to FakeServer.UNAUTHENTICATED)
        val sessions = MemorySessions(session)
        val vm = viewModel(sessions)
        vm.acknowledgeNotice()
        val pairing = vm.screen.await("emparejamiento") { it is WatchScreen.Pairing } as WatchScreen.Pairing
        assertEquals(WatchAppViewModel.SESSION_LOST, pairing.notice)
        assertNull(sessions.session)
    }

    @Test
    fun withoutServerTheSessionIsKept() = runBlocking {
        server.close()
        val sessions = MemorySessions(session)
        val vm = viewModel(sessions)
        vm.acknowledgeNotice()
        vm.screen.await("principal sin conexión") { it is WatchScreen.Home }
        assertEquals(session, sessions.session)
    }

    @Test
    fun aSessionFromAnotherServerIsDiscarded() {
        val sessions = MemorySessions(session.copy(serverUrl = "http://192.168.1.83:3000"))
        val vm = viewModel(sessions)
        vm.acknowledgeNotice()
        assertTrue(vm.screen.value is WatchScreen.Pairing)
        assertNull(sessions.session)
    }

    @Test
    fun unpairLogsOutAndClears() = runBlocking {
        server.reply("POST", "/auth/logout", 204 to "")
        val sessions = MemorySessions()
        val vm = viewModel(sessions)
        vm.onPaired(session)
        assertEquals(session, sessions.session)
        vm.unpair()
        val pairing = vm.screen.await("desvinculado") { it is WatchScreen.Pairing } as WatchScreen.Pairing
        assertEquals(WatchAppViewModel.UNPAIRED, pairing.notice)
        assertEquals("Bearer token-del-reloj", server.requestsTo("/auth/logout").single().authorization)
        assertNull(sessions.session)
    }
}

/** En servicio / fuera de servicio (CU-16). */
class HomeViewModelTest {
    private val server = FakeServer()
    private val scope = testScope()
    private var lost = false

    @After
    fun tearDown() {
        scope.cancel()
        server.close()
    }

    private val idleSnapshot = fixture("watch-snapshot.on-mission")
        .replace("\"availability\": \"ON_MISSION\"", "\"availability\": \"AVAILABLE\"")
        .replace(Regex("\"mission\": \\{[\\s\\S]*\\}\\s*\\}\\s*$"), "\"mission\": null }")

    private val dutyCalls = java.util.concurrent.CopyOnWriteArrayList<String>()
    private val duty = object : DutyControl {
        override fun start() { dutyCalls += "start" }
        override fun stop() { dutyCalls += "stop" }
    }

    private fun viewModel() = HomeViewModel(RescueNetApi(server.url) { "t" }, duty, { lost = true }, scope = scope)

    @Test
    fun goesOffDutyThroughTheServer() = runBlocking {
        server.reply("GET", "/me/mission", 200 to idleSnapshot)
        server.reply("PUT", "/me/availability", 200 to fixture("brigadist.availability").replace("\"AVAILABLE\"", "\"OFF_DUTY\""))
        val vm = viewModel()
        val loaded = vm.state.await("cargado") { it.brigadist != null && !it.busy }
        assertNull(loaded.mission)
        assertTrue(loaded.onDuty)
        vm.setOnDuty(false)
        vm.state.await("fuera de servicio") { !it.busy && it.brigadist?.availability == Availability.OFF_DUTY }
        assertEquals("""{"availability":"OFF_DUTY"}""", server.requestsTo("/me/availability").single().body)
        // En servicio al cargar arranca el servicio en primer plano; fuera de servicio se detiene.
        assertEquals(listOf("start", "stop"), dutyCalls)
    }

    @Test
    fun withAMissionTheServerRefusesToGoOffDuty() = runBlocking {
        server.reply("GET", "/me/mission", 200 to fixture("watch-snapshot.on-mission"))
        server.reply("PUT", "/me/availability", 409 to FakeServer.ON_MISSION)
        val vm = viewModel()
        val loaded = vm.state.await("cargado") { it.brigadist != null && !it.busy }
        assertEquals("INC-000001", loaded.mission!!.folio)
        assertEquals(Availability.ON_MISSION, loaded.brigadist!!.availability)
        vm.setOnDuty(false)
        val refused = vm.state.await("rechazado") { it.error != null }
        assertEquals("Con una misión activa no puedes salir de servicio.", refused.error)
    }

    @Test
    fun aRevokedSessionGoesBackToPairing() = runBlocking {
        server.reply("GET", "/me/mission", 401 to FakeServer.UNAUTHENTICATED)
        viewModel()
        kotlinx.coroutines.withTimeout(5_000) { while (!lost) kotlinx.coroutines.delay(10) }
        Unit
    }
}
