package com.rescuenet.core.sync

import com.rescuenet.core.model.IncidentCreate
import com.rescuenet.core.model.IncidentDetail
import com.rescuenet.core.model.IncidentLocation
import com.rescuenet.core.model.PriorityCode
import com.rescuenet.core.model.ProblemCode
import com.rescuenet.core.model.RescueNetJson
import com.rescuenet.core.model.Stage
import com.rescuenet.core.model.StageCommand
import com.rescuenet.core.network.ApiError
import com.rescuenet.core.network.ApiResult
import com.rescuenet.core.network.RealtimeClient
import com.rescuenet.core.network.RescueNetApi
import com.rescuenet.core.network.isSessionLost
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.util.UUID

/**
 * El cliente compartido contra el backend real, en la JVM y sin teléfono (H4.2).
 * Solo corre con RESCUENET_IT_SERVER (p. ej. http://192.168.1.83:3000) y
 * SEED_DEMO_PASSWORD. Deja el incidente que crea cancelado.
 */
class LiveServerTest {
    private val server: String? = System.getenv("RESCUENET_IT_SERVER")
    private val password: String? = System.getenv("SEED_DEMO_PASSWORD")

    @Test
    fun synchronizesWithTheRealServer() = runBlocking {
        assumeTrue("RESCUENET_IT_SERVER o SEED_DEMO_PASSWORD no definidos: se omite", server != null && password != null)
        var token: String? = null
        val api = RescueNetApi(server!!) { token }
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

        // CU-01: un error de credenciales se distingue de un error de red.
        val wrong = api.login("admin", "contrasena-equivocada")
        assertTrue("credenciales incorrectas: $wrong", (wrong as ApiResult.Failure).error is ApiError.Server)
        val grant = (api.login("admin", password!!) as ApiResult.Success).value
        token = grant.token

        val realtime = RealtimeClient(server, token = grant.token)
        val sync = OperationsSync(scope, realtime.state, realtime.messages(), api::operationsSnapshot, log = ::println)
        try {
            sync.start()
            realtime.connect()
            withTimeout(10_000) { sync.view.first { it.status == SyncStatus.Live } }

            // D1 por REST; el incidente aparece en la vista por el evento en vivo.
            val id = UUID.randomUUID().toString()
            val sentAt = System.currentTimeMillis()
            val created = api.createIncident(
                IncidentCreate(id, "FIRE", PriorityCode.HIGH, "Simulación: prueba de integración de core:sync", IncidentLocation(19.4326, -99.1332)),
            )
            assertEquals(201, (created as ApiResult.Success).status)
            withTimeout(5_000) { sync.view.first { id in (it.operations?.incidents ?: emptyMap()) } }
            val latency = System.currentTimeMillis() - sentAt
            println("LiveServerTest: de la petición a la lista en $latency ms")
            assertTrue("RNF-01: $latency ms", latency < 2_000)

            // Cerrar un incidente recién registrado no está permitido: error de negocio con el estado vigente.
            // (Avanzar a ON_SITE sería FORBIDDEN, porque es un comando del brigadista.)
            val invalid = (api.changeStage(id, StageCommand.close()) as ApiResult.Failure).error as ApiError.Server
            assertEquals(ProblemCode.INVALID_TRANSITION, invalid.code)
            val current = RescueNetJson.decodeFromJsonElement(IncidentDetail.serializer(), invalid.problem.current!!)
            assertEquals(Stage.REGISTERED, current.stage)

            // Cancelado: sale de los activos.
            api.changeStage(id, StageCommand.cancel("Simulación: fin de la prueba de integración"))
            withTimeout(5_000) { sync.view.first { it.operations?.incidents?.containsKey(id) == false } }

            // Logout: el servidor cierra el socket y la sesión deja de valer.
            api.logout()
            withTimeout(5_000) { sync.view.first { it.status is SyncStatus.Offline } }
            assertTrue((api.me() as ApiResult.Failure).error.isSessionLost)
        } finally {
            sync.stop()
            realtime.close()
            scope.cancel()
        }
    }
}
