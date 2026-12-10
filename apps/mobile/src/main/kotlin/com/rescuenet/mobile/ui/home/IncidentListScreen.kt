package com.rescuenet.mobile.ui.home

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.rescuenet.core.model.IncidentSummary
import com.rescuenet.core.model.PriorityCode
import com.rescuenet.core.model.Stage
import com.rescuenet.core.session.StoredSession
import com.rescuenet.mobile.ui.common.CatalogLabels
import com.rescuenet.mobile.ui.common.ConnectionIndicator
import com.rescuenet.mobile.ui.common.SimulationBanner
import com.rescuenet.mobile.ui.common.formatDateTime
import com.rescuenet.mobile.ui.common.formatElapsed
import com.rescuenet.mobile.ui.common.rememberServerNow
import com.rescuenet.mobile.ui.common.secondsSince
import java.time.Instant

/** Etapas que puede tener un incidente activo, en el orden del ciclo. */
private val ACTIVE_STAGES = Stage.entries.filter { it.isActive }

/** Lista de incidentes (CU-03): activos en vivo, o historial de cerrados y cancelados. */
@Composable
fun IncidentListScreen(
    viewModel: OperationsViewModel,
    session: StoredSession,
    onOpen: (String) -> Unit,
    onCreate: () -> Unit,
    onPairing: () -> Unit,
    onDirectory: () -> Unit,
    onLogout: () -> Unit,
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val now by rememberServerNow(viewModel.clock)
    var confirmLogout by rememberSaveable { mutableStateOf(false) }

    Surface(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing)) {
            SimulationBanner()
            Column(Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("Incidentes", style = MaterialTheme.typography.headlineSmall)
                        Text(session.displayName, style = MaterialTheme.typography.bodySmall)
                    }
                    TextButton(onClick = onPairing) { Text("Vincular") }
                    TextButton(onClick = onDirectory) { Text("Directorio") }
                    TextButton(onClick = { confirmLogout = true }) { Text("Salir") }
                }
                ConnectionIndicator(state.status)
                Button(onClick = onCreate, modifier = Modifier.fillMaxWidth()) { Text("Nuevo incidente") }
                Filters(state, viewModel)
            }
            when {
                !state.loaded && state.filters.scope == ListScope.ACTIVE -> Centered { CircularProgressIndicator() }
                state.incidents.isEmpty() && !state.history.loading -> Centered {
                    Text(
                        state.history.error ?: if (state.filters.scope == ListScope.ACTIVE) "Sin incidentes activos con estos filtros." else "Sin incidentes.",
                        style = MaterialTheme.typography.bodyMedium,
                    )
                }
                else -> LazyColumn(
                    Modifier.fillMaxSize(),
                    contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    items(state.incidents, key = { it.id }) { incident ->
                        IncidentRow(incident, state.labels, now, onClick = { onOpen(incident.id) })
                    }
                    if (state.filters.scope != ListScope.ACTIVE) {
                        item {
                            when {
                                state.history.loading -> CircularProgressIndicator()
                                state.history.error != null -> Text(state.history.error!!, color = MaterialTheme.colorScheme.error)
                                state.history.nextCursor != null ->
                                    OutlinedButton(onClick = { viewModel.loadHistory() }, modifier = Modifier.fillMaxWidth()) { Text("Cargar más") }
                            }
                        }
                    }
                }
            }
        }
    }

    if (confirmLogout) {
        AlertDialog(
            onDismissRequest = { confirmLogout = false },
            title = { Text("¿Cerrar sesión?") },
            text = { Text("Tendrás que escribir de nuevo el usuario y la contraseña.") },
            confirmButton = {
                TextButton(onClick = {
                    confirmLogout = false
                    onLogout()
                }) { Text("Cerrar sesión") }
            },
            dismissButton = { TextButton(onClick = { confirmLogout = false }) { Text("Cancelar") } },
        )
    }
}

@Composable
private fun Filters(state: OperationsUiState, viewModel: OperationsViewModel) {
    val labels = state.labels
    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        FilterChip(state.filters.scope == ListScope.ACTIVE, { viewModel.setScope(ListScope.ACTIVE) }, { Text("Activos (${state.activeCount})") })
        FilterChip(state.filters.scope == ListScope.CLOSED, { viewModel.setScope(ListScope.CLOSED) }, { Text("Cerrados") })
        FilterChip(state.filters.scope == ListScope.CANCELLED, { viewModel.setScope(ListScope.CANCELLED) }, { Text("Cancelados") })
    }
    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        FilterChip(state.filters.priority == null, { viewModel.setPriority(null) }, { Text("Toda prioridad") })
        for (priority in PriorityCode.entries.reversed()) {
            FilterChip(state.filters.priority == priority, { viewModel.setPriority(priority) }, { Text(labels.priority(priority)) })
        }
    }
    if (state.filters.scope == ListScope.ACTIVE) {
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(state.filters.stage == null, { viewModel.setStage(null) }, { Text("Toda etapa") })
            for (stage in ACTIVE_STAGES) {
                FilterChip(state.filters.stage == stage, { viewModel.setStage(stage) }, { Text(labels.stage(stage)) })
            }
        }
    }
}

@Composable
private fun IncidentRow(incident: IncidentSummary, labels: CatalogLabels, now: Instant, onClick: () -> Unit) {
    val inStage = if (incident.stage.isActive) secondsSince(incident.stageChangedAt, now) else null
    Card(Modifier.fillMaxWidth().clickable(onClick = onClick)) {
        Row(Modifier.height(IntrinsicSize.Min)) {
            Box(Modifier.width(8.dp).fillMaxHeight().background(labels.priorityColor(incident.priorityCode)))
            Column(Modifier.padding(12.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(incident.folio, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    Spacer(Modifier.width(8.dp))
                    Text(labels.type(incident.typeCode), style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                    Text(labels.priority(incident.priorityCode), style = MaterialTheme.typography.labelLarge)
                }
                Spacer(Modifier.height(4.dp))
                val stageText = labels.stage(incident.stage) + (inStage?.let { " · ${formatElapsed(it)}" } ?: " · ${formatDateTime(incident.stageChangedAt)}")
                Text(stageText, style = MaterialTheme.typography.bodyMedium)
                val brigadist = incident.assignedBrigadist
                Text(
                    when {
                        incident.stage == Stage.REJECTED -> "Rechazado: necesita reasignación"
                        brigadist != null -> "Brigadista: ${brigadist.callSign}" + (brigadist.displayName?.let { " ($it)" } ?: "")
                        incident.stage.isActive -> "Sin asignar"
                        else -> ""
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = if (incident.stage == Stage.REJECTED) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
                )
                if (incident.pendingSupportCount > 0) {
                    Text(
                        if (incident.pendingSupportCount == 1) "Apoyo pendiente" else "${incident.pendingSupportCount} apoyos pendientes",
                        style = MaterialTheme.typography.bodySmall,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.error,
                    )
                }
                incident.location.reference?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
            }
        }
    }
}

@Composable
private fun Centered(content: @Composable () -> Unit) {
    Box(Modifier.fillMaxSize().padding(24.dp), contentAlignment = Alignment.Center) { content() }
}
