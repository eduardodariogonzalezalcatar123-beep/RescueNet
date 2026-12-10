package com.rescuenet.mobile.vt

import android.os.Bundle
import android.util.Log
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.rescuenet.core.network.ConnectionState
import com.rescuenet.core.network.RealtimeClient
import kotlinx.coroutines.launch
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

/**
 * VT-02 (docs/08 §5): recibe `vt.tick` del espacio de nombres /vt y cuenta
 * eventos y reconexiones. Todo se registra en Logcat con la etiqueta VT02.
 * Requiere el backend con RESCUENET_VERIFICATIONS=true.
 */
class Vt02Activity : ComponentActivity() {

    private lateinit var client: RealtimeClient

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // 10.0.2.2 es el equipo anfitrión visto desde el emulador.
        val server = intent.getStringExtra("server") ?: "http://10.0.2.2:3000"
        Log.i(TAG, "servidor=$server")
        client = RealtimeClient(server, namespace = "/vt")
        client.connect()
        setContent { Vt02Probe(server, client) }
    }

    override fun onDestroy() {
        client.close()
        super.onDestroy()
    }

    companion object {
        const val TAG = "VT02"
    }
}

@Composable
private fun Vt02Probe(server: String, client: RealtimeClient) {
    val state by client.state.collectAsStateWithLifecycle()
    var ticks by remember { mutableIntStateOf(0) }
    var lastTick by remember { mutableStateOf("-") }
    var connections by remember { mutableIntStateOf(0) }

    LaunchedEffect(client) {
        launch {
            client.state.collect { current ->
                Log.i(Vt02Activity.TAG, "estado=$current")
                if (current == ConnectionState.Connected) {
                    connections += 1
                    if (connections > 1) Log.i(Vt02Activity.TAG, "reconectado (reconexiones=${connections - 1})")
                }
            }
        }
        client.events("vt.tick").collect { payload ->
            ticks += 1
            lastTick = payload
            Log.i(Vt02Activity.TAG, "tick #$ticks $payload")
        }
    }

    Vt02Screen(
        server = server,
        state = state.toString(),
        ticks = ticks,
        reconnections = (connections - 1).coerceAtLeast(0),
        lastTick = lastTick,
    )
}


@Composable
private fun Vt02Screen(server: String, state: String, ticks: Int, reconnections: Int, lastTick: String) {
    MaterialTheme {
        Column(modifier = Modifier.padding(24.dp)) {
            Text("VT-02: Socket.IO desde Kotlin", style = MaterialTheme.typography.titleLarge)
            Text("Servidor: $server")
            Text("Estado: $state")
            Text("Eventos recibidos: $ticks")
            Text("Reconexiones: $reconnections")
            Text("Último: $lastTick")
        }
    }
}
