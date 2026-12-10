package com.rescuenet.tv

import android.annotation.SuppressLint
import android.content.Context
import android.util.Log
import android.webkit.ConsoleMessage
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient

/**
 * WebView de la app contenedora (ADR-009): ejecuta la web de la TV servida por el backend.
 * Reenvía la consola de JavaScript y los errores de carga a Logcat con [logTag].
 */
@SuppressLint("SetJavaScriptEnabled") // La web de la TV es React: necesita JavaScript.
fun createShellWebView(context: Context, logTag: String): WebView = WebView(context).apply {
    settings.javaScriptEnabled = true
    settings.domStorageEnabled = true
    // La TV se maneja con el control remoto: el WebView recibe el foco del D-pad.
    isFocusable = true
    isFocusableInTouchMode = true

    webChromeClient = object : WebChromeClient() {
        override fun onConsoleMessage(message: ConsoleMessage): Boolean {
            Log.i(logTag, "consola: ${message.message()} (${message.sourceId()}:${message.lineNumber()})")
            return true
        }
    }
    webViewClient = object : WebViewClient() {
        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (request.isForMainFrame) {
                Log.w(logTag, "error al cargar ${request.url}: ${error.errorCode} ${error.description}")
            }
        }
    }

    WebView.getCurrentWebViewPackage()?.let {
        Log.i(logTag, "WebView: ${it.packageName} ${it.versionName}")
    }
}
