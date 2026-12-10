package com.rescuenet.watch

import android.app.Application
import android.content.Context
import com.rescuenet.core.model.Catalogs
import com.rescuenet.core.network.RescueNetApi
import com.rescuenet.core.network.valueOrNull
import com.rescuenet.core.session.KeystoreSessionStore
import com.rescuenet.core.session.SessionStore
import com.rescuenet.watch.duty.DutyHub
import com.rescuenet.watch.duty.DutyService
import com.rescuenet.watch.ui.ApiFactory
import com.rescuenet.watch.ui.DutyControl

/** Dependencias del reloj, creadas a mano (sin biblioteca de inyección, como el teléfono). */
class WatchContainer(private val context: Context) {
    /** Fijado al compilar con -Prescuenet.watchServerUrl (H5-A). */
    val serverUrl: String = BuildConfig.SERVER_URL
    val sessions: SessionStore = KeystoreSessionStore(context)
    val apis = ApiFactory { tokenProvider -> RescueNetApi(serverUrl, tokenProvider) }

    /** Catálogos (etiquetas): se piden una vez por proceso; si fallan, se reintenta en la siguiente pantalla. */
    @Volatile private var catalogs: Catalogs? = null

    suspend fun catalogs(token: String): Catalogs? =
        catalogs ?: RescueNetApi(serverUrl) { token }.catalogs().valueOrNull()?.also { catalogs = it }

    /** La sesión de servicio en marcha, si la hay (H5.4). */
    val duty = DutyHub()

    /** Pone en marcha o detiene el servicio en primer plano. */
    val dutyControl = object : DutyControl {
        override fun start() = DutyService.start(context)
        override fun stop() = DutyService.stop(context)
    }
}

class WatchApplication : Application() {
    lateinit var container: WatchContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = WatchContainer(this)
    }
}
