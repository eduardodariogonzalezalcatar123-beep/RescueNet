package com.rescuenet.core.network

import com.rescuenet.core.model.RealtimeEvent
import com.rescuenet.core.model.RescueNetJson
import com.rescuenet.core.model.RtPayload

/** Un evento recibido por Socket.IO, ya decodificado con su tipo (E7 §3). */
sealed interface RealtimeMessage {
    /** Hora local al recibirlo, en milisegundos: sirve para calcular el desfase de reloj (ADR-011). */
    val receivedAtMillis: Long

    data class Event(
        val event: RealtimeEvent,
        val payload: RtPayload,
        override val receivedAtMillis: Long,
    ) : RealtimeMessage

    /** No se pudo interpretar: E7 §5 pide registrarlo y resincronizar. */
    data class Malformed(
        val eventName: String,
        val error: String,
        override val receivedAtMillis: Long,
    ) : RealtimeMessage

    companion object {
        fun decode(event: RealtimeEvent, json: String, receivedAtMillis: Long): RealtimeMessage = try {
            Event(event, RescueNetJson.decodeFromString(event.serializer, json), receivedAtMillis)
        } catch (error: IllegalArgumentException) {
            // SerializationException es una IllegalArgumentException.
            Malformed(event.wireName, error.message ?: error.javaClass.simpleName, receivedAtMillis)
        }
    }
}
