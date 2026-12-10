package com.rescuenet.watch.duty

import android.Manifest
import android.content.Context
import android.location.Location
import android.os.Looper
import androidx.annotation.RequiresPermission
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.rescuenet.core.model.LocationSource as ReportSource
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Ubicación real del reloj con Fused Location Provider (H5-D; aprobado 2026-12-09:
 * la fuente es la real, sin simulación dentro de la app).
 *
 * Alta precisión (GPS) siempre: cada 60 s disponible y cada 15 s con misión. Con
 * precisión equilibrada el sistema responde con la ubicación por red (unos 100 m, y en
 * el emulador una posición lejana sin relación con el GPS): la distancia al incidente,
 * que usa el administrador para asignar, saldría mal (hallazgo de H5.4).
 * En el emulador se le dan coordenadas con `adb emu geo fix <lon> <lat>`, que entran
 * por el GPS del dispositivo como en un reloj real.
 */
class FusedLocationSource(context: Context, private val intervals: LocationIntervals = LocationIntervals()) : LocationSource {
    private val client = LocationServices.getFusedLocationProviderClient(context)
    private val _latest = MutableStateFlow<LocationFix?>(null)
    override val latest: StateFlow<LocationFix?> = _latest.asStateFlow()
    private var running: Boolean? = null

    private val callback = object : LocationCallback() {
        override fun onLocationResult(result: LocationResult) {
            result.lastLocation?.let { _latest.value = it.toFix() }
        }
    }

    @RequiresPermission(Manifest.permission.ACCESS_FINE_LOCATION)
    override fun start(onMission: Boolean) {
        if (running == onMission) return
        client.removeLocationUpdates(callback)
        val interval = if (onMission) intervals.onMissionMillis else intervals.availableMillis
        // Ni más seguido que el intervalo (otra app pidiendo ubicación no acelera los envíos).
        val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, interval).setMinUpdateIntervalMillis(interval).build()
        client.requestLocationUpdates(request, callback, Looper.getMainLooper())
        // Un punto actual de GPS para el primer envío, sin esperar al primer intervalo.
        client.getCurrentLocation(Priority.PRIORITY_HIGH_ACCURACY, null)
            .addOnSuccessListener { location -> if (location != null) _latest.value = location.toFix() }
        running = onMission
    }

    override fun stop() {
        client.removeLocationUpdates(callback)
        running = null
    }

    private fun Location.toFix() = LocationFix(
        latitude = latitude,
        longitude = longitude,
        accuracyM = if (hasAccuracy()) accuracy.toDouble() else null,
        // Coordenadas inyectadas (emulador, apps de ubicación simulada) se declaran como tales.
        source = if (isMock) ReportSource.SIMULATED else ReportSource.GPS,
        deviceTimeMillis = time,
    )
}
