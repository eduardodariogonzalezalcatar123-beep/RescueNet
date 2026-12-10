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
import android.text.InputType
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.webkit.WebView
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher
import com.rescuenet.core.model.ServerAddress
import java.util.concurrent.Executors

/**
 * App contenedora de Android TV (ADR-009): un WebView a pantalla completa con la web del
 * centro de operaciones, servida por el backend en /tv. El emparejamiento lo hace la web.
 *
 * Dirección del servidor (revisión de H6-H, 2026-12-10): se escribe en la pantalla nativa
 * "Servidor" y se guarda; solo red local ([TvServerRules]). La pantalla aparece la primera
 * vez, desde "Cambiar servidor" en la pantalla de reintento y con la tecla Menú del control.
 * `-Prescuenet.tvServerUrl` solo es el valor sugerido la primera vez.
 * Si el servidor no responde, muestra una pantalla nativa y reintenta cada 5 s.
 */
class MainActivity : Activity() {

    private lateinit var webView: WebView
    private lateinit var retryScreen: View
    private lateinit var retryTitle: TextView
    private lateinit var retryDetail: TextView
    private lateinit var changeServerButton: Button
    private lateinit var setupScreen: View
    private lateinit var hostInput: EditText
    private lateinit var portInput: EditText
    private lateinit var setupError: TextView
    private lateinit var store: TvServerStore
    private var gate: ShellGate? = null
    private var backToCurrentServer: OnBackInvokedCallback? = null
    private val handler = Handler(Looper.getMainLooper())
    private val executor = Executors.newSingleThreadExecutor()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Pantalla del centro de operaciones: no debe apagarse.
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        // Solo en depuración: Chrome (chrome://inspect) o las pruebas leen la web del emulador.
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        store = SharedPreferencesTvServerStore(this)
        webView = createShellWebView(this, TAG) { result -> gate?.onPageFailed(result) }
        retryScreen = buildRetryScreen()
        setupScreen = buildSetupScreen()
        setContentView(FrameLayout(this).apply {
            setBackgroundColor(BACKGROUND)
            addView(webView)
            addView(retryScreen)
            addView(setupScreen)
        })

        if (needsLocalNetworkPermission()) {
            requestPermissions(arrayOf(LOCAL_NETWORK_PERMISSION), REQUEST_LOCAL_NETWORK)
        } else {
            begin()
        }
    }

    /** Con un servidor guardado, conecta; si no, pide la dirección. */
    private fun begin() {
        val saved = store.load()
        if (saved != null) connect(saved) else showSetup()
    }

    private fun connect(address: ServerAddress) {
        Log.i(TAG, "servidor ${address.url}")
        setBackToCurrentServer(false)
        setupScreen.visibility = View.GONE
        gate?.stop()
        gate = ShellGate(address.url, ::probeTv, scheduler(), ::render).also { it.start() }
    }

    /** Pantalla "Servidor": se detiene la conexión actual mientras se edita. */
    private fun showSetup() {
        gate?.stop()
        gate = null
        webView.loadUrl("about:blank")
        val current = store.load() ?: TvServerRules.suggested(BuildConfig.DEFAULT_SERVER_URL)
        hostInput.setText(current?.host.orEmpty())
        portInput.setText((current?.port ?: ServerAddress.DEFAULT_PORT).toString())
        setupError.text = ""
        retryScreen.visibility = View.GONE
        webView.visibility = View.INVISIBLE
        setupScreen.visibility = View.VISIBLE
        hostInput.requestFocus()
        // Atrás vuelve al servidor guardado sin cambiarlo (solo si ya hay uno).
        setBackToCurrentServer(store.load() != null)
    }

    private fun submitSetup() {
        when (val checked = TvServerRules.check(hostInput.text.toString(), portInput.text.toString())) {
            is TvServerRules.Checked.Invalid -> setupError.text = checked.message
            is TvServerRules.Checked.Valid -> {
                store.save(checked.address)
                connect(checked.address)
            }
        }
    }

    private fun setBackToCurrentServer(enabled: Boolean) {
        backToCurrentServer?.let { onBackInvokedDispatcher.unregisterOnBackInvokedCallback(it) }
        backToCurrentServer = null
        if (enabled) {
            backToCurrentServer = OnBackInvokedCallback { store.load()?.let(::connect) }.also {
                onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, it)
            }
        }
    }

    override fun onKeyUp(keyCode: Int, event: KeyEvent): Boolean {
        if ((keyCode == KeyEvent.KEYCODE_MENU || keyCode == KeyEvent.KEYCODE_SETTINGS) && setupScreen.visibility != View.VISIBLE) {
            showSetup()
            return true
        }
        return super.onKeyUp(keyCode, event)
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        // Sin el permiso la consulta falla y se ve la pantalla de reintento: se arranca igual.
        if (requestCode == REQUEST_LOCAL_NETWORK) begin()
    }

    override fun onDestroy() {
        gate?.stop()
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
                changeServerButton.requestFocus()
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
        changeServerButton = Button(this).apply {
            text = "Cambiar servidor"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f)
            setOnClickListener { showSetup() }
        }
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(BACKGROUND)
            setPadding(dp(48), dp(24), dp(48), dp(24))
            addView(text(18f, WARN).apply { text = "SIMULACIÓN: no contacta servicios de emergencia reales" })
            addView(text(22f, ACCENT).apply { text = "RescueNet · Centro de operaciones" })
            addView(retryTitle)
            addView(retryDetail)
            addView(changeServerButton, LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { topMargin = dp(16) })
            visibility = View.GONE
        }
    }

    /** Pantalla "Servidor": IP y puerto, manejable con el control remoto (D-pad y teclado en pantalla). */
    private fun buildSetupScreen(): View {
        fun label(value: String, sizeSp: Float, color: Int) = TextView(this).apply {
            text = value
            setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeSp)
            setTextColor(color)
            gravity = Gravity.CENTER
            setPadding(0, dp(8), 0, dp(8))
        }
        fun field(hint: String, type: Int, action: Int) = EditText(this).apply {
            this.hint = hint
            inputType = type
            imeOptions = action or EditorInfo.IME_FLAG_NO_EXTRACT_UI
            isSingleLine = true
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 22f)
            setTextColor(Color.WHITE)
            setHintTextColor(MUTED)
        }
        hostInput = field("IP del servidor, p. ej. 192.168.1.11", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI, EditorInfo.IME_ACTION_NEXT)
        portInput = field("Puerto", InputType.TYPE_CLASS_NUMBER, EditorInfo.IME_ACTION_DONE).apply {
            setOnEditorActionListener { _, actionId, _ ->
                if (actionId == EditorInfo.IME_ACTION_DONE) { submitSetup(); true } else false
            }
        }
        setupError = label("", 18f, WARN)
        val connectButton = Button(this).apply {
            text = "Conectar"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f)
            setOnClickListener { submitSetup() }
        }
        val fields = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            addView(hostInput, LinearLayout.LayoutParams(dp(420), LinearLayout.LayoutParams.WRAP_CONTENT))
            addView(portInput, LinearLayout.LayoutParams(dp(140), LinearLayout.LayoutParams.WRAP_CONTENT).apply { leftMargin = dp(16) })
        }
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(BACKGROUND)
            setPadding(dp(48), dp(24), dp(48), dp(24))
            addView(label("SIMULACIÓN: no contacta servicios de emergencia reales", 18f, WARN))
            addView(label("RescueNet · Centro de operaciones", 22f, ACCENT))
            addView(label("Servidor", 30f, Color.WHITE))
            addView(label("IP del equipo donde corre el servidor, en esta misma red. En un emulador de esta misma máquina: 10.0.2.2", 18f, MUTED))
            addView(fields)
            addView(setupError)
            addView(connectButton, LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { gravity = Gravity.CENTER_HORIZONTAL })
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
