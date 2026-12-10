package com.rescuenet.mobile.ui.create

import com.rescuenet.core.model.GeoPoint
import com.rescuenet.core.model.PriorityCode
import com.rescuenet.core.network.RescueNetApi
import com.rescuenet.mobile.FakeServer
import com.rescuenet.mobile.await
import com.rescuenet.mobile.fixture
import com.rescuenet.mobile.testScope
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Alta de incidente (CU-02). */
class CreateIncidentViewModelTest {
    private val server = FakeServer()
    private val scope = testScope()
    private val id = "00000000-0000-4000-8000-0000000000c1"

    @After
    fun tearDown() {
        scope.cancel()
        server.close()
    }

    private fun viewModel(api: RescueNetApi = RescueNetApi(server.url) { "token" }) = CreateIncidentViewModel(api, scope, newId = { id })

    private fun CreateIncidentViewModel.fill() {
        setType("FIRE")
        setPriority(PriorityCode.HIGH)
        setLocation(GeoPoint(19.4326, -99.1332))
        setDescription("  Simulación: humo en el segundo piso  ")
    }

    private fun body(index: Int): JsonObject = Json.parseToJsonElement(server.requestsTo("/incidents")[index].body).jsonObject

    @Test
    fun incompleteFormIsNotSent() {
        val vm = viewModel()
        vm.setDescription("   ")
        vm.submit()
        val errors = vm.state.value.fieldErrors
        assertEquals(
            setOf(CreateField.TYPE, CreateField.PRIORITY, CreateField.LOCATION, CreateField.DESCRIPTION),
            errors.keys,
        )
        assertTrue(server.requestsTo("/incidents").isEmpty())
        vm.setType("FIRE")
        assertFalse("editar un campo borra su error", CreateField.TYPE in vm.state.value.fieldErrors)
    }

    @Test
    fun limitsMatchTheContract() {
        val base = CreateUiState(typeCode = "FIRE", priority = PriorityCode.LOW, location = GeoPoint(0.0, 0.0), description = "x")
        assertTrue(CreateIncidentViewModel.validate(base).isEmpty())
        assertTrue(CreateField.DESCRIPTION in CreateIncidentViewModel.validate(base.copy(description = "x".repeat(501))))
        assertTrue(CreateField.REFERENCE in CreateIncidentViewModel.validate(base.copy(reference = "x".repeat(201))))
        assertTrue(CreateField.LOCATION in CreateIncidentViewModel.validate(base.copy(location = GeoPoint(91.0, 0.0))))
    }

    @Test
    fun createsWithTheClientIdAndOpensTheNewIncident() = runBlocking {
        server.reply("POST", "/incidents", 201, fixture("incident-detail.registered"))
        val vm = viewModel()
        vm.fill()
        vm.submit()
        val done = vm.state.await("creado") { it.createdId != null }
        assertEquals("00000000-0000-4000-8000-000000000005", done.createdId)
        val sent = body(0)
        assertEquals(id, sent["id"]!!.jsonPrimitive.content)
        assertEquals("Simulación: humo en el segundo piso", sent["description"]!!.jsonPrimitive.content)
        assertFalse("sin referencia no se envía", "reference" in sent["location"]!!.jsonObject)
    }

    @Test
    fun serverValidationMarksFieldsAndARetryReusesTheSameId() = runBlocking {
        server.reply("POST", "/incidents", 400, fixture("problem.validation-failed"))
        val vm = viewModel()
        vm.fill()
        vm.setReference("Frente a la entrada")
        vm.submit()
        val rejected = vm.state.await("rechazado") { !it.busy && it.error != null }
        assertEquals(setOf(CreateField.DESCRIPTION), rejected.fieldErrors.keys)
        assertEquals("el formulario se conserva", "Frente a la entrada", rejected.reference)

        server.reply("POST", "/incidents", 200, fixture("incident-detail.registered"))
        vm.setDescription("Simulación: corregida")
        vm.submit()
        vm.state.await("creado") { it.createdId != null }
        assertEquals(body(0)["id"], body(1)["id"])
    }

    @Test
    fun withoutNetworkTheFormIsKeptForRetry() = runBlocking {
        val vm = viewModel(RescueNetApi("http://127.0.0.1:9") { "token" })
        vm.fill()
        vm.submit()
        val failed = vm.state.await("sin red") { !it.busy && it.error != null }
        assertTrue(failed.error!!.startsWith("No se pudo registrar"))
        assertEquals(null, failed.createdId)
        assertEquals("FIRE", failed.typeCode)
    }
}
