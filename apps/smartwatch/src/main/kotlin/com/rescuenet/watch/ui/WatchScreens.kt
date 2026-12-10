package com.rescuenet.watch.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.foundation.lazy.ScalingLazyListScope
import androidx.wear.compose.material3.Button
import androidx.wear.compose.material3.CircularProgressIndicator
import androidx.wear.compose.material3.FilledTonalButton
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.SwitchButton
import androidx.wear.compose.material3.Text
import com.rescuenet.core.model.Availability

/** Texto aprobado del aviso de simulación, el mismo del teléfono (RF-70). */
const val SIMULATION_NOTICE = "SIMULACIÓN ACADÉMICA: no contacta servicios de emergencia reales"

/** Lista vertical que se adapta a la pantalla redonda. */
@Composable
private fun WatchColumn(content: ScalingLazyListScope.() -> Unit) {
    ScalingLazyColumn(
        modifier = Modifier.fillMaxSize(),
        // Empieza arriba: por omisión el primer elemento queda en el centro de la
        // pantalla redonda y los botones fuera de la vista (hallazgo de H5.5).
        autoCentering = null,
        contentPadding = PaddingValues(start = 12.dp, top = 36.dp, end = 12.dp, bottom = 48.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        content = content,
    )
}

@Composable
private fun Centered(text: String, modifier: Modifier = Modifier) {
    Text(text, modifier = modifier.fillMaxWidth(), textAlign = TextAlign.Center)
}

@Composable
fun NoticeScreen(onContinue: () -> Unit) {
    WatchColumn {
        item { Centered("RescueNet", Modifier, ) }
        item { Centered(SIMULATION_NOTICE) }
        item { Button(onClick = onContinue) { Text("Entendido") } }
    }
}

@Composable
fun PermissionsScreen(missing: List<String>, onRequest: () -> Unit, onOpenSettings: () -> Unit) {
    WatchColumn {
        item { Centered("Permisos") }
        item {
            Centered(
                "El reloj necesita ubicación, notificaciones y acceso a la red local para recibir misiones.",
            )
        }
        if (missing.isNotEmpty()) item { Centered("Faltan: ${missing.size}") }
        item { Button(onClick = onRequest) { Text("Conceder") } }
        item { FilledTonalButton(onClick = onOpenSettings) { Text("Ajustes") } }
    }
}

@Composable
fun StartingScreen() {
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
}

@Composable
fun PairingScreen(viewModel: PairingViewModel, notice: String?) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    WatchColumn {
        notice?.let { item { Centered(it) } }
        item { Centered("Código de vinculación") }
        item {
            val code = state.code
            Text(
                text = code?.chunked(3)?.joinToString(" ") ?: "- - -",
                fontSize = 30.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.padding(vertical = 4.dp),
            )
        }
        item { Centered(state.message) }
    }
}

@Composable
fun HomeScreen(viewModel: HomeViewModel, callSign: String, onUnpair: () -> Unit) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    WatchColumn {
        item { Text(callSign, fontSize = 22.sp, fontWeight = FontWeight.Bold) }
        liveLabel(state.live)?.let { label -> item { Text(label, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant) } }
        item {
            val brigadist = state.brigadist
            Centered(
                when {
                    brigadist == null -> if (state.busy) "Cargando…" else "Sin datos"
                    else -> availabilityLabel(brigadist.availability)
                },
            )
        }
        val brigadist = state.brigadist
        if (brigadist != null) {
            item {
                SwitchButton(
                    checked = state.onDuty,
                    onCheckedChange = { viewModel.setOnDuty(it) },
                    enabled = !state.busy && brigadist.availability != Availability.ON_MISSION,
                    label = { Text("En servicio") },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
        state.error?.let { error ->
            item { Text(error, color = MaterialTheme.colorScheme.error, textAlign = TextAlign.Center) }
            item { FilledTonalButton(onClick = viewModel::refresh) { Text("Reintentar") } }
        }
        item { FilledTonalButton(onClick = onUnpair) { Text("Desvincular") } }
        item { Centered(SIMULATION_NOTICE) }
    }
}

/** Indicador de conexión en vivo; nada si el servicio no está en marcha. */
fun liveLabel(status: LiveStatus): String? = when (status) {
    LiveStatus.OFF -> null
    LiveStatus.CONNECTING -> "Conectando…"
    LiveStatus.LIVE -> "En vivo"
    LiveStatus.OFFLINE -> "Sin conexión"
}

fun availabilityLabel(availability: Availability): String = when (availability) {
    Availability.AVAILABLE -> "Disponible"
    Availability.ON_MISSION -> "En misión"
    Availability.OFF_DUTY -> "Fuera de servicio"
}
