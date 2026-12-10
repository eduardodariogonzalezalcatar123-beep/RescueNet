package com.rescuenet.core.network

import com.rescuenet.core.model.Problem
import com.rescuenet.core.model.RescueNetJson
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerializationException
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.TimeUnit

/** Resultado de una petición REST sin tipo: código HTTP y cuerpo, o error de red. */
sealed interface RestResult {
    data class Response(val status: Int, val body: String) : RestResult {
        val isSuccessful: Boolean get() = status in 200..299
    }

    data class NetworkError(val message: String) : RestResult
}

/** Métodos HTTP que usa la API /api/v1 (docs/06). */
enum class HttpMethod { GET, POST, PUT, PATCH }

/**
 * Cliente REST sobre OkHttp para la API /api/v1 (docs/06, ADR-002).
 * No lanza excepciones de red ni de formato: las devuelve como [ApiError].
 *
 * @param tokenProvider token de sesión vigente (ADR-004), o null sin sesión.
 */
class RestClient internal constructor(
    serverUrl: String,
    private val http: OkHttpClient,
    private val tokenProvider: () -> String?,
) {
    /** OkHttp queda oculto: las apps no dependen de él (igual que de Socket.IO). */
    constructor(serverUrl: String, tokenProvider: () -> String? = { null }) :
        this(serverUrl, defaultHttpClient(), tokenProvider)

    private val apiBase = serverUrl.trimEnd('/') + "/api/v1"

    /** Llamada con tipo: codifica [body] con [bodySerializer] y decodifica la respuesta con [responseSerializer]. */
    suspend fun <B, T> call(
        method: HttpMethod,
        path: String,
        responseSerializer: KSerializer<T>,
        body: B? = null,
        bodySerializer: KSerializer<B>? = null,
    ): ApiResult<T> {
        val json = if (body != null && bodySerializer != null) RescueNetJson.encodeToString(bodySerializer, body) else null
        return when (val raw = send(method, path, json)) {
            is RestResult.NetworkError -> ApiResult.Failure(ApiError.Network(raw.message))
            is RestResult.Response -> decode(raw, responseSerializer)
        }
    }

    /** Llamada cuya respuesta no tiene cuerpo (204), p. ej. el logout. */
    suspend fun <B> callNoContent(
        method: HttpMethod,
        path: String,
        body: B? = null,
        bodySerializer: KSerializer<B>? = null,
    ): ApiResult<Unit> {
        val json = if (body != null && bodySerializer != null) RescueNetJson.encodeToString(bodySerializer, body) else null
        return when (val raw = send(method, path, json)) {
            is RestResult.NetworkError -> ApiResult.Failure(ApiError.Network(raw.message))
            is RestResult.Response ->
                if (raw.isSuccessful) ApiResult.Success(Unit, raw.status) else ApiResult.Failure(errorOf(raw))
        }
    }

    /** POST sin tipo: la verificación VT-03 y las respuestas que dependen del código (emparejamiento). */
    suspend fun postJson(path: String, json: String): RestResult = send(HttpMethod.POST, path, json)

    private suspend fun send(method: HttpMethod, path: String, json: String?): RestResult = withContext(Dispatchers.IO) {
        val requestBody = json?.toRequestBody(JSON)
        val request = Request.Builder()
            .url(apiBase + path)
            .method(method.name, requestBody ?: if (method == HttpMethod.GET) null else EMPTY_JSON.toRequestBody(JSON))
            .apply { tokenProvider()?.let { header("Authorization", "Bearer $it") } }
            .build()
        try {
            http.newCall(request).execute().use { response -> RestResult.Response(response.code, response.body.string()) }
        } catch (error: IOException) {
            RestResult.NetworkError(error.message ?: error.javaClass.simpleName)
        }
    }

    internal fun <T> decode(raw: RestResult.Response, serializer: KSerializer<T>): ApiResult<T> {
        if (!raw.isSuccessful) return ApiResult.Failure(errorOf(raw))
        return try {
            ApiResult.Success(RescueNetJson.decodeFromString(serializer, raw.body), raw.status)
        } catch (error: SerializationException) {
            ApiResult.Failure(ApiError.Unexpected(raw.status, "Respuesta fuera de contrato: ${error.message}"))
        } catch (error: IllegalArgumentException) {
            ApiResult.Failure(ApiError.Unexpected(raw.status, "Respuesta fuera de contrato: ${error.message}"))
        }
    }

    internal companion object {
        val JSON = "application/json; charset=utf-8".toMediaType()
        const val EMPTY_JSON = "{}"

        fun defaultHttpClient(): OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(5, TimeUnit.SECONDS)
            .readTimeout(10, TimeUnit.SECONDS)
            .build()

        /** Un error HTTP es un problem+json si se puede leer como tal; si no, inesperado. */
        fun errorOf(raw: RestResult.Response): ApiError = try {
            ApiError.Server(RescueNetJson.decodeFromString(Problem.serializer(), raw.body))
        } catch (error: SerializationException) {
            ApiError.Unexpected(raw.status, raw.body.take(200))
        } catch (error: IllegalArgumentException) {
            ApiError.Unexpected(raw.status, raw.body.take(200))
        }
    }
}
