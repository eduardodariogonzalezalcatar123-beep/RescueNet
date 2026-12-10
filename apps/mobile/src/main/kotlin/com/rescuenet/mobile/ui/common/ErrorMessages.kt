package com.rescuenet.mobile.ui.common

import com.rescuenet.core.model.ProblemCode
import com.rescuenet.core.network.ApiError

/**
 * Texto para el usuario a partir de un error de la API. Los títulos del servidor
 * ya vienen en español (docs/06 §3); aquí se agregan las pistas para la demo.
 */
fun describe(error: ApiError): String = when (error) {
    is ApiError.Network ->
        "Sin respuesta del servidor. Revisa la IP y el puerto, que el teléfono esté en la misma red " +
            "y que el servidor esté encendido."
    is ApiError.Unexpected ->
        "El servidor respondió algo inesperado (HTTP ${error.status}). ¿Es un servidor de RescueNet?"
    is ApiError.Server -> when (error.code) {
        ProblemCode.RATE_LIMITED -> "Demasiados intentos. Espera un momento y vuelve a intentarlo."
        ProblemCode.VALIDATION_FAILED ->
            error.problem.errors?.firstOrNull()?.message ?: error.problem.detail ?: error.problem.title
        else -> listOfNotNull(error.problem.title, error.problem.detail).joinToString(". ")
    }
}

/** Mensaje si falta el permiso de red local (Android 17, hallazgo de H1). */
const val LOCAL_NETWORK_DENIED =
    "Sin el permiso de red local, Android bloquea la conexión con el servidor. Concédelo en " +
        "Ajustes > Aplicaciones > RescueNet Admin > Permisos > Dispositivos cercanos."
