package com.rescuenet.mobile.ui

import com.rescuenet.core.session.StoredSession
import com.rescuenet.mobile.FakeServer
import com.rescuenet.mobile.MemorySessions
import com.rescuenet.mobile.MemorySettings
import com.rescuenet.mobile.RedirectingApis
import com.rescuenet.mobile.await
import com.rescuenet.mobile.data.SavedServer
import com.rescuenet.mobile.data.ServerAddress
import com.rescuenet.mobile.fixture
import com.rescuenet.mobile.testScope
import com.rescuenet.mobile.ui.common.LOCAL_NETWORK_DENIED
import com.rescuenet.mobile.ui.connection.ConnectionCheck
import com.rescuenet.mobile.ui.connection.ConnectionViewModel
import com.rescuenet.mobile.ui.login.LoginViewModel
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

private val LAN = ServerAddress("192.168.1.83", 3000)
private val PUBLIC = ServerAddress("100.64.0.10", 3000)

class ConnectionViewModelTest {
    private val server = FakeServer().apply { reply("GET", "/health", 200, fixture("health")) }
    private val apis = RedirectingApis(server)
    private val scope = testScope()
    private var clock = 0L

    @After
    fun tearDown() {
        scope.cancel()
        server.close()
    }

    private fun viewModel(initial: SavedServer? = null) =
        ConnectionViewModel(initial, apis, nanoTime = { clock.also { clock += 45_000_000 } }, scope = scope)

    @Test
    fun aLocalServerIsTestedDirectlyAndReportsItsTime() = runBlocking {
        val vm = viewModel()
        vm.onHostChange("192.168.1.83")
        vm.test(localNetworkAllowed = true)
        val ready = vm.state.await("conectado") { it.check is ConnectionCheck.Reachable }
        assertEquals(45L, (ready.check as ConnectionCheck.Reachable).latencyMs)
        assertEquals(SavedServer(LAN, nonLocalConfirmed = false), ready.readyServer)
        assertEquals(listOf(LAN.url), apis.requestedUrls)
    }

    @Test
    fun anAddressOutsideTheLocalNetworkAsksFirst() = runBlocking {
        val vm = viewModel()
        vm.onHostChange(PUBLIC.host)
        vm.test(localNetworkAllowed = true)
        assertEquals(PUBLIC, vm.state.value.pendingConfirmation)
        assertTrue("no se conecta sin confirmar", server.requests.isEmpty())

        vm.cancelConfirmation()
        assertNull(vm.state.value.pendingConfirmation)
        assertTrue(server.requests.isEmpty())

        vm.test(localNetworkAllowed = true)
        vm.confirmNonLocal()
        val ready = vm.state.await("conectado") { it.readyServer != null }
        assertEquals(SavedServer(PUBLIC, nonLocalConfirmed = true), ready.readyServer)
    }

    @Test
    fun aPreviouslyConfirmedAddressIsNotAskedAgain() = runBlocking {
        val vm = viewModel(SavedServer(PUBLIC, nonLocalConfirmed = true))
        assertEquals(PUBLIC.host, vm.state.value.host)
        vm.test(localNetworkAllowed = false) // el permiso de red local no aplica fuera de la red local
        vm.state.await("conectado") { it.readyServer != null }
        assertNull(vm.state.value.pendingConfirmation)
    }

    @Test
    fun withoutTheLocalNetworkPermissionItExplainsWhy() {
        val vm = viewModel()
        vm.onHostChange("192.168.1.83")
        vm.test(localNetworkAllowed = false)
        assertEquals(ConnectionCheck.Failed(LOCAL_NETWORK_DENIED), vm.state.value.check)
        assertTrue(server.requests.isEmpty())
    }

    @Test
    fun anInvalidAddressIsNotTried() {
        val vm = viewModel()
        vm.onHostChange("300.1.1.1")
        vm.test(localNetworkAllowed = true)
        assertNotNull(vm.state.value.inputError)
        assertTrue(server.requests.isEmpty())
    }

    @Test
    fun aServerThatIsNotRescueNetIsReported() = runBlocking {
        server.reply("GET", "/health", 200, "<html>otro servicio</html>")
        val vm = viewModel()
        vm.onHostChange("192.168.1.83")
        vm.test(localNetworkAllowed = true)
        val failed = vm.state.await("falla") { it.check is ConnectionCheck.Failed }
        assertTrue((failed.check as ConnectionCheck.Failed).message.contains("RescueNet"))
    }

    @Test
    fun editingAfterASuccessfulTestRequiresTestingAgain() = runBlocking {
        val vm = viewModel()
        vm.onHostChange("192.168.1.83")
        vm.test(localNetworkAllowed = true)
        vm.state.await("conectado") { it.readyServer != null }
        vm.onPortChange("3001")
        assertNull(vm.state.value.readyServer)
    }
}

class LoginViewModelTest {
    private val server = FakeServer()
    private val apis = RedirectingApis(server)
    private val sessions = MemorySessions()
    private val scope = testScope()
    private val vm = LoginViewModel(LAN, apis, sessions, scope)

    @After
    fun tearDown() {
        scope.cancel()
        server.close()
    }

    private fun login(username: String = "admin", password: String = "contrasena-de-ejemplo") {
        vm.onUsernameChange(username)
        vm.submit(password)
    }

    @Test
    fun anAdministratorLogsInAndTheSessionIsSaved() = runBlocking {
        server.reply("POST", "/auth/login", 200, fixture("session-grant.admin"))
        login()
        val done = vm.state.await("sesión iniciada") { it.loggedIn != null }
        assertEquals(StoredSession(LAN.url, "token-de-ejemplo-normalizado", "Coordinación (ejemplo)"), done.loggedIn)
        assertEquals(done.loggedIn, sessions.session)
        assertEquals("""{"username":"admin","password":"contrasena-de-ejemplo"}""", server.requestsTo("/auth/login").single().body)
    }

    @Test
    fun wrongCredentialsSayItPlainly() = runBlocking {
        server.reply("POST", "/auth/login", 401, FakeServer.UNAUTHENTICATED)
        login()
        val failed = vm.state.await("error") { it.error != null }
        assertEquals("Usuario o contraseña incorrectos.", failed.error)
        assertFalse(failed.busy)
        assertNull(sessions.session)
    }

    @Test
    fun aBrigadistCannotUseThePhoneApp() = runBlocking {
        server.reply("POST", "/auth/login", 200, fixture("session-grant.watch"))
        login()
        assertEquals("Esta app es solo para el administrador.", vm.state.await("error") { it.error != null }.error)
        assertNull(sessions.session)
    }

    @Test
    fun tooManyAttemptsAsksToWait() = runBlocking {
        server.reply("POST", "/auth/login", 429, FakeServer.RATE_LIMITED)
        login()
        assertTrue(vm.state.await("error") { it.error != null }.error!!.contains("Demasiados intentos"))
    }

    @Test
    fun emptyFieldsAreNotSent() {
        login(username = "", password = "")
        assertEquals("Escribe el usuario y la contraseña", vm.state.value.error)
        assertTrue(server.requests.isEmpty())
    }
}

class AppViewModelTest {
    private val server = FakeServer()
    private val apis = RedirectingApis(server)
    private val scope = testScope()
    private val saved = SavedServer(LAN, nonLocalConfirmed = false)
    private val session = StoredSession(LAN.url, "token-guardado", "Coordinación (ejemplo)")

    @After
    fun tearDown() {
        scope.cancel()
        server.close()
    }

    private fun app(settings: MemorySettings, sessions: MemorySessions) = AppViewModel(settings, sessions, apis, scope)

    @Test
    fun withoutAServerItStartsAtTheConnectionScreen() {
        val screen = app(MemorySettings(), MemorySessions()).screen.value
        assertTrue(screen is AppScreen.Connection)
    }

    @Test
    fun withAServerButNoSessionItAsksToLogIn() {
        assertTrue(app(MemorySettings(saved), MemorySessions()).screen.value is AppScreen.Login)
    }

    @Test
    fun aSessionFromAnotherServerIsNotUsed() {
        val other = session.copy(serverUrl = "http://10.0.0.5:3000")
        assertTrue(app(MemorySettings(saved), MemorySessions(other)).screen.value is AppScreen.Login)
        assertTrue(server.requests.isEmpty())
    }

    @Test
    fun aValidSessionOpensHome() = runBlocking {
        server.reply("GET", "/me", 200, fixture("principal.admin"))
        val vm = app(MemorySettings(saved), MemorySessions(session))
        val home = vm.screen.await("inicio") { it is AppScreen.Home } as AppScreen.Home
        assertEquals(session, home.session)
        assertEquals("Bearer token-guardado", server.requestsTo("/me").single().authorization)
    }

    @Test
    fun anExpiredSessionIsDeletedAndExplained() = runBlocking {
        server.reply("GET", "/me", 401, FakeServer.UNAUTHENTICATED)
        val sessions = MemorySessions(session)
        val login = app(MemorySettings(saved), sessions).screen.await("login") { it is AppScreen.Login } as AppScreen.Login
        assertEquals(AppViewModel.SESSION_LOST, login.notice)
        assertNull(sessions.session)
    }

    @Test
    fun anUnreachableServerKeepsTheSessionAndGoesToConnection() = runBlocking {
        server.close()
        val sessions = MemorySessions(session)
        val screen = app(MemorySettings(saved), sessions).screen.await("conexión") { it is AppScreen.Connection } as AppScreen.Connection
        assertTrue(screen.notice!!.startsWith("No se pudo comprobar la sesión"))
        assertEquals("la sesión no se borra por un problema de red", session, sessions.session)
    }

    @Test
    fun logoutClosesTheSessionOnTheServerAndOnThePhone() = runBlocking {
        server.reply("GET", "/me", 200, fixture("principal.admin"))
        server.reply("POST", "/auth/logout", 204)
        val sessions = MemorySessions(session)
        val vm = app(MemorySettings(saved), sessions)
        vm.screen.await("inicio") { it is AppScreen.Home }
        vm.logout()
        val login = vm.screen.await("login") { it is AppScreen.Login } as AppScreen.Login
        assertEquals("Sesión cerrada.", login.notice)
        assertNull(sessions.session)
        assertEquals("Bearer token-guardado", server.requestsTo("/auth/logout").single().authorization)
    }

    @Test
    fun aConfirmedServerIsSavedAndLeadsToLogin() {
        val settings = MemorySettings()
        val vm = app(settings, MemorySessions())
        vm.onServerReady(saved)
        assertEquals(saved, settings.saved)
        assertTrue(vm.screen.value is AppScreen.Login)
    }

    @Test
    fun aLostSessionReturnsToLogin() = runBlocking {
        server.reply("GET", "/me", 200, fixture("principal.admin"))
        val sessions = MemorySessions(session)
        val vm = app(MemorySettings(saved), sessions)
        vm.screen.await("inicio") { it is AppScreen.Home }
        vm.onSessionLost()
        assertEquals(AppViewModel.SESSION_LOST, (vm.screen.value as AppScreen.Login).notice)
        assertNull(sessions.session)
    }
}
