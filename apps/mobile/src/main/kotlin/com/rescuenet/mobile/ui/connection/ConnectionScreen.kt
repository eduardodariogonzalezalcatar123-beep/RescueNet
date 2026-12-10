package com.rescuenet.mobile.ui.connection

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.rescuenet.mobile.data.SavedServer
import com.rescuenet.mobile.ui.common.LOCAL_NETWORK_PERMISSION
import com.rescuenet.mobile.ui.common.ScreenFrame
import com.rescuenet.mobile.ui.common.hasLocalNetworkPermission
import com.rescuenet.mobile.ui.common.localNetworkPermissionApplies

/** Pantalla de conexión (H4-A). [onContinue] recibe el servidor ya comprobado. */
@Composable
fun ConnectionScreen(viewModel: ConnectionViewModel, notice: String?, onContinue: (SavedServer) -> Unit) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val focus = LocalFocusManager.current
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        viewModel.test(localNetworkAllowed = granted)
    }
    val testConnection = {
        focus.clearFocus() // cierra el teclado para que se vea el resultado
        if (localNetworkPermissionApplies && !context.hasLocalNetworkPermission()) {
            permission.launch(LOCAL_NETWORK_PERMISSION)
        } else {
            viewModel.test(localNetworkAllowed = true)
        }
    }

    ScreenFrame(title = "Conexión con el servidor") {
        Text(
            "Escribe la IP de la máquina donde corre el servidor de RescueNet (la de la red local de la demo).",
            style = MaterialTheme.typography.bodyMedium,
        )
        if (notice != null) {
            Spacer(Modifier.height(12.dp))
            Text(notice, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium)
        }
        Spacer(Modifier.height(16.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            OutlinedTextField(
                value = state.host,
                onValueChange = viewModel::onHostChange,
                label = { Text("IP o nombre del servidor") },
                placeholder = { Text("192.168.1.83") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Next),
                modifier = Modifier.weight(2f),
            )
            OutlinedTextField(
                value = state.port,
                onValueChange = viewModel::onPortChange,
                label = { Text("Puerto") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
                modifier = Modifier.weight(1f),
            )
        }
        state.inputError?.let {
            Spacer(Modifier.height(8.dp))
            Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
        }
        Spacer(Modifier.height(16.dp))
        OutlinedButton(
            onClick = testConnection,
            enabled = state.check != ConnectionCheck.Running,
            modifier = Modifier.fillMaxWidth(),
        ) { Text("Probar conexión") }

        Spacer(Modifier.height(16.dp))
        CheckResult(state.check)

        Spacer(Modifier.height(24.dp))
        Button(
            onClick = { state.readyServer?.let(onContinue) },
            enabled = state.readyServer != null,
            modifier = Modifier.fillMaxWidth(),
        ) { Text("Continuar") }
    }

    state.pendingConfirmation?.let { address ->
        AlertDialog(
            onDismissRequest = viewModel::cancelConfirmation,
            title = { Text("Dirección fuera de la red local") },
            text = {
                Text(
                    "${address.host} no es una dirección privada de red local. La conexión no está cifrada: " +
                        "los datos y la contraseña viajarían sin protección fuera de la red local. " +
                        "¿Conectar de todos modos?",
                )
            },
            confirmButton = { TextButton(onClick = viewModel::confirmNonLocal) { Text("Conectar sin cifrar") } },
            dismissButton = { TextButton(onClick = viewModel::cancelConfirmation) { Text("Cancelar") } },
        )
    }
}

@Composable
private fun CheckResult(check: ConnectionCheck?) {
    when (check) {
        null -> Unit
        ConnectionCheck.Running -> Row(verticalAlignment = Alignment.CenterVertically) {
            CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
            Spacer(Modifier.width(12.dp))
            Text("Probando…")
        }
        is ConnectionCheck.Reachable -> ResultCard(
            title = "Conectado",
            body = "${check.server.address.url} respondió en ${check.latencyMs} ms.",
            ok = true,
        )
        is ConnectionCheck.Failed -> ResultCard(title = "Sin conexión", body = check.message, ok = false)
    }
}

@Composable
private fun ResultCard(title: String, body: String, ok: Boolean) {
    val colors = if (ok) {
        CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.secondaryContainer)
    } else {
        CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer)
    }
    Card(colors = colors, modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium)
            Spacer(Modifier.height(4.dp))
            Text(body, style = MaterialTheme.typography.bodyMedium)
        }
    }
}
