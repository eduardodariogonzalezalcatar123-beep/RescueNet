package com.rescuenet.core.model

import kotlinx.serialization.Serializable

// Brigadistas. Espejo de shared/contracts/personnel.ts y support.ts (R-06).

@Serializable
enum class Availability { AVAILABLE, ON_MISSION, OFF_DUTY }

@Serializable
data class LastLocation(
    val latitude: Double,
    val longitude: Double,
    val accuracyM: Double? = null,
    val source: LocationSource,
    /** Hora del servidor al recibirla (no la del dispositivo). */
    val receivedAt: String,
)

@Serializable
data class Brigadist(
    val id: String,
    val callSign: String,
    /** Nulo para la TV (R-05). */
    val displayName: String? = null,
    val availability: Availability,
    val availabilityChangedAt: String,
    val version: Int,
    val lastLocation: LastLocation?,
    /** Calculado por el servidor: ubicación reciente (E1 §5). */
    val online: Boolean,
    val activeIncidentId: String? = null,
    /** Solo si se pidió con nearLat/nearLon. */
    val distanceMeters: Double? = null,
)

/** El brigadista solo puede pasar a AVAILABLE u OFF_DUTY; ON_MISSION lo pone el servidor. */
@Serializable
data class AvailabilityUpdate(val availability: Availability)

@Serializable
data class BrigadistList(val items: List<Brigadist>, val serverTime: String)

@Serializable
enum class SupportStatus { PENDING, RESOLVED }

@Serializable
data class SupportRequest(
    val id: String,
    val incidentId: String,
    val incidentFolio: String? = null,
    val brigadist: BrigadistRef,
    val supportType: SupportType,
    val status: SupportStatus,
    val location: GeoPoint? = null,
    val createdAt: String,
    val resolvedAt: String? = null,
    val resolutionNote: String? = null,
)

/** POST /incidents/{id}/support-requests (CU-15). Simulación: no se contacta a nadie. */
@Serializable
data class SupportRequestCreate(val supportType: SupportType)

/** POST /support-requests/{id}/resolve (CU-09). Nota opcional, hasta 500 caracteres. */
@Serializable
data class SupportResolveRequest(val note: String? = null)

/** GET /support-requests (CU-09, CU-19). */
@Serializable
data class SupportRequestList(val items: List<SupportRequest>)
