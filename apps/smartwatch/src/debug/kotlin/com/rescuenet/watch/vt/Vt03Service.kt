package com.rescuenet.watch.vt

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.location.Location
import android.os.IBinder
import android.os.Looper
import android.os.VibrationEffect
import android.os.VibratorManager
import android.util.Log
import androidx.annotation.RequiresPermission
import androidx.core.app.NotificationCompat
import androidx.wear.ongoing.OngoingActivity
import androidx.wear.ongoing.Status
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.rescuenet.core.model.LocationReport
import com.rescuenet.core.model.LocationSource
import com.rescuenet.core.model.RescueNetJson
import com.rescuenet.core.network.RealtimeClient
import com.rescuenet.core.network.RestClient
import com.rescuenet.core.network.RestResult
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.time.Instant

/**
 * VT-03 (docs/08 §5): servicio en primer plano del reloj (ADR-003).
 * - Recibe `vt.tick` por Socket.IO y vibra cada [VIBRATE_EVERY_TICKS] eventos.
 * - Envía la última ubicación a POST /api/v1/vt/location cada 15 s (intervalo en misión, ADR-002).
 * Todo se registra en Logcat con la etiqueta VT03.
 */
class Vt03Service : Service() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var realtime: RealtimeClient? = null
    private var lastLocation: Location? = null

    private val locationCallback = object : LocationCallback() {
        override fun onLocationResult(result: LocationResult) {
            lastLocation = result.lastLocation
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (realtime != null) return START_NOT_STICKY // Ya en marcha.
        val server = intent?.getStringExtra(EXTRA_SERVER) ?: DEFAULT_SERVER
        Log.i(TAG, "inicio servidor=$server")

        startForeground(
            NOTIFICATION_ID,
            buildOngoingNotification(),
            ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION,
        )
        startRealtime(server)
        startLocation(server)
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        LocationServices.getFusedLocationProviderClient(this).removeLocationUpdates(locationCallback)
        realtime?.close()
        scope.cancel()
        Log.i(TAG, "servicio detenido")
        super.onDestroy()
    }

    private fun startRealtime(server: String) {
        val client = RealtimeClient(server, namespace = "/vt").also { realtime = it }
        scope.launch { client.state.collect { Log.i(TAG, "estado=$it") } }
        scope.launch {
            var ticks = 0
            client.events("vt.tick").collect { payload ->
                ticks += 1
                Log.i(TAG, "tick #$ticks $payload")
                if (ticks % VIBRATE_EVERY_TICKS == 0) vibrate(ticks)
            }
        }
        client.connect()
    }

    @RequiresPermission(Manifest.permission.ACCESS_FINE_LOCATION)
    private fun startLocation(server: String) {
        val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, LOCATION_INTERVAL_MS).build()
        LocationServices.getFusedLocationProviderClient(this)
            .requestLocationUpdates(request, locationCallback, Looper.getMainLooper())

        val rest = RestClient(server)
        scope.launch {
            var sent = 0
            while (isActive) {
                delay(LOCATION_INTERVAL_MS)
                val location = lastLocation
                if (location == null) {
                    Log.i(TAG, "ubicación: aún sin fix")
                    continue
                }
                sent += 1
                val body = RescueNetJson.encodeToString(LocationReport.serializer(), location.toReport())
                when (val result = rest.postJson("/vt/location", body)) {
                    is RestResult.Response -> Log.i(TAG, "ubicación #$sent HTTP ${result.status}")
                    is RestResult.NetworkError -> Log.w(TAG, "ubicación #$sent error de red: ${result.message}")
                }
            }
        }
    }

    private fun vibrate(ticks: Int) {
        val vibrator = getSystemService(VibratorManager::class.java).defaultVibrator
        vibrator.vibrate(VibrationEffect.createOneShot(VIBRATION_MS, VibrationEffect.DEFAULT_AMPLITUDE))
        Log.i(TAG, "vibración (tick #$ticks)")
    }

    private fun buildOngoingNotification(): Notification {
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL_ID, "Verificación VT-03", NotificationManager.IMPORTANCE_LOW),
        )
        val openScreen = PendingIntent.getActivity(
            this, 0, Intent(this, Vt03Activity::class.java), PendingIntent.FLAG_IMMUTABLE,
        )
        val builder = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setContentTitle("RescueNet VT-03")
            .setContentText("Simulación: servicio en primer plano")
            .setCategory(NotificationCompat.CATEGORY_LOCATION_SHARING)
            .setOngoing(true)
            .setContentIntent(openScreen)

        // Indicador de actividad en curso en la esfera y el lanzador de Wear OS.
        OngoingActivity.Builder(applicationContext, NOTIFICATION_ID, builder)
            .setStaticIcon(android.R.drawable.ic_menu_mylocation)
            .setTouchIntent(openScreen)
            .setStatus(Status.Builder().addTemplate("VT-03 activo").build())
            .build()
            .apply(applicationContext)

        return builder.build()
    }

    private fun Location.toReport() = LocationReport(
        latitude = latitude,
        longitude = longitude,
        accuracyM = if (hasAccuracy()) accuracy.toDouble() else null,
        source = if (isMock) LocationSource.SIMULATED else LocationSource.GPS,
        recordedAt = Instant.ofEpochMilli(time).toString(),
    )

    companion object {
        const val TAG = "VT03"
        const val EXTRA_SERVER = "server"
        // El servidor fijado al compilar: la configuración de red solo permite ese host (H5-A).
        val DEFAULT_SERVER: String = com.rescuenet.watch.BuildConfig.SERVER_URL
        private const val CHANNEL_ID = "vt03"
        private const val NOTIFICATION_ID = 3
        private const val LOCATION_INTERVAL_MS = 15_000L
        private const val VIBRATE_EVERY_TICKS = 10
        private const val VIBRATION_MS = 200L

        fun start(context: Context, server: String) {
            context.startForegroundService(
                Intent(context, Vt03Service::class.java).putExtra(EXTRA_SERVER, server),
            )
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, Vt03Service::class.java))
        }
    }
}
