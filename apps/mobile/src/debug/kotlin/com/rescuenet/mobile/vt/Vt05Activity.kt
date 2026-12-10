package com.rescuenet.mobile.vt

import android.os.Bundle
import android.os.SystemClock
import android.util.Log
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import com.rescuenet.core.map.MapEvent
import com.rescuenet.core.map.MapMarker
import com.rescuenet.core.map.MapPoint
import com.rescuenet.core.map.RescueNetMap

/**
 * VT-05 (docs/08 §5): mapa de MapLibre Native con teselas OSM y un marcador,
 * dentro de Compose (core:map). Logcat: etiqueta VT05.
 */
class Vt05Activity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val startedAt = SystemClock.elapsedRealtime()
        val zocalo = MapPoint(latitude = 19.4326, longitude = -99.1332)

        setContent {
            MaterialTheme {
                var status by remember { mutableStateOf("Cargando mapa…") }
                var idleLogged by remember { mutableStateOf(false) }
                Box(modifier = Modifier.fillMaxSize()) {
                    RescueNetMap(
                        center = zocalo,
                        zoom = 14.0,
                        markers = listOf(MapMarker(id = "zocalo", point = zocalo)),
                        modifier = Modifier.fillMaxSize(),
                        onEvent = { event ->
                            val elapsed = SystemClock.elapsedRealtime() - startedAt
                            when (event) {
                                MapEvent.StyleLoaded -> Log.i(TAG, "estilo cargado en $elapsed ms")
                                MapEvent.Idle -> if (!idleLogged) {
                                    idleLogged = true
                                    status = "VT-05: mapa listo en $elapsed ms"
                                    Log.i(TAG, "mapa en reposo (teselas visibles) en $elapsed ms")
                                }
                                is MapEvent.LoadFailed -> {
                                    status = "VT-05: error: ${event.message}"
                                    Log.w(TAG, "error del mapa: ${event.message}")
                                }
                            }
                        },
                    )
                    Text(
                        text = "$status\nSIMULACIÓN",
                        color = Color.White,
                        modifier = Modifier
                            .align(Alignment.TopCenter)
                            .padding(top = 48.dp)
                            .background(Color(0xCC000000))
                            .padding(8.dp),
                    )
                }
            }
        }
    }

    private companion object {
        const val TAG = "VT05"
    }
}
