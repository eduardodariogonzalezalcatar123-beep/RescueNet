package com.rescuenet.watch.ui

import com.rescuenet.core.model.Catalogs
import com.rescuenet.core.model.CommandResult
import com.rescuenet.core.model.PriorityCode
import com.rescuenet.core.model.RejectionReason
import com.rescuenet.core.model.RescueNetJson
import com.rescuenet.core.model.RtMissionEndReason
import com.rescuenet.core.model.RtMissionEnded
import com.rescuenet.core.model.Stage
import com.rescuenet.core.model.SupportRequest
import com.rescuenet.core.model.SupportType
import com.rescuenet.core.model.WatchSnapshot
import com.rescuenet.core.network.RescueNetApi
import com.rescuenet.core.sync.MissionState
import com.rescuenet.core.sync.SyncStatus
import com.rescuenet.core.sync.SyncView
import com.rescuenet.watch.FakeServer
import com.rescuenet.watch.await
import com.rescuenet.watch.fixture
import com.rescuenet.watch.testScope
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.CopyOnWriteArrayList

/** Pantallas de misión del reloj (CU-11, CU-12, CU-13; H5.5). */
class MissionViewModelTest {
    private val server = FakeServer()
    private val scope = testScope()
    private val snapshot = RescueNetJson.decodeFromString(WatchSnapshot.serializer(), fixture("watch-snapshot.on-mission"))
    private val incidentId = snapshot.mission!!.incidentId
    private val live = MutableStateFlow<SyncView<MissionState>?>(null)
    private val applied = CopyOnWriteArrayList<CommandResult>()
    private val supports = CopyOnWriteArrayList<SupportRequest>()
    private var dismissed = 0

    @After
    fun tearDown() {
        scope.cancel()
        server.close()
    }

    private fun showStage(stage: Stage) {
        live.value = SyncView(SyncStatus.Live, MissionState.fromSnapshot(snapshot.copy(mission = snapshot.mission!!.copy(stage = stage)), null))
    }

    private fun viewModel() = MissionViewModel(
        api = RescueNetApi(server.url) { "token-del-reloj" },
        liveView = live,
        applyResult = { applied += it },
        applySupport = { supports += it },
        dismissEnded = { dismissed++ },
        onSessionLost = {},
        loadCatalogs = { RescueNetJson.decodeFromString(Catalogs.serializer(), fixture("catalogs")) },
        scope = scope,
    )

    private fun stageBodies() = server.requestsTo("/incidents/$incidentId/stage").map { it.body }

    @Test
    fun anIncomingMissionIsAcceptedWithItsLabels() = runBlocking {
        server.reply("POST", "/incidents/[^/]+/stage", 200 to fixture("command-result.assigned"))
        showStage(Stage.ASSIGNED)
        val vm = viewModel()
        val incoming = vm.state.await("misión nueva") { it.panel is MissionPanel.Incoming && it.labels.type("FIRE") != "FIRE" }
        assertEquals("Incendio", incoming.labels.type("FIRE"))
        assertEquals("Alta", incoming.labels.priority(PriorityCode.HIGH))
        vm.accept()
        vm.state.await("respuesta aplicada") { !it.busy && applied.isNotEmpty() }
        assertEquals(listOf("""{"target":"ACCEPTED"}"""), stageBodies())
        assertEquals("Bearer token-del-reloj", server.requestsTo("/incidents/$incidentId/stage").single().authorization)
    }

    @Test
    fun supportTakesTwoTapsAndShowsItsStatus() = runBlocking {
        server.reply("POST", "/incidents/[^/]+/support-requests", 201 to fixture("support-request.pending"))
        showStage(Stage.ON_SITE)
        val vm = viewModel()
        vm.state.await("en sitio") { it.panel is MissionPanel.InProgress && it.labels.support(SupportType.MEDICAL) != "MEDICAL" }
        vm.startSupport() // toque 1
        vm.state.await("tipos") { it.panel is MissionPanel.ChoosingSupport }
        vm.cancelSupport()
        vm.state.await("de vuelta") { it.panel is MissionPanel.InProgress }
        vm.startSupport()
        vm.requestSupport(SupportType.MEDICAL) // toque 2: se envía sin otra confirmación
        val done = vm.state.await("solicitado") { !it.busy && it.notice != null }
        assertTrue(done.panel is MissionPanel.InProgress)
        assertEquals("Apoyo solicitado: Médico", done.notice)
        assertEquals(listOf("""{"supportType":"MEDICAL"}"""), server.requestsTo("/incidents/$incidentId/support-requests").map { it.body })
        assertEquals(SupportType.MEDICAL, supports.single().supportType)
    }

    @Test
    fun aRepeatedSupportSaysItWasAlreadyRequested() = runBlocking {
        server.reply("POST", "/incidents/[^/]+/support-requests", 200 to fixture("support-request.pending"))
        showStage(Stage.CONTROLLED)
        val vm = viewModel()
        vm.state.await("controlado") { it.panel is MissionPanel.AwaitingClose && it.labels.support(SupportType.MEDICAL) != "MEDICAL" }
        vm.startSupport()
        vm.requestSupport(SupportType.MEDICAL)
        assertEquals("Ya habías pedido apoyo: Médico", vm.state.await("respuesta") { it.notice != null }.notice)
    }

    @Test
    fun supportIsNotOfferedBeforeAcceptingAndFailuresAreShown() = runBlocking {
        showStage(Stage.ASSIGNED)
        val vm = viewModel()
        vm.state.await("misión nueva") { it.panel is MissionPanel.Incoming }
        vm.startSupport()
        Thread.sleep(100)
        assertTrue("sin aceptar no se pide apoyo", vm.state.value.panel is MissionPanel.Incoming)

        server.reply("POST", "/incidents/[^/]+/support-requests", 409 to fixture("problem.invalid-transition"))
        showStage(Stage.EN_ROUTE)
        vm.state.await("en camino") { it.panel is MissionPanel.InProgress }
        vm.startSupport()
        vm.requestSupport(SupportType.FIRE)
        val failed = vm.state.await("error") { it.error != null }
        assertEquals("La misión cambió en el servidor.", failed.error)
        assertTrue(failed.panel is MissionPanel.InProgress)
        assertTrue(supports.isEmpty())
    }

    @Test
    fun rejectingAsksForTheReason() = runBlocking {
        server.reply("POST", "/incidents/[^/]+/stage", 200 to fixture("command-result.assigned"))
        showStage(Stage.ASSIGNED)
        val vm = viewModel()
        vm.state.await("misión nueva") { it.panel is MissionPanel.Incoming }
        vm.startReject()
        vm.state.await("motivos") { it.panel is MissionPanel.ChoosingReason }
        vm.cancelReject()
        vm.state.await("de vuelta") { it.panel is MissionPanel.Incoming }
        vm.startReject()
        vm.reject(RejectionReason.TOO_FAR)
        vm.state.await("enviado") { !it.busy && applied.isNotEmpty() }
        assertEquals(listOf("""{"target":"REJECTED","reason":"TOO_FAR"}"""), stageBodies())
    }

    @Test
    fun eachStepNeedsConfirmation() = runBlocking {
        server.reply("POST", "/incidents/[^/]+/stage", 200 to fixture("command-result.assigned"))
        showStage(Stage.ACCEPTED)
        val vm = viewModel()
        assertEquals(NextStep.EN_ROUTE, (vm.state.await("aceptada") { it.panel is MissionPanel.InProgress }.panel as MissionPanel.InProgress).next)
        vm.requestNext()
        vm.state.await("confirmar") { it.panel is MissionPanel.Confirming }
        vm.cancelNext()
        vm.state.await("sin confirmar") { it.panel is MissionPanel.InProgress }
        assertTrue("sin confirmar no se envía nada", stageBodies().isEmpty())
        vm.requestNext()
        vm.state.await("confirmar") { it.panel is MissionPanel.Confirming }
        vm.confirmNext()
        vm.state.await("enviado") { !it.busy && applied.isNotEmpty() }
        assertEquals(listOf("""{"target":"EN_ROUTE"}"""), stageBodies())
    }

    @Test
    fun aConfirmationForAStageThatAlreadyChangedIsNotShown() = runBlocking {
        showStage(Stage.ACCEPTED)
        val vm = viewModel()
        vm.state.await("aceptada") { it.panel is MissionPanel.InProgress }
        vm.requestNext()
        vm.state.await("confirmar") { it.panel is MissionPanel.Confirming }
        // Mientras tanto llega en vivo que ya está en camino (p. ej. un reintento anterior).
        showStage(Stage.EN_ROUTE)
        val panel = vm.state.await("en camino") { (it.panel as? MissionPanel.InProgress)?.mission?.stage == Stage.EN_ROUTE }.panel
        assertEquals(NextStep.ON_SITE, (panel as MissionPanel.InProgress).next)
    }

    @Test
    fun whatWasLeftHalfwayDoesNotCarryOverToTheNextMission() = runBlocking {
        showStage(Stage.ASSIGNED)
        val vm = viewModel()
        vm.state.await("misión nueva") { it.panel is MissionPanel.Incoming }
        vm.startReject()
        vm.state.await("motivos") { it.panel is MissionPanel.ChoosingReason }
        // La coordinación cancela mientras elige el motivo, y más tarde llega otra misión.
        val ended = RescueNetJson.decodeFromString(RtMissionEnded.serializer(), fixture("rt.mission-ended"))
            .copy(reason = RtMissionEndReason.CANCELLED)
        live.value = SyncView(SyncStatus.Live, live.value!!.data!!.apply(ended))
        vm.state.await("cancelada") { it.panel is MissionPanel.Ended }
        val next = snapshot.mission!!.copy(assignmentId = "otra-asignacion", incidentId = "otro-incidente", stage = Stage.ASSIGNED)
        live.value = SyncView(SyncStatus.Live, MissionState.fromSnapshot(snapshot.copy(mission = next), null))
        val panel = vm.state.await("misión siguiente") { (it.panel as? MissionPanel.Incoming)?.mission?.assignmentId == "otra-asignacion" || it.panel is MissionPanel.ChoosingReason }.panel
        assertTrue("empieza en Aceptar / Rechazar: $panel", panel is MissionPanel.Incoming)
    }

    @Test
    fun aConflictIsExplained() = runBlocking {
        server.reply(
            "POST", "/incidents/[^/]+/stage",
            409 to """{"type":"/problems/invalid-transition","title":"Transición no válida","status":409,"code":"INVALID_TRANSITION"}""",
        )
        showStage(Stage.ASSIGNED)
        val vm = viewModel()
        vm.state.await("misión nueva") { it.panel is MissionPanel.Incoming }
        vm.accept()
        assertEquals("La misión cambió en el servidor.", vm.state.await("error") { it.error != null }.error)
    }

    @Test
    fun controlledWaitsForCloseAndTheEndIsShownUntilSeen() = runBlocking {
        showStage(Stage.CONTROLLED)
        val vm = viewModel()
        vm.state.await("esperando cierre") { it.panel is MissionPanel.AwaitingClose }

        val ended = RescueNetJson.decodeFromString(RtMissionEnded.serializer(), fixture("rt.mission-ended"))
        live.value = SyncView(SyncStatus.Live, live.value!!.data!!.apply(ended))
        val panel = vm.state.await("cerrada") { it.panel is MissionPanel.Ended }.panel as MissionPanel.Ended
        assertEquals(RtMissionEndReason.CLOSED, panel.ended.reason)
        vm.dismiss()
        assertEquals(1, dismissed)

        live.value = SyncView(SyncStatus.Live, live.value!!.data!!.withoutLastEnded())
        vm.state.await("pantalla principal") { it.panel == MissionPanel.None }
        Unit
    }
}
