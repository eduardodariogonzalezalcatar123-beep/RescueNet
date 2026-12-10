package com.rescuenet.core.model

import kotlinx.serialization.Serializable

// Acceso y emparejamiento. Espejo de shared/contracts/auth.ts (ADR-004, R-06).

@Serializable
data class LoginRequest(val username: String, val password: String)

/** Referencia a un brigadista. `displayName` llega nulo a la TV (R-05). */
@Serializable
data class BrigadistRef(
    val id: String,
    val callSign: String,
    val displayName: String? = null,
)

@Serializable
data class SessionUser(val id: String, val displayName: String)

/** Quién es la sesión actual (GET /me). */
@Serializable
data class Principal(
    val sessionId: String,
    val role: Role,
    val deviceType: DeviceType,
    /** Nulo para DISPLAY. */
    val user: SessionUser? = null,
    val brigadist: BrigadistRef? = null,
)

/** El token se entrega una sola vez; el servidor solo guarda su hash. */
@Serializable
data class SessionGrant(val token: String, val principal: Principal)

@Serializable
enum class PairingDeviceType { WATCH, TV }

@Serializable
data class PairingCreateRequest(val deviceType: PairingDeviceType)

@Serializable
data class PairingCreated(
    val pairingId: String,
    /** Seis dígitos que el dispositivo muestra en pantalla. */
    val code: String,
    val pollSecret: String,
    val expiresAt: String,
)

@Serializable
data class PairingClaimRequest(val pollSecret: String)

/** Respuesta 202 de la consulta: todavía sin aprobar. */
@Serializable
data class PairingPending(val status: String, val expiresAt: String)

/** Para WATCH es obligatorio `brigadistId`; para TV se omite. */
@Serializable
data class PairingApproveRequest(val code: String, val brigadistId: String? = null)

@Serializable
data class PairingApproved(
    val pairingId: String,
    val deviceType: PairingDeviceType,
    val brigadist: BrigadistRef? = null,
)
