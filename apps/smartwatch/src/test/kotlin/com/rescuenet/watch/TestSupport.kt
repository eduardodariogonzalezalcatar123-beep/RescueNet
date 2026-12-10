package com.rescuenet.watch

import com.rescuenet.core.network.RescueNetApi
import com.rescuenet.core.session.SessionStore
import com.rescuenet.core.session.StoredSession
import com.rescuenet.watch.ui.ApiFactory
import com.sun.net.httpserver.HttpServer
import java.io.File
import java.net.InetSocketAddress
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ConcurrentLinkedQueue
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

/**
 * Servidor HTTP falso para el reloj: por ruta, una cola de respuestas; la última se
 * repite (así se simula "pendiente, pendiente… y aprobado").
 */
class FakeServer : AutoCloseable {
    data class Request(val method: String, val path: String, val authorization: String?, val body: String)

    val requests = CopyOnWriteArrayList<Request>()
    private val replies = ConcurrentHashMap<String, ConcurrentLinkedQueue<Pair<Int, String>>>()

    private val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
        createContext("/") { exchange ->
            val path = exchange.requestURI.path
            requests += Request(exchange.requestMethod, path, exchange.requestHeaders.getFirst("Authorization"), exchange.requestBody.readBytes().decodeToString())
            val routePattern = replies.keys.firstOrNull { key -> "${exchange.requestMethod} $path".matches(Regex(key)) }
            val queue = routePattern?.let { replies[it] }
            val (status, body) = when {
                queue == null -> 404 to NOT_FOUND
                queue.size > 1 -> queue.poll()
                else -> queue.peek()
            }
            val bytes = body.encodeToByteArray()
            exchange.sendResponseHeaders(status, if (status == 204) -1 else bytes.size.toLong())
            if (status != 204) exchange.responseBody.use { it.write(bytes) }
            exchange.close()
        }
        start()
    }

    val url = "http://127.0.0.1:${server.address.port}"

    /** [pathRegex] sin /api/v1, como expresión regular (p. ej. "/pairing/[^/]+/claim"). */
    fun reply(method: String, pathRegex: String, vararg responses: Pair<Int, String>) {
        replies["$method /api/v1$pathRegex"] = ConcurrentLinkedQueue(responses.toList())
    }

    fun requestsTo(pathRegex: String) = requests.filter { it.path.matches(Regex("/api/v1$pathRegex")) }

    override fun close() = server.stop(0)

    companion object {
        const val NOT_FOUND = """{"type":"/problems/not-found","title":"No encontrado","status":404,"code":"NOT_FOUND"}"""
        const val UNAUTHENTICATED = """{"type":"/problems/unauthenticated","title":"Sesión inválida","status":401,"code":"UNAUTHENTICATED"}"""
        const val EXPIRED = """{"type":"/problems/pairing-expired","title":"Caducado","status":410,"code":"PAIRING_EXPIRED"}"""
        const val ON_MISSION = """{"type":"/problems/on-mission","title":"Con misión","status":409,"code":"ON_MISSION"}"""
    }
}

/** El reloj siempre habla con su servidor fijo: en las pruebas, el falso. */
class TestApis(private val server: FakeServer) : ApiFactory {
    override fun create(tokenProvider: () -> String?) = RescueNetApi(server.url, tokenProvider)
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
    private val events = kotlinx.coroutines.channels.Channel<com.rescuenet.core.network.RealtimeMessage>(kotlinx.coroutines.channels.Channel.UNLIMITED)
    var closed = false

    override fun messages() = events.receiveAsFlow()
    override fun connect() {
        state.value = com.rescuenet.core.network.ConnectionState.Connected
    }
    override fun close() {
        closed = true
    }

    fun emit(event: com.rescuenet.core.model.RealtimeEvent, json: String) {
        events.trySend(com.rescuenet.core.network.RealtimeMessage.decode(event, json, System.currentTimeMillis()))
    }
}

/** Fuente de ubicación falsa: la prueba fija el punto y ve qué modo se pidió. */
class FakeLocation : com.rescuenet.watch.duty.LocationSource {
    override val latest = kotlinx.coroutines.flow.MutableStateFlow<com.rescuenet.watch.duty.LocationFix?>(null)
    val modes = CopyOnWriteArrayList<String>()

    override fun start(onMission: Boolean) {
        modes += if (onMission) "MISION" else "DISPONIBLE"
    }
    override fun stop() {
        modes += "DETENIDA"
    }
}
