package com.rescuenet.mobile

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import com.rescuenet.mobile.ui.RescueNetRoot
import com.rescuenet.mobile.ui.common.RescueNetTheme

class MainActivity : ComponentActivity() {
    private val container get() = (application as RescueNetApplication).container

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        if (savedInstanceState == null) openFrom(intent)
        val container = container
        setContent {
            RescueNetTheme { RescueNetRoot(container) }
        }
    }

    /** Una notificación tocada con la app ya abierta (singleTop). */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        openFrom(intent)
    }

    private fun openFrom(intent: Intent?) {
        intent?.getStringExtra(EXTRA_INCIDENT_ID)?.let { container.openIncident.value = it }
    }

    companion object {
        /** Incidente a abrir al tocar una alerta (H7-C). */
        const val EXTRA_INCIDENT_ID = "com.rescuenet.mobile.INCIDENT_ID"
    }
}
