package com.rescuenet.mobile.ui.directory

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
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
import com.rescuenet.mobile.ui.common.ScreenFrame

/**
 * Directorio público de emergencias (CU-20, H7-F). Los números son texto: no hay botón
 * ni enlace para marcar, porque RescueNet es una simulación y nunca contacta servicios
 * reales (RNF-10).
 */
@Composable
fun DirectoryScreen(viewModel: DirectoryViewModel, onBack: () -> Unit) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    ScreenFrame(title = "Directorio de emergencias") {
        TextButton(onClick = onBack) { Text("Volver a la lista") }
        Text(
            "Solo consulta. Esta app es una simulación y no llama ni avisa a ningún servicio.",
            style = MaterialTheme.typography.bodyMedium,
        )
        Spacer(Modifier.height(12.dp))
        if (state.loading) CircularProgressIndicator()
        state.error?.let {
            Text(it, color = MaterialTheme.colorScheme.error)
            OutlinedButton(onClick = viewModel::load) { Text("Reintentar") }
        }
        val directory = state.directory ?: return@ScreenFrame
        for (entry in directory.items) {
            Card(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                Column(Modifier.padding(16.dp)) {
                    SelectionContainer { Text(entry.number, style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold) }
                    Text(entry.name, style = MaterialTheme.typography.titleMedium)
                    entry.notes?.let { Text(it, style = MaterialTheme.typography.bodyMedium) }
                }
            }
        }
        Spacer(Modifier.height(12.dp))
        Text("Fuentes oficiales", style = MaterialTheme.typography.titleSmall)
        for (source in directory.sources) {
            Text(source.title, style = MaterialTheme.typography.bodySmall)
            SelectionContainer { Text(source.url, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        }
    }
}
