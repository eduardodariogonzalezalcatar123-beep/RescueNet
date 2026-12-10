package com.rescuenet.mobile.ui.common

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import com.rescuenet.core.sync.SyncStatus

/** Estado del tiempo real en palabras y con color (sin depender solo del color). */
@Composable
fun ConnectionIndicator(status: SyncStatus, modifier: Modifier = Modifier) {
    val (color, text) = when (status) {
        SyncStatus.Live -> Color(0xFF2E7D32) to "En vivo"
        SyncStatus.Syncing -> Color(0xFFF9A825) to "Sincronizando…"
        is SyncStatus.Retrying -> Color(0xFFF9A825) to "Reintentando: ${describe(status.error)}"
        is SyncStatus.Offline -> Color(0xFFC62828) to "Sin conexión: los datos pueden estar desactualizados. Reconectando…"
        SyncStatus.SessionLost -> Color(0xFFC62828) to "Sesión no válida"
        is SyncStatus.Rejected -> Color(0xFFC62828) to "Conexión rechazada por el servidor (${status.code ?: status.message})"
    }
    Row(modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Spacer(Modifier.size(10.dp).background(color, CircleShape))
        Spacer(Modifier.width(8.dp))
        Text(text, style = MaterialTheme.typography.labelMedium)
    }
}
