package com.rescuenet.core.sync

import com.rescuenet.core.model.Availability
import com.rescuenet.core.model.CommandResult
import com.rescuenet.core.model.IncidentDetail
import com.rescuenet.core.model.RealtimeEvent
import com.rescuenet.core.model.RescueNetJson
import com.rescuenet.core.model.RtMissionEndReason
import com.rescuenet.core.model.RtPayload
import com.rescuenet.core.model.Stage
import com.rescuenet.core.model.SupportStatus
import com.rescuenet.core.model.WatchSnapshot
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
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Test
import java.io.File

/** Reglas de la misión del reloj (E7 §5) con los ejemplos reales del servidor. */
class MissionStateTest {
    private val onMission = MissionState.fromSnapshot(Samples.watchSnapshot, previous = null) // misión versión 2, ASSIGNED
    private val idle = MissionState.fromSnapshot(Samples.watchSnapshot.copy(mission = null), previous = null)

    @Test
    fun changesApplyByVersionAndOldOnesAreIgnored() {
        val accepted = onMission.apply(Samples.missionChanged) // versión 4
        assertEquals(Stage.ACCEPTED, accepted.mission!!.stage)
        val stale = Samples.missionChanged.copy(mission = Samples.missionChanged.mission.copy(version = 3, stage = Stage.ASSIGNED))
        assertSame(accepted, accepted.apply(stale))
        assertSame(accepted, accepted.apply(Samples.missionChanged))
    }

    @Test
    fun supportRequestsAreAddedUpdatedAndNeverGoBackToPending() {
        val pending = Samples.supportPending
        val withSupport = onMission.withSupportRequest(pending)
        assertEquals(listOf(pending), withSupport.mission!!.supportRequests)
        assertEquals("no cambia la versión", onMission.mission!!.version, withSupport.mission!!.version)
        assertSame(withSupport, withSupport.withSupportRequest(pending))

        // support.resolved (evento del reloj solicitante) la marca atendida.
        val resolved = withSupport.apply(Samples.supportResolved)
        assertEquals(SupportStatus.RESOLVED, resolved.mission!!.supportRequests!!.single().status)
        // Un support.requested viejo que llega tarde no la regresa a pendiente.
        assertSame(resolved, resolved.withSupportRequest(pending))
        // De otro incidente, o sin misión: se ignora.
        assertSame(withSupport, withSupport.withSupportRequest(pending.copy(id = "otra", incidentId = "otro-incidente")))
        assertSame(idle, idle.withSupportRequest(pending))
        // El mission.changed siguiente (versión mayor) trae la lista completa y la reemplaza.
        val next = Samples.missionChanged.mission.copy(version = 9, supportRequests = emptyList())
        assertEquals(emptyList<Any>(), resolved.apply(Samples.missionChanged.copy(mission = next)).mission!!.supportRequests)
    }

    @Test
    fun assignedSetsTheMissionAndTheBrigadistOnMission() {
        val assigned = idle.apply(Samples.missionAssigned)
        assertEquals(Samples.missionAssigned.mission, assigned.mission)
        assertEquals(Availability.ON_MISSION, assigned.brigadist.availability)
        assertEquals(Samples.missionAssigned.mission.incidentId, assigned.brigadist.activeIncidentId)
    }

    @Test
    fun endedClearsTheMissionAndKeepsHowItEnded() {
        val ended = onMission.apply(Samples.missionEnded)
        assertNull(ended.mission)
        assertEquals(RtMissionEndReason.CLOSED, ended.lastEnded!!.reason)
        assertEquals(Availability.AVAILABLE, ended.brigadist.availability)
        // Un evento viejo de esa misión, que llega tarde, no la revive.
        assertSame(ended, ended.apply(Samples.missionChanged))
        // Una misión nueva borra el final anterior.
        val next = Samples.missionAssigned.mission.copy(assignmentId = "otra", incidentId = "otro-incidente")
        val reassigned = ended.apply(Samples.missionAssigned.copy(mission = next))
        assertEquals("otra", reassigned.mission!!.assignmentId)
        assertNull(reassigned.lastEnded)
    }

    @Test
    fun changesOfAnotherAssignmentDoNotReplaceTheCurrentOne() {
        val other = Samples.missionChanged.mission.copy(assignmentId = "otra", incidentId = "otro-incidente", version = 9)
        assertSame(onMission, onMission.apply(Samples.missionChanged.copy(mission = other)))
    }

    @Test
    fun snapshotKeepsKnownVersionsSoReplayedEventsAreIgnored() {
        val accepted = onMission.apply(Samples.missionChanged) // conoce la versión 4
        // Foto tomada antes de ese cambio (versión 2) y el evento ya aplicado vuelve a llegar.
        val resynced = MissionState.fromSnapshot(Samples.watchSnapshot, previous = accepted)
        assertSame(resynced, resynced.apply(Samples.missionChanged))
    }

    @Test
    fun ownCommandResultUpdatesTheStageButEndingsWaitForTheEvent() {
        val detail = RescueNetJson.decodeFromString(IncidentDetail.serializer(), fixture("incident-detail.registered"))
            .copy(id = onMission.mission!!.incidentId)
        val enRoute = onMission.withCommandResult(CommandResult(true, detail.copy(stage = Stage.EN_ROUTE, version = 5), "2026-12-09T12:00:30.000Z"))
        assertEquals(Stage.EN_ROUTE, enRoute.mission!!.stage)
        assertEquals(5, enRoute.mission!!.version)
        // El evento de esa misma versión llega después: no cambia nada.
        val event = Samples.missionChanged.copy(mission = enRoute.mission!!)
        assertSame(enRoute, enRoute.apply(event))
        val rejected = CommandResult(true, detail.copy(stage = Stage.REJECTED, version = 6), "2026-12-09T12:00:31.000Z")
        assertSame(enRoute, enRoute.withCommandResult(rejected))
    }

    @Test
    fun availabilityFromRestIsAppliedUnlessOlder() {
        val brigadist = idle.brigadist
        val offDuty = idle.withBrigadist(brigadist.copy(availability = Availability.OFF_DUTY, version = brigadist.version + 1))
        assertEquals(Availability.OFF_DUTY, offDuty.brigadist.availability)
        assertSame(offDuty, offDuty.withBrigadist(brigadist.copy(version = brigadist.version - 1)))
    }

    private fun fixture(name: String) =
        File(System.getProperty("rescuenet.fixturesDir"), "$name.json").readText()
}

/** El reloj usa el mismo flujo de E7 §5 que el smartphone, con GET /me/mission. */
class MissionSyncTest {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val connection = MutableStateFlow<ConnectionState>(ConnectionState.Idle)
    private val messages = Channel<RealtimeMessage>(Channel.UNLIMITED)
    private val snapshotRequests = Channel<CompletableDeferred<ApiResult<WatchSnapshot>>>(Channel.UNLIMITED)

    private val sync = MissionSync(
        scope = scope,
        connection = connection,
        messages = messages.receiveAsFlow(),
        fetchSnapshot = { CompletableDeferred<ApiResult<WatchSnapshot>>().also { snapshotRequests.send(it) }.await() },
        retryDelayMillis = 50,
    )

    @After
    fun tearDown() {
        sync.stop()
        scope.cancel()
    }

    private suspend fun awaitView(what: String, predicate: (SyncView<MissionState>) -> Boolean) =
        try {
            withTimeout(3_000) { sync.view.first(predicate) }
        } catch (error: Exception) {
            throw AssertionError("No se llegó a: $what (vista: ${sync.view.value})", error)
        }

    private fun event(payload: RtPayload, event: RealtimeEvent) = RealtimeMessage.Event(event, payload, System.currentTimeMillis())

    @Test
    fun missionEndedWhileOfflineIsFoundOnReconnect() = runBlocking {
        sync.start()
        connection.value = ConnectionState.Connected
        withTimeout(3_000) { snapshotRequests.receive() }.complete(ApiResult.Success(Samples.watchSnapshot, 200))
        awaitView("con misión") { it.status == SyncStatus.Live && it.mission?.mission != null }

        // En vivo: el administrador acepta por radio... el reloj recibe el cambio.
        messages.send(event(Samples.missionChanged, RealtimeEvent.MISSION_CHANGED))
        awaitView("aceptada") { it.mission?.mission?.stage == Stage.ACCEPTED }

        // Sin red mientras la misión se cierra; al volver, la foto ya no la trae.
        connection.value = ConnectionState.Disconnected("transport close")
        awaitView("sin conexión") { it.status is SyncStatus.Offline }
        connection.value = ConnectionState.Connected
        val ended = Samples.watchSnapshot.copy(mission = null, brigadist = Samples.missionEnded.brigadist)
        withTimeout(3_000) { snapshotRequests.receive() }.complete(ApiResult.Success(ended, 200))
        val view = awaitView("sin misión") { it.status == SyncStatus.Live && it.mission?.mission == null }
        assertEquals(Availability.AVAILABLE, view.mission!!.brigadist.availability)
    }

    @Test
    fun localAvailabilityIsAppliedInTheSameLoop() = runBlocking {
        sync.start()
        connection.value = ConnectionState.Connected
        val idle = Samples.watchSnapshot.copy(mission = null, brigadist = Samples.missionEnded.brigadist)
        withTimeout(3_000) { snapshotRequests.receive() }.complete(ApiResult.Success(idle, 200))
        awaitView("en vivo") { it.status == SyncStatus.Live }
        sync.applyBrigadist(idle.brigadist.copy(availability = Availability.OFF_DUTY, version = idle.brigadist.version + 1))
        awaitView("fuera de servicio") { it.mission?.brigadist?.availability == Availability.OFF_DUTY }
        Unit
    }
}
