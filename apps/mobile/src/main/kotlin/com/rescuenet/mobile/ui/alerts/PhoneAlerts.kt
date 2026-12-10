package com.rescuenet.mobile.ui.alerts

import com.rescuenet.core.model.PriorityCode
import com.rescuenet.core.model.RtIncidentChange
import com.rescuenet.core.model.RtIncidentChanged
import com.rescuenet.core.model.RtIncidentRegistered
import com.rescuenet.core.model.RtPayload
import com.rescuenet.core.model.RtSupportEvent
import com.rescuenet.core.model.SupportStatus
import com.rescuenet.mobile.ui.common.CatalogLabels

/** Una notificación del smartphone (E7 §4, H7-C). [key] evita repetirla. */
data class PhoneAlert(val key: String, val incidentId: String, val title: String, val text: String)

/** Publica una alerta; en la app, una notificación del canal "Alertas". */
fun interface AlertSink {
    fun post(alert: PhoneAlert)
}

/**
 * Las cuatro alertas del smartphone de E7 §4, derivadas de un evento en vivo.
 * Una alerta no es una entidad: no se guarda ni viene en la foto inicial.
 */
fun alertOf(payload: RtPayload, labels: CatalogLabels): PhoneAlert? = when (payload) {
    is RtIncidentRegistered -> payload.incident.takeIf { it.priorityCode == PriorityCode.CRITICAL }?.let { incident ->
        PhoneAlert(
            key = "critical-new:${incident.id}",
            incidentId = incident.id,
            title = "Incidente crítico nuevo: ${incident.folio}",
            text = "${labels.type(incident.typeCode)}. Simulación.",
        )
    }
    is RtIncidentChanged -> {
        val incident = payload.incident
        when {
            payload.change == RtIncidentChange.UPDATED &&
                incident.priorityCode == PriorityCode.CRITICAL &&
                payload.previousPriorityCode != null && payload.previousPriorityCode != PriorityCode.CRITICAL -> PhoneAlert(
                key = "critical-up:${incident.id}:${incident.version}",
                incidentId = incident.id,
                title = "${incident.folio} subió a crítico",
                text = "Antes: ${labels.priority(payload.previousPriorityCode!!).lowercase()}. Simulación.",
            )
            payload.change == RtIncidentChange.REJECTED -> PhoneAlert(
                key = "rejected:${incident.id}:${incident.version}",
                incidentId = incident.id,
                title = "Misión rechazada: ${incident.folio}",
                text = "El brigadista la rechazó: necesita reasignación. Simulación.",
            )
            else -> null
        }
    }
    is RtSupportEvent -> payload.supportRequest.takeIf { it.status == SupportStatus.PENDING }?.let { request ->
        PhoneAlert(
            key = "support:${request.id}",
            incidentId = request.incidentId,
            title = "Apoyo solicitado: ${request.incidentFolio ?: "incidente"}",
            text = "${request.brigadist.callSign} pide ${labels.supportType(request.supportType.name).lowercase()}. Simulación: no se contacta a nadie.",
        )
    }
    else -> null
}

/**
 * Convierte los eventos en vivo en alertas, una vez cada una: tras reconectar el
 * servidor puede repetir eventos (E7 §5) y la alerta no debe repetirse (H7-C).
 */
class PhoneAlerts(private val labels: () -> CatalogLabels, private val sink: AlertSink) {
    private val posted = mutableSetOf<String>()

    @Synchronized
    fun onEvent(payload: RtPayload) {
        val alert = alertOf(payload, labels()) ?: return
        if (posted.add(alert.key)) sink.post(alert)
    }
}
