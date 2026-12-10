package com.rescuenet.watch.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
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
import androidx.wear.compose.material3.Text
import com.rescuenet.core.model.RejectionReason
import com.rescuenet.core.model.RtMissionEndReason
import com.rescuenet.core.model.SupportStatus
import com.rescuenet.core.model.SupportType
import com.rescuenet.core.model.WatchMission
import com.rescuenet.watch.duty.DutyService

/** Pantallas de misión (H5.5): una por [MissionPanel], pensadas para leerse de un vistazo. */
@Composable
fun MissionScreen(viewModel: MissionViewModel) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val labels = state.labels
    // Una lista nueva por tipo de panel: cada pantalla empieza arriba, sin heredar el
    // desplazamiento de la anterior (hallazgo de H5.5: el título de los motivos quedaba oculto).
    key(state.panel::class) {
    ScalingLazyColumn(
        modifier = Modifier.fillMaxSize(),
        // Empieza arriba: por omisión el primer elemento queda en el centro de la
        // pantalla redonda y los botones fuera de la vista (hallazgo de H5.5).
        autoCentering = null,
        contentPadding = PaddingValues(start = 12.dp, top = 36.dp, end = 12.dp, bottom = 48.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        when (val panel = state.panel) {
            MissionPanel.None -> Unit
            is MissionPanel.Incoming -> {
                item { Title("MISIÓN NUEVA") }
                missionHeader(panel.mission, labels)
                item { Button(onClick = viewModel::accept, enabled = !state.busy, modifier = Modifier.fillMaxWidth()) { Text("Aceptar") } }
                item { FilledTonalButton(onClick = viewModel::startReject, enabled = !state.busy, modifier = Modifier.fillMaxWidth()) { Text("Rechazar") } }
                missionDetails(panel.mission)
            }
            is MissionPanel.ChoosingReason -> {
                item { Title("Motivo del rechazo") }
                item { Centered(panel.mission.folio) }
                RejectionReason.entries.forEach { reason ->
                    item {
                        FilledTonalButton(onClick = { viewModel.reject(reason) }, enabled = !state.busy, modifier = Modifier.fillMaxWidth()) {
                            Text(labels.reason(reason))
                        }
                    }
                }
                item { Button(onClick = viewModel::cancelReject, enabled = !state.busy) { Text("Volver") } }
            }
            is MissionPanel.InProgress -> {
                item { Title(DutyService.stageLabel(panel.mission.stage)) }
                missionHeader(panel.mission, labels)
                panel.next?.let { next ->
                    item { Button(onClick = viewModel::requestNext, enabled = !state.busy, modifier = Modifier.fillMaxWidth()) { Text(next.button) } }
                }
                supportSection(panel.mission, labels, state, viewModel)
                missionDetails(panel.mission)
            }
            is MissionPanel.ChoosingSupport -> {
                item { Title("Tipo de apoyo") }
                item { Centered(panel.mission.folio) }
                SupportType.entries.forEach { type ->
                    item {
                        FilledTonalButton(onClick = { viewModel.requestSupport(type) }, enabled = !state.busy, modifier = Modifier.fillMaxWidth()) {
                            Text(labels.support(type))
                        }
                    }
                }
                item { Button(onClick = viewModel::cancelSupport, enabled = !state.busy) { Text("Volver") } }
            }
            is MissionPanel.Confirming -> {
                item { Title(panel.mission.folio) }
                item { Centered(panel.next.question) }
                item { Button(onClick = viewModel::confirmNext, enabled = !state.busy, modifier = Modifier.fillMaxWidth()) { Text("Sí: ${panel.next.button}") } }
                item { FilledTonalButton(onClick = viewModel::cancelNext, enabled = !state.busy, modifier = Modifier.fillMaxWidth()) { Text("No") } }
            }
            is MissionPanel.AwaitingClose -> {
                item { Title("Controlado") }
                missionHeader(panel.mission, labels)
                item { Centered("Esperando el cierre de la coordinación.") }
                supportSection(panel.mission, labels, state, viewModel)
                missionDetails(panel.mission)
            }
            is MissionPanel.Ended -> {
                val (title, detail) = when (panel.ended.reason) {
                    RtMissionEndReason.CLOSED -> "Misión cerrada" to "Vuelves a estar disponible."
                    RtMissionEndReason.CANCELLED -> "Misión cancelada" to "La coordinación canceló el incidente."
                    RtMissionEndReason.REJECTED -> "Misión rechazada" to "La coordinación la reasignará."
                }
                item { Title(title) }
                item { Centered(panel.ended.folio) }
                item { Centered(detail) }
                item { Button(onClick = viewModel::dismiss) { Text("Entendido") } }
            }
        }
        if (state.busy) item { CircularProgressIndicator() }
        state.error?.let { error -> item { Text(error, color = MaterialTheme.colorScheme.error, textAlign = TextAlign.Center) } }
        item { Text(SIMULATION_NOTICE, fontSize = 11.sp, textAlign = TextAlign.Center, color = MaterialTheme.colorScheme.onSurfaceVariant) }
    }
    }
}

/**
 * Lo que se lee de un vistazo, antes de los botones: folio, prioridad (con su color
 * del catálogo) y tipo. En la pantalla redonda la acción tiene que verse sin desplazar.
 */
private fun ScalingLazyListScope.missionHeader(mission: WatchMission, labels: WatchLabels) {
    item { Text(mission.folio, fontSize = 20.sp, fontWeight = FontWeight.Bold) }
    item {
        val color = labels.priorityColor(mission.priorityCode)?.let(::parseColor) ?: MaterialTheme.colorScheme.onSurface
        Text("Prioridad ${labels.priority(mission.priorityCode).lowercase()}", color = color, fontWeight = FontWeight.Bold)
    }
    item { Centered(labels.type(mission.typeCode)) }
}

/**
 * "Pedir apoyo" (CU-15) y el estado de cada solicitud de la misión: pendiente hasta que
 * la coordinación la atiende (CU-09). Simulación: no se contacta a nadie.
 */
private fun ScalingLazyListScope.supportSection(mission: WatchMission, labels: WatchLabels, state: MissionUiState, viewModel: MissionViewModel) {
    item {
        FilledTonalButton(onClick = viewModel::startSupport, enabled = !state.busy, modifier = Modifier.fillMaxWidth()) { Text("Pedir apoyo") }
    }
    state.notice?.let { notice -> item { Centered(notice) } }
    mission.supportRequests.orEmpty().forEach { request ->
        item {
            val status = if (request.status == SupportStatus.PENDING) "pendiente" else "atendido"
            Text(
                "Apoyo ${labels.support(request.supportType).lowercase()}: $status",
                textAlign = TextAlign.Center,
                fontWeight = if (request.status == SupportStatus.PENDING) FontWeight.Bold else FontWeight.Normal,
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }
}

/** Descripción y referencia, debajo de los botones. */
private fun ScalingLazyListScope.missionDetails(mission: WatchMission) {
    item { Centered(mission.description) }
    mission.location.reference?.let { reference -> item { Centered("Referencia: $reference") } }
}

@Composable
private fun Title(text: String) {
    Text(text, fontSize = 16.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
}

@Composable
private fun Centered(text: String) {
    Text(text, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
}

private fun parseColor(hex: String): Color? = runCatching { Color(android.graphics.Color.parseColor(hex)) }.getOrNull()
