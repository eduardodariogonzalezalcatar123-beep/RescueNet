package com.rescuenet.mobile

import android.app.Application
import android.content.Context
import android.util.Log
import com.rescuenet.mobile.ui.alerts.AlertNotifier
import com.rescuenet.mobile.ui.alerts.AlertSink
import kotlinx.coroutines.flow.MutableStateFlow
import com.rescuenet.core.network.RealtimeClient
import com.rescuenet.core.network.RescueNetApi
import com.rescuenet.core.session.KeystoreSessionStore
import com.rescuenet.core.session.SessionStore
import com.rescuenet.mobile.data.ServerSettingsStore
import com.rescuenet.mobile.data.SharedPreferencesServerSettings
import com.rescuenet.mobile.ui.ApiFactory
import com.rescuenet.mobile.ui.home.RealtimeFactory

/** Dependencias de la app, creadas a mano (sin biblioteca de inyección). */
class AppContainer(context: Context) {
    val settings: ServerSettingsStore = SharedPreferencesServerSettings(context)
    val sessions: SessionStore = KeystoreSessionStore(context)
    val apis = ApiFactory { serverUrl, tokenProvider -> RescueNetApi(serverUrl, tokenProvider) }
    val realtime = RealtimeFactory { serverUrl, token -> RealtimeClient(serverUrl, token = token) }

    /** Notificaciones del canal "Alertas" (H7-C). */
    val alerts: AlertSink = AlertNotifier(context)

    /** Incidente que pidió abrir una notificación tocada; la pantalla de inicio lo consume. */
    val openIncident = MutableStateFlow<String?>(null)

    /** Diagnóstico en Logcat (etiqueta RescueNet): eventos ilegibles, reintentos. */
    val log: (String) -> Unit = { message -> Log.i("RescueNet", message) }
}

class RescueNetApplication : Application() {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
    }
}
