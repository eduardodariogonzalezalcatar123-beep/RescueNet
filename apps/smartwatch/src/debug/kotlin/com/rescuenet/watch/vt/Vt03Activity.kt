package com.rescuenet.watch.vt

import android.Manifest
import android.content.pm.PackageManager
import android.os.Bundle
import android.util.Log
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.core.content.ContextCompat
import androidx.wear.compose.material3.Button
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.Text

/**
 * VT-03: pide los permisos necesarios e inicia [Vt03Service].
 * Después se puede apagar la pantalla: el servicio debe seguir funcionando.
 */
class Vt03Activity : ComponentActivity() {

    private var status by mutableStateOf("Pidiendo permisos")

    private val permissionRequest = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions(),
    ) { onPermissionsResult() }

    private val server: String
        get() = intent.getStringExtra(Vt03Service.EXTRA_SERVER) ?: Vt03Service.DEFAULT_SERVER

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme {
                Column(
                    modifier = Modifier.fillMaxSize(),
                    verticalArrangement = Arrangement.Center,
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Text("VT-03\n$status", textAlign = TextAlign.Center)
                    Button(onClick = { Vt03Service.stop(this@Vt03Activity); status = "Detenido" }) {
                        Text("Detener")
                    }
                }
            }
        }
        val missing = REQUIRED_PERMISSIONS.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isEmpty()) onPermissionsResult() else permissionRequest.launch(missing.toTypedArray())
    }

    private fun onPermissionsResult() {
        val denied = REQUIRED_PERMISSIONS.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (denied.isNotEmpty()) {
            status = "Faltan permisos"
            Log.w(Vt03Service.TAG, "permisos denegados: $denied")
            return
        }
        Vt03Service.start(this, server)
        status = "Servicio en marcha.\nPuedes apagar la pantalla."
    }

    private companion object {
        val REQUIRED_PERMISSIONS = listOf(
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.POST_NOTIFICATIONS,
            "android.permission.ACCESS_LOCAL_NETWORK",
        )
    }
}
