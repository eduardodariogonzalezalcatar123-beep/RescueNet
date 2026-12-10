package com.rescuenet.core.sync

import com.rescuenet.core.model.OperationsSnapshot
import com.rescuenet.core.model.RescueNetJson
import com.rescuenet.core.model.RtBrigadistChanged
import com.rescuenet.core.model.RtBrigadistLocation
import com.rescuenet.core.model.RtIncidentChanged
import com.rescuenet.core.model.RtIncidentRegistered
import com.rescuenet.core.model.RtMissionAssigned
import com.rescuenet.core.model.RtMissionChanged
import com.rescuenet.core.model.RtMissionEnded
import com.rescuenet.core.model.RtSupportEvent
import com.rescuenet.core.model.SupportRequest
import com.rescuenet.core.model.Stage
import com.rescuenet.core.model.WatchSnapshot
import kotlinx.serialization.KSerializer
import java.io.File

/** Datos de prueba a partir de los ejemplos reales del servidor (shared/fixtures). */
object Samples {
    private val dir = File(System.getProperty("rescuenet.fixturesDir") ?: error("Falta rescuenet.fixturesDir"))

    private fun <T> read(name: String, serializer: KSerializer<T>): T =
        RescueNetJson.decodeFromString(serializer, File(dir, "$name.json").readText())

    val snapshot: OperationsSnapshot get() = read("operations-snapshot.admin", OperationsSnapshot.serializer())
    val registered: RtIncidentRegistered get() = read("rt.incident-registered", RtIncidentRegistered.serializer())
    val assigned: RtIncidentChanged get() = read("rt.incident-changed.assigned", RtIncidentChanged.serializer())
    val brigadistChanged: RtBrigadistChanged get() = read("rt.brigadist-changed", RtBrigadistChanged.serializer())
    val location: RtBrigadistLocation get() = read("rt.brigadist-location", RtBrigadistLocation.serializer())

    val watchSnapshot: WatchSnapshot get() = read("watch-snapshot.on-mission", WatchSnapshot.serializer())
    val missionAssigned: RtMissionAssigned get() = read("rt.mission-assigned", RtMissionAssigned.serializer())
    val missionChanged: RtMissionChanged get() = read("rt.mission-changed", RtMissionChanged.serializer())
    val missionEnded: RtMissionEnded get() = read("rt.mission-ended", RtMissionEnded.serializer())
    val supportPending: SupportRequest get() = read("support-request.pending", SupportRequest.serializer())
    val supportResolved: RtSupportEvent get() = read("rt.support-resolved", RtSupportEvent.serializer())

    /** Un snapshot vacío con la hora dada. */
    fun emptySnapshot(serverTime: String = "2026-12-09T12:00:00.000Z") =
        OperationsSnapshot(serverTime, emptyList(), emptyList(), emptyList())

    /** El evento de alta con otra versión, etapa o id. */
    fun incidentEvent(version: Int, stage: Stage = Stage.REGISTERED, id: String? = null): RtIncidentChanged {
        val base = assigned
        val incident = base.incident.copy(version = version, stage = stage, id = id ?: base.incident.id)
        return base.copy(incident = incident)
    }
}
