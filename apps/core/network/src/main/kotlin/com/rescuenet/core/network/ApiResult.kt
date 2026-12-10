package com.rescuenet.core.network

import com.rescuenet.core.model.Problem
import com.rescuenet.core.model.ProblemCode

/** Resultado de una llamada a la API con tipo: el valor o un error que la interfaz sabe explicar. */
sealed interface ApiResult<out T> {
    data class Success<T>(val value: T, val status: Int) : ApiResult<T>

    data class Failure(val error: ApiError) : ApiResult<Nothing>
}

/** Por qué falló una llamada. */
sealed interface ApiError {
    /** El servidor respondió con un problem+json (RFC 9457): error de negocio o de validación. */
    data class Server(val problem: Problem) : ApiError {
        val code: ProblemCode get() = problem.code
    }

    /** No hubo respuesta: servidor apagado, IP equivocada, red local bloqueada… */
    data class Network(val message: String) : ApiError

    /** Hubo respuesta, pero no con la forma del contrato (versión distinta, proxy, error interno). */
    data class Unexpected(val status: Int, val message: String) : ApiError
}

/** El valor, o null si falló. */
fun <T> ApiResult<T>.valueOrNull(): T? = (this as? ApiResult.Success)?.value

/** La sesión ya no vale (expiró o se cerró en otro sitio): la app debe volver al login. */
val ApiError.isSessionLost: Boolean
    get() = this is ApiError.Server && code == ProblemCode.UNAUTHENTICATED

/** Transforma el valor de un éxito; un fallo queda igual. */
inline fun <T, R> ApiResult<T>.map(transform: (T) -> R): ApiResult<R> = when (this) {
    is ApiResult.Success -> ApiResult.Success(transform(value), status)
    is ApiResult.Failure -> this
}
