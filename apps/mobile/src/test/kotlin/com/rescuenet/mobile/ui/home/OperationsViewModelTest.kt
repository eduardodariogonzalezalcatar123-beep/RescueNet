package com.rescuenet.mobile.ui.home

import com.rescuenet.core.model.PriorityCode
import com.rescuenet.core.model.RealtimeEvent
import com.rescuenet.core.model.Stage
import com.rescuenet.core.session.StoredSession
import com.rescuenet.core.sync.SyncStatus
import com.rescuenet.mobile.FakeRealtime
import com.rescuenet.mobile.FakeServer
import com.rescuenet.mobile.RedirectingApis
import com.rescuenet.mobile.await
import com.rescuenet.mobile.data.ServerAddress
import com.rescuenet.mobile.fixture
import com.rescuenet.mobile.testScope
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** La lista en vivo (CU-03, CU-S1) con una conexión de tiempo real falsa. */
class OperationsViewModelTest {
    private val server = FakeServer().apply {
        reply("GET", "/snapshot/operations", 200, fixture("operations-snapshot.admin"))
        reply("GET", "/catalogs", 200, fixture("catalogs"))
    }
    private val realtime = FakeRealtime()
    private val scope = testScope()
    private val session = StoredSession("http://192.168.1.83:3000", "token-guardado", "Coordinación (ejemplo)")

    private val alerts = java.util.concurrent.CopyOnWriteArrayList<com.rescuenet.mobile.ui.alerts.PhoneAlert>()

    private fun viewModel() = OperationsViewModel(
        ServerAddress("192.168.1.83", 3000), session, RedirectingApis(server), { _, _ -> realtime }, scope = scope,
        alerts = { alerts += it },
    )

    @Test
    fun alertsComeOnlyFromLiveEventsAndOnce() = runBlocking {
        val vm = viewModel()
        // La foto trae un incidente crítico: no es una alerta (E7 §4).
        vm.state.await("en vivo") { it.status == SyncStatus.Live && it.loaded && it.labels.type("FIRE") != "FIRE" }
        Thread.sleep(100)
        assertTrue(alerts.isEmpty())
        realtime.emit(RealtimeEvent.INCIDENT_CHANGED, fixture("rt.incident-changed.updated"))
        realtime.emit(RealtimeEvent.SUPPORT_REQUESTED, fixture("rt.support-requested"))
        realtime.emit(RealtimeEvent.INCIDENT_CHANGED, fixture("rt.incident-changed.updated")) // repetido
        kotlinx.coroutines.withTimeout(5_000) { while (alerts.size < 2) kotlinx.coroutines.delay(10) }
        Thread.sleep(100)
        assertEquals(listOf("INC-000001 subió a crítico", "Apoyo solicitado: INC-000001"), alerts.map { it.title })
    }

    @After
    fun tearDown() {
        scope.cancel()
        server.close()
    }

    @Test
    fun connectsLoadsTheSnapshotAndTheCatalog() = runBlocking {
        val vm = viewModel()
        assertTrue(realtime.connected)
        val live = vm.state.await("en vivo con catálogo") { it.status == SyncStatus.Live && it.loaded && it.labels.type("FIRE") != "FIRE" }
        assertEquals(1, live.incidents.size)
        assertEquals("Bearer token-guardado", server.requestsTo("/snapshot/operations").single().authorization)
    }

    @Test
    fun theListUpdatesItselfWithLiveEvents() = runBlocking {
        val vm = viewModel()
        vm.state.await("en vivo") { it.status == SyncStatus.Live }
        // Un incidente nuevo llega por Socket.IO (ejemplo real, con otro id y prioridad baja).
        val registered = fixture("rt.incident-registered")
            .replace("00000000-0000-4000-8000-000000000005", "00000000-0000-4000-8000-0000000000aa")
            .replace("\"HIGH\"", "\"LOW\"")
        realtime.emit(RealtimeEvent.INCIDENT_REGISTERED, registered)
        val updated = vm.state.await("dos incidentes") { it.incidents.size == 2 }
        assertEquals("el crítico existente va primero; el nuevo de prioridad baja, al final", "00000000-0000-4000-8000-0000000000aa", updated.incidents.last().id)
        assertEquals(2, updated.activeCount)
    }

    @Test
    fun filtersByPriorityAndStage() = runBlocking {
        val vm = viewModel()
        val live = vm.state.await("en vivo") { it.status == SyncStatus.Live && it.incidents.isNotEmpty() }
        val incident = live.incidents.single()

        vm.setPriority(PriorityCode.LOW)
        assertTrue(vm.state.await("filtrado") { it.filters.priority == PriorityCode.LOW }.incidents.isEmpty())
        vm.setPriority(incident.priorityCode)
        vm.setStage(Stage.ON_SITE)
        assertTrue(vm.state.await("etapa") { it.filters.stage == Stage.ON_SITE }.incidents.isEmpty())
        vm.setStage(incident.stage)
        assertEquals(1, vm.state.await("coincide") { it.filters.stage == incident.stage }.incidents.size)
        assertEquals("el contador cuenta todos los activos", 1, vm.state.value.activeCount)
    }

    @Test
    fun historyComesFromRestWithItsFilters() = runBlocking {
        server.reply("GET", "/incidents", 200, fixture("incident-page.active"))
        val vm = viewModel()
        vm.state.await("en vivo") { it.status == SyncStatus.Live }
        vm.setPriority(PriorityCode.HIGH)
        vm.setScope(ListScope.CLOSED)
        val history = vm.state.await("historial") { it.filters.scope == ListScope.CLOSED && !it.history.loading && it.incidents.isNotEmpty() }
        assertEquals(1, history.incidents.size)
        assertEquals("scope=closed&priority=HIGH", server.requestsTo("/incidents").last().query)
    }

    @Test
    fun aLostSessionIsReported() = runBlocking {
        server.reply("GET", "/snapshot/operations", 401, FakeServer.UNAUTHENTICATED)
        val vm = viewModel()
        vm.sessionLost.await("sesión perdida") { it }
        Unit
    }
}
