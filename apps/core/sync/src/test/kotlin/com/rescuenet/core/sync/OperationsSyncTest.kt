package com.rescuenet.core.sync

import com.rescuenet.core.model.OperationsSnapshot
import com.rescuenet.core.model.Problem
import com.rescuenet.core.model.ProblemCode
import com.rescuenet.core.model.RealtimeEvent
import com.rescuenet.core.model.RtIncidentChanged
import com.rescuenet.core.model.RtPayload
import com.rescuenet.core.model.Stage
import com.rescuenet.core.network.ApiError
import com.rescuenet.core.network.ApiResult
import com.rescuenet.core.network.ConnectionState
import com.rescuenet.core.network.RealtimeMessage
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.atomic.AtomicInteger

/** El flujo de E7 §5 y CU-S1, con conexión, eventos y foto inicial simulados. */
class OperationsSyncTest {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val connection = MutableStateFlow<ConnectionState>(ConnectionState.Idle)
    private val messages = Channel<RealtimeMessage>(Channel.UNLIMITED)

    /** Cada petición de foto espera a que la prueba la responda. */
    private val snapshotRequests = Channel<CompletableDeferred<ApiResult<OperationsSnapshot>>>(Channel.UNLIMITED)
    private val fetches = AtomicInteger()

    private val sync = OperationsSync(
        scope = scope,
        connection = connection,
        messages = messages.receiveAsFlow(),
        fetchSnapshot = {
            fetches.incrementAndGet()
            CompletableDeferred<ApiResult<OperationsSnapshot>>().also { snapshotRequests.send(it) }.await()
        },
        retryDelayMillis = 50,
        onEvent = { seen += it },
    )

    /** Lo que el hook de alertas recibió: solo eventos, nunca la foto (E7 §4). */
    private val seen = java.util.concurrent.CopyOnWriteArrayList<RtPayload>()

    private val incidentId = Samples.registered.incident.id

    @After
    fun tearDown() {
        sync.stop()
        scope.cancel()
    }

    private suspend fun awaitView(what: String, predicate: (SyncView<OperationsState>) -> Boolean): SyncView<OperationsState> =
        try {
            withTimeout(3_000) { sync.view.first(predicate) }
        } catch (error: Exception) {
            throw AssertionError("No se llegó a: $what (vista: ${sync.view.value.status})", error)
        }

    private suspend fun nextSnapshotRequest() = withTimeout(3_000) { snapshotRequests.receive() }

    private fun event(payload: RtPayload, event: RealtimeEvent = RealtimeEvent.INCIDENT_CHANGED) =
        RealtimeMessage.Event(event, payload, System.currentTimeMillis())

    private fun success(snapshot: OperationsSnapshot) = ApiResult.Success(snapshot, 200)

    private fun snapshotWith(version: Int, stage: Stage): OperationsSnapshot {
        val incident = Samples.incidentEvent(version, stage).incident
        return Samples.emptySnapshot().copy(incidents = listOf(incident))
    }

    @Test
    fun eventsArrivingDuringTheSnapshotAreAppliedAfterItAndOldOnesDiscarded() = runBlocking {
        sync.start()
        connection.value = ConnectionState.Connected
        val request = nextSnapshotRequest()
        awaitView("sincronizando") { it.status == SyncStatus.Syncing }

        // Mientras llega la foto (versión 3), llegan la versión 2 (ya incluida) y la 4 (nueva).
        messages.send(event(Samples.incidentEvent(version = 2, stage = Stage.ASSIGNED)))
        messages.send(event(Samples.incidentEvent(version = 4, stage = Stage.EN_ROUTE)))
        // Se espera a que el bucle los haya guardado antes de responder la foto.
        Thread.sleep(100)
        request.complete(success(snapshotWith(version = 3, stage = Stage.ACCEPTED)))

        val live = awaitView("en vivo") { it.status == SyncStatus.Live }
        assertEquals(Stage.EN_ROUTE, live.operations!!.incidents.getValue(incidentId).stage)
        assertEquals(4, live.operations!!.versionOf(incidentId))

        // En vivo, los eventos se aplican al llegar.
        messages.send(event(Samples.incidentEvent(version = 5, stage = Stage.ON_SITE)))
        awaitView("evento en vivo") { it.operations?.incidents?.get(incidentId)?.stage == Stage.ON_SITE }
        // El hook ve los tres eventos recibidos (también el viejo: la alerta decide), y no la foto.
        assertEquals(listOf(2, 4, 5), seen.map { (it as RtIncidentChanged).incident.version })
        Unit
    }

    @Test
    fun everyReconnectionResynchronizes() = runBlocking {
        sync.start()
        connection.value = ConnectionState.Connected
        nextSnapshotRequest().complete(success(snapshotWith(version = 3, stage = Stage.ACCEPTED)))
        awaitView("en vivo") { it.status == SyncStatus.Live }

        connection.value = ConnectionState.Disconnected("transport close")
        val offline = awaitView("sin conexión") { it.status is SyncStatus.Offline }
        assertTrue("conserva lo último conocido", offline.operations!!.incidents.containsKey(incidentId))

        // Mientras estaba desconectado, el incidente avanzó a la versión 6: la nueva foto lo trae.
        connection.value = ConnectionState.Connected
        nextSnapshotRequest().complete(success(snapshotWith(version = 6, stage = Stage.CONTROLLED)))
        val live = awaitView("en vivo otra vez") { it.status == SyncStatus.Live && it.operations?.versionOf(incidentId) == 6 }
        assertEquals(Stage.CONTROLLED, live.operations!!.incidents.getValue(incidentId).stage)
        assertEquals(2, fetches.get())
    }

    @Test
    fun aLateSnapshotFromAnOldConnectionIsIgnored() = runBlocking {
        sync.start()
        connection.value = ConnectionState.Connected
        val stale = nextSnapshotRequest()
        connection.value = ConnectionState.Disconnected("transport close")
        awaitView("sin conexión") { it.status is SyncStatus.Offline }
        connection.value = ConnectionState.Connected
        val fresh = nextSnapshotRequest()

        stale.complete(success(snapshotWith(version = 2, stage = Stage.ASSIGNED)))
        Thread.sleep(100)
        assertEquals("la foto vieja no se aplica", SyncStatus.Syncing, sync.view.value.status)
        fresh.complete(success(snapshotWith(version = 5, stage = Stage.ON_SITE)))
        val live = awaitView("en vivo") { it.status == SyncStatus.Live }
        assertEquals(5, live.operations!!.versionOf(incidentId))
    }

    @Test
    fun anUnreadableEventTriggersAFullResync() = runBlocking {
        sync.start()
        connection.value = ConnectionState.Connected
        nextSnapshotRequest().complete(success(snapshotWith(version = 3, stage = Stage.ACCEPTED)))
        awaitView("en vivo") { it.status == SyncStatus.Live }

        messages.send(RealtimeMessage.Malformed("incident.changed", "campo inesperado", System.currentTimeMillis()))
        nextSnapshotRequest().complete(success(snapshotWith(version = 4, stage = Stage.EN_ROUTE)))
        awaitView("resincronizado") { it.status == SyncStatus.Live && it.operations?.versionOf(incidentId) == 4 }
        assertEquals(2, fetches.get())
    }

    @Test
    fun aFailedSnapshotIsRetried() = runBlocking {
        sync.start()
        connection.value = ConnectionState.Connected
        nextSnapshotRequest().complete(ApiResult.Failure(ApiError.Network("timeout")))
        awaitView("reintentando") { it.status is SyncStatus.Retrying }
        nextSnapshotRequest().complete(success(snapshotWith(version = 3, stage = Stage.ACCEPTED)))
        awaitView("en vivo") { it.status == SyncStatus.Live }
        assertEquals(2, fetches.get())
    }

    @Test
    fun aLostSessionStopsAndAsksForLogin() = runBlocking {
        sync.start()
        connection.value = ConnectionState.Connected
        val problem = Problem("/problems/unauthenticated", "Sesión inválida", 401, ProblemCode.UNAUTHENTICATED)
        nextSnapshotRequest().complete(ApiResult.Failure(ApiError.Server(problem)))
        awaitView("sesión perdida") { it.status == SyncStatus.SessionLost }

        connection.value = ConnectionState.Rejected("UNAUTHENTICATED", "Sesión inválida")
        awaitView("sigue perdida") { it.status == SyncStatus.SessionLost }
        Thread.sleep(150)
        assertEquals("no reintenta con una sesión perdida", 1, fetches.get())
    }

    @Test
    fun serverTimeOfEventsUpdatesTheClock() = runBlocking {
        sync.start()
        connection.value = ConnectionState.Connected
        val snapshot = snapshotWith(version = 3, stage = Stage.ACCEPTED).copy(serverTime = "2040-01-01T00:00:00.000Z")
        nextSnapshotRequest().complete(success(snapshot))
        awaitView("en vivo") { it.status == SyncStatus.Live }
        assertTrue("el servidor va muy adelantado", sync.clock.offsetMillis > 0)
        assertFalse(sync.clock.now().isBefore(java.time.Instant.parse("2040-01-01T00:00:00.000Z")))
    }
}
