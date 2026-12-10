package com.rescuenet.core.model

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement

// Errores RFC 9457 (application/problem+json). Espejo de shared/contracts/problem.ts.

@Serializable
enum class ProblemCode {
    VALIDATION_FAILED, UNAUTHENTICATED, FORBIDDEN, NOT_FOUND, INVALID_TRANSITION,
    INCIDENT_NOT_ASSIGNABLE, BRIGADIST_UNAVAILABLE, NOT_ASSIGNED_TO_YOU, VERSION_MISMATCH,
    IDEMPOTENCY_MISMATCH, ON_MISSION, NOT_IN_SERVICE, PAIRING_EXPIRED, RATE_LIMITED, INTERNAL_ERROR,
}

@Serializable
data class ProblemFieldError(val path: String, val message: String)

@Serializable
data class Problem(
    val type: String,
    val title: String,
    val status: Int,
    val code: ProblemCode,
    val detail: String? = null,
    /** Solo en VALIDATION_FAILED: un elemento por campo inválido. */
    val errors: List<ProblemFieldError>? = null,
    /**
     * En 409: el estado vigente del recurso afectado. Su forma depende del error
     * (incidente, brigadista…), así que quien lo usa lo decodifica con el tipo que espera.
     */
    val current: JsonElement? = null,
)
