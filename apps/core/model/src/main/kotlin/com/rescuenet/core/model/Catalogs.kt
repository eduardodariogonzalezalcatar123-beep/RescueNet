package com.rescuenet.core.model

import kotlinx.serialization.Serializable

// GET /catalogs. Espejo de shared/contracts/catalogs.ts (R-06).

@Serializable
data class Catalogs(
    val incidentTypes: List<IncidentTypeItem>,
    val priorityLevels: List<PriorityLevelItem>,
    val stages: List<StageItem>,
    val rejectionReasons: List<CatalogItem>,
    val supportTypes: List<CatalogItem>,
)

@Serializable
data class CatalogItem(val code: String, val label: String)

@Serializable
data class IncidentTypeItem(val code: String, val label: String, val iconKey: String)

@Serializable
data class PriorityLevelItem(
    val code: PriorityCode,
    val label: String,
    /** 4 = CRITICAL, la más urgente; ordena la lista (CU-03). */
    val rank: Int,
    /** Color "#RRGGBB". */
    val colorHex: String,
)

@Serializable
data class StageItem(val code: Stage, val label: String, val active: Boolean)
