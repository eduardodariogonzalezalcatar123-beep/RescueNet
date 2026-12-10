package com.rescuenet.mobile.ui.detail

import com.rescuenet.core.model.Stage
import com.rescuenet.core.network.RescueNetApi
import com.rescuenet.mobile.FakeServer
import com.rescuenet.mobile.await
import com.rescuenet.mobile.fixture
import com.rescuenet.mobile.testScope
import com.rescuenet.mobile.ui.common.AdminActions
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Comandos del administrador desde el detalle: asignar (CU-05), cerrar (CU-08), cancelar (CU-07). */
class DetailActionsTest {
    private val id = "00000000-0000-4000-8000-000000000005"
    private val b01 = "00000000-0000-4000-8000-000000000004"
    private val server = FakeServer().apply {
        reply("GET", "/incidents/$id", 200, fixture("incident-detail.registered"))
        reply("GET", "/incidents/$id/events", 200, fixture("incident-events.closed"))
        reply("GET", "/brigadists", 200, fixture("brigadist-list.near"))
    }
    private val scope = testScope()

    @After
    fun tearDown() {
        scope.cancel()
        server.close()
    }

    private suspend fun loaded(): IncidentDetailViewModel {
        val vm = IncidentDetailViewModel(id, RescueNetApi(server.url) { "token" }, MutableStateFlow(null), scope)
        vm.state.await("cargado") { it.detail != null && !it.loading }
        return vm
    }

    private fun body(path: String) = Json.parseToJsonElement(server.requestsTo(path).last().body).jsonObject

    @Test
    fun buttonsFollowTheStage() {
        assertTrue(AdminActions.canAssign(Stage.REGISTERED) && AdminActions.canAssign(Stage.REJECTED))
        assertFalse(AdminActions.canAssign(Stage.ASSIGNED))
        assertTrue(AdminActions.canClose(Stage.CONTROLLED))
        assertFalse(AdminActions.canClose(Stage.ON_SITE))
        assertTrue(AdminActions.canCancel(Stage.EN_ROUTE))
        assertFalse(AdminActions.canCancel(Stage.CLOSED))
    }

    @Test
    fun assignListsAvailableByDistanceAndAssigns() = runBlocking {
        server.reply("POST", "/incidents/$id/assignment", 200, fixture("command-result.assigned"))
        val vm = loaded()
        vm.openAssignment()
        val open = vm.state.await("candidatos") { it.candidates?.loading == false }
        assertEquals(listOf("B-01", "B-02"), open.candidates!!.items.map { it.callSign })
        assertEquals("availability=AVAILABLE&nearLat=19.4326&nearLon=-99.1332", server.requestsTo("/brigadists").last().query)

        vm.assign(b01)
        val assigned = vm.state.await("asignado") { it.detail?.stage == Stage.ASSIGNED && !it.busy }
        assertNull("la lista se cierra", assigned.candidates)
        assertEquals(b01, body("/incidents/$id/assignment")["brigadistId"]!!.jsonPrimitive.content)
    }

    @Test
    fun aConflictShowsWhyAndRefreshesTheCandidates() = runBlocking {
        server.reply(
            "POST", "/incidents/$id/assignment", 409,
            """{"type":"/problems/brigadist-unavailable","title":"El brigadista ya no está disponible","status":409,"code":"BRIGADIST_UNAVAILABLE"}""",
        )
        val vm = loaded()
        vm.openAssignment()
        vm.state.await("candidatos") { it.candidates?.loading == false }
        vm.assign(b01)
        val failed = vm.state.await("conflicto") { it.actionError != null && !it.busy }
        assertEquals("El brigadista ya no está disponible", failed.actionError)
        vm.state.await("lista refrescada") { server.requestsTo("/brigadists").size == 2 && it.candidates?.loading == false }
        Unit
    }

    @Test
    fun closeWithoutNoteAndCancelRequiresAReason() = runBlocking {
        server.reply("POST", "/incidents/$id/stage", 200, fixture("command-result.assigned"))
        val vm = loaded()

        vm.cancel("   ")
        assertEquals("Escribe el motivo de la cancelación.", vm.state.value.actionError)
        assertTrue(server.requestsTo("/incidents/$id/stage").isEmpty())

        vm.close("")
        vm.state.await("cerrado") { server.requestsTo("/incidents/$id/stage").size == 1 && !it.busy }
        assertEquals("""{"target":"CLOSED"}""", body("/incidents/$id/stage").toString())

        vm.cancel("  Simulación: falsa alarma ")
        vm.state.await("cancelado") { server.requestsTo("/incidents/$id/stage").size == 2 && !it.busy }
        assertEquals("Simulación: falsa alarma", body("/incidents/$id/stage")["reason"]!!.jsonPrimitive.content)
    }

    @Test
    fun distancesAreReadable() {
        assertEquals("831 m", formatDistance(831.0))
        assertEquals("2.4 km", formatDistance(2_400.0))
    }
}
