package com.rescuenet.mobile.ui.login

import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.input.clearText
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedSecureTextField
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.rescuenet.core.session.StoredSession
import com.rescuenet.mobile.data.ServerAddress
import com.rescuenet.mobile.ui.common.ScreenFrame
import kotlinx.coroutines.flow.drop

@Composable
fun LoginScreen(
    viewModel: LoginViewModel,
    server: ServerAddress,
    notice: String?,
    onLoggedIn: (StoredSession) -> Unit,
    onChangeServer: () -> Unit,
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val password = rememberTextFieldState()
    val submit = { viewModel.submit(password.text.toString()) }
    LaunchedEffect(password) { snapshotFlow { password.text }.drop(1).collect { viewModel.onPasswordEdited() } }
    LaunchedEffect(state.loggedIn) {
        state.loggedIn?.let {
            password.clearText()
            onLoggedIn(it)
        }
    }

    ScreenFrame(title = "Iniciar sesión") {
        Text("Servidor: ${server.url}", style = MaterialTheme.typography.bodyMedium)
        TextButton(onClick = onChangeServer) { Text("Cambiar servidor") }
        if (notice != null) {
            Text(notice, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.secondary)
            Spacer(Modifier.height(12.dp))
        }
        OutlinedTextField(
            value = state.username,
            onValueChange = viewModel::onUsernameChange,
            label = { Text("Usuario") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Next),
            modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(12.dp))
        OutlinedSecureTextField(
            state = password,
            label = { Text("Contraseña") },
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
            onKeyboardAction = { submit() },
            modifier = Modifier.fillMaxWidth(),
        )
        state.error?.let {
            Spacer(Modifier.height(12.dp))
            Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium)
        }
        Spacer(Modifier.height(24.dp))
        Button(onClick = submit, enabled = !state.busy, modifier = Modifier.fillMaxWidth()) {
            if (state.busy) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp) else Text("Entrar")
        }
    }
}
