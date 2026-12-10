package com.rescuenet.watch.duty

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.CombinedVibration
import android.os.IBinder
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.VibratorManager
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.wear.ongoing.OngoingActivity
import androidx.wear.ongoing.Status
import com.rescuenet.core.model.PriorityCode
import com.rescuenet.core.model.Stage
import com.rescuenet.core.model.WatchMission
import com.rescuenet.core.network.RealtimeClient
import com.rescuenet.core.network.RescueNetApi
import com.rescuenet.core.sync.MissionState
import com.rescuenet.core.sync.SyncStatus
import com.rescuenet.core.sync.SyncView
import com.rescuenet.watch.MainActivity
import com.rescuenet.watch.WatchApplication
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch

/**
 * Servicio en primer plano del brigadista en servicio (ADR-003, CU-10, CU-14, RNF-11).
 *
 * Mientras el brigadista está *En servicio* mantiene la conexión en tiempo real y el
 * envío de ubicación aunque la pantalla esté apagada, con una *Ongoing Activity* en la
 * esfera. Una misión nueva publica una notificación de prioridad alta con "Ver misión"
 * que vibra con un patrón propio (H5-C, sin *full-screen intent*).
 *
 * Toda la lógica está en [DutySession]; aquí solo se conecta con Android.
 */
class DutyService : Service() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var duty: DutySession? = null
    private var ongoing: OngoingActivity? = null
    private val container get() = (application as WatchApplication).container

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (duty != null) return START_STICKY // ya en marcha
        val session = container.sessions.load()
        if (session == null || session.serverUrl != container.serverUrl) {
            stopSelf()
            return START_NOT_STICKY
        }
        createChannels()
        // intent == null: Android lo vuelve a poner en marcha tras cerrar el proceso (START_STICKY).
        // Si no lo permite desde segundo plano, se detiene sin más: volverá al abrir la app.
        try {
            startForeground(ONGOING_ID, ongoingNotification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
        } catch (e: RuntimeException) { // ForegroundServiceStartNotAllowedException, SecurityException
            Log.w(TAG, "no se pudo volver a poner en marcha (reinicio=${intent == null})", e)
            stopSelf()
            return START_NOT_STICKY
        }

        val created = DutySession(
            scope = scope,
            api = RescueNetApi(container.serverUrl) { session.token },
            realtime = RealtimeClient(container.serverUrl, token = session.token),
            location = FusedLocationSource(this),
            onNewMission = ::alertNewMission,
            onBecameCritical = ::alertCritical,
            onSessionLost = ::onSessionLost,
            onAlertWithdrawn = { getSystemService(NotificationManager::class.java).cancel(MISSION_ID) },
            log = { Log.i(TAG, it) },
        )
        duty = created
        container.duty.attach(created)
        created.start()
        scope.launch { created.view.map(::statusText).distinctUntilChanged().collect(::updateOngoing) }
        Log.i(TAG, if (intent == null) "servicio en marcha (reinicio automático)" else "servicio en marcha")
        // Si Android cierra el proceso, lo vuelve a poner en marcha (hallazgo de H5.6: sin esto,
        // el brigadista quedaba fuera de servicio sin enterarse). Al detenerlo a propósito
        // (fuera de servicio, desvincular, sesión revocada) no se reinicia.
        return START_STICKY
    }

    override fun onDestroy() {
        duty?.let {
            it.stop()
            container.duty.detach(it)
        }
        duty = null
        scope.cancel()
        // Las actualizaciones de estado se publican con notify(): sin esto, el aviso
        // "en servicio" quedaba en la esfera después de detenerse (hallazgo de H5.4).
        stopForeground(STOP_FOREGROUND_REMOVE)
        getSystemService(NotificationManager::class.java).cancel(ONGOING_ID)
        getSystemService(NotificationManager::class.java).cancel(MISSION_ID)
        Log.i(TAG, "servicio detenido")
        super.onDestroy()
    }

    private fun onSessionLost() {
        container.sessions.clear()
        container.duty.reportSessionLost()
        stopSelf()
    }

    // ── Avisos ──────────────────────────────────────────────────────────────

    private fun createChannels() {
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(ONGOING_CHANNEL, "En servicio", NotificationManager.IMPORTANCE_LOW))
        manager.createNotificationChannel(
            NotificationChannel(MISSION_CHANNEL, "Misiones nuevas", NotificationManager.IMPORTANCE_HIGH).apply {
                // Wear OS ignora el patrón del canal y vibra brevemente con cada notificación;
                // el patrón propio lo pone el servicio (ver alertNewMission).
                enableVibration(true)
                vibrationPattern = MISSION_PATTERN
            },
        )
    }

    private fun openApp(requestCode: Int): PendingIntent = PendingIntent.getActivity(
        this, requestCode,
        Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    private lateinit var ongoingBuilder: NotificationCompat.Builder

    private fun ongoingNotification(): Notification {
        ongoingBuilder = NotificationCompat.Builder(this, ONGOING_CHANNEL)
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setContentTitle("RescueNet: en servicio")
            .setContentText("Simulación: conectando…")
            .setCategory(NotificationCompat.CATEGORY_LOCATION_SHARING)
            .setOngoing(true)
            .setContentIntent(openApp(0))
        ongoing = OngoingActivity.Builder(applicationContext, ONGOING_ID, ongoingBuilder)
            .setStaticIcon(android.R.drawable.ic_menu_mylocation)
            .setTouchIntent(openApp(0))
            .setStatus(Status.Builder().addTemplate("Conectando").build())
            .build()
            .apply { apply(applicationContext) }
        return ongoingBuilder.build()
    }

    private fun updateOngoing(text: String) {
        ongoing?.update(applicationContext, Status.Builder().addTemplate(text).build())
        ongoingBuilder.setContentText("Simulación: $text")
        getSystemService(NotificationManager::class.java).notify(ONGOING_ID, ongoingBuilder.build())
    }

    private fun alertNewMission(mission: WatchMission) {
        Log.i(TAG, "misión nueva ${mission.folio}")
        val notification = NotificationCompat.Builder(this, MISSION_CHANNEL)
            .setSmallIcon(android.R.drawable.ic_dialog_alert)
            .setContentTitle("Misión nueva ${mission.folio}")
            .setContentText("Prioridad ${priorityLabel(mission.priorityCode)}. Simulación.")
            .setStyle(NotificationCompat.BigTextStyle().bigText("Prioridad ${priorityLabel(mission.priorityCode)}. ${mission.description}"))
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(openApp(1))
            .addAction(0, "Ver misión", openApp(1))
            .build()
        getSystemService(NotificationManager::class.java).notify(MISSION_ID, notification)
        // Importancia de alarma: la vibración breve que Wear OS añade a la notificación
        // no la interrumpe (con importancia de notificación la cortaba a los 0,4 s; hallazgo de H5.4).
        getSystemService(VibratorManager::class.java).vibrate(
            CombinedVibration.createParallel(VibrationEffect.createWaveform(MISSION_PATTERN, -1)),
            VibrationAttributes.createForUsage(VibrationAttributes.USAGE_ALARM),
        )
    }

    /** Vibración breve, sin notificación: la pantalla de misión ya muestra "Prioridad crítica". */
    private fun alertCritical(mission: WatchMission) {
        getSystemService(VibratorManager::class.java).vibrate(
            CombinedVibration.createParallel(VibrationEffect.createWaveform(CRITICAL_PATTERN, -1)),
            VibrationAttributes.createForUsage(VibrationAttributes.USAGE_ALARM),
        )
    }

    companion object {
        const val TAG = "RescueNetDuty"
        private const val ONGOING_CHANNEL = "duty"
        /** Los ajustes de un canal no cambian una vez creado: un patrón nuevo exige otro id. */
        private const val MISSION_CHANNEL = "mission_alerts"
        private const val ONGOING_ID = 10
        private const val MISSION_ID = 11

        /** Tres pulsos largos: distinto de una notificación normal (H5-C). */
        private val MISSION_PATTERN = longArrayOf(0, 500, 250, 500, 250, 500)

        /** Dos pulsos cortos: más breve que el de misión nueva (E7 §4). */
        private val CRITICAL_PATTERN = longArrayOf(0, 200, 150, 200)

        fun start(context: Context) {
            context.startForegroundService(Intent(context, DutyService::class.java))
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, DutyService::class.java))
        }

        fun priorityLabel(priority: PriorityCode): String = when (priority) {
            PriorityCode.LOW -> "baja"
            PriorityCode.MEDIUM -> "media"
            PriorityCode.HIGH -> "alta"
            PriorityCode.CRITICAL -> "crítica"
        }

        fun stageLabel(stage: Stage): String = when (stage) {
            Stage.REGISTERED -> "Registrado"
            Stage.ASSIGNED -> "Asignada"
            Stage.ACCEPTED -> "Aceptada"
            Stage.REJECTED -> "Rechazada"
            Stage.EN_ROUTE -> "En camino"
            Stage.ON_SITE -> "En sitio"
            Stage.CONTROLLED -> "Controlada"
            Stage.CLOSED -> "Cerrada"
            Stage.CANCELLED -> "Cancelada"
        }

        /** Texto de la *Ongoing Activity*: el estado de un vistazo. */
        fun statusText(view: SyncView<MissionState>): String {
            val mission = view.data?.mission
            return when {
                view.status !is SyncStatus.Live && view.data == null -> "Conectando"
                view.status is SyncStatus.Offline -> "Sin conexión"
                mission != null -> "${mission.folio} · ${stageLabel(mission.stage)}"
                else -> "Disponible"
            }
        }
    }
}
