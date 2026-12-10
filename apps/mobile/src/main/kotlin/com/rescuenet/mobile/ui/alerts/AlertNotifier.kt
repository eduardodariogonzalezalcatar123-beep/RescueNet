package com.rescuenet.mobile.ui.alerts

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.rescuenet.mobile.MainActivity

/**
 * Publica las alertas como notificaciones del canal "Alertas" (H7-C). Llegan mientras
 * la app está abierta o en segundo plano reciente; no hay servicio en primer plano ni
 * *push*. Tocarla abre el detalle del incidente.
 */
class AlertNotifier(private val context: Context) : AlertSink {
    private val manager = context.getSystemService(NotificationManager::class.java)

    init {
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL, "Alertas", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Críticos nuevos, subidas a crítico, rechazos y apoyos (simulación)"
            },
        )
    }

    override fun post(alert: PhoneAlert) {
        // Sin el permiso (Android 13+), la alerta se pierde sin error: la lista en vivo la refleja igual.
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        val open = PendingIntent.getActivity(
            context,
            alert.key.hashCode(),
            Intent(context, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra(MainActivity.EXTRA_INCIDENT_ID, alert.incidentId),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val notification = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_dialog_alert)
            .setContentTitle(alert.title)
            .setContentText(alert.text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(alert.text))
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(open)
            .build()
        manager.notify(alert.key.hashCode(), notification)
    }

    private companion object {
        const val CHANNEL = "alerts"
    }
}
