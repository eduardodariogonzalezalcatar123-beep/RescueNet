package com.rescuenet.watch.ui

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build

/**
 * Permisos que el reloj pide al empezar:
 * - red local (Android 17+; sin él las conexiones a IP privadas fallan, hallazgo de VT-02);
 * - ubicación precisa (CU-14; la usa el servicio de H5.4);
 * - notificaciones (aviso de misión con la pantalla apagada, H5-C).
 */
object WatchPermissions {
    private const val LOCAL_NETWORK = "android.permission.ACCESS_LOCAL_NETWORK"
    private const val LOCAL_NETWORK_SINCE_API = 37

    val required: List<String>
        get() = buildList {
            add(Manifest.permission.ACCESS_FINE_LOCATION)
            add(Manifest.permission.ACCESS_COARSE_LOCATION)
            add(Manifest.permission.POST_NOTIFICATIONS)
            if (Build.VERSION.SDK_INT >= LOCAL_NETWORK_SINCE_API) add(LOCAL_NETWORK)
        }

    fun missing(context: Context): List<String> =
        required.filter { context.checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }
}
