package com.rescuenet.core.model

import kotlinx.serialization.Serializable

/** Fuente oficial de un contenido de consulta (openapi: SourceRef). */
@Serializable
data class SourceRef(val title: String, val url: String)

@Serializable
data class DirectoryEntry(val name: String, val number: String, val notes: String? = null)

/**
 * GET /reference/directory (CU-20, RF-72). Solo consulta: la app muestra los números
 * como texto y nunca marca (RNF-10).
 */
@Serializable
data class Directory(val items: List<DirectoryEntry>, val sources: List<SourceRef>)
