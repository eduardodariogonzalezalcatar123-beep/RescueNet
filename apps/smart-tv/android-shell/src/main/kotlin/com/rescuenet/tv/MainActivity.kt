package com.rescuenet.tv

import android.app.Activity
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.webkit.WebView
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import java.util.concurrent.Executors

/**
 * App contenedora de Android TV (ADR-009): un WebView a pantalla completa con la web del
 * centro de operaciones, servida por el backend en /tv. La URL del servidor se fija al
 * compilar (`-Prescuenet.tvServerUrl`, decisión H6-H); el emparejamiento lo hace la web.
 * Si el servidor no responde, muestra una pantalla nativa y reintenta cada 5 s.
 */
class MainActivity : Activity() {

    private lateinit var webView: WebView
    private lateinit var retryScreen: View
    private lateinit var retryTitle: TextView
    private lateinit var retryDetail: TextView
    private lateinit var gate: ShellGate
    private val handler = Handler(Looper.getMainLooper())
    private val executor = Executors.newSingleThreadExecutor()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Pantalla del centro de operaciones: no debe apagarse.
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        // Solo en depuración: Chrome (chrome://inspect) o las pruebas leen la web del emulador.
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        webView = createShellWebView(this, TAG) { result -> gate.onPageFailed(result) }
        retryScreen = buildRetryScreen()
        setContentView(FrameLayout(this).apply {
            setBackgroundColor(BACKGROUND)
            addView(webView)
            addView(retryScreen)
        })

        gate = ShellGate(BuildConfig.SERVER_URL, ::probeTv, scheduler(), ::render)
        Log.i(TAG, "servidor ${BuildConfig.SERVER_URL}")
        if (needsLocalNetworkPermission()) {
            requestPermissions(arrayOf(LOCAL_NETWORK_PERMISSION), REQUEST_LOCAL_NETWORK)
        } else {
            gate.start()
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        // Sin el permiso la consulta falla y se ve la pantalla de reintento: se arranca igual.
        if (requestCode == REQUEST_LOCAL_NETWORK) gate.start()
    }

    override fun onDestroy() {
        gate.stop()
        executor.shutdownNow()
        webView.destroy()
        super.onDestroy()
    }

    private fun render(state: ShellState) {
        Log.i(TAG, "estado: $state")
        when (state) {
            ShellState.Checking -> Unit
            is ShellState.Unreachable -> {
                retryTitle.text = state.title
                retryDetail.text = state.detail
                retryScreen.visibility = View.VISIBLE
                webView.visibility = View.INVISIBLE
            }
            is ShellState.Ready -> {
                retryScreen.visibility = View.GONE
                webView.visibility = View.VISIBLE
                webView.loadUrl(state.url)
            }
        }
    }

    private fun scheduler() = object : ShellScheduler {
        override fun background(block: () -> Unit) {
            if (!executor.isShutdown) executor.execute(block)
        }

        override fun main(delayMillis: Long, block: () -> Unit): Cancellable {
            val runnable = Runnable(block)
            handler.postDelayed(runnable, delayMillis)
            return Cancellable { handler.removeCallbacks(runnable) }
        }
    }

    private fun needsLocalNetworkPermission(): Boolean =
        Build.VERSION.SDK_INT >= LOCAL_NETWORK_SINCE_API &&
            checkSelfPermission(LOCAL_NETWORK_PERMISSION) != PackageManager.PERMISSION_GRANTED

    /** Pantalla de reintento, legible a distancia: el texto en sp grandes, alto contraste. */
    private fun buildRetryScreen(): View {
        fun text(sizeSp: Float, color: Int) = TextView(this).apply {
            setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeSp)
            setTextColor(color)
            gravity = Gravity.CENTER
            setPadding(0, dp(8), 0, dp(8))
        }
        retryTitle = text(30f, Color.WHITE)
        retryDetail = text(20f, MUTED)
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(BACKGROUND)
            setPadding(dp(48), dp(24), dp(48), dp(24))
            addView(text(18f, WARN).apply { text = "SIMULACIÓN: no contacta servicios de emergencia reales" })
            addView(text(22f, ACCENT).apply { text = "RescueNet · Centro de operaciones" })
            addView(retryTitle)
            addView(retryDetail)
            visibility = View.GONE
        }
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    private companion object {
        const val TAG = "RescueNetTv"
        const val REQUEST_LOCAL_NETWORK = 1
        // Android 17 (API 37) bloquea la red local sin este permiso (hallazgo de VT-02).
        const val LOCAL_NETWORK_PERMISSION = "android.permission.ACCESS_LOCAL_NETWORK"
        const val LOCAL_NETWORK_SINCE_API = 37
        val BACKGROUND = Color.rgb(0x0b, 0x0f, 0x14)
        val MUTED = Color.rgb(0xb7, 0xc2, 0xcd)
        val ACCENT = Color.rgb(0xff, 0xcc, 0x80)
        val WARN = Color.rgb(0xff, 0xb7, 0x4d)
    }
}
