package com.rescuenet.watch.duty

import com.rescuenet.core.model.Availability
import com.rescuenet.core.model.LocationReport
import com.rescuenet.core.model.ProblemCode
import com.rescuenet.core.model.PriorityCode
import com.rescuenet.core.model.Stage
import com.rescuenet.core.model.WatchMission
import com.rescuenet.core.network.ApiError
import com.rescuenet.core.network.ApiResult
import com.rescuenet.core.network.RealtimeConnection
import com.rescuenet.core.network.RescueNetApi
import com.rescuenet.core.network.isSessionLost
import com.rescuenet.core.sync.MissionState
import com.rescuenet.core.sync.MissionSync
import com.rescuenet.core.sync.ServerClock
import com.rescuenet.core.sync.SyncStatus
import com.rescuenet.core.sync.SyncView
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import java.time.Instant

/** Un punto de la fuente de ubicación, con la hora del dispositivo en que se midió. */
data class LocationFix(
    val latitude: Double,
    val longitude: Double,
    val accuracyM: Double?,
    val source: com.rescuenet.core.model.LocationSource,
    val deviceTimeMillis: Long,
)

/**
 * De dónde sale la ubicación (H5-D). En la app, el GPS del reloj a través de Fused
 * ([FusedLocationSource]); en las pruebas, una falsa.
 */
interface LocationSource {
    /** El último punto conocido, o null hasta el primero. */
    val latest: StateFlow<LocationFix?>

    /** Con misión se pide más precisión y más frecuencia (ADR-002: 15 s en misión, 60 s disponible). */
    fun start(onMission: Boolean)

    fun stop()
}

/**
 * Cada cuánto se pide la ubicación según el estado (RF-31, ADR-002). La fuente marca el
 * ritmo: la sesión envía cada punto nuevo cuando llega.
 */
data class LocationIntervals(
    val availableMillis: Long = 60_000,
    val onMissionMillis: Long = 15_000,
    /** El servidor acepta un punto cada 5 s por sesión (H5-E2). */
    val minGapMillis: Long = 5_100,
)

/**
 * La sesión de servicio del reloj (H5.4), sin nada de Android para poder probarla
 * en la JVM. La pone en marcha el servicio en primer plano ([DutyService]).
 *
 * - Mantiene la misión al día con [MissionSync] (foto + eventos, reconexión).
 * - Envía la ubicación cada 60 s disponible y cada 15 s con misión; fuera de
 *   servicio no envía nada. La hora del punto se corrige con el desfase medido
 *   con el servidor (ADR-011, H5-E3).
 * - Avisa una vez de cada misión nueva todavía sin aceptar (H5-C).
 * - Vibra brevemente si su misión sube a prioridad crítica (E7 §4, H7-E).
 * - Si el servidor deja de aceptar la sesión, lo comunica y se detiene.
 */
class DutySession(
    private val scope: CoroutineScope,
    private val api: RescueNetApi,
    private val realtime: RealtimeConnection,
    private val location: LocationSource,
    private val onNewMission: (WatchMission) -> Unit,
    private val onSessionLost: () -> Unit,
    /** La misión en curso subió a crítica: el reloj vibra brevemente (E7 §4). */
    private val onBecameCritical: (WatchMission) -> Unit = {},
    /** La misión avisada dejó de esperar respuesta (aceptada, rechazada, cancelada o cerrada). */
    private val onAlertWithdrawn: () -> Unit = {},
    private val intervals: LocationIntervals = LocationIntervals(),
    private val localMillis: () -> Long = System::currentTimeMillis,
    private val log: (String) -> Unit = {},
) {
    val sync = MissionSync(scope, realtime.state, realtime.messages(), api::watchSnapshot, ServerClock(localMillis), localMillis = localMillis, log = log)
    val view: StateFlow<SyncView<MissionState>> get() = sync.view

    private val jobs = mutableListOf<Job>()
    private val alerted = mutableSetOf<String>()
    /** Última prioridad vista de cada asignación, para notar la subida a crítica. */
    private val priorities = mutableMapOf<String, PriorityCode>()
    /** Asignación cuyo aviso sigue en la lista de notificaciones. */
    private var pendingAlert: String? = null
    private var lastSentAt: Long? = null

    /** Modo de envío de ubicación; null = fuera de servicio o todavía sin foto. */
    private enum class Mode { AVAILABLE, ON_MISSION }

    fun start() {
        check(jobs.isEmpty()) { "La sesión de servicio ya está en marcha" }
        sync.start()
        realtime.connect()
        jobs += scope.launch { watchSession() }
        jobs += scope.launch { watchMissions() }
        jobs += scope.launch { reportLocation() }
    }

    fun stop() {
        jobs.forEach { it.cancel() }
        jobs.clear()
        sync.stop()
        location.stop()
        realtime.close()
    }

    private suspend fun watchSession() {
        view.first { it.status == SyncStatus.SessionLost }
        log("La sesión del reloj ya no vale: se detiene el servicio")
        onSessionLost()
    }

    /**
     * Una alerta por asignación nueva sin aceptar; no se repite al resincronizar. En cuanto
     * deja de esperar respuesta se retira: un "Misión nueva" de una misión ya cerrada
     * confundiría (hallazgo de H5.6).
     */
    private suspend fun watchMissions() {
        view.map { it.data?.mission }.distinctUntilChanged().collect { mission ->
            noticeCriticalUpgrade(mission)
            val waiting = mission?.takeIf { it.stage == Stage.ASSIGNED }
            if (waiting != null && alerted.add(waiting.assignmentId)) {
                pendingAlert = waiting.assignmentId
                onNewMission(waiting)
            } else if (pendingAlert != null && pendingAlert != waiting?.assignmentId) {
                pendingAlert = null
                onAlertWithdrawn()
            }
        }
    }

    /**
     * Subió a crítica una misión que el reloj ya conocía con otra prioridad: vibra una vez.
     * Una misión que llega ya crítica tiene su propio aviso de misión nueva; si el
     * servicio se reinicia, la primera prioridad que ve no cuenta como subida.
     */
    private fun noticeCriticalUpgrade(mission: WatchMission?) {
        mission ?: return
        val before = priorities.put(mission.assignmentId, mission.priorityCode)
        if (before != null && before != PriorityCode.CRITICAL && mission.priorityCode == PriorityCode.CRITICAL) {
            log("${mission.folio} subió a prioridad crítica")
            onBecameCritical(mission)
        }
    }

    private fun modeOf(view: SyncView<MissionState>): Mode? {
        val state = view.data ?: return null
        return when {
            state.mission != null -> Mode.ON_MISSION
            state.brigadist.availability == Availability.OFF_DUTY -> null
            else -> Mode.AVAILABLE
        }
    }

    /**
     * Envía cada punto nuevo en cuanto la fuente lo entrega; el ritmo lo marca la petición
     * a la fuente según el modo. Un punto ya enviado no se repite: el servidor lo ignora
     * por no ser más reciente, y con un reloj propio la última ubicación podía quedarse
     * casi dos intervalos sin renovarse (hallazgo de H5.6).
     */
    private suspend fun reportLocation() {
        var lastFixMillis = Long.MIN_VALUE
        var started = false
        view.map(::modeOf).distinctUntilChanged().collectLatest { mode ->
            if (mode == null) {
                if (started) location.stop()
                started = false
                return@collectLatest
            }
            location.start(onMission = mode == Mode.ON_MISSION)
            started = true
            location.latest.filterNotNull().filter { it.deviceTimeMillis > lastFixMillis }.collect { fix ->
                lastFixMillis = fix.deviceTimeMillis
                send(fix)
            }
        }
    }

    private suspend fun send(fix: LocationFix) {
        // El servidor acepta un punto cada 5 s (H5-E2): si cambió el modo justo después de un envío, se espera.
        lastSentAt?.let { last -> (last + intervals.minGapMillis - localMillis()).takeIf { it > 0 }?.let { delay(it) } }
        lastSentAt = localMillis()
        val recordedAt = Instant.ofEpochMilli(fix.deviceTimeMillis + sync.clock.offsetMillis).toString()
        val report = LocationReport(fix.latitude, fix.longitude, fix.accuracyM, fix.source, recordedAt)
        when (val result = api.reportLocation(report)) {
            is ApiResult.Success -> log("Ubicación enviada (${fix.latitude}, ${fix.longitude})")
            is ApiResult.Failure -> {
                val error = result.error
                when {
                    error.isSessionLost -> onSessionLost()
                    // Cambió a fuera de servicio entre medias, o el envío anterior fue hace menos de 5 s: no es grave.
                    error is ApiError.Server && error.code in IGNORED -> log("Ubicación no enviada: ${error.code}")
                    else -> log("Ubicación no enviada: $error")
                }
            }
        }
    }

    private companion object {
        val IGNORED = setOf(ProblemCode.NOT_IN_SERVICE, ProblemCode.RATE_LIMITED)
    }
}
