# E5 — Modelo entidad-relación

**Fase:** 1 · Análisis y arquitectura
**Estado:** Aprobado (2026-12-09), incluidas las decisiones D-01…D-12 de §8
**Depende de:** [E1](01-requisitos.md), [E2](02-casos-de-uso.md), [E3](03-modulos.md), [E4](04-arquitectura.md) (ADR-004, 006, 010)

Este documento define las entidades, sus atributos, relaciones y restricciones.
El SQL definitivo (migraciones) se escribe en la Fase 2 a partir de aquí
(ADR-006). Solo se muestran fragmentos de SQL donde una restricción es difícil
de explicar en palabras.

**Convenciones:**
- Identificadores de la base de datos en **inglés** y `snake_case`.
- Etiquetas visibles en **español**, en las tablas de catálogo y en la interfaz.
- Fechas `timestamptz` en UTC, asignadas por el servidor (RF-62).
- Claves primarias UUID generadas con `gen_random_uuid()`, que viene incluido en PostgreSQL 13+ sin extensiones. La excepción es la bitácora y los puntos de ubicación, que usan `bigint` secuencial porque su orden importa.

---

## 1. Diagrama

```mermaid
erDiagram
    users ||--o| brigadists : "es (1:0..1)"
    users ||--o{ sessions : "tiene"
    users ||--o{ incidents : "registra"
    incident_types ||--o{ incidents : "clasifica"
    priority_levels ||--o{ incidents : "prioriza"
    incidents ||--o{ assignments : "tiene (máx. 1 activa)"
    brigadists ||--o{ assignments : "recibe (máx. 1 activa)"
    incidents ||--o{ incident_events : "bitácora"
    incidents ||--o{ support_requests : "tiene"
    assignments ||--o{ support_requests : "origina"
    assignments ||--o{ location_points : "recorrido"
    brigadists ||--o{ location_points : "reporta"
    pairing_requests }o--o| brigadists : "empareja reloj de"
    pairing_requests }o--o| sessions : "produce"

    users {
        uuid id PK
        text username UK
        text display_name
        text role "ADMIN | BRIGADIST"
        text password_hash "nullable"
        boolean active
        timestamptz created_at
    }
    brigadists {
        uuid user_id PK,FK
        text call_sign UK "p. ej. B-07"
        text availability "AVAILABLE | ON_MISSION | OFF_DUTY"
        timestamptz availability_changed_at
        int version
        float8 last_latitude "nullable"
        float8 last_longitude "nullable"
        float8 last_accuracy_m "nullable"
        text last_location_source "nullable"
        timestamptz last_location_at "nullable"
    }
    sessions {
        uuid id PK
        text token_hash UK
        uuid user_id FK "nullable (TV)"
        text role "ADMIN | BRIGADIST | DISPLAY"
        text device_type "PHONE | WATCH | TV"
        timestamptz created_at
        timestamptz last_used_at
        timestamptz revoked_at "nullable"
    }
    pairing_requests {
        uuid id PK
        text code_hash
        text poll_secret_hash
        text device_type "WATCH | TV"
        text status "PENDING | APPROVED | CONSUMED | EXPIRED"
        uuid brigadist_id FK "nullable"
        uuid approved_by FK "nullable"
        uuid session_id FK "nullable"
        timestamptz created_at
        timestamptz expires_at
    }
    incident_types {
        text code PK "EMERGENCY | ACCIDENT | FIRE | RISK"
        text label_es
        text icon_key
        boolean active
    }
    priority_levels {
        text code PK "LOW | MEDIUM | HIGH | CRITICAL"
        smallint rank UK "1..4"
        text label_es
        text color_hex
    }
    incidents {
        uuid id PK "lo genera el cliente"
        text folio UK "INC-000123"
        text type_code FK
        text priority_code FK
        text description
        float8 latitude
        float8 longitude
        text location_reference "nullable"
        text stage
        timestamptz stage_changed_at
        int version
        uuid created_by FK
        timestamptz created_at
    }
    assignments {
        uuid id PK
        uuid incident_id FK
        uuid brigadist_id FK
        text status "ACTIVE | REJECTED | CANCELLED | COMPLETED"
        uuid assigned_by FK
        timestamptz assigned_at
        timestamptz accepted_at "nullable"
        timestamptz ended_at "nullable"
        text rejection_reason "nullable"
    }
    incident_events {
        bigint id PK
        uuid incident_id FK
        timestamptz occurred_at
        text event_type
        text from_stage "nullable"
        text to_stage "nullable"
        uuid actor_user_id FK "nullable"
        text actor_role
        text device_type "nullable"
        uuid assignment_id FK "nullable"
        uuid support_request_id FK "nullable"
        int incident_version
        jsonb details
    }
    support_requests {
        uuid id PK
        uuid incident_id FK
        uuid assignment_id FK
        uuid brigadist_id FK
        text support_type
        text status "PENDING | RESOLVED"
        float8 latitude "nullable"
        float8 longitude "nullable"
        timestamptz created_at
        timestamptz resolved_at "nullable"
        uuid resolved_by FK "nullable"
        text resolution_note "nullable"
    }
    location_points {
        bigint id PK
        uuid brigadist_id FK
        uuid assignment_id FK
        float8 latitude
        float8 longitude
        float8 accuracy_m "nullable"
        text source "GPS | NETWORK | SIMULATED"
        timestamptz recorded_at "hora del dispositivo"
        timestamptz received_at "hora del servidor"
    }
```

## 2. Entidades por módulo (E3)

| Módulo dueño | Tablas |
|---|---|
| `auth` | `users`, `sessions`, `pairing_requests` |
| `personnel` | `brigadists` (excepto las columnas `last_*`) |
| `tracking` | `brigadists.last_*`, `location_points` |
| `incidents` | `incidents`, `incident_types`, `priority_levels` |
| `dispatch` | `assignments` (y cambia `incidents.stage` y `brigadists.availability` **dentro de sus transacciones**, llamando a los servicios de los módulos dueños, ADR-001) |
| `support` | `support_requests` |
| `audit` | `incident_events` |

## 3. Diccionario de datos

### 3.1 `users`

| Columna | Tipo | Reglas | Origen |
|---|---|---|---|
| `id` | uuid | PK | — |
| `username` | text | Único (sin distinguir mayúsculas: índice único sobre `lower(username)`); 3–32 caracteres | CU-01 |
| `display_name` | text | Nombre **ficticio** visible | RF-83, RNF-09 |
| `role` | text | `ADMIN` o `BRIGADIST` | V-09 |
| `password_hash` | text | **Obligatorio** si `ADMIN`, **nulo** si `BRIGADIST`, porque el brigadista entra por emparejamiento (ADR-004). Formato scrypt con sal y parámetros | ADR-004 |
| `active` | boolean | Los usuarios **no se borran**, se desactivan; así la bitácora conserva a sus actores | RF-61 |
| `created_at` | timestamptz | | |

`CHECK ((role = 'ADMIN') = (password_hash IS NOT NULL))`

### 3.2 `brigadists` (brigadista = unidad, V-01)

Extiende `users` en relación 1:1. Solo existe para usuarios con `role = 'BRIGADIST'`.

| Columna | Tipo | Reglas | Origen |
|---|---|---|---|
| `user_id` | uuid | PK y FK → `users.id` | V-01 |
| `call_sign` | text | Único; identificador de la unidad en la TV y en el mapa (p. ej. "B-07") | RF-50, RF-52 |
| `availability` | text | `AVAILABLE`, `ON_MISSION` u `OFF_DUTY` | E1 §5 |
| `availability_changed_at` | timestamptz | | RF-52 |
| `version` | int | Sube con cada cambio de disponibilidad (ADR-010) | ADR-002 |
| `last_latitude`, `last_longitude` | float8 | Nulos o ambos presentes; rangos válidos | RF-32 |
| `last_accuracy_m` | float8 | ≥ 0 | |
| `last_location_source` | text | `GPS`, `NETWORK` o `SIMULATED` | V-12 |
| `last_location_at` | timestamptz | Hora del servidor; sirve para calcular "sin conexión" | E1 §5 |
| `last_location_recorded_at` | timestamptz | Hora del **dispositivo** del último punto aceptado; los puntos con `recordedAt` anterior se ignoran. Nula ⇔ `last_location_at` nula (migración `0003`, aprobada en H2.4) | E6 §4 |

> **"Sin conexión" no se guarda:** se calcula como `now() − last_location_at > N s`, con N = 60 (E1 §5).

### 3.3 `sessions` (ADR-004)

| Columna | Tipo | Reglas |
|---|---|---|
| `id` | uuid | PK |
| `token_hash` | text | Único. **Solo se guarda el hash** (SHA-256) del token; el token en claro solo lo tiene el cliente |
| `user_id` | uuid | FK → `users`. **Nulo solo si `role = 'DISPLAY'`** |
| `role` | text | `ADMIN`, `BRIGADIST` o `DISPLAY` |
| `device_type` | text | `PHONE`, `WATCH` o `TV` |
| `created_at`, `last_used_at` | timestamptz | |
| `revoked_at` | timestamptz | No nulo = sesión revocada |

Coherencia rol–dispositivo: `ADMIN↔PHONE`, `BRIGADIST↔WATCH`, `DISPLAY↔TV` (CU-01: cada rol usa su app).

### 3.4 `pairing_requests` (ADR-004)

| Columna | Tipo | Reglas |
|---|---|---|
| `id` | uuid | PK |
| `code_hash` | text | Hash del código de 6 dígitos que se muestra en pantalla |
| `poll_secret_hash` | text | Hash de un secreto que **solo** recibe el dispositivo que inició el emparejamiento. Sin él nadie puede recoger el token, aunque conozca el código |
| `device_type` | text | `WATCH` o `TV` |
| `status` | text | `PENDING` → `APPROVED` → `CONSUMED`; o `EXPIRED` |
| `brigadist_id` | uuid | FK → `brigadists`. Obligatorio al aprobar si `WATCH`; nulo si `TV` |
| `approved_by` | uuid | FK → `users` (administrador) |
| `session_id` | uuid | FK → `sessions`; se crea al recoger el token (`CONSUMED`) |
| `created_at`, `expires_at` | timestamptz | Caducidad: 5 min |

Un código solo puede estar `PENDING` una vez a la vez: índice único parcial
sobre `code_hash` donde `status = 'PENDING'`.

### 3.5 Catálogos

**`incident_types`** (V-11), ampliable sin cambiar el esquema:

| code | label_es |
|---|---|
| `EMERGENCY` | Emergencia |
| `ACCIDENT` | Accidente |
| `FIRE` | Incendio |
| `RISK` | Situación de riesgo |

**`priority_levels`** (V-10). `rank` permite ordenar (RF-05, RF-51):

| code | rank | label_es |
|---|---|---|
| `LOW` | 1 | Baja |
| `MEDIUM` | 2 | Media |
| `HIGH` | 3 | Alta |
| `CRITICAL` | 4 | Crítica |

Los colores (`color_hex`) se definen al diseñar la simbología (ADR-008 §3).

### 3.6 `incidents`

| Columna | Tipo | Reglas | Origen |
|---|---|---|---|
| `id` | uuid | PK, **lo genera el cliente** al abrir el formulario. Reenviar el mismo `id` no crea un duplicado (ver D-01) | ADR-010 |
| `folio` | text | Único, legible, generado por el servidor con una secuencia: `INC-000123` | Demo |
| `type_code` | text | FK → `incident_types` | RF-03 |
| `priority_code` | text | FK → `priority_levels` | RF-04 |
| `description` | text | 1–500 caracteres | RF-01 |
| `latitude` | float8 | −90 … 90 | RF-02 |
| `longitude` | float8 | −180 … 180 | RF-02 |
| `location_reference` | text | Opcional, hasta 200 caracteres | RF-02 |
| `stage` | text | Una de las 9 etapas (§4) | V-03 |
| `stage_changed_at` | timestamptz | Momento de entrada en la etapa actual (ver D-05) | RF-53 |
| `version` | int | Empieza en 1; +1 en cada cambio (ADR-010) | ADR-010 |
| `created_by` | uuid | FK → `users` (administrador) | RF-60 |
| `created_at` | timestamptz | | RF-64 |

Índice parcial para los activos, que es la consulta más frecuente de la TV:
`WHERE stage NOT IN ('CLOSED','CANCELLED')`.

### 3.7 `assignments`

| Columna | Tipo | Reglas | Origen |
|---|---|---|---|
| `id` | uuid | PK | |
| `incident_id` | uuid | FK → `incidents` | |
| `brigadist_id` | uuid | FK → `brigadists` | |
| `status` | text | `ACTIVE`, `REJECTED`, `CANCELLED` o `COMPLETED` | |
| `assigned_by` | uuid | FK → `users` | RF-60 |
| `assigned_at` | timestamptz | | |
| `accepted_at` | timestamptz | Nulo hasta que se acepta | RF-64 |
| `ended_at` | timestamptz | No nulo ⇔ `status ≠ ACTIVE` | |
| `rejection_reason` | text | Solo si `REJECTED`: `BUSY`, `TOO_FAR`, `NO_EQUIPMENT` u `OTHER` (P-03) | CU-12 |

**Restricciones clave**, la red de seguridad de ADR-010:

```sql
-- Máximo una asignación activa por incidente (V-02) y por brigadista (RF-13)
CREATE UNIQUE INDEX one_active_assignment_per_incident
  ON assignments (incident_id)  WHERE status = 'ACTIVE';
CREATE UNIQUE INDEX one_active_assignment_per_brigadist
  ON assignments (brigadist_id) WHERE status = 'ACTIVE';
```

> **Preparado para el futuro (V-02):** si se aprueban varios brigadistas por
> incidente, basta con quitar el primer índice. El resto del modelo no cambia.

**Ciclo de vida de la asignación frente a la etapa del incidente:**

| Etapa del incidente | Asignación |
|---|---|
| REGISTERED | ninguna activa |
| ASSIGNED, ACCEPTED, EN_ROUTE, ON_SITE, CONTROLLED | `ACTIVE` |
| REJECTED | la última termina en `REJECTED`; ninguna activa |
| CLOSED | la última termina en `COMPLETED` |
| CANCELLED | si había una activa, termina en `CANCELLED` |

### 3.8 `incident_events` (bitácora)

| Columna | Tipo | Reglas | Origen |
|---|---|---|---|
| `id` | bigint | PK, identidad. **Define el orden** de la bitácora | RF-60 |
| `incident_id` | uuid | FK → `incidents` | |
| `occurred_at` | timestamptz | `DEFAULT now()`, hora del servidor | RF-62 |
| `event_type` | text | Ver catálogo de abajo | RF-60 |
| `from_stage`, `to_stage` | text | Solo en eventos que cambian de etapa | RF-64 |
| `actor_user_id` | uuid | FK → `users`; nulo si el actor es el sistema | RT-03 |
| `actor_role` | text | `ADMIN`, `BRIGADIST` o `SYSTEM` | RT-03 |
| `device_type` | text | `PHONE`, `WATCH` o nulo | RT-03 |
| `assignment_id` | uuid | FK opcional | |
| `support_request_id` | uuid | FK opcional | |
| `incident_version` | int | Versión del incidente **después** del cambio | ADR-010 |
| `details` | jsonb | Datos específicos del tipo: valor anterior y nuevo, motivo, nota. Esquema validado con Zod por `event_type` | RF-60 |

**Tipos de evento:**

| `event_type` | Cuándo | `details` |
|---|---|---|
| `INCIDENT_REGISTERED` | CU-02 | — |
| `INCIDENT_UPDATED` | CU-06 | `{ changes: [{ field, old, new }, …] }`: **una** entrada por edición aunque cambien varios campos (RT-01; aprobado en H3) |
| `ASSIGNED` | CU-05 | `{ brigadistId, callSign }` |
| `ACCEPTED` | CU-11 | — |
| `REJECTED` | CU-12 | `{ reason }` |
| `STAGE_CHANGED` | CU-13 | — |
| `SUPPORT_REQUESTED` | CU-15 | `{ supportType }` |
| `SUPPORT_RESOLVED` | CU-09 | `{ note? }` |
| `NOTE_ADDED` | P-02 | `{ noteId, text }`; `noteId` es el id que genera el cliente, para no duplicar la nota (aprobado en H2.3) |
| `CLOSED` | CU-08 | `{ note? }` |
| `CANCELLED` | CU-07 | `{ reason }` |

**Solo agregar (RF-61), garantizado por la base de datos y no solo por el código:**

```sql
CREATE FUNCTION forbid_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'incident_events es de solo agregar';
END $$ LANGUAGE plpgsql;

CREATE TRIGGER incident_events_append_only
  BEFORE UPDATE OR DELETE ON incident_events
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
```

> **Nota técnica:** `now()` en PostgreSQL devuelve la hora de **inicio de la
> transacción**. Los eventos escritos en la misma transacción (p. ej. cerrar el
> incidente y terminar la asignación) comparten exactamente la misma marca de
> tiempo. Eso es lo correcto: ocurrieron en el mismo instante lógico.

### 3.9 `support_requests`

| Columna | Tipo | Reglas | Origen |
|---|---|---|---|
| `id` | uuid | PK | |
| `incident_id`, `assignment_id`, `brigadist_id` | uuid | FK | RF-41 |
| `support_type` | text | `MEDICAL`, `FIRE`, `SECURITY`, `STAFF` u `OTHER` (P-04) | RF-41 |
| `status` | text | `PENDING` o `RESOLVED` | RF-43 |
| `latitude`, `longitude` | float8 | Ubicación al solicitar; nula si no se conocía | RF-41 |
| `created_at` | timestamptz | | |
| `resolved_at`, `resolved_by`, `resolution_note` | | Solo si `RESOLVED` | CU-09 |

Evitar duplicados pendientes (P-05):

```sql
CREATE UNIQUE INDEX one_pending_support_per_type
  ON support_requests (incident_id, support_type) WHERE status = 'PENDING';
```

### 3.10 `location_points` (recorrido)

| Columna | Tipo | Reglas | Origen |
|---|---|---|---|
| `id` | bigint | PK, identidad | |
| `brigadist_id` | uuid | FK | |
| `assignment_id` | uuid | FK, **obligatorio**: solo se guarda el recorrido durante una misión (ver D-06) | RF-33 |
| `latitude`, `longitude` | float8 | Rangos válidos | |
| `accuracy_m` | float8 | ≥ 0, opcional | |
| `source` | text | `GPS`, `NETWORK` o `SIMULATED` | V-12 |
| `recorded_at` | timestamptz | Hora del **dispositivo**. Solo informativa; sirve para descartar puntos viejos que llegan tarde | |
| `received_at` | timestamptz | Hora del **servidor** | RF-62 |

## 4. Etapas (`incidents.stage`)

| Valor | Etiqueta | Activa |
|---|---|---|
| `REGISTERED` | Registrado | Sí |
| `ASSIGNED` | Asignado | Sí |
| `REJECTED` | Rechazado | Sí |
| `ACCEPTED` | Aceptado | Sí |
| `EN_ROUTE` | En camino | Sí |
| `ON_SITE` | En sitio | Sí |
| `CONTROLLED` | Controlado | Sí |
| `CLOSED` | Cerrado | No |
| `CANCELLED` | Cancelado | No |

Las **transiciones** válidas no se codifican en la base de datos: viven en la
máquina de estados pura del módulo `incidents` (M-05), que es la fuente única.
La base de datos solo garantiza que el valor sea uno de estos 9, con un `CHECK`.

## 5. Cálculo de los tiempos de atención (RF-64, M-06)

Los tiempos se **calculan al consultar** a partir de la bitácora: la **primera**
vez que el incidente entró en cada etapa (`MIN(occurred_at)` por `to_stage`).

| Indicador | Desde | Hasta |
|---|---|---|
| Tiempo de asignación | `created_at` | primera entrada en `ASSIGNED` |
| Tiempo de respuesta | `created_at` | primera entrada en `ACCEPTED` |
| Tiempo de traslado | entrada en `EN_ROUTE` | entrada en `ON_SITE` |
| Tiempo de atención en sitio | entrada en `ON_SITE` | entrada en `CONTROLLED` |
| Tiempo total | `created_at` | entrada en `CLOSED` |

- El tiempo de respuesta **incluye** el tiempo perdido en rechazos y reasignaciones. Es intencional: mide cuánto esperó el incidente.
- Para los **activos**, la TV muestra "tiempo en la etapa actual" con `stage_changed_at` y "tiempo total" con `created_at`, más la corrección de desfase de reloj (ADR-011).

## 6. Integridad referencial y borrado

| Regla | Motivo |
|---|---|
| Todas las FK con `ON DELETE RESTRICT` | El historial no puede quedar huérfano (RF-61) |
| Incidentes, asignaciones y solicitudes **no se borran** | Se cierran o se cancelan |
| Usuarios **no se borran**; `active = false` | Conservar actores de la bitácora |
| Sesiones y emparejamientos caducados pueden **limpiarse** | No forman parte del historial |

## 7. Consultas principales y su soporte

| Consulta | Quién | Soporte |
|---|---|---|
| Incidentes activos con brigadista y última ubicación | TV, smartphone | Índice parcial de activos; unión con la asignación `ACTIVE` y con `brigadists` |
| Brigadistas por disponibilidad, con su última ubicación | TV, selector de CU-05 | `brigadists` sin uniones: la última ubicación está en la misma fila |
| Bitácora de un incidente | CU-04 | Índice `(incident_id, id)` |
| Tiempos de un incidente | CU-04, TV | Índice `(incident_id, to_stage)` sobre la bitácora |
| Misión activa del brigadista | Reloj | Índice único parcial `one_active_assignment_per_brigadist` |
| Recorrido de una misión | CU-04 (C) | Índice `(assignment_id, id)` |

## 8. Decisiones de este entregable

| # | Decisión | Propuesta | Razón |
|---|---|---|---|
| D-01 | Creación idempotente de incidentes (pendiente de ADR-010) | **El cliente genera el UUID** del incidente. Reenviar el mismo `id` con los mismos datos devuelve el incidente existente; con datos distintos, 409 | Resuelve la excepción de ADR-010 sin tabla de claves |
| D-02 | Folio legible | Sí, `INC-000123`, generado por secuencia | Se lee y se nombra fácil en la demo y en la TV; el UUID no |
| D-03 | Catálogos | Tipos y prioridades como **tablas**; etapas y estados como texto con `CHECK` | Tipos y prioridades son **datos** (etiquetas, colores, ampliables); etapas y estados están ligados al **código** de la máquina de estados |
| D-04 | Brigadista como tabla 1:1 que extiende `users` | Sí | Los datos de unidad (indicativo, disponibilidad, ubicación) no aplican a administradores |
| D-05 | `incidents.stage_changed_at` | Sí | No es un tiempo **calculado** (M-06), sino un **hecho**: cuándo entró en la etapa actual. Evita consultar la bitácora por cada incidente activo, cada segundo, en la TV |
| D-06 | Ubicación | Última ubicación **en `brigadists`**; recorrido histórico **solo durante misiones** | Privacidad (RNF-09): no se guarda historial de movimientos de un brigadista sin misión. La consulta de la TV no necesita uniones |
| D-07 | Bitácora de solo agregar **impuesta por un trigger** | Sí | RF-61 garantizado aunque haya un error en el código |
| D-08 | Versión en `incidents` y `brigadists` | Sí | Orden de eventos en la resincronización (ADR-002/010). Las solicitudes de apoyo no la necesitan: su estado solo avanza (`PENDING → RESOLVED`) |
| D-09 | Secreto de consulta en el emparejamiento | Sí | Conocer el código no basta para robar el token |
| D-10 | Tokens y códigos guardados **solo como hash** | Sí | Una copia de la base de datos no sirve para suplantar sesiones |
| D-11 | Sin borrado físico de datos operativos | Sí | Integridad del historial |
| D-12 | Coordenadas en `float8` sin PostGIS | Sí (ADR-006) | Distancias con Haversine en el backend |
