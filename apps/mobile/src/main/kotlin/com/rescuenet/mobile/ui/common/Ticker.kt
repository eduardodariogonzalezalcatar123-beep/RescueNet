package com.rescuenet.mobile.ui.common

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import com.rescuenet.core.sync.ServerClock
import kotlinx.coroutines.delay
import java.time.Instant

/**
 * La hora del servidor (corregida con el desfase, ADR-011), actualizada cada
 * segundo: los cronómetros que la leen se recalculan solos.
 */
@Composable
fun rememberServerNow(clock: ServerClock, periodMillis: Long = 1_000): State<Instant> {
    val now = remember(clock) { mutableStateOf(clock.now()) }
    LaunchedEffect(clock, periodMillis) {
        while (true) {
            now.value = clock.now()
            delay(periodMillis)
        }
    }
    return now
}

/** Segundos desde una marca del servidor hasta [now], nunca negativos. */
fun secondsSince(timestamp: String, now: Instant): Long =
    runCatching { maxOf(0, (now.toEpochMilli() - Instant.parse(timestamp).toEpochMilli()) / 1_000) }.getOrDefault(0)
