package com.rescuenet.core.model

import kotlinx.serialization.json.Json

/**
 * Configuración JSON común a las tres apps.
 * Ignora campos desconocidos al leer, para que una versión nueva del servidor
 * que añade campos no rompa apps ya instaladas.
 */
val RescueNetJson: Json = Json {
    ignoreUnknownKeys = true
    // Los campos opcionales nulos no se envían: el contrato prohíbe `null` donde no lo admite
    // (p. ej. LocationReport.accuracyM) y rechaza campos desconocidos.
    explicitNulls = false
}
