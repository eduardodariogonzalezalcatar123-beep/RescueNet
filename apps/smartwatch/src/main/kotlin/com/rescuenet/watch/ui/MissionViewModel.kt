package com.rescuenet.watch.ui

import androidx.lifecycle.ViewModel
import com.rescuenet.core.model.Catalogs
import com.rescuenet.core.model.CommandResult
import com.rescuenet.core.model.PriorityCode
import com.rescuenet.core.model.ProblemCode
import com.rescuenet.core.model.RejectionReason
import com.rescuenet.core.model.RtMissionEnded
import com.rescuenet.core.model.Stage
import com.rescuenet.core.model.StageCommand
import com.rescuenet.core.model.SupportRequest
import com.rescuenet.core.model.SupportType
import com.rescuenet.core.model.WatchMission
import com.rescuenet.core.network.ApiError
import com.rescuenet.core.network.ApiResult
import com.rescuenet.core.network.RescueNetApi
import com.rescuenet.core.network.isSessionLost
import com.rescuenet.core.sync.MissionState
import com.rescuenet.core.sync.SyncView
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/**
 * Textos de los catálogos (GET /catalogs), con el código como respaldo si todavía no
 * llegaron: el reloj funciona aunque falle esa petición.
 */
data class WatchLabels(private val catalogs: Catalogs? = null) {
    fun type(code: String): String = catalogs?.incidentTypes?.firstOrNull { it.code == code }?.label ?: code
    fun priority(code: PriorityCode): String = catalogs?.priorityLevels?.firstOrNull { it.code == code }?.label ?: code.name
    fun priorityColor(code: PriorityCode): String? = catalogs?.priorityLevels?.firstOrNull { it.code == code }?.colorHex
    fun reason(reason: RejectionReason): String = catalogs?.rejectionReasons?.firstOrNull { it.code == reason.name }?.label ?: reason.name
    fun support(type: SupportType): String = catalogs?.supportTypes?.firstOrNull { it.code == type.name }?.label ?: type.name
}

/** CU-15: se pide apoyo desde que se acepta la misión hasta que se controla. */
val SUPPORT_STAGES = setOf(Stage.ACCEPTED, Stage.EN_ROUTE, Stage.ON_SITE, Stage.CONTROLLED)

/** El paso que sigue en cada etapa del brigadista (ADR-010), con el texto de su botón. */
enum class NextStep(val from: Stage, val target: Stage, val button: String, val question: String) {
    EN_ROUTE(Stage.ACCEPTED, Stage.EN_ROUTE, "En camino", "¿Sales hacia el incidente?"),
    ON_SITE(Stage.EN_ROUTE, Stage.ON_SITE, "En sitio", "¿Llegaste al lugar?"),
    CONTROLLED(Stage.ON_SITE, Stage.CONTROLLED, "Controlado", "¿La situación está controlada?"),
    ;

    companion object {
        fun after(stage: Stage): NextStep? = entries.firstOrNull { it.from == stage }
    }
}

/** Qué ve el brigadista en la pantalla de misión. */
sealed interface MissionPanel {
    /** Sin misión ni final pendiente de ver: se muestra la pantalla principal. */
    data object None : MissionPanel

    /** Misión nueva: Aceptar o Rechazar (CU-11, CU-12). */
    data class Incoming(val mission: WatchMission) : MissionPanel

    /** Eligiendo el motivo del rechazo. */
    data class ChoosingReason(val mission: WatchMission) : MissionPanel

    /** En curso, con el botón del paso siguiente (CU-13). */
    data class InProgress(val mission: WatchMission, val next: NextStep?) : MissionPanel

    /** Confirmación del paso siguiente: en el reloj un toque accidental es fácil. */
    data class Confirming(val mission: WatchMission, val next: NextStep) : MissionPanel

    /** Eligiendo el tipo de apoyo: el segundo y último toque (CU-15, RNF-11). */
    data class ChoosingSupport(val mission: WatchMission) : MissionPanel

    /** Controlado: el cierre lo hace el administrador (CU-08). */
    data class AwaitingClose(val mission: WatchMission) : MissionPanel

    /** Terminó (cerrada, cancelada o rechazada): se muestra hasta que el brigadista lo ve. */
    data class Ended(val ended: RtMissionEnded) : MissionPanel
}

data class MissionUiState(
    val panel: MissionPanel = MissionPanel.None,
    val labels: WatchLabels = WatchLabels(),
    val busy: Boolean = false,
    val error: String? = null,
    /** Confirmación del último apoyo pedido, p. ej. "Apoyo solicitado: Médico". */
    val notice: String? = null,
)

/**
 * Pantallas de misión del reloj (H5.5). La misión llega en vivo desde el servicio
 * ([liveView]); los comandos van por REST y su respuesta se aplica en el acto
 * ([applyResult]) sin esperar al evento. Un comando repetido es seguro: el servidor
 * responde `changed: false` (docs/06 §4).
 */
class MissionViewModel(
    private val api: RescueNetApi,
    liveView: Flow<SyncView<MissionState>?>,
    private val applyResult: (CommandResult) -> Unit,
    /** Aplica la solicitud de apoyo devuelta por el servidor, sin esperar al evento. */
    private val applySupport: (SupportRequest) -> Unit = {},
    private val dismissEnded: () -> Unit,
    private val onSessionLost: () -> Unit,
    loadCatalogs: suspend () -> Catalogs?,
    scope: CoroutineScope = mainScope(),
) : ViewModel(scope) {

    private val scope = scope
    private val local = MutableStateFlow(Local())

    /** Lo que solo existe en la pantalla: confirmaciones, errores, envío en curso. */
    private data class Local(
        /** Paso por confirmar y la asignación a la que se refiere. */
        val confirming: Pair<String, NextStep>? = null,
        /** Asignación cuyo motivo de rechazo se está eligiendo. */
        val choosingReasonFor: String? = null,
        /** Asignación para la que se está eligiendo el tipo de apoyo. */
        val choosingSupportFor: String? = null,
        val busy: Boolean = false,
        val error: String? = null,
        val notice: String? = null,
        val labels: WatchLabels = WatchLabels(),
    )

    val state: StateFlow<MissionUiState> = combine(liveView, local) { live, local ->
        MissionUiState(panelOf(live?.data, local), local.labels, local.busy, local.error, local.notice)
    }.stateIn(scope, SharingStarted.Eagerly, MissionUiState())

    init {
        scope.launch { loadCatalogs()?.let { catalogs -> local.update { it.copy(labels = WatchLabels(catalogs)) } } }
    }

    private fun panelOf(state: MissionState?, local: Local): MissionPanel {
        val mission = state?.mission
        val ended = state?.lastEnded
        return when {
            mission == null && ended != null -> MissionPanel.Ended(ended)
            mission == null -> MissionPanel.None
            // Lo que quedó a medias pertenece a su asignación: una misión nueva empieza limpia.
            mission.stage == Stage.ASSIGNED ->
                if (local.choosingReasonFor == mission.assignmentId) MissionPanel.ChoosingReason(mission) else MissionPanel.Incoming(mission)
            local.choosingSupportFor == mission.assignmentId && mission.stage in SUPPORT_STAGES -> MissionPanel.ChoosingSupport(mission)
            mission.stage == Stage.CONTROLLED -> MissionPanel.AwaitingClose(mission)
            else -> {
                val next = NextStep.after(mission.stage)
                // Una confirmación vieja (la etapa ya cambió) no se muestra.
                if (next != null && local.confirming == (mission.assignmentId to next)) MissionPanel.Confirming(mission, next) else MissionPanel.InProgress(mission, next)
            }
        }
    }

    fun accept() = send(StageCommand.accept())

    fun startReject() {
        val panel = state.value.panel as? MissionPanel.Incoming ?: return
        local.update { it.copy(choosingReasonFor = panel.mission.assignmentId, error = null) }
    }

    fun cancelReject() = local.update { it.copy(choosingReasonFor = null) }

    fun reject(reason: RejectionReason) = send(StageCommand.reject(reason))

    fun requestNext() {
        val panel = state.value.panel as? MissionPanel.InProgress ?: return
        val next = panel.next ?: return
        local.update { it.copy(confirming = panel.mission.assignmentId to next, error = null) }
    }

    fun cancelNext() = local.update { it.copy(confirming = null) }

    fun confirmNext() {
        val panel = state.value.panel as? MissionPanel.Confirming ?: return
        send(
            when (panel.next) {
                NextStep.EN_ROUTE -> StageCommand.enRoute()
                NextStep.ON_SITE -> StageCommand.onSite()
                NextStep.CONTROLLED -> StageCommand.controlled()
            },
        )
    }

    /** Primer toque: "Pedir apoyo". */
    fun startSupport() {
        val mission = currentMission()?.takeIf { it.stage in SUPPORT_STAGES } ?: return
        local.update { it.copy(choosingSupportFor = mission.assignmentId, confirming = null, error = null, notice = null) }
    }

    fun cancelSupport() = local.update { it.copy(choosingSupportFor = null) }

    /**
     * Segundo toque: el tipo. Se envía sin otra confirmación (RNF-11); un toque repetido
     * es inofensivo porque el servidor devuelve la pendiente del mismo tipo (P-05).
     * Simulación: no se contacta a ningún servicio real.
     */
    fun requestSupport(type: SupportType) {
        // Por la elección pendiente y no por el panel: el estado visible puede ir un instante atrás.
        val mission = currentMission()?.takeIf { it.stage in SUPPORT_STAGES && it.assignmentId == local.value.choosingSupportFor } ?: return
        if (local.value.busy) return
        local.update { it.copy(busy = true, error = null) }
        scope.launch {
            when (val result = api.requestSupport(mission.incidentId, type)) {
                is ApiResult.Success -> {
                    applySupport(result.value)
                    val label = local.value.labels.support(type)
                    val notice = if (result.status == 201) "Apoyo solicitado: $label" else "Ya habías pedido apoyo: $label"
                    local.update { it.copy(busy = false, choosingSupportFor = null, notice = notice) }
                }
                is ApiResult.Failure -> fail(result.error)
            }
        }
    }

    /** "Entendido" en la pantalla del final. */
    fun dismiss() = dismissEnded()

    private fun currentMission(): WatchMission? = when (val panel = state.value.panel) {
        is MissionPanel.Incoming -> panel.mission
        is MissionPanel.ChoosingReason -> panel.mission
        is MissionPanel.InProgress -> panel.mission
        is MissionPanel.Confirming -> panel.mission
        is MissionPanel.ChoosingSupport -> panel.mission
        is MissionPanel.AwaitingClose -> panel.mission
        else -> null
    }

    private fun send(command: StageCommand) {
        val mission = currentMission() ?: return
        if (local.value.busy) return
        local.update { it.copy(busy = true, error = null, notice = null) }
        scope.launch {
            when (val result = api.changeStage(mission.incidentId, command)) {
                is ApiResult.Success -> {
                    applyResult(result.value)
                    local.update { it.copy(busy = false, confirming = null, choosingReasonFor = null) }
                }
                is ApiResult.Failure -> fail(result.error)
            }
        }
    }

    private fun fail(error: ApiError) {
        if (error.isSessionLost) {
            onSessionLost()
            return
        }
        val message = when {
            // Cambió en el servidor (p. ej. el administrador canceló): el evento en vivo trae el estado vigente.
            error is ApiError.Server && error.code == ProblemCode.INVALID_TRANSITION -> "La misión cambió en el servidor."
            error is ApiError.Server && error.code in NOT_YOURS -> "Esta misión ya no es tuya."
            error is ApiError.Network -> "Sin conexión. Inténtalo de nuevo."
            else -> "Error del servidor. Inténtalo de nuevo."
        }
        local.update { it.copy(busy = false, confirming = null, choosingReasonFor = null, choosingSupportFor = null, error = message) }
    }
}

/** Se reasignó o ya no corresponde a este brigadista. */
private val NOT_YOURS = setOf(ProblemCode.NOT_ASSIGNED_TO_YOU, ProblemCode.FORBIDDEN)
