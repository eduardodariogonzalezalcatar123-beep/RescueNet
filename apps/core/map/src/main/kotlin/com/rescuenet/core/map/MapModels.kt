package com.rescuenet.core.map

/** Punto geográfico en grados (WGS 84). */
data class MapPoint(val latitude: Double, val longitude: Double)

/**
 * Marcador simple sobre el mapa: un círculo del color dado ("#RRGGBB").
 * La simbología final (RF-71) llega con shared/symbology.
 */
data class MapMarker(val id: String, val point: MapPoint, val colorHex: String = DEFAULT_MARKER_COLOR)

const val DEFAULT_MARKER_COLOR = "#D32F2F"

/** Eventos del mapa útiles para diagnóstico y pruebas (VT-05). */
sealed interface MapEvent {
    data object StyleLoaded : MapEvent
    data object Idle : MapEvent
    data class LoadFailed(val message: String) : MapEvent
}
