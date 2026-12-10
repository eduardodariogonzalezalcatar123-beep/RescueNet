package com.rescuenet.mobile.ui.directory

import androidx.lifecycle.ViewModel
import com.rescuenet.core.model.Directory
import com.rescuenet.core.network.ApiResult
import com.rescuenet.core.network.RescueNetApi
import com.rescuenet.mobile.ui.common.describe
import com.rescuenet.mobile.ui.mainScope
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class DirectoryUiState(
    val loading: Boolean = true,
    val directory: Directory? = null,
    val error: String? = null,
)

/** Directorio público de emergencias (CU-20, RF-72): solo consulta. */
class DirectoryViewModel(private val api: RescueNetApi, scope: CoroutineScope = mainScope()) : ViewModel(scope) {
    private val scope = scope
    private val _state = MutableStateFlow(DirectoryUiState())
    val state: StateFlow<DirectoryUiState> = _state.asStateFlow()

    init {
        load()
    }

    fun load() {
        _state.value = _state.value.copy(loading = true, error = null)
        scope.launch {
            _state.value = when (val result = api.directory()) {
                is ApiResult.Success -> DirectoryUiState(loading = false, directory = result.value)
                is ApiResult.Failure -> _state.value.copy(loading = false, error = describe(result.error))
            }
        }
    }
}
