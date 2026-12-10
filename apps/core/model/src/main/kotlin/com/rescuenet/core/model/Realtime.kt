package com.rescuenet.core.model

import kotlinx.serialization.KSerializer
import kotlinx.serialization.Serializable

// Eventos Socket.IO servidor → cliente (E7). Espejo de shared/contracts/realtime.ts.
// Todas las cargas llevan `serverTime` para corregir el desfase de reloj (ADR-011).

/** Qué provocó el cambio; decide alertas como "subió a crítico" (E7 §3.1, CU-19). */
@Serializable
enum class RtIncidentChange {
    REGISTERED, UPDATED, ASSIGNED, ACCEPTED, REJECTED, STAGE_CHANGED, CLOSED, CANCELLED, SUPPORT_CHANGED,
}

/** Carga de cualquier evento: todas llevan la hora del servidor. */
sealed interface RtPayload {
    val serverTime: String
}

@Serializable
data class RtIncidentRegistered(override val serverTime: String, val incident: IncidentSummary) : RtPayload

@Serializable
data class RtIncidentChanged(
    override val serverTime: String,
    val change: RtIncidentChange,
    /** Solo si change = UPDATED y cambió la prioridad. */
    val previousPriorityCode: PriorityCode? = null,
    val incident: IncidentSummary,
) : RtPayload

@Serializable
data class RtBrigadistChanged(override val serverTime: String, val brigadist: Brigadist) : RtPayload

@Serializable
data class RtBrigadistLocation(
    override val serverTime: String,
    val brigadistId: String,
    val lastLocation: LastLocation,
) : RtPayload

@Serializable
data class RtSupportEvent(override val serverTime: String, val supportRequest: SupportRequest) : RtPayload

@Serializable
data class RtMissionAssigned(override val serverTime: String, val mission: WatchMission) : RtPayload

@Serializable
data class RtMissionChanged(
    override val serverTime: String,
    val change: RtIncidentChange,
    val mission: WatchMission,
) : RtPayload

@Serializable
enum class RtMissionEndReason { CLOSED, CANCELLED, REJECTED }

@Serializable
data class RtMissionEnded(
    override val serverTime: String,
    val assignmentId: String,
    val incidentId: String,
    val folio: String,
    val reason: RtMissionEndReason,
    val incidentVersion: Int,
    val brigadist: Brigadist,
) : RtPayload

/** Los 9 eventos de E7 §3 con el tipo de su carga. */
enum class RealtimeEvent(val wireName: String, val serializer: KSerializer<out RtPayload>) {
    INCIDENT_REGISTERED("incident.registered", RtIncidentRegistered.serializer()),
    INCIDENT_CHANGED("incident.changed", RtIncidentChanged.serializer()),
    BRIGADIST_CHANGED("brigadist.changed", RtBrigadistChanged.serializer()),
    BRIGADIST_LOCATION("brigadist.location", RtBrigadistLocation.serializer()),
    SUPPORT_REQUESTED("support.requested", RtSupportEvent.serializer()),
    SUPPORT_RESOLVED("support.resolved", RtSupportEvent.serializer()),
    MISSION_ASSIGNED("mission.assigned", RtMissionAssigned.serializer()),
    MISSION_CHANGED("mission.changed", RtMissionChanged.serializer()),
    MISSION_ENDED("mission.ended", RtMissionEnded.serializer()),
    ;

    companion object {
        fun fromWireName(name: String): RealtimeEvent? = entries.firstOrNull { it.wireName == name }
    }
}
