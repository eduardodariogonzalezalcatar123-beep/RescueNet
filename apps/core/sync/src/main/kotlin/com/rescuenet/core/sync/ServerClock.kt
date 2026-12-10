package com.rescuenet.core.sync

import java.time.Instant

/**
 * Hora del servidor vista desde este dispositivo (ADR-011, decisión 4).
 *
 * Cada máquina de la demo tiene su propio reloj. Con cada `serverTime` recibido se
 * calcula `desfase = serverTime - horaLocal`, y los cronómetros usan siempre
 * `horaLocal + desfase`, así el teléfono, el reloj y la TV muestran lo mismo.
 */
class ServerClock(private val localMillis: () -> Long = System::currentTimeMillis) {

    @Volatile
    var offsetMillis: Long = 0
        private set

    /** Actualiza el desfase con una hora del servidor recibida a [receivedAtMillis] (hora local). */
    fun update(serverTime: String, receivedAtMillis: Long) {
        val server = parseOrNull(serverTime) ?: return
        offsetMillis = server.toEpochMilli() - receivedAtMillis
    }

    /** Hora actual según el servidor. */
    fun now(): Instant = Instant.ofEpochMilli(localMillis() + offsetMillis)

    /** Segundos transcurridos desde una marca del servidor (para los cronómetros), nunca negativos. */
    fun secondsSince(serverTimestamp: String): Long {
        val since = parseOrNull(serverTimestamp) ?: return 0
        return maxOf(0, (now().toEpochMilli() - since.toEpochMilli()) / 1000)
    }

    internal companion object {
        fun parseOrNull(timestamp: String): Instant? = runCatching { Instant.parse(timestamp) }.getOrNull()
    }
}
