package com.rescuenet.mobile.ui.common

import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/** "45 s", "12 min", "1 h 05 min": tiempo transcurrido para los cronómetros. */
fun formatElapsed(seconds: Long): String = when {
    seconds < 60 -> "$seconds s"
    seconds < 3_600 -> "${seconds / 60} min"
    else -> "${seconds / 3_600} h %02d min".format(seconds % 3_600 / 60)
}

/** Duración de los tiempos de atención (E5 §5): "2 min 05 s", o "—" si el hito no ocurrió. */
fun formatDuration(seconds: Long?): String = when {
    seconds == null -> "—"
    seconds < 60 -> "$seconds s"
    seconds < 3_600 -> "${seconds / 60} min %02d s".format(seconds % 60)
    else -> "${seconds / 3_600} h %02d min".format(seconds % 3_600 / 60)
}

private val TIME = DateTimeFormatter.ofPattern("HH:mm:ss")
private val DATE_TIME = DateTimeFormatter.ofPattern("dd/MM HH:mm")

/** Hora local del teléfono de una marca del servidor (solo para mostrarla). */
fun formatTime(timestamp: String, zone: ZoneId = ZoneId.systemDefault()): String =
    runCatching { TIME.format(Instant.parse(timestamp).atZone(zone)) }.getOrDefault(timestamp)

fun formatDateTime(timestamp: String, zone: ZoneId = ZoneId.systemDefault()): String =
    runCatching { DATE_TIME.format(Instant.parse(timestamp).atZone(zone)) }.getOrDefault(timestamp)
