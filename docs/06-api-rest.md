# E6 — Contratos REST

**Fase:** 1 · Análisis y arquitectura
**Estado:** Aprobado (2026-12-09), incluidas las decisiones R-01…R-09 de §9
**Depende de:** [E2](02-casos-de-uso.md), [E4](04-arquitectura.md) (ADR-002, 004, 007, 010), [E5](05-modelo-er.md)
**Contrato formal:** [`api/openapi.yaml`](api/openapi.yaml) (OpenAPI 3.1)

Este documento explica el contrato. **La fuente de verdad es `openapi.yaml`.**
Si hay diferencias, manda el YAML y este documento se corrige.

---

## 1. Convenciones

| Tema | Convención | Motivo |
|---|---|---|
| Base | `http://<servidor>:3000/api/v1` | El prefijo `/v1` permite cambios incompatibles futuros sin romper apps instaladas |
| Formato | JSON, propiedades en **camelCase** | Natural en TypeScript y en `kotlinx.serialization` |
| Fechas | ISO 8601 en UTC, asignadas por el servidor (RF-62) | La única excepción es `recordedAt` de la ubicación, que es la hora del dispositivo y solo es informativa |
| Identificadores | UUID | El cliente genera los de incidentes y notas (D-01) |
| Valores enumerados | Códigos en inglés en MAYÚSCULAS (`ON_SITE`) | Etiquetas en español en `GET /catalogs` |
| Autenticación | `Authorization: Bearer <token>` | ADR-004 |
| Errores | **Problem Details, RFC 9457** (`application/problem+json`) con un `code` estable | Estándar HTTP; el `code` permite a las apps decidir qué mostrar sin interpretar textos |
| Hora del servidor | `serverTime` en fotos iniciales y resultados de comandos | Corrección de desfase de reloj (ADR-011) |
| Paginación | `limit` + `cursor` opaco, solo en `GET /incidents` | El resto de listas son pequeñas (RNF-17) |
| Validación | Cuerpos con `additionalProperties: false`: los campos desconocidos se rechazan | RNF-06; detecta errores de cliente pronto |

## 2. Mapa de endpoints

**Roles:** A = ADMIN (smartphone) · B = BRIGADIST (reloj) · D = DISPLAY (TV) · — = sin sesión

### 2.1 Sistema, acceso y catálogos

| Método y ruta | Roles | CU | Qué hace |
|---|---|---|---|
| `GET /health` | — | — | Estado y hora del servidor. La usan la prueba de red y Docker |
| `POST /auth/login` | — | CU-01 | Usuario y contraseña del administrador |
| `POST /auth/logout` | A B D | — | Revoca la sesión actual |
| `GET /me` | A B D | — | Quién soy |
| `POST /pairing` | — | CU-01, CU-17 | El reloj o la TV pide un código |
| `POST /pairing/{id}/claim` | — (con `pollSecret`) | CU-01, CU-17 | El dispositivo consulta si fue aprobado y recoge su token |
| `POST /pairing/approve` | A | CU-01, CU-17 | El administrador aprueba el código y, si es un reloj, elige el brigadista |
| `GET /catalogs` | A B D | — | Tipos, prioridades, etapas, motivos y tipos de apoyo, con etiquetas |

### 2.2 Fotos iniciales (ADR-002)

| Método y ruta | Roles | Uso |
|---|---|---|
| `GET /snapshot/operations` | A D | Al arrancar y al reconectar: incidentes activos, brigadistas y apoyos pendientes, todo en **una** petición |
| `GET /me/mission` | B | Al arrancar y al reconectar el reloj: disponibilidad propia y misión activa |

### 2.3 Incidentes

| Método y ruta | Roles | CU |
|---|---|---|
| `GET /incidents` | A D | CU-03 |
| `POST /incidents` | A | CU-02 |
| `GET /incidents/{id}` | A D, B (solo el propio) | CU-04 |
| `PATCH /incidents/{id}` | A | CU-06 |
| `GET /incidents/{id}/events` | A | CU-04 (bitácora) |
| `POST /incidents/{id}/notes` | A | P-02 |
| `GET /incidents/{id}/track` | A | RF-33 (C) |

### 2.4 Ciclo operativo (módulo `dispatch`)

| Método y ruta | Roles | CU |
|---|---|---|
| `POST /incidents/{id}/assignment` | A | CU-05 |
| `POST /incidents/{id}/stage` | B (`ACCEPTED`, `REJECTED`, `EN_ROUTE`, `ON_SITE`, `CONTROLLED`) · A (`CLOSED`, `CANCELLED`) | CU-07, 08, 11, 12, 13 |

**Por qué un solo endpoint `stage` para siete acciones:** todas son transiciones
de la misma máquina de estados (M-05). Un único punto de entrada asegura que
**todas** pasen por la misma validación de transición, permisos e idempotencia
(ADR-010). El cuerpo es una **unión discriminada** por `target`: rechazar exige
`reason` del catálogo, cancelar exige `reason` en texto libre y cerrar admite
`note`.

### 2.5 Brigadistas y "yo"

| Método y ruta | Roles | CU |
|---|---|---|
| `GET /brigadists` | A D | CU-05 (con `nearLat`/`nearLon` añade la distancia, RF-14), CU-18 |
| `PUT /me/availability` | B | CU-16 |
| `POST /me/location` | B | CU-14 |

### 2.6 Apoyo y referencia

| Método y ruta | Roles | CU |
|---|---|---|
| `POST /incidents/{id}/support-requests` | B (con misión activa) | CU-15 |
| `GET /support-requests` | A D | CU-09, CU-19 |
| `POST /support-requests/{id}/resolve` | A | CU-09 |
| `GET /reference/directory` | A D | CU-20 |
| `GET /reference/guides` | A D | CU-20 (C) |

## 3. Errores

Formato (RFC 9457):

```json
{
  "type": "/problems/brigadist-unavailable",
  "title": "El brigadista ya no está disponible",
  "status": 409,
  "code": "BRIGADIST_UNAVAILABLE",
  "detail": "B-07 fue asignado a INC-000122 hace 3 s.",
  "current": { "...": "estado vigente del brigadista" }
}
```

| `code` | HTTP | Cuándo | Qué hace el cliente |
|---|---|---|---|
| `VALIDATION_FAILED` | 400 | Esquema inválido; `errors[]` trae un elemento por campo | Marca los campos |
| `UNAUTHENTICATED` | 401 | Sin token, token revocado o credenciales incorrectas | Vuelve a iniciar sesión o a emparejar |
| `FORBIDDEN` | 403 | Rol sin permiso | No debería ocurrir si la interfaz es coherente; se registra |
| `NOT_FOUND` | 404 | Recurso inexistente o código de emparejamiento inválido | — |
| `INVALID_TRANSITION` | 409 | La máquina de estados no permite ese destino desde la etapa actual | Se actualiza con `current` |
| `INCIDENT_NOT_ASSIGNABLE` | 409 | Asignar con el incidente fuera de `REGISTERED` o `REJECTED` | Se actualiza con `current` |
| `BRIGADIST_UNAVAILABLE` | 409 | El brigadista dejó de estar disponible (CU-05 4a) | Refresca la lista de disponibles |
| `NOT_ASSIGNED_TO_YOU` | 409 | El brigadista actúa sobre una misión que ya no es suya, p. ej. cancelada y reasignada | El reloj vuelve a su foto inicial |
| `VERSION_MISMATCH` | 409 | `PATCH` con `expectedVersion` desfasada | Muestra los datos nuevos |
| `IDEMPOTENCY_MISMATCH` | 409 | `POST /incidents` reusa un `id` con contenido distinto | Error de programación del cliente |
| `ON_MISSION` | 409 | Cambiar de disponibilidad con misión activa | — |
| `NOT_IN_SERVICE` | 409 | Enviar ubicación estando `OFF_DUTY` | Detiene el envío |
| `PAIRING_EXPIRED` | 410 | Código caducado o ya consumido | Pide un código nuevo |
| `RATE_LIMITED` | 429 | Exceso de peticiones; cabecera `Retry-After` | Espera |
| `INTERNAL_ERROR` | 500 | Error inesperado; sin detalles internos en la respuesta | Reintenta más tarde |

**Regla para 409:** la respuesta incluye en `current` el estado vigente del
recurso. El cliente se actualiza **sin otra petición**. Así se materializan los
flujos alternativos de E2 (CU-05 4a, CU-11 2a, CU-13 3b).

## 4. Idempotencia, endpoint por endpoint (ADR-010, RNF-04)

| Endpoint | Mecanismo | Repetirlo produce |
|---|---|---|
| `POST /incidents` | `id` generado por el cliente | 200 con el existente |
| `POST /incidents/{id}/notes` | `id` generado por el cliente | 200 con la nota existente |
| `POST /incidents/{id}/assignment` | Mismo brigadista ya asignado | 200, `changed: false` |
| `POST /incidents/{id}/stage` | Destino ya alcanzado por la misma asignación | 200, `changed: false` |
| `PATCH /incidents/{id}` | Mismos valores | 200 sin entrada en la bitácora |
| `PUT /me/availability` | Destino explícito | 200 |
| `POST /me/location` | Puntos con `recordedAt` más antiguo se ignoran | 204 |
| `POST /incidents/{id}/support-requests` | Una pendiente por tipo (P-05) | 200 con la existente |
| `POST /support-requests/{id}/resolve` | Ya resuelta | 200 |
| `POST /pairing` | **No** es idempotente: cada llamada crea un código nuevo | Rate limit |

## 5. Seguridad de los endpoints sin sesión

| Endpoint | Protección |
|---|---|
| `POST /auth/login` | Límite de intentos por IP y por usuario; mismo mensaje para "usuario inexistente" y "contraseña incorrecta" |
| `POST /pairing` | Límite por IP; códigos con caducidad de 5 min |
| `POST /pairing/{id}/claim` | Requiere `pollSecret` (D-09); límite por IP; el token se entrega **una sola vez**. Un reloj nuevo cierra la sesión del reloj anterior del mismo brigadista (H5-E1) |
| `POST /pairing/approve` | Requiere sesión de administrador; límite de intentos fallidos por sesión, para evitar adivinar códigos de 6 dígitos por fuerza bruta |

Con sesión, `POST /me/location` admite como mucho un punto cada 5 s por sesión
(429 con `Retry-After` si se excede; H5-E2).

La implementación del límite de peticiones (biblioteca o contador en memoria) se
decide en la Fase 2. Con un solo proceso (ADR-001), un contador en memoria basta.

## 6. La demostración en llamadas HTTP

| Paso | Dispositivo | Llamada |
|---|---|---|
| Preparación | Reloj | `POST /pairing {deviceType: WATCH}` → muestra el código |
| Preparación | Smartphone | `POST /pairing/approve {code, brigadistId}` |
| Preparación | Reloj | `POST /pairing/{id}/claim` → token · `GET /me/mission` · `PUT /me/availability {AVAILABLE}` |
| Preparación | TV | `POST /pairing {TV}` → el administrador aprueba → `claim` → `GET /snapshot/operations` |
| D1 | Smartphone | `POST /incidents {id, typeCode, priorityCode, description, location}` |
| D2 | Smartphone | `GET /brigadists?availability=AVAILABLE&nearLat…` → `POST /incidents/{id}/assignment` |
| D3 | Reloj | (evento de asignación, E7) → `POST /incidents/{id}/stage {ACCEPTED}` |
| D4 | Reloj | `stage {EN_ROUTE}` → `stage {ON_SITE}` → `stage {CONTROLLED}`; `POST /me/location` en paralelo |
| D5 | Smartphone | `POST /incidents/{id}/stage {CLOSED}` → `GET /incidents/{id}` + `GET /incidents/{id}/events` |

## 7. Contrato frente a implementación (ADR-007)

1. **Fase 1:** este YAML se escribe a mano. Es el diseño de *contract-first*.
2. **Fase 2, backend:** los esquemas Zod se escriben para cumplir el YAML. Una prueba automática genera JSON Schema desde Zod (`z.toJSONSchema`) y lo **compara** con los esquemas del YAML.
3. **Fase 2, clientes Kotlin:** ver la decisión R-06.
4. **Fase 2, TV:** importa los tipos TypeScript derivados de Zod (ADR-005).

## 8. Fuera de este contrato

| Elemento | Dónde |
|---|---|
| Eventos en tiempo real | E7 (Socket.IO) |
| Gestión de usuarios (altas y bajas) | Fuera de alcance (P-07); datos semilla |
| Revocar sesiones de otros dispositivos (p. ej. un reloj perdido) | No lo pide ningún caso de uso; posible mejora |
| Archivos estáticos de la TV (`/tv`) | ADR-009; no forman parte de la API |

## 9. Decisiones de este entregable

| # | Decisión | Propuesta | Razón |
|---|---|---|---|
| R-01 | Formato de error | **RFC 9457** con `code` estable y `current` en los 409 | Estándar; el cliente se actualiza sin otra petición |
| R-02 | Un endpoint `stage` con destino explícito para las 7 transiciones | Sí | Una sola puerta para la máquina de estados (M-05, ADR-010) |
| R-03 | Asignar como endpoint aparte (`/assignment`) | Sí | Necesita `brigadistId` y cambia el estado de **dos** entidades |
| R-04 | Fotos iniciales dedicadas (`/snapshot/operations`, `/me/mission`) | Sí | Una sola petición al (re)conectar (ADR-002) |
| R-05 | La TV no recibe `displayName` de los brigadistas, solo `callSign` | Sí | Privacidad (RNF-09): una pantalla pública muestra lo mínimo |
| R-06 | DTO de Kotlin **escritos a mano** con `kotlinx.serialization` en el módulo compartido, más pruebas que deserialicen **ejemplos validados contra el YAML** | Sí, frente a generarlos con `openapi-generator` | El generador añade una herramienta pesada y código difícil de leer. Con unos 30 tipos, escribirlos a mano es manejable y las pruebas evitan que se desalineen |
| R-07 | Campos desconocidos rechazados (`additionalProperties: false`) | Sí | Errores de cliente visibles de inmediato |
| R-08 | Prefijo de versión `/api/v1` | Sí | Bajo costo; protege apps instaladas |
| R-09 | Ubicación: `POST /me/location` devuelve 204 sin cuerpo | Sí | Mínimo tráfico en la petición más frecuente |
