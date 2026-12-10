package com.rescuenet.mobile.ui.pairing

import com.rescuenet.core.model.PairingDeviceType
import com.rescuenet.core.network.RescueNetApi
import com.rescuenet.mobile.FakeServer
import com.rescuenet.mobile.await
import com.rescuenet.mobile.fixture
import com.rescuenet.mobile.testScope
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Aprobación de códigos de emparejamiento (H4-E). */
class PairingViewModelTest {
    private val b01 = "00000000-0000-4000-8000-000000000004"
    private val server = FakeServer().apply { reply("GET", "/brigadists", 200, fixture("brigadist-list.near")) }
    private val scope = testScope()

    @After
    fun tearDown() {
        scope.cancel()
        server.close()
    }

    private suspend fun viewModel(): PairingViewModel {
        val vm = PairingViewModel(RescueNetApi(server.url) { "token" }, scope)
        vm.state.await("brigadistas") { it.brigadists.isNotEmpty() }
        return vm
    }

    @Test
    fun aWatchNeedsSixDigitsAndABrigadist() = runBlocking {
        val vm = viewModel()
        vm.setCode("12a34 5678")
        assertEquals("solo dígitos, máximo seis", "123456", vm.state.value.code)
        assertFalse(vm.state.value.canSubmit)
        vm.setBrigadist(b01)
        assertTrue(vm.state.value.canSubmit)
        vm.setCode("1234")
        assertFalse(vm.state.value.canSubmit)
        vm.setCode("123456")
        vm.setDeviceType(PairingDeviceType.TV)
        assertTrue(vm.state.value.canSubmit)
    }

    @Test
    fun approvesAWatchForTheChosenBrigadist() = runBlocking {
        server.reply("POST", "/pairing/approve", 200, fixture("pairing-approved.watch"))
        val vm = viewModel()
        vm.setCode("123456")
        vm.setBrigadist(b01)
        vm.approve()
        val done = vm.state.await("aprobado") { it.approved != null }
        assertEquals("B-01", done.approved!!.brigadist!!.callSign)
        assertEquals("", done.code)
        assertEquals("""{"code":"123456","brigadistId":"$b01"}""", server.requestsTo("/pairing/approve").single().body)
    }

    @Test
    fun aTvIsApprovedWithoutBrigadistAndErrorsAreShown() = runBlocking {
        server.reply("POST", "/pairing/approve", 404, FakeServer.NOT_FOUND)
        val vm = viewModel()
        vm.setBrigadist(b01)
        vm.setDeviceType(PairingDeviceType.TV)
        vm.setCode("654321")
        vm.approve()
        assertEquals("No encontrado", vm.state.await("error") { it.error != null }.error)
        assertEquals("""{"code":"654321"}""", server.requestsTo("/pairing/approve").single().body)
    }
}
