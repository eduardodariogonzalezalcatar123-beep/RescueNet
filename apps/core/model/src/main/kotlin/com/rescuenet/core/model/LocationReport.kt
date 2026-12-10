package com.rescuenet.core.model

import kotlinx.serialization.Serializable

/**
 * Cuerpo de POST /api/v1/me/location (docs/api/openapi.yaml, LocationReport).
 * Espejo en Kotlin de shared/contracts/location.ts (R-06).
 */
@Serializable
data class LocationReport(
    val latitude: Double,
    val longitude: Double,
    val accuracyM: Double? = null,
    val source: LocationSource,
    /** Hora del dispositivo en ISO 8601; solo informativa (ADR-011). */
    val recordedAt: String,
)

@Serializable
enum class LocationSource { GPS, NETWORK, SIMULATED }
