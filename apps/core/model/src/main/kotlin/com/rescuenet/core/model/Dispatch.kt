package com.rescuenet.core.model

import kotlinx.serialization.Serializable

// Ciclo operativo. Espejo de shared/contracts/dispatch.ts (ADR-010, R-06).

@Serializable
data class AssignRequest(val brigadistId: String)

/**
 * POST /incidents/{id}/stage. En el contrato es una unión discriminada por `target`;
 * aquí, un solo tipo cuyas combinaciones válidas solo se crean con las funciones
 * de [Companion] (los campos nulos no se envían).
 */
@Serializable
@ConsistentCopyVisibility
data class StageCommand private constructor(
    val target: Stage,
    val reason: String? = null,
    val note: String? = null,
) {
    companion object {
        fun accept() = StageCommand(Stage.ACCEPTED)
        fun enRoute() = StageCommand(Stage.EN_ROUTE)
        fun onSite() = StageCommand(Stage.ON_SITE)
        fun controlled() = StageCommand(Stage.CONTROLLED)
        fun reject(reason: RejectionReason) = StageCommand(Stage.REJECTED, reason = reason.name)
        fun close(note: String? = null) = StageCommand(Stage.CLOSED, note = note?.trim()?.ifEmpty { null })
        fun cancel(reason: String) = StageCommand(Stage.CANCELLED, reason = reason.trim()).also {
            require(!it.reason.isNullOrEmpty()) { "La cancelación requiere un motivo" }
        }
    }
}

@Serializable
data class CommandResult(
    /** false = reintento sin efecto (idempotencia). */
    val changed: Boolean,
    val incident: IncidentDetail,
    val serverTime: String,
)

/** Lo mínimo que el reloj necesita de su misión (RNF-11). */
@Serializable
data class WatchMission(
    val assignmentId: String,
    val incidentId: String,
    val folio: String,
    val typeCode: String,
    val priorityCode: PriorityCode,
    val description: String,
    val location: IncidentLocation,
    val stage: Stage,
    val stageChangedAt: String,
    val version: Int,
    val assignedAt: String,
    val supportRequests: List<SupportRequest>? = null,
)

/** GET /me/mission: foto inicial del reloj. */
@Serializable
data class WatchSnapshot(
    val serverTime: String,
    val brigadist: Brigadist,
    val mission: WatchMission?,
)
