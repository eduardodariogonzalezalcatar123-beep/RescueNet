package com.rescuenet.tv

import android.app.Activity
import android.os.Bundle
import android.view.WindowManager
import android.webkit.WebView

/**
 * App contenedora de Android TV (ADR-009): solo un WebView a pantalla completa
 * con la web del centro de operaciones, servida por el backend en /tv.
 *
 * La URL del servidor se recibe una vez con
 * `adb shell am start -n com.rescuenet.tv/.MainActivity -e server http://<IP>:3000`
 * y se recuerda. El emparejamiento con código (ADR-004) llega en H6.
 */
class MainActivity : Activity() {

    private lateinit var webView: WebView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Pantalla del centro de operaciones: no debe apagarse.
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        webView = createShellWebView(this, TAG)
        setContentView(webView)
        webView.loadUrl(serverUrl().trimEnd('/') + "/tv/")
    }

    override fun onDestroy() {
        webView.destroy()
        super.onDestroy()
    }

    private fun serverUrl(): String {
        val prefs = getSharedPreferences(PREFS, MODE_PRIVATE)
        intent.getStringExtra(EXTRA_SERVER)?.let { prefs.edit().putString(KEY_SERVER, it).apply() }
        return prefs.getString(KEY_SERVER, null) ?: DEFAULT_SERVER
    }

    private companion object {
        const val TAG = "RescueNetTv"
        const val EXTRA_SERVER = "server"
        const val PREFS = "shell"
        const val KEY_SERVER = "server"
        // 10.0.2.2 es el equipo anfitrión visto desde el emulador.
        const val DEFAULT_SERVER = "http://10.0.2.2:3000"
    }
}
