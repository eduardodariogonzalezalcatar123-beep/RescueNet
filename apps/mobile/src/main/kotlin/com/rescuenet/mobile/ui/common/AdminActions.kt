package com.rescuenet.mobile.ui.common

import com.rescuenet.core.model.Stage

/**
 * Qué botones ofrece el detalle según la etapa (E1 §4, CU-05, CU-07, CU-08).
 * Solo decide qué mostrar: la regla la aplica el servidor (máquina de estados del
 * backend), que rechaza con INVALID_TRANSITION cualquier otro intento.
 */
object AdminActions {
    fun canAssign(stage: Stage) = stage == Stage.REGISTERED || stage == Stage.REJECTED
    fun canClose(stage: Stage) = stage == Stage.CONTROLLED
    fun canCancel(stage: Stage) = stage.isActive

    /** CU-06: descripción y prioridad, mientras no esté cerrado ni cancelado. */
    fun canEdit(stage: Stage) = stage.isActive
}
