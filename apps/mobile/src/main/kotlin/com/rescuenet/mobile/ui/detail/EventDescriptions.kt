package com.rescuenet.mobile.ui.detail

import com.rescuenet.core.model.ActorRole
import com.rescuenet.core.model.DeviceType
import com.rescuenet.core.model.EventType
import com.rescuenet.core.model.IncidentEvent
import com.rescuenet.core.model.PriorityCode
import com.rescuenet.mobile.ui.common.CatalogLabels
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive

/** Una entrada de la bitácora en lenguaje claro (CU-04). `details` sigue E5 §3.8. */
fun describeEvent(event: IncidentEvent, labels: CatalogLabels): String {
    val details = event.details
    fun text(key: String) = details[key]?.jsonPrimitive?.contentOrNull
    val stages = if (event.fromStage != null && event.toStage != null) {
        "${labels.stage(event.fromStage!!)} → ${labels.stage(event.toStage!!)}"
    } else {
        null
    }
    return when (event.eventType) {
        EventType.INCIDENT_REGISTERED -> "Incidente registrado"
        EventType.INCIDENT_UPDATED -> "Editado: " + changes(details, labels)
        EventType.ASSIGNED -> "Asignado a ${text("callSign") ?: "un brigadista"}"
        EventType.ACCEPTED -> "Misión aceptada"
        EventType.REJECTED -> "Misión rechazada: ${text("reason")?.let(labels::rejectionReason) ?: "sin motivo"}"
        EventType.STAGE_CHANGED -> stages ?: "Cambio de etapa"
        EventType.SUPPORT_REQUESTED -> "Solicitó apoyo: ${text("supportType")?.let(labels::supportType) ?: ""}".trimEnd(' ', ':')
        EventType.SUPPORT_RESOLVED -> "Apoyo atendido" + (text("note")?.let { ": $it" } ?: "")
        EventType.NOTE_ADDED -> "Nota: ${text("text").orEmpty()}"
        EventType.CLOSED -> "Incidente cerrado" + (text("note")?.let { ": $it" } ?: "")
        EventType.CANCELLED -> "Incidente cancelado: ${text("reason").orEmpty()}"
    }
}

/** Quién lo hizo: "Coordinación (demo), smartphone". */
fun describeActor(event: IncidentEvent): String {
    val actor = event.actor
    val who = actor.displayName ?: when (actor.role) {
        ActorRole.ADMIN -> "Administrador"
        ActorRole.BRIGADIST -> "Brigadista"
        ActorRole.SYSTEM -> "Sistema"
    }
    val device = when (actor.deviceType) {
        DeviceType.PHONE -> "smartphone"
        DeviceType.WATCH -> "reloj"
        DeviceType.TV -> "TV"
        null -> null
    }
    return listOfNotNull(who, device).joinToString(", ")
}

private fun changes(details: JsonObject, labels: CatalogLabels): String {
    val list = details["changes"] as? JsonArray ?: return "sin detalle"
    return list.mapNotNull { item ->
        val change = item as? JsonObject ?: return@mapNotNull null
        val field = change["field"]?.jsonPrimitive?.contentOrNull
        val old = change["old"]?.jsonPrimitive?.contentOrNull.orEmpty()
        val new = change["new"]?.jsonPrimitive?.contentOrNull.orEmpty()
        when (field) {
            "priorityCode" -> "prioridad ${priority(old, labels)} → ${priority(new, labels)}"
            "description" -> "descripción actualizada"
            else -> null
        }
    }.joinToString("; ").ifEmpty { "sin detalle" }
}

private fun priority(code: String, labels: CatalogLabels): String =
    runCatching { labels.priority(PriorityCode.valueOf(code)) }.getOrDefault(code)
