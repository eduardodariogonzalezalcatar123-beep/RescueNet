package com.rescuenet.mobile.ui.detail

import com.rescuenet.core.model.Stage
import com.rescuenet.core.network.RescueNetApi
import com.rescuenet.mobile.FakeServer
import com.rescuenet.mobile.await
import com.rescuenet.mobile.fixture
import com.rescuenet.mobile.testScope
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Detalle y bitácora (CU-04), recargados cuando el tiempo real trae una versión nueva. */
class IncidentDetailViewModelTest {
    private val id = "00000000-0000-4000-8000-000000000005"
    private val server = FakeServer().apply {
        reply("GET", "/incidents/$id", 200, fixture("incident-detail.closed"))
        reply("GET", "/incidents/$id/events", 200, fixture("incident-events.closed"))
    }
    private val scope = testScope()
    private val liveVersion = MutableStateFlow<Int?>(null)

    @After
    fun tearDown() {
        scope.cancel()
        server.close()
    }

    private fun viewModel() = IncidentDetailViewModel(id, RescueNetApi(server.url) { "token" }, liveVersion, scope)

    @Test
    fun loadsDetailTimingsAndEventLog() = runBlocking {
        val loaded = viewModel().state.await("cargado") { it.detail != null && !it.loading }
        assertEquals(Stage.CLOSED, loaded.detail!!.stage)
        assertEquals(11, loaded.events.size)
        assertTrue(loaded.detail!!.timings.totalSeconds != null)
    }

    @Test
    fun reloadsOnlyWhenALiveEventIsNewer() = runBlocking {
        val vm = viewModel()
        vm.state.await("cargado") { it.detail != null && !it.loading }
        assertEquals(1, server.requestsTo("/incidents/$id").size)

        liveVersion.value = 10 // la misma versión que ya se muestra
        Thread.sleep(200)
        assertEquals(1, server.requestsTo("/incidents/$id").size)

        liveVersion.value = 11 // un cambio posterior
        vm.state.await("recargado") { server.requestsTo("/incidents/$id").size == 2 && !it.loading }
        Unit
    }

    @Test
    fun anErrorCanBeRetried() = runBlocking {
        server.reply("GET", "/incidents/$id", 404, FakeServer.NOT_FOUND)
        val vm = viewModel()
        assertEquals("No encontrado", vm.state.await("error") { it.error != null }.error)
        server.reply("GET", "/incidents/$id", 200, fixture("incident-detail.closed"))
        vm.refresh()
        vm.state.await("cargado") { it.detail != null }
        Unit
    }
}
