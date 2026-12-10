package com.rescuenet.tv

/** Resultado de consultar `/tv/` en el servidor. */
enum class ProbeResult { OK, NOT_BUILT, UNREACHABLE }

/** Lo que muestra la app contenedora. */
sealed interface ShellState {
    data object Checking : ShellState

    /** Pantalla nativa de reintento (decisión H6-H). */
    data class Unreachable(val title: String, val detail: String) : ShellState

    /** El servidor responde: el WebView carga la web de la TV. */
    data class Ready(val url: String) : ShellState
}

/** Dónde se ejecuta cada cosa: la consulta fuera del hilo principal; el resultado, en él. */
interface ShellScheduler {
    fun background(block: () -> Unit)
    fun main(delayMillis: Long, block: () -> Unit): Cancellable
}

fun interface Cancellable {
    fun cancel()
}

/**
 * Decide si se muestra la web de la TV o la pantalla de reintento (decisión H6-H).
 *
 * Antes de cargar la web consulta `/tv/`; si no responde, lo dice y vuelve a intentarlo
 * cada [retryMillis]. Si la página principal falla después (por ejemplo, al reiniciar la
 * TV con el servidor apagado), vuelve a la pantalla de reintento. Una vez cargada, las caídas
 * del servidor las gestiona la propia web ("Sin conexión: reintentando").
 */
class ShellGate(
    serverUrl: String,
    private val probe: (String) -> ProbeResult,
    private val scheduler: ShellScheduler,
    private val onState: (ShellState) -> Unit,
    private val retryMillis: Long = RETRY_MILLIS,
) {
    private val server = serverUrl.trimEnd('/')
    val tvUrl = "$server/tv/"

    var state: ShellState = ShellState.Checking
        private set

    private var retry: Cancellable? = null
    private var generation = 0
    private var stopped = false

    fun start() {
        set(ShellState.Checking)
        check()
    }

    /** La página principal no cargó (error de red o HTTP de la propia `/tv/`). */
    fun onPageFailed(result: ProbeResult = ProbeResult.UNREACHABLE) {
        if (stopped || state !is ShellState.Ready) return
        unreachable(result)
    }

    fun stop() {
        stopped = true
        generation++
        retry?.cancel()
        retry = null
    }

    private fun check() {
        val current = ++generation
        scheduler.background {
            val result = probe(tvUrl)
            scheduler.main(0) {
                if (stopped || current != generation) return@main
                if (result == ProbeResult.OK) set(ShellState.Ready(tvUrl)) else unreachable(result)
            }
        }
    }

    private fun unreachable(result: ProbeResult) {
        set(unreachableState(server, result, retryMillis))
        retry?.cancel()
        retry = scheduler.main(retryMillis) { if (!stopped) check() }
    }

    private fun set(next: ShellState) {
        state = next
        onState(next)
    }

    companion object {
        const val RETRY_MILLIS = 5_000L

        fun unreachableState(server: String, result: ProbeResult, retryMillis: Long = RETRY_MILLIS): ShellState.Unreachable {
            val every = "Reintentando cada ${retryMillis / 1000} s."
            return if (result == ProbeResult.NOT_BUILT) {
                ShellState.Unreachable(
                    "El servidor $server no tiene la web de la TV",
                    "Compílala en el servidor con npm run tv:build. $every",
                )
            } else {
                ShellState.Unreachable(
                    "No se puede conectar con $server",
                    "Comprueba que el servidor esté en marcha y en la misma red. $every",
                )
            }
        }
    }
}
