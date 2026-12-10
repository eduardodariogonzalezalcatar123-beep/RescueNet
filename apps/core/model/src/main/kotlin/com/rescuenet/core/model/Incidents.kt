package com.rescuenet.core.model

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

// Incidentes y bitácora. Espejo de shared/contracts/incidents.ts (R-06).

/** POST /incidents. El cliente genera `id` al abrir el formulario: los reintentos no duplican (D-01). */
@Serializable
data class IncidentCreate(
    val id: String,
    val typeCode: String,
    val priorityCode: PriorityCode,
    val description: String,
    val location: IncidentLocation,
)

/** PATCH /incidents/{id}: al menos uno de los dos campos. */
@Serializable
data class IncidentUpdate(
    val description: String? = null,
    val priorityCode: PriorityCode? = null,
    val expectedVersion: Int? = null,
) {
    init {
        require(description != null || priorityCode != null) { "Indica description o priorityCode" }
    }
}

/** Lo que muestran la lista, la TV y los eventos de tiempo real. */
@Serializable
data class IncidentSummary(
    val id: String,
    val folio: String,
    val typeCode: String,
    val priorityCode: PriorityCode,
    val stage: Stage,
    val stageChangedAt: String,
    val location: IncidentLocation,
    val createdAt: String,
    /** Crece con cada cambio: los clientes descartan lo que sea más viejo (ADR-010). */
    val version: Int,
    val assignedBrigadist: BrigadistRef?,
    val pendingSupportCount: Int,
)

@Serializable
data class IncidentPage(
    val items: List<IncidentSummary>,
    val nextCursor: String? = null,
    val serverTime: String,
)

@Serializable
enum class AssignmentStatus { ACTIVE, REJECTED, CANCELLED, COMPLETED }

@Serializable
data class Assignment(
    val id: String,
    val brigadist: Brigadist,
    val status: AssignmentStatus,
    val assignedAt: String,
    val acceptedAt: String? = null,
    val endedAt: String? = null,
    val rejectionReason: RejectionReason? = null,
)

/** Duraciones en segundos (E5 §5); nulas si el hito final no ocurrió. */
@Serializable
data class Timings(
    val assignmentSeconds: Long?,
    val responseSeconds: Long?,
    val travelSeconds: Long?,
    val onSiteSeconds: Long?,
    val totalSeconds: Long?,
    /** Primera entrada en cada etapa alcanzada. */
    val stageEnteredAt: Map<Stage, String>,
)

@Serializable
data class IncidentDetail(
    val id: String,
    val folio: String,
    val typeCode: String,
    val priorityCode: PriorityCode,
    val stage: Stage,
    val stageChangedAt: String,
    val location: IncidentLocation,
    val createdAt: String,
    val version: Int,
    val assignedBrigadist: BrigadistRef?,
    val pendingSupportCount: Int,
    val description: String,
    val createdBy: SessionUser,
    val assignment: Assignment?,
    val timings: Timings,
    val supportRequests: List<SupportRequest>,
) {
    fun toSummary(): IncidentSummary = IncidentSummary(
        id, folio, typeCode, priorityCode, stage, stageChangedAt, location, createdAt, version,
        assignedBrigadist, pendingSupportCount,
    )
}

// ── Bitácora (E5 §3.8) ──────────────────────────────────────────────────────

@Serializable
enum class EventType {
    INCIDENT_REGISTERED, INCIDENT_UPDATED, ASSIGNED, ACCEPTED, REJECTED, STAGE_CHANGED,
    SUPPORT_REQUESTED, SUPPORT_RESOLVED, NOTE_ADDED, CLOSED, CANCELLED,
}

@Serializable
enum class ActorRole { ADMIN, BRIGADIST, SYSTEM }

@Serializable
data class EventActor(
    val role: ActorRole,
    val userId: String? = null,
    val displayName: String? = null,
    val deviceType: DeviceType? = null,
)

@Serializable
data class IncidentEvent(
    /** Orden de la bitácora. */
    val id: Long,
    val incidentId: String,
    val occurredAt: String,
    val eventType: EventType,
    val fromStage: Stage? = null,
    val toStage: Stage? = null,
    val actor: EventActor,
    val incidentVersion: Int,
    /** Su forma depende de `eventType` (E5 §3.8): la interpreta la pantalla de bitácora. */
    val details: JsonObject,
)

@Serializable
data class IncidentEventList(val items: List<IncidentEvent>)

/** POST /incidents/{id}/notes. `id` lo genera el cliente para no duplicar (P-02). */
@Serializable
data class NoteCreate(val id: String, val text: String)

/** GET /snapshot/operations: foto inicial del smartphone y la TV (ADR-002). */
@Serializable
data class OperationsSnapshot(
    val serverTime: String,
    /** Solo incidentes activos. */
    val incidents: List<IncidentSummary>,
    val brigadists: List<Brigadist>,
    val pendingSupportRequests: List<SupportRequest>,
)
