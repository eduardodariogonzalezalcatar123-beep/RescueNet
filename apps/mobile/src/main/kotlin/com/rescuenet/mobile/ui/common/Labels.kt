package com.rescuenet.mobile.ui.common

import androidx.compose.ui.graphics.Color
import com.rescuenet.core.model.Catalogs
import com.rescuenet.core.model.MapDefaults
import com.rescuenet.core.model.PriorityCode
import com.rescuenet.core.model.Stage

/**
 * Textos y colores de los códigos, tomados de GET /catalogs (fuente: la base de
 * datos). Mientras el catálogo no llega, se usan los nombres en español de E1.
 */
class CatalogLabels(private val catalogs: Catalogs?) {

    fun type(code: String): String = catalogs?.incidentTypes?.firstOrNull { it.code == code }?.label ?: code

    fun priority(code: PriorityCode): String =
        catalogs?.priorityLevels?.firstOrNull { it.code == code }?.label ?: DEFAULT_PRIORITY.getValue(code)

    fun priorityColor(code: PriorityCode): Color = Color(0xFF000000 or colorHex(code).removePrefix("#").toLong(16))

    /** "#RRGGBB" de la prioridad, para el mapa. */
    fun colorHex(code: PriorityCode): String =
        catalogs?.priorityLevels?.firstOrNull { it.code == code }?.colorHex ?: DEFAULT_COLOR.getValue(code)

    fun stage(stage: Stage): String =
        catalogs?.stages?.firstOrNull { it.code == stage }?.label ?: DEFAULT_STAGE.getValue(stage)

    /** Tipos de incidente para el alta (CU-02), en el orden del catálogo. */
    fun incidentTypes(): List<Pair<String, String>> =
        catalogs?.incidentTypes?.map { it.code to it.label } ?: DEFAULT_TYPES

    fun rejectionReason(code: String): String = catalogs?.rejectionReasons?.firstOrNull { it.code == code }?.label ?: code

    fun supportType(code: String): String = catalogs?.supportTypes?.firstOrNull { it.code == code }?.label ?: code

    /** Zona de la demo para abrir los mapas (H7-A); sin catálogos, la de omisión. */
    val mapDefaults: MapDefaults get() = catalogs?.mapDefaults ?: MapDefaults.DEFAULT

    private companion object {
        val DEFAULT_TYPES = listOf(
            "EMERGENCY" to "Emergencia", "ACCIDENT" to "Accidente", "FIRE" to "Incendio", "RISK" to "Situación de riesgo",
        )
        val DEFAULT_PRIORITY = mapOf(
            PriorityCode.LOW to "Baja", PriorityCode.MEDIUM to "Media", PriorityCode.HIGH to "Alta", PriorityCode.CRITICAL to "Crítica",
        )
        val DEFAULT_COLOR = mapOf(
            PriorityCode.LOW to "#2E7D32", PriorityCode.MEDIUM to "#F9A825", PriorityCode.HIGH to "#EF6C00", PriorityCode.CRITICAL to "#C62828",
        )
        val DEFAULT_STAGE = mapOf(
            Stage.REGISTERED to "Registrado", Stage.ASSIGNED to "Asignado", Stage.REJECTED to "Rechazado",
            Stage.ACCEPTED to "Aceptado", Stage.EN_ROUTE to "En camino", Stage.ON_SITE to "En sitio",
            Stage.CONTROLLED to "Controlado", Stage.CLOSED to "Cerrado", Stage.CANCELLED to "Cancelado",
        )
    }
}
