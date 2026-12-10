package com.rescuenet.core.model

import org.junit.Assert.assertEquals
import org.junit.Test

class HealthResponseTest {
    @Test
    fun decodesServerResponse() {
        val body = """{"status":"ok","serverTime":"2026-12-09T18:42:07.512Z"}"""
        val health = RescueNetJson.decodeFromString(HealthResponse.serializer(), body)
        assertEquals("ok", health.status)
        assertEquals("2026-12-09T18:42:07.512Z", health.serverTime)
    }

    @Test
    fun ignoresUnknownFields() {
        val body = """{"status":"ok","serverTime":"2026-12-09T18:42:07.512Z","extra":1}"""
        val health = RescueNetJson.decodeFromString(HealthResponse.serializer(), body)
        assertEquals("ok", health.status)
    }
}

class LocationReportTest {
    @Test
    fun omitsNullAccuracyWhenEncoding() {
        val report = LocationReport(19.4326, -99.1332, null, LocationSource.SIMULATED, "2026-12-09T23:20:00Z")
        assertEquals(
            """{"latitude":19.4326,"longitude":-99.1332,"source":"SIMULATED","recordedAt":"2026-12-09T23:20:00Z"}""",
            RescueNetJson.encodeToString(LocationReport.serializer(), report),
        )
    }
}
