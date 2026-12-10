package com.rescuenet.tv.vt

import android.app.Activity
import android.os.Bundle
import android.util.Log
import android.view.WindowManager
import android.webkit.WebView
import com.rescuenet.tv.createShellWebView

/**
 * VT-04 (docs/08 §5): carga en el WebView la URL indicada (por defecto la página
 * experiments/vt04 servida por `npm run vt04`). Logcat: etiqueta VT04.
 */
class Vt04Activity : Activity() {

    private lateinit var webView: WebView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val url = intent.getStringExtra("url") ?: "http://10.0.2.2:5174/"
        Log.i(TAG, "url=$url")
        webView = createShellWebView(this, TAG)
        setContentView(webView)
        webView.loadUrl(url)
    }

    override fun onDestroy() {
        webView.destroy()
        super.onDestroy()
    }

    private companion object {
        const val TAG = "VT04"
    }
}
