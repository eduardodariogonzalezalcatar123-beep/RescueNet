package com.rescuenet.mobile.ui.pairing

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.rescuenet.core.model.Availability
import com.rescuenet.core.model.PairingDeviceType
import com.rescuenet.mobile.ui.common.ScreenFrame

/** Vincular un reloj o una TV con el código que muestran en pantalla (H4-E). */
@Composable
fun PairingScreen(viewModel: PairingViewModel, onBack: () -> Unit) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val focus = LocalFocusManager.current

    ScreenFrame(title = "Vincular dispositivo") {
        TextButton(onClick = onBack) { Text("Volver a la lista") }
        Text(
            "Escribe el código de seis dígitos que muestra el reloj o la TV. El código vence a los pocos minutos.",
            style = MaterialTheme.typography.bodyMedium,
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(vertical = 8.dp)) {
            FilterChip(state.deviceType == PairingDeviceType.WATCH, { viewModel.setDeviceType(PairingDeviceType.WATCH) }, { Text("Reloj de brigadista") })
            FilterChip(state.deviceType == PairingDeviceType.TV, { viewModel.setDeviceType(PairingDeviceType.TV) }, { Text("TV del centro de operaciones") })
        }
        OutlinedTextField(
            value = state.code,
            onValueChange = viewModel::setCode,
            label = { Text("Código") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
            enabled = !state.busy,
            modifier = Modifier.fillMaxWidth(),
        )
        if (state.deviceType == PairingDeviceType.WATCH) {
            Text("¿Quién usará el reloj?", style = MaterialTheme.typography.titleSmall, modifier = Modifier.padding(top = 12.dp))
            state.brigadistsError?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            for (brigadist in state.brigadists) {
                Row(
                    Modifier.fillMaxWidth().selectable(selected = state.brigadistId == brigadist.id, enabled = !state.busy) {
                        viewModel.setBrigadist(brigadist.id)
                    },
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    RadioButton(selected = state.brigadistId == brigadist.id, onClick = null)
                    Column(Modifier.padding(start = 8.dp, top = 6.dp, bottom = 6.dp)) {
                        Text(brigadist.callSign + (brigadist.displayName?.let { " · $it" } ?: ""))
                        Text(availabilityText(brigadist.availability), style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
        }
        state.error?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(top = 8.dp)) }
        Button(
            onClick = {
                focus.clearFocus()
                viewModel.approve()
            },
            enabled = state.canSubmit,
            modifier = Modifier.fillMaxWidth().padding(top = 12.dp),
        ) { Text(if (state.busy) "Aprobando…" else "Aprobar código") }
        state.approved?.let { approved ->
            Card(Modifier.fillMaxWidth().padding(top = 12.dp)) {
                Column(Modifier.padding(16.dp)) {
                    Text("Dispositivo vinculado", style = MaterialTheme.typography.titleMedium)
                    Text(
                        when (approved.deviceType) {
                            PairingDeviceType.WATCH -> "El reloj de ${approved.brigadist?.callSign ?: "el brigadista"} ya puede iniciar su sesión."
                            PairingDeviceType.TV -> "La TV ya puede mostrar el centro de operaciones."
                        },
                    )
                }
            }
        }
    }
}

private fun availabilityText(availability: Availability) = when (availability) {
    Availability.AVAILABLE -> "Disponible"
    Availability.ON_MISSION -> "En misión"
    Availability.OFF_DUTY -> "Fuera de servicio"
}
