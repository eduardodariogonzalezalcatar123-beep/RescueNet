package com.rescuenet.mobile.ui.create

import androidx.lifecycle.ViewModel
import com.rescuenet.core.model.GeoPoint
import com.rescuenet.core.model.IncidentCreate
import com.rescuenet.core.model.IncidentLocation
import com.rescuenet.core.model.PriorityCode
import com.rescuenet.core.network.ApiError
import com.rescuenet.core.network.ApiResult
import com.rescuenet.core.network.RescueNetApi
import com.rescuenet.mobile.ui.common.describe
import com.rescuenet.mobile.ui.mainScope
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.util.UUID

enum class CreateField { TYPE, PRIORITY, LOCATION, DESCRIPTION, REFERENCE }

data class CreateUiState(
    val typeCode: String? = null,
    val priority: PriorityCode? = null,
    val location: GeoPoint? = null,
    val description: String = "",
    val reference: String = "",
    val busy: Boolean = false,
    val fieldErrors: Map<CreateField, String> = emptyMap(),
    /** Error general (red, servidor): el formulario se conserva para reintentar (CU-02 6b). */
    val error: String? = null,
    /** Id del incidente ya registrado: la pantalla abre su detalle. */
    val createdId: String? = null,
)

/**
 * Alta de incidente (CU-02). El id se genera al abrir el formulario y se reutiliza
 * en cada reintento: si la primera respuesta se perdió, el servidor no duplica (D-01).
 * Las validaciones repiten las del contrato para avisar antes de enviar; las del
 * servidor siguen siendo las que valen.
 */
class CreateIncidentViewModel(
    private val api: RescueNetApi,
    scope: CoroutineScope = mainScope(),
    private val newId: () -> String = { UUID.randomUUID().toString() },
) : ViewModel(scope) {

    private val scope = scope
    private val incidentId = newId()
    private val _state = MutableStateFlow(CreateUiState())
    val state: StateFlow<CreateUiState> = _state.asStateFlow()

    fun setType(code: String) = edit(CreateField.TYPE) { it.copy(typeCode = code) }
    fun setPriority(priority: PriorityCode) = edit(CreateField.PRIORITY) { it.copy(priority = priority) }
    fun setLocation(point: GeoPoint) = edit(CreateField.LOCATION) { it.copy(location = point) }
    fun setDescription(text: String) = edit(CreateField.DESCRIPTION) { it.copy(description = text) }
    fun setReference(text: String) = edit(CreateField.REFERENCE) { it.copy(reference = text) }

    private fun edit(field: CreateField, change: (CreateUiState) -> CreateUiState) =
        _state.update { change(it).copy(fieldErrors = it.fieldErrors - field, error = null) }

    fun submit() {
        val current = _state.value
        if (current.busy || current.createdId != null) return
        val errors = validate(current)
        if (errors.isNotEmpty()) {
            _state.update { it.copy(fieldErrors = errors, error = "Revisa los campos marcados.") }
            return
        }
        val request = IncidentCreate(
            id = incidentId,
            typeCode = current.typeCode!!,
            priorityCode = current.priority!!,
            description = current.description.trim(),
            location = IncidentLocation(
                current.location!!.latitude,
                current.location.longitude,
                current.reference.trim().ifEmpty { null },
            ),
        )
        _state.update { it.copy(busy = true, error = null) }
        scope.launch {
            when (val result = api.createIncident(request)) {
                is ApiResult.Success -> _state.update { it.copy(busy = false, createdId = result.value.id) }
                is ApiResult.Failure -> _state.update {
                    it.copy(busy = false, fieldErrors = serverFieldErrors(result.error), error = failureMessage(result.error))
                }
            }
        }
    }

    private fun failureMessage(error: ApiError): String =
        if (error is ApiError.Network) "No se pudo registrar: ${describe(error)} El formulario se conserva para reintentar." else describe(error)

    companion object {
        const val DESCRIPTION_MAX = 500
        const val REFERENCE_MAX = 200

        fun validate(state: CreateUiState): Map<CreateField, String> = buildMap {
            if (state.typeCode == null) put(CreateField.TYPE, "Elige el tipo.")
            if (state.priority == null) put(CreateField.PRIORITY, "Elige la prioridad.")
            val location = state.location
            if (location == null) {
                put(CreateField.LOCATION, "Toca el mapa para fijar la ubicación.")
            } else if (location.latitude !in -90.0..90.0 || location.longitude !in -180.0..180.0) {
                put(CreateField.LOCATION, "Coordenadas fuera de rango.")
            }
            val description = state.description.trim()
            if (description.isEmpty()) put(CreateField.DESCRIPTION, "Escribe una descripción.")
            if (description.length > DESCRIPTION_MAX) put(CreateField.DESCRIPTION, "Máximo $DESCRIPTION_MAX caracteres.")
            if (state.reference.trim().length > REFERENCE_MAX) put(CreateField.REFERENCE, "Máximo $REFERENCE_MAX caracteres.")
        }

        /** Errores por campo del problem+json (VALIDATION_FAILED), si los hay. */
        fun serverFieldErrors(error: ApiError): Map<CreateField, String> {
            val problems = (error as? ApiError.Server)?.problem?.errors ?: return emptyMap()
            return problems.mapNotNull { problem ->
                val field = when {
                    problem.path.startsWith("location.reference") -> CreateField.REFERENCE
                    problem.path.startsWith("location") -> CreateField.LOCATION
                    problem.path.startsWith("description") -> CreateField.DESCRIPTION
                    problem.path.startsWith("typeCode") -> CreateField.TYPE
                    problem.path.startsWith("priorityCode") -> CreateField.PRIORITY
                    else -> null
                }
                field?.let { it to problem.message }
            }.toMap()
        }
    }
}
