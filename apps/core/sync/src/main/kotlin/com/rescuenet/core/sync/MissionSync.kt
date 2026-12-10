package com.rescuenet.core.sync

import com.rescuenet.core.model.Availability
import com.rescuenet.core.model.Brigadist
import com.rescuenet.core.model.CommandResult
import com.rescuenet.core.model.RtMissionAssigned
import com.rescuenet.core.model.RtMissionChanged
import com.rescuenet.core.model.RtMissionEnded
import com.rescuenet.core.model.RtPayload
import com.rescuenet.core.model.RtSupportEvent
import com.rescuenet.core.model.Stage
import com.rescuenet.core.model.SupportRequest
import com.rescuenet.core.model.SupportStatus
import com.rescuenet.core.model.WatchMission
import com.rescuenet.core.model.WatchSnapshot
import com.rescuenet.core.network.ApiResult
import com.rescuenet.core.network.ConnectionState
import com.rescuenet.core.network.RealtimeMessage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.Flow

/**
 * Lo que sabe el reloj: el brigadista, su misión activa y cómo terminó la última.
 *
 * La sala `brigadist:{id}` no recibe `brigadist.changed` (E7 §2): la disponibilidad
 * se deduce de los eventos de misión, y la que fija el propio reloj llega en la
 * respuesta REST ([MissionSync.applyBrigadist]).
 */
data class MissionState(
    val brigadist: Brigadist,
    /** La misión activa, o null. */
    val mission: WatchMission?,
    /** Cómo terminó la última misión, si terminó con el reloj conectado; se borra con una misión nueva. */
    val lastEnded: RtMissionEnded?,
    /** Versión más alta conocida de cada incidente: los eventos viejos se ignoran (E7 §5). */
    private val versions: Map<String, Int>,
) {
    fun apply(payload: RtPayload): MissionState = when (payload) {
        is RtMissionAssigned -> withMission(payload.mission, newAssignment = true)
        is RtMissionChanged -> withMission(payload.mission, newAssignment = false)
        is RtMissionEnded -> ended(payload)
        is RtSupportEvent -> withSupportRequest(payload.supportRequest)
        else -> this // el reloj no usa los demás eventos
    }

    /** Se aplica una misión si es más nueva que lo conocido de su incidente. */
    private fun withMission(next: WatchMission, newAssignment: Boolean): MissionState {
        if (next.version <= (versions[next.incidentId] ?: 0)) return this
        val current = mission
        // Un cambio de otra asignación (ya terminada o desconocida) no reemplaza la actual.
        if (!newAssignment && current != null && current.assignmentId != next.assignmentId) return this
        return copy(
            mission = next,
            lastEnded = if (newAssignment) null else lastEnded,
            brigadist = if (newAssignment) brigadist.copy(availability = Availability.ON_MISSION, activeIncidentId = next.incidentId) else brigadist,
            versions = versions + (next.incidentId to next.version),
        )
    }

    private fun ended(event: RtMissionEnded): MissionState {
        if (event.incidentVersion <= (versions[event.incidentId] ?: 0)) return this
        val endsCurrent = mission?.assignmentId == event.assignmentId
        return copy(
            mission = if (endsCurrent) null else mission,
            lastEnded = if (endsCurrent) event else lastEnded,
            brigadist = if (endsCurrent || brigadist.version < event.brigadist.version) event.brigadist else brigadist,
            versions = versions + (event.incidentId to event.incidentVersion),
        )
    }

    /**
     * La respuesta de un cambio de etapa del propio reloj: actualiza la etapa de la
     * misión. Un rechazo o un final se dejan al evento `mission.ended`, que trae el
     * brigadista ya disponible.
     */
    fun withCommandResult(result: CommandResult): MissionState {
        val incident = result.incident
        val current = mission ?: return this
        if (incident.id != current.incidentId || incident.version <= (versions[incident.id] ?: 0)) return this
        if (incident.stage in ENDING_STAGES) return this
        return copy(
            mission = current.copy(stage = incident.stage, stageChangedAt = incident.stageChangedAt, version = incident.version),
            versions = versions + (incident.id to incident.version),
        )
    }

    /**
     * Una solicitud de apoyo de la misión actual (la respuesta de POST o un `support.*`).
     * No cambia la versión: el `mission.changed` que le sigue trae la lista completa y la
     * reemplaza. Una atendida nunca vuelve a pendiente, aunque llegue un evento viejo.
     */
    fun withSupportRequest(request: SupportRequest): MissionState {
        val current = mission ?: return this
        if (request.incidentId != current.incidentId) return this
        val known = current.supportRequests.orEmpty()
        val previous = known.firstOrNull { it.id == request.id }
        if (previous == request || (previous?.status == SupportStatus.RESOLVED && request.status == SupportStatus.PENDING)) return this
        val next = if (previous == null) known + request else known.map { if (it.id == request.id) request else it }
        return copy(mission = current.copy(supportRequests = next))
    }

    /** El brigadista ya vio cómo terminó su última misión: deja de mostrarse. */
    fun withoutLastEnded(): MissionState = if (lastEnded == null) this else copy(lastEnded = null)

    /** El brigadista devuelto por PUT /me/availability; se ignora si es más viejo. */
    fun withBrigadist(next: Brigadist): MissionState =
        if (next.id != brigadist.id || next.version < brigadist.version) this else copy(brigadist = next)

    companion object {
        private val ENDING_STAGES = setOf(Stage.REJECTED, Stage.CLOSED, Stage.CANCELLED)

        fun fromSnapshot(snapshot: WatchSnapshot, previous: MissionState?): MissionState {
            val versions = previous?.versions.orEmpty().toMutableMap()
            snapshot.mission?.let { versions[it.incidentId] = maxOf(versions[it.incidentId] ?: 0, it.version) }
            return MissionState(
                brigadist = snapshot.brigadist,
                mission = snapshot.mission,
                // Si terminó mientras estaba desconectado no se sabe cómo: la interfaz muestra "Sin misión".
                lastEnded = if (snapshot.mission == null && previous?.mission == null) previous?.lastEnded else null,
                versions = versions,
            )
        }
    }
}

/** La misión del reloj: GET /me/mission y los eventos de la sala brigadist:{id}. */
object MissionModel : SyncModel<WatchSnapshot, MissionState> {
    override fun serverTimeOf(snapshot: WatchSnapshot): String = snapshot.serverTime
    override fun fromSnapshot(snapshot: WatchSnapshot, previous: MissionState?) = MissionState.fromSnapshot(snapshot, previous)
    override fun apply(state: MissionState, payload: RtPayload) = state.apply(payload)
}

/** Lo último conocido del reloj, o null hasta la primera foto. */
val SyncView<MissionState>.mission: MissionState? get() = data

/**
 * Mantiene al día la misión del reloj (CU-10, CU-11, CU-13, CU-S1) con el mismo
 * flujo que el smartphone: en cada conexión, foto de GET /me/mission y luego eventos.
 */
class MissionSync(
    scope: CoroutineScope,
    connection: Flow<ConnectionState>,
    messages: Flow<RealtimeMessage>,
    fetchSnapshot: suspend () -> ApiResult<WatchSnapshot>,
    clock: ServerClock = ServerClock(),
    retryDelayMillis: Long = 2_000,
    localMillis: () -> Long = System::currentTimeMillis,
    log: (String) -> Unit = {},
) : SnapshotSync<WatchSnapshot, MissionState>(
    scope, connection, messages, fetchSnapshot, MissionModel, clock, retryDelayMillis, localMillis, log,
) {
    /** Aplica el brigadista que devolvió PUT /me/availability (CU-16). */
    fun applyBrigadist(brigadist: Brigadist) = applyLocal { it.withBrigadist(brigadist) }

    /** El brigadista cerró la pantalla del final de la misión. */
    fun dismissLastEnded() = applyLocal { it.withoutLastEnded() }

    /** Aplica la solicitud de apoyo que devolvió el servidor, sin esperar al evento (CU-15). */
    fun applySupportRequest(request: SupportRequest) = applyLocal { it.withSupportRequest(request) }

    /** Aplica la respuesta de un cambio de etapa del propio reloj, sin esperar al evento (CU-11, CU-13). */
    fun applyCommandResult(result: CommandResult) = applyLocal { it.withCommandResult(result) }
}
