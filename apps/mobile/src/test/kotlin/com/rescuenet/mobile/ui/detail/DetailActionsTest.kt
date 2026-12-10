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
import kotlinx.serialization.json.JsonArray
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

    private val problemVersion = """{"type":"/problems/version-mismatch","title":"El incidente cambió desde que lo cargaste","status":409,"code":"VERSION_MISMATCH"}"""

    @Test
    fun editSendsOnlyWhatChangedWithTheShownVersion() = runBlocking {
        server.reply("PATCH", "/incidents/$id", 200, fixture("incident-detail.registered"))
        val vm = loaded()
        vm.edit("  Simulación: humo visible en el segundo piso de un edificio de oficinas ", com.rescuenet.core.model.PriorityCode.CRITICAL)
        val done = vm.state.await("guardado") { !it.busy && it.done == 1 }
        assertNull(done.actionError)
        assertEquals("""{"priorityCode":"CRITICAL","expectedVersion":1}""", server.requestsTo("/incidents/$id").last { it.method == "PATCH" }.body)

        vm.edit("Simulación: humo y llamas", com.rescuenet.core.model.PriorityCode.HIGH)
        vm.state.await("guardado 2") { !it.busy && it.done == 2 }
        assertEquals("""{"description":"Simulación: humo y llamas","expectedVersion":1}""", server.requestsTo("/incidents/$id").last { it.method == "PATCH" }.body)
    }

    @Test
    fun editRejectsEmptyOrUnchangedAndReportsAStaleVersion() = runBlocking {
        val vm = loaded()
        val detail = vm.state.value.detail!!
        vm.edit("   ", detail.priorityCode)
        assertEquals("La descripción no puede quedar vacía.", vm.state.value.actionError)
        vm.edit(detail.description, detail.priorityCode)
        assertEquals("No hay cambios que guardar.", vm.state.value.actionError)
        assertTrue(server.requestsTo("/incidents/$id").none { it.method == "PATCH" })

        server.reply("PATCH", "/incidents/$id", 409, problemVersion)
        val loads = server.requestsTo("/incidents/$id").count { it.method == "GET" }
        vm.edit("Simulación: otro texto", detail.priorityCode)
        val failed = vm.state.await("conflicto") { !it.busy && it.actionError != null }
        assertEquals("El incidente cambió desde que lo cargaste", failed.actionError)
        assertEquals(0, failed.done)
        vm.state.await("recargado con los datos vigentes") { server.requestsTo("/incidents/$id").count { r -> r.method == "GET" } > loads && !it.loading }
        Unit
    }

    @Test
    fun aNoteKeepsItsIdWhenRetriedAndGetsANewOneAfterSaving() = runBlocking {
        server.reply("POST", "/incidents/$id/notes", 503, "")
        val vm = loaded()
        vm.addNote("   ")
        assertEquals("Escribe la nota.", vm.state.value.actionError)
        vm.addNote("Simulación: se solicitó ventilar el área")
        vm.state.await("falló") { !it.busy && it.actionError != null }
        server.reply("POST", "/incidents/$id/notes", 201, noteEvent())
        vm.addNote("Simulación: se solicitó ventilar el área")
        vm.state.await("guardada") { !it.busy && it.done == 1 }
        val ids = server.requestsTo("/incidents/$id/notes").map { Json.parseToJsonElement(it.body).jsonObject["id"]!!.jsonPrimitive.content }
        assertEquals("el reintento usa el mismo id (P-02)", 1, ids.distinct().size)
        vm.addNote("Simulación: otra nota")
        vm.state.await("guardada 2") { !it.busy && it.done == 2 }
        assertEquals(2, server.requestsTo("/incidents/$id/notes").map { Json.parseToJsonElement(it.body).jsonObject["id"]!!.jsonPrimitive.content }.distinct().size)
    }

    @Test
    fun resolvingASupportSendsTheNoteAndShowsItAttended() = runBlocking {
        val supportId = "00000000-0000-4000-8000-000000000009"
        server.reply("GET", "/incidents/$id", 200, fixture("incident-detail.closed"))
        server.reply("POST", "/support-requests/$supportId/resolve", 200, fixture("support-request.resolved"))
        val vm = loaded()
        vm.resolveSupport(supportId, "  Simulación: se coordinó por radio ")
        vm.state.await("atendida") { !it.busy && it.done == 1 }
        assertEquals("""{"note":"Simulación: se coordinó por radio"}""", server.requestsTo("/support-requests/$supportId/resolve").single().body)
        vm.resolveSupport(supportId, "   ")
        vm.state.await("sin nota") { !it.busy && it.done == 2 }
        assertEquals("{}", server.requestsTo("/support-requests/$supportId/resolve").last().body)
    }

    /** El NOTE_ADDED real de la bitácora de ejemplo: lo que responde POST /notes. */
    private fun noteEvent(): String = (Json.parseToJsonElement(fixture("incident-events.closed")).jsonObject["items"] as JsonArray)
        .last { it.jsonObject["eventType"]!!.jsonPrimitive.content == "NOTE_ADDED" }.toString()

    @Test
    fun buttonsFollowTheStage() {
        assertTrue(AdminActions.canAssign(Stage.REGISTERED) && AdminActions.canAssign(Stage.REJECTED))
        assertFalse(AdminActions.canAssign(Stage.ASSIGNED))
        assertTrue(AdminActions.canClose(Stage.CONTROLLED))
        assertFalse(AdminActions.canClose(Stage.ON_SITE))
        assertTrue(AdminActions.canCancel(Stage.EN_ROUTE))
        assertFalse(AdminActions.canCancel(Stage.CLOSED))
        assertTrue(AdminActions.canEdit(Stage.ON_SITE))
        assertFalse(AdminActions.canEdit(Stage.CANCELLED))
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
