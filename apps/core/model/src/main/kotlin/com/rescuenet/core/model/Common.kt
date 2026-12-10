package com.rescuenet.core.model

import kotlinx.serialization.Serializable

// Tipos comunes del contrato. Espejo de shared/contracts/common.ts, geo.ts y de los
// enumerados de los demás contratos (R-06). Las fechas viajan como texto ISO 8601
// en UTC; core:sync las interpreta y corrige el desfase de reloj (ADR-011).

@Serializable
enum class Role { ADMIN, BRIGADIST, DISPLAY }

@Serializable
enum class DeviceType { PHONE, WATCH, TV }

/** Etapas del incidente (E5 §4). */
@Serializable
enum class Stage {
    REGISTERED, ASSIGNED, REJECTED, ACCEPTED, EN_ROUTE, ON_SITE, CONTROLLED, CLOSED, CANCELLED;

    /** Activo = todavía requiere atención (E1 §4). */
    val isActive: Boolean get() = this != CLOSED && this != CANCELLED
}

@Serializable
enum class PriorityCode { LOW, MEDIUM, HIGH, CRITICAL }

@Serializable
enum class RejectionReason { BUSY, TOO_FAR, NO_EQUIPMENT, OTHER }

@Serializable
enum class SupportType { MEDICAL, FIRE, SECURITY, STAFF, OTHER }

/** Coordenadas WGS84. */
@Serializable
data class GeoPoint(val latitude: Double, val longitude: Double)

/** Ubicación de un incidente: coordenadas y referencia opcional ("frente a la entrada"). */
@Serializable
data class IncidentLocation(
    val latitude: Double,
    val longitude: Double,
    val reference: String? = null,
)
