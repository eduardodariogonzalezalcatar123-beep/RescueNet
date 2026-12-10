package com.rescuenet.mobile.ui.create

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.rescuenet.core.map.MapMarker
import com.rescuenet.core.map.MapPoint
import com.rescuenet.core.map.RescueNetMap
import com.rescuenet.core.model.GeoPoint
import com.rescuenet.core.model.PriorityCode
import com.rescuenet.mobile.ui.common.CatalogLabels
import com.rescuenet.mobile.ui.common.SimulationBanner

/** Nuevo incidente (CU-02): mapa arriba (fijo) y formulario debajo (se desplaza). */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun CreateIncidentScreen(viewModel: CreateIncidentViewModel, labels: CatalogLabels, onCreated: (String) -> Unit, onBack: () -> Unit) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val focus = LocalFocusManager.current
    LaunchedEffect(state.createdId) { state.createdId?.let(onCreated) }

    Surface(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing).imePadding()) {
            SimulationBanner()
            Row(Modifier.padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                TextButton(onClick = onBack, enabled = !state.busy) { Text("Cancelar") }
                Text("Nuevo incidente", style = MaterialTheme.typography.titleLarge)
            }
            // El mapa queda fuera de la zona que se desplaza: así sus gestos no chocan con el desplazamiento.
            val location = state.location
            // Sin punto elegido, la zona de la demo que fija el servidor (H7-A).
            val area = labels.mapDefaults
            RescueNetMap(
                center = location?.let { MapPoint(it.latitude, it.longitude) } ?: MapPoint(area.center.latitude, area.center.longitude),
                zoom = if (location != null) 15.0 else area.zoom,
                markers = listOfNotNull(
                    location?.let { MapMarker("nuevo", MapPoint(it.latitude, it.longitude), state.priority?.let(labels::colorHex) ?: "#1565C0") },
                ),
                // Con el teclado abierto se achica, para dejar sitio al formulario.
                modifier = Modifier.fillMaxWidth().height(if (WindowInsets.isImeVisible) 110.dp else 240.dp),
                onMapClick = { point ->
                    focus.clearFocus()
                    viewModel.setLocation(GeoPoint(point.latitude, point.longitude))
                },
            )
            Text(
                state.fieldErrors[CreateField.LOCATION]
                    ?: location?.let { "Ubicación: %.5f, %.5f (toca otro punto para moverla)".format(it.latitude, it.longitude) }
                    ?: "Toca el mapa donde ocurre el incidente.",
                style = MaterialTheme.typography.bodySmall,
                color = if (state.fieldErrors.containsKey(CreateField.LOCATION)) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp),
            )
            Column(
                Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Label("Tipo", state.fieldErrors[CreateField.TYPE])
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for ((code, label) in labels.incidentTypes()) {
                        FilterChip(state.typeCode == code, { viewModel.setType(code) }, { Text(label) }, enabled = !state.busy)
                    }
                }
                Label("Prioridad", state.fieldErrors[CreateField.PRIORITY])
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (priority in PriorityCode.entries) {
                        FilterChip(state.priority == priority, { viewModel.setPriority(priority) }, { Text(labels.priority(priority)) }, enabled = !state.busy)
                    }
                }
                OutlinedTextField(
                    value = state.description,
                    onValueChange = viewModel::setDescription,
                    label = { Text("Descripción") },
                    supportingText = {
                        Text(state.fieldErrors[CreateField.DESCRIPTION] ?: "${state.description.trim().length} de ${CreateIncidentViewModel.DESCRIPTION_MAX}")
                    },
                    isError = state.fieldErrors.containsKey(CreateField.DESCRIPTION),
                    enabled = !state.busy,
                    minLines = 2,
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = state.reference,
                    onValueChange = viewModel::setReference,
                    label = { Text("Referencia (opcional)") },
                    placeholder = { Text("Ej.: frente a la entrada principal") },
                    supportingText = state.fieldErrors[CreateField.REFERENCE]?.let { { Text(it) } },
                    isError = state.fieldErrors.containsKey(CreateField.REFERENCE),
                    enabled = !state.busy,
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                state.error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                Button(
                    onClick = {
                        focus.clearFocus()
                        viewModel.submit()
                    },
                    enabled = !state.busy,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    if (state.busy) CircularProgressIndicator(Modifier.height(20.dp)) else Text("Registrar incidente")
                }
                Spacer(Modifier.height(16.dp))
            }
        }
    }
}

@Composable
private fun Label(text: String, error: String?) {
    Text(text, style = MaterialTheme.typography.titleSmall)
    error?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error) }
}
