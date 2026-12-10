package com.rescuenet.core.model

import kotlinx.serialization.Serializable

/**
 * Respuesta de GET /api/v1/health (docs/api/openapi.yaml).
 * Espejo en Kotlin de shared/contracts/health.ts (R-06).
 */
@Serializable
data class HealthResponse(
    val status: String,
    /** Fecha ISO 8601 en UTC asignada por el servidor. */
    val serverTime: String,
)
