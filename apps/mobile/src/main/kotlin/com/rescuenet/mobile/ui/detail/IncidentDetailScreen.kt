package com.rescuenet.mobile.ui.detail

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import com.rescuenet.core.map.MapMarker
import com.rescuenet.core.map.MapPoint
import com.rescuenet.core.map.RescueNetMap
import com.rescuenet.core.model.AssignmentStatus
import com.rescuenet.core.model.Brigadist
import com.rescuenet.core.model.PriorityCode
import com.rescuenet.core.model.Stage
import com.rescuenet.core.model.SupportStatus
import androidx.compose.foundation.layout.Arrangement
import com.rescuenet.mobile.ui.common.AdminActions
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.rescuenet.core.model.IncidentDetail
import com.rescuenet.core.sync.ServerClock
import com.rescuenet.mobile.ui.common.CatalogLabels
import com.rescuenet.mobile.ui.common.ScreenFrame
import com.rescuenet.mobile.ui.common.formatDateTime
import com.rescuenet.mobile.ui.common.formatDuration
import com.rescuenet.mobile.ui.common.formatElapsed
import com.rescuenet.mobile.ui.common.formatTime
import com.rescuenet.mobile.ui.common.rememberServerNow
import com.rescuenet.mobile.ui.common.secondsSince
import java.time.Instant

/** Detalle, tiempos y bitácora de un incidente (CU-04). */
@Composable
fun IncidentDetailScreen(
    viewModel: IncidentDetailViewModel,
    labels: CatalogLabels,
    clock: ServerClock,
    /** Brigadistas de la operación en vivo: su última ubicación se actualiza sola. */
    brigadists: Map<String, Brigadist>,
    onBack: () -> Unit,
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val now by rememberServerNow(clock)
    val detail = state.detail
    // Texto para sobrevivir a la rotación: "close", "cancel", "edit", "note" o "resolve:<id>".
    var dialog by rememberSaveable { mutableStateOf<String?>(null) }

    ScreenFrame(title = detail?.let { "${it.folio} · ${labels.type(it.typeCode)}" } ?: "Incidente") {
        Row {
            TextButton(onClick = onBack) { Text("Volver a la lista") }
            Spacer(Modifier.weight(1f))
            if (state.loading) CircularProgressIndicator(Modifier.padding(8.dp))
        }
        state.error?.let {
            Text(it, color = MaterialTheme.colorScheme.error)
            OutlinedButton(onClick = viewModel::refresh) { Text("Reintentar") }
        }
        if (detail != null) {
            Summary(detail, labels, now)
            Spacer(Modifier.height(12.dp))
            val brigadist = detail.assignment?.takeIf { it.status == AssignmentStatus.ACTIVE }?.brigadist
                ?.let { brigadists[it.id] ?: it }
            IncidentMap(detail, brigadist, labels, now)
            Spacer(Modifier.height(12.dp))
            val openDialog: (String) -> Unit = {
                viewModel.dismissActionError()
                dialog = it
            }
            Actions(detail, state, onAssign = viewModel::openAssignment, onDialog = openDialog)
            SupportRequests(detail, labels, state.busy, onResolve = { openDialog(RESOLVE + it) })
            Spacer(Modifier.height(16.dp))
            Timings(detail)
            Spacer(Modifier.height(16.dp))
            Section("Bitácora (${state.events.size})")
            for (event in state.events) {
                Column(Modifier.padding(vertical = 6.dp)) {
                    Text(describeEvent(event, labels), style = MaterialTheme.typography.bodyMedium)
                    Text(
                        "${formatTime(event.occurredAt)} · ${describeActor(event)} · v${event.incidentVersion}",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                HorizontalDivider()
            }
        }
    }

    state.candidates?.let { candidates ->
        AssignDialog(candidates, state.busy, state.actionError, onAssign = viewModel::assign, onDismiss = viewModel::closeAssignment)
    }
    val current = dialog
    when {
        current == CLOSE -> TextDialog(
            title = "Cerrar incidente",
            text = "Termina la misión y libera al brigadista. Puedes dejar una nota de cierre.",
            fieldLabel = "Nota de cierre (opcional)",
            confirm = "Cerrar incidente",
            busy = state.busy,
            error = state.actionError,
            onConfirm = { viewModel.close(it) },
            onDismiss = { dialog = null },
        )
        current == CANCEL -> TextDialog(
            title = "Cancelar incidente",
            text = "Se cancela la atención y, si hay brigadista asignado, queda libre. Escribe el motivo.",
            fieldLabel = "Motivo",
            confirm = "Cancelar incidente",
            busy = state.busy,
            error = state.actionError,
            onConfirm = { viewModel.cancel(it) },
            onDismiss = { dialog = null },
        )
        current == NOTE -> TextDialog(
            title = "Añadir nota",
            text = "La nota queda en la bitácora con tu nombre y la hora.",
            fieldLabel = "Nota",
            confirm = "Guardar nota",
            busy = state.busy,
            error = state.actionError,
            onConfirm = { viewModel.addNote(it) },
            onDismiss = { dialog = null },
        )
        current == EDIT && detail != null -> EditDialog(
            detail = detail,
            labels = labels,
            busy = state.busy,
            error = state.actionError,
            onSave = viewModel::edit,
            onDismiss = { dialog = null },
        )
        current != null && current.startsWith(RESOLVE) -> TextDialog(
            title = "Atender apoyo",
            text = "Marca la solicitud como atendida. Simulación: no se contacta a ningún servicio real.",
            fieldLabel = "Nota (opcional)",
            confirm = "Marcar atendida",
            busy = state.busy,
            error = state.actionError,
            onConfirm = { viewModel.resolveSupport(current.removePrefix(RESOLVE), it) },
            onDismiss = { dialog = null },
        )
    }
    // Al terminar con éxito un comando de diálogo (o si cambia la etapa), el diálogo se cierra solo.
    LaunchedEffect(detail?.stage, state.done) { dialog = null }
}

private const val CLOSE = "close"
private const val CANCEL = "cancel"
private const val EDIT = "edit"
private const val NOTE = "note"
private const val RESOLVE = "resolve:"

@Composable
private fun Actions(detail: IncidentDetail, state: DetailUiState, onAssign: () -> Unit, onDialog: (String) -> Unit) {
    val stage = detail.stage
    Section("Acciones")
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
        if (AdminActions.canEdit(stage)) {
            OutlinedButton(onClick = { onDialog(EDIT) }, enabled = !state.busy, modifier = Modifier.weight(1f)) { Text("Editar") }
        }
        // Las notas se pueden añadir también a un incidente cerrado o cancelado.
        OutlinedButton(onClick = { onDialog(NOTE) }, enabled = !state.busy, modifier = Modifier.weight(1f)) { Text("Añadir nota") }
    }
    if (!stage.isActive) {
        if (state.candidates == null) state.actionError?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        return
    }
    if (AdminActions.canAssign(stage)) {
        Button(onClick = onAssign, enabled = !state.busy, modifier = Modifier.fillMaxWidth()) {
            Text(if (stage == Stage.REJECTED) "Reasignar brigadista" else "Asignar brigadista")
        }
    }
    if (AdminActions.canClose(stage)) {
        Button(onClick = { onDialog(CLOSE) }, enabled = !state.busy, modifier = Modifier.fillMaxWidth()) {
            Text("Cerrar incidente")
        }
    }
    if (AdminActions.canCancel(stage)) {
        OutlinedButton(onClick = { onDialog(CANCEL) }, enabled = !state.busy, modifier = Modifier.fillMaxWidth()) {
            Text("Cancelar incidente")
        }
    }
    if (state.candidates == null) state.actionError?.let { Text(it, color = MaterialTheme.colorScheme.error) }
}

@Composable
private fun IncidentMap(detail: IncidentDetail, brigadist: Brigadist?, labels: CatalogLabels, now: Instant) {
    val incident = MapPoint(detail.location.latitude, detail.location.longitude)
    val location = brigadist?.lastLocation
    RescueNetMap(
        center = incident,
        zoom = 15.0,
        markers = listOfNotNull(
            MapMarker(detail.id, incident, labels.colorHex(detail.priorityCode)),
            location?.let { MapMarker("brigadista", MapPoint(it.latitude, it.longitude), BRIGADIST_COLOR) },
        ),
        // Fijo: está dentro de una pantalla que se desplaza.
        interactive = false,
        modifier = Modifier.fillMaxWidth().height(200.dp),
    )
    Text(
        when {
            brigadist == null -> "Punto de color: el incidente."
            location == null -> "Punto de color: el incidente. ${brigadist.callSign} sin ubicación todavía."
            else -> "Punto de color: el incidente. Punto azul: ${brigadist.callSign}, ubicación de hace " +
                formatElapsed(secondsSince(location.receivedAt, now)) + "."
        },
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
}

private const val BRIGADIST_COLOR = "#1565C0"

@Composable
private fun AssignDialog(
    candidates: CandidatesState,
    busy: Boolean,
    error: String?,
    onAssign: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    var selected by rememberSaveable { mutableStateOf<String?>(null) }
    if (candidates.items.none { it.id == selected }) selected = null
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("Asignar brigadista") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                when {
                    candidates.loading -> CircularProgressIndicator()
                    candidates.error != null -> Text(candidates.error, color = MaterialTheme.colorScheme.error)
                    candidates.items.isEmpty() -> Text("No hay brigadistas disponibles en este momento.")
                    else -> {
                        Text("Disponibles, del más cercano al más lejano:", style = MaterialTheme.typography.bodySmall)
                        for (brigadist in candidates.items) {
                            Row(
                                Modifier.fillMaxWidth().selectable(selected = selected == brigadist.id, enabled = !busy, onClick = { selected = brigadist.id }),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                RadioButton(selected = selected == brigadist.id, onClick = null)
                                Column(Modifier.padding(start = 8.dp, top = 6.dp, bottom = 6.dp)) {
                                    Text(brigadist.callSign + (brigadist.displayName?.let { " · $it" } ?: ""))
                                    Text(
                                        listOf(
                                            brigadist.distanceMeters?.let(::formatDistance) ?: "sin ubicación",
                                            if (brigadist.online) "en línea" else "sin conexión",
                                        ).joinToString(" · "),
                                        style = MaterialTheme.typography.bodySmall,
                                    )
                                }
                            }
                        }
                    }
                }
                error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
        },
        confirmButton = {
            TextButton(onClick = { selected?.let(onAssign) }, enabled = selected != null && !busy) {
                Text(if (busy) "Asignando…" else "Asignar")
            }
        },
        dismissButton = { TextButton(onClick = onDismiss, enabled = !busy) { Text("Cancelar") } },
    )
}

@Composable
private fun TextDialog(
    title: String,
    text: String,
    fieldLabel: String,
    confirm: String,
    busy: Boolean,
    error: String?,
    onConfirm: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    var value by rememberSaveable { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text(title) },
        text = {
            Column {
                Text(text)
                Spacer(Modifier.height(8.dp))
                OutlinedTextField(
                    value = value,
                    onValueChange = { if (it.length <= 500) value = it },
                    label = { Text(fieldLabel) },
                    enabled = !busy,
                    modifier = Modifier.fillMaxWidth(),
                )
                error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
        },
        confirmButton = { TextButton(onClick = { onConfirm(value) }, enabled = !busy) { Text(if (busy) "Enviando…" else confirm) } },
        dismissButton = { TextButton(onClick = onDismiss, enabled = !busy) { Text("Volver") } },
    )
}

/**
 * Solicitudes de apoyo del incidente (CU-09): las pendientes primero, con "Atender".
 * Simulación: atender solo registra que la coordinación lo gestionó.
 */
@Composable
private fun SupportRequests(detail: IncidentDetail, labels: CatalogLabels, busy: Boolean, onResolve: (String) -> Unit) {
    val requests = detail.supportRequests
    if (requests.isEmpty()) return
    Spacer(Modifier.height(16.dp))
    val pending = requests.count { it.status == SupportStatus.PENDING }
    Section("Apoyos solicitados (" + if (pending == 1) "1 pendiente)" else "$pending pendientes)")
    for (request in requests.sortedBy { it.status != SupportStatus.PENDING }) {
        Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                val pending = request.status == SupportStatus.PENDING
                Text(
                    "${labels.supportType(request.supportType.name)} · ${if (pending) "pendiente" else "atendido"}",
                    fontWeight = if (pending) FontWeight.Bold else FontWeight.Normal,
                    color = if (pending) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface,
                )
                Text(
                    listOfNotNull(
                        "Pedido por ${request.brigadist.callSign} a las ${formatTime(request.createdAt)}",
                        request.resolvedAt?.let { "atendido a las ${formatTime(it)}" },
                        request.resolutionNote,
                    ).joinToString(" · "),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if (request.status == SupportStatus.PENDING) {
                Button(onClick = { onResolve(request.id) }, enabled = !busy) { Text("Atender") }
            }
        }
    }
}

/** CU-06: descripción y prioridad. Al subir a crítica, el reloj del brigadista vibra (E7 §4). */
@Composable
private fun EditDialog(
    detail: IncidentDetail,
    labels: CatalogLabels,
    busy: Boolean,
    error: String?,
    onSave: (String, PriorityCode) -> Unit,
    onDismiss: () -> Unit,
) {
    var description by rememberSaveable { mutableStateOf(detail.description) }
    var priority by rememberSaveable { mutableStateOf(detail.priorityCode) }
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("Editar ${detail.folio}") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                OutlinedTextField(
                    value = description,
                    onValueChange = { if (it.length <= 500) description = it },
                    label = { Text("Descripción") },
                    enabled = !busy,
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(8.dp))
                Text("Prioridad", style = MaterialTheme.typography.labelLarge)
                for (code in PriorityCode.entries) {
                    Row(
                        Modifier.fillMaxWidth().selectable(selected = priority == code, enabled = !busy, onClick = { priority = code }),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        RadioButton(selected = priority == code, onClick = null)
                        Text(labels.priority(code), color = labels.priorityColor(code), modifier = Modifier.padding(start = 8.dp, top = 6.dp, bottom = 6.dp))
                    }
                }
                error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
        },
        confirmButton = { TextButton(onClick = { onSave(description, priority) }, enabled = !busy) { Text(if (busy) "Guardando…" else "Guardar") } },
        dismissButton = { TextButton(onClick = onDismiss, enabled = !busy) { Text("Volver") } },
    )
}

/** "350 m" o "2.4 km": dato informativo (RF-14). */
fun formatDistance(meters: Double): String =
    if (meters < 1_000) "${meters.toLong()} m" else "%.1f km".format(java.util.Locale.ROOT, meters / 1_000)

@Composable
private fun Summary(detail: IncidentDetail, labels: CatalogLabels, now: Instant) {
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp)) {
            Row {
                Text(labels.priority(detail.priorityCode), color = labels.priorityColor(detail.priorityCode), fontWeight = FontWeight.Bold)
                Spacer(Modifier.width(12.dp))
                Text(labels.stage(detail.stage), fontWeight = FontWeight.Bold)
                if (detail.stage.isActive) {
                    Text(" · ${formatElapsed(secondsSince(detail.stageChangedAt, now))} en esta etapa")
                }
            }
            Spacer(Modifier.height(8.dp))
            Text(detail.description, style = MaterialTheme.typography.bodyLarge)
            Spacer(Modifier.height(8.dp))
            val location = detail.location
            Text(
                listOfNotNull(location.reference, "%.5f, %.5f".format(location.latitude, location.longitude)).joinToString(" · "),
                style = MaterialTheme.typography.bodySmall,
            )
            Text("Registrado ${formatDateTime(detail.createdAt)} por ${detail.createdBy.displayName}", style = MaterialTheme.typography.bodySmall)
            val assignment = detail.assignment
            Spacer(Modifier.height(8.dp))
            Text(
                if (assignment == null) {
                    "Sin brigadista asignado"
                } else {
                    val who = assignment.brigadist.callSign + (assignment.brigadist.displayName?.let { " ($it)" } ?: "")
                    "Brigadista: $who · asignación ${assignmentStatus(assignment.status.name)}"
                },
                style = MaterialTheme.typography.bodyMedium,
            )
        }
    }
}

@Composable
private fun Timings(detail: IncidentDetail) {
    val timings = detail.timings
    Section("Tiempos de atención")
    TimingRow("Registro a asignación", timings.assignmentSeconds)
    TimingRow("Asignación a aceptación", timings.responseSeconds)
    TimingRow("Traslado (en camino a en sitio)", timings.travelSeconds)
    TimingRow("En sitio a controlado", timings.onSiteSeconds)
    TimingRow("Total (registro a cierre)", timings.totalSeconds)
}

@Composable
private fun TimingRow(label: String, seconds: Long?) {
    Row(Modifier.fillMaxWidth().padding(vertical = 2.dp)) {
        Text(label, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
        Text(formatDuration(seconds), style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Bold)
    }
}

@Composable
private fun Section(title: String) {
    Text(title, style = MaterialTheme.typography.titleMedium)
    Spacer(Modifier.height(4.dp))
}

private fun assignmentStatus(status: String) = when (status) {
    "ACTIVE" -> "activa"
    "COMPLETED" -> "completada"
    "REJECTED" -> "rechazada"
    "CANCELLED" -> "cancelada"
    else -> status
}
