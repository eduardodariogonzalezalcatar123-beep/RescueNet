package com.rescuenet.mobile

import com.rescuenet.core.network.RescueNetApi
import com.rescuenet.core.session.SessionStore
import com.rescuenet.core.session.StoredSession
import com.rescuenet.mobile.data.SavedServer
import com.rescuenet.mobile.data.ServerSettingsStore
import com.rescuenet.mobile.ui.ApiFactory
import com.sun.net.httpserver.HttpServer
import java.io.File
import java.net.InetSocketAddress
import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.withTimeout

/** Un ejemplo real del servidor (shared/fixtures). */
fun fixture(name: String): String =
    File(System.getProperty("rescuenet.fixturesDir") ?: error("Falta rescuenet.fixturesDir"), "$name.json").readText()

/** Servidor HTTP falso: responde por ruta y registra cada petición. */
class FakeServer : AutoCloseable {
    data class Request(val method: String, val path: String, val authorization: String?, val body: String, val query: String? = null)

    val requests = CopyOnWriteArrayList<Request>()
    private val replies = mutableMapOf<String, Pair<Int, String>>()

    private val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
        createContext("/") { exchange ->
            val path = exchange.requestURI.path
            requests += Request(
                exchange.requestMethod, path, exchange.requestHeaders.getFirst("Authorization"),
                exchange.requestBody.readBytes().decodeToString(),
                exchange.requestURI.rawQuery,
            )
            val (status, body) = replies["${exchange.requestMethod} $path"] ?: (404 to NOT_FOUND)
            val bytes = body.encodeToByteArray()
            exchange.sendResponseHeaders(status, if (status == 204) -1 else bytes.size.toLong())
            if (status != 204) exchange.responseBody.use { it.write(bytes) }
            exchange.close()
        }
        start()
    }

    val url = "http://127.0.0.1:${server.address.port}"

    fun reply(method: String, path: String, status: Int, body: String = "") {
        replies["$method /api/v1$path"] = status to body
    }

    fun requestsTo(path: String) = requests.filter { it.path == "/api/v1$path" }

    override fun close() = server.stop(0)

    companion object {
        const val NOT_FOUND = """{"type":"/problems/not-found","title":"No encontrado","status":404,"code":"NOT_FOUND"}"""
        const val UNAUTHENTICATED = """{"type":"/problems/unauthenticated","title":"Sesión inválida","status":401,"code":"UNAUTHENTICATED"}"""
        const val RATE_LIMITED = """{"type":"/problems/rate-limited","title":"Demasiados intentos","status":429,"code":"RATE_LIMITED"}"""
    }
}

/** Fábrica de API que lleva todo al servidor falso y registra la URL que se quiso usar. */
class RedirectingApis(private val server: FakeServer) : ApiFactory {
    val requestedUrls = CopyOnWriteArrayList<String>()

    override fun create(serverUrl: String, tokenProvider: () -> String?): RescueNetApi {
        requestedUrls += serverUrl
        return RescueNetApi(server.url, tokenProvider)
    }
}

class MemorySettings(var saved: SavedServer? = null) : ServerSettingsStore {
    override fun load() = saved
    override fun save(server: SavedServer) {
        saved = server
    }
}

class MemorySessions(var session: StoredSession? = null) : SessionStore {
    override fun load() = session
    override fun save(session: StoredSession) {
        this.session = session
    }
    override fun clear() {
        session = null
    }
}

/** Ámbito para los ViewModel en la JVM (sin hilo principal de Android). */
fun testScope() = CoroutineScope(SupervisorJob() + Dispatchers.Default)

suspend fun <T> StateFlow<T>.await(what: String, predicate: (T) -> Boolean): T =
    try {
        withTimeout(5_000) { first(predicate) }
    } catch (error: Exception) {
        throw AssertionError("No se llegó a: $what (estado: $value)", error)
    }

/** Conexión de tiempo real falsa: la prueba decide el estado y los eventos. */
class FakeRealtime : com.rescuenet.core.network.RealtimeConnection {
    override val state = kotlinx.coroutines.flow.MutableStateFlow<com.rescuenet.core.network.ConnectionState>(
        com.rescuenet.core.network.ConnectionState.Idle,
    )
    val events = kotlinx.coroutines.channels.Channel<com.rescuenet.core.network.RealtimeMessage>(kotlinx.coroutines.channels.Channel.UNLIMITED)
    var connected = false
    var closed = false

    override fun messages() = events.receiveAsFlow()
    override fun connect() {
        connected = true
        state.value = com.rescuenet.core.network.ConnectionState.Connected
    }
    override fun close() {
        closed = true
    }

    /** Envía un evento como lo haría el servidor, a partir de un ejemplo real. */
    fun emit(event: com.rescuenet.core.model.RealtimeEvent, json: String) {
        events.trySend(com.rescuenet.core.network.RealtimeMessage.decode(event, json, System.currentTimeMillis()))
    }
}
