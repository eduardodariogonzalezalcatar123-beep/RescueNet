# H2 — Backend núcleo: registro de avance

**Hito:** H2 de la [hoja de ruta](../09-monorepo-y-roadmap.md).
**Salida esperada:** la demo completa de E6 §6 se ejecuta con un script HTTP contra el backend en Docker, sin ninguna app.

## Estado

| Paso | Contenido | Estado | Fecha |
|---|---|---|---|
| H2.1 | Base de datos: pool, transacciones, migraciones, modelo E5, semillas | Verificado | 2026-12-09 |
| H2.2 | `auth`: login, sesiones, emparejamiento | Verificado | 2026-12-09 |
| H2.3 | `incidents` y catálogos; máquina de estados | Verificado | 2026-12-09 |
| H2.4 | `dispatch`, `personnel`, `tracking`, `audit`; concurrencia e idempotencia | Verificado | 2026-12-09 |
| H2.5 | `metrics` y fotos iniciales | Verificado | 2026-12-09 |
| H2.6 | Script de demo por HTTP | Verificado | 2026-12-09 |

## Decisiones aprobadas (2026-12-09)

| # | Decisión |
|---|---|
| H2-A | `pg` 8.23.1 y `@types/pg` 8.23.1 |
| H2-B | Ejecutor de migraciones propio (ADR-006) |
| H2-C | PostgreSQL publicado **solo en `127.0.0.1`**; pruebas contra una base aparte, `rescuenet_test` |
| H2-D | Semillas ficticias; la contraseña del administrador de demo sale de `.env` (`SEED_DEMO_PASSWORD`) |
| H2-E | Las migraciones se aplican al arrancar el backend, antes de abrir el puerto |
| H2-F | Límite de intentos con contadores en memoria, sin dependencias (docs/06 §5) |
| H2-G | Límites: login 5 fallos por usuario y 20 por IP cada 15 min; pedir código 10 por IP cada 5 min; recoger token 60 por IP por minuto; aprobar código 5 fallos por sesión cada 15 min. Al superarlos, 429 `RATE_LIMITED` con `Retry-After` |
| H2-H | Sesiones sin caducidad automática, solo revocables; `last_used_at` se actualiza como mucho una vez por minuto |
| H2-I | Script de demo en TypeScript con Node (`infrastructure/scripts/demo-http.ts`, `npm run demo:http`), validando con `shared/contracts` |

Ajustes a E9 (docs/09 §A.1), que se siguieron tal como se aprobaron:
- Migraciones con **4 dígitos** (`0001_…`).
- Semillas en `backend/seeds/`, con un **comando explícito** (`npm run db:seed`), no automáticas al arrancar.

## Resultados de H2.1

**Qué se construyó:**
- **`backend/migrations/0001_initial_schema.sql`**: el modelo E5 completo.
  - Tablas: `users`, `sessions`, `pairing_requests`, `brigadists`, catálogos con sus datos, `incidents` con folio por secuencia, `assignments`, `support_requests`, `incident_events` y `location_points`.
  - Los `CHECK` y los índices únicos parciales de E5 están incluidos.
  - El trigger de solo agregar de la bitácora (D-07) también.
  - Restricciones añadidas que E5 describe en texto: coherencia rol–dispositivo y "solo la TV sin usuario" en `sessions`, última ubicación completa o ausente, campos de resolución de apoyo y motivo de rechazo solo si `REJECTED`.
- **`platform/db.ts`**: pool y `withTransaction`. Revierte ante cualquier error y siempre propaga el error original; descarta la conexión si el `ROLLBACK` falla.
- **`platform/migrations.ts`**: aplica los `.sql` en orden, cada uno en su transacción, y los registra en `schema_migrations`. Un bloqueo consultivo (`pg_advisory_lock`) evita que dos backends apliquen la misma migración.
- **`modules/auth/password.ts`**: scrypt de `node:crypto` con los parámetros mínimos de OWASP (N=2^17, r=8, p=1), sal aleatoria, comparación en tiempo constante y normalización Unicode NFKC. El formato guardado lleva los parámetros, para poder subirlos sin invalidar hashes.
- **`backend/seeds/demo.ts`**: 1 administrador (`admin`) y 3 brigadistas ficticios (`b01`…`b03`, unidades B-01…B-03). Los brigadistas no tienen contraseña porque entran por emparejamiento (ADR-004). Idempotente.
- **Arranque:** `config → migraciones → HTTP → Socket.IO`. `DATABASE_URL` es obligatoria.

| Comprobación | Resultado |
|---|---|
| Pruebas totales (contratos + backend, con PostgreSQL real) | 38 de 38 |
| 0001 se aplica sobre una base vacía; la segunda ejecución no hace nada | Sí |
| Dos ejecuciones simultáneas aplican cada migración **una sola vez** | Sí |
| Una migración que falla no deja tablas a medias ni queda registrada | Sí |
| Bitácora: `UPDATE` y `DELETE` rechazados por el trigger | Sí |
| Segunda asignación activa del mismo incidente o brigadista rechazada | Sí |
| Contraseña solo para administradores; usuario único sin distinguir mayúsculas; rol–dispositivo en sesiones | Sí |
| `withTransaction` revierte todo ante un error | Sí |
| Backend en Docker: aplica 0001 al arrancar; tras reiniciar, "Base de datos al día" | Sí |
| `npm run db:seed` dos veces: crea 4 usuarios y luego no cambia nada | Sí |
| PostgreSQL: accesible en `127.0.0.1:5432`, **no** desde `192.168.1.83:5432` | Sí |
| Sin credenciales de base de datos, las pruebas de integración se omiten con un motivo explícito | Sí |

## Resultados de H2.2

**Qué se construyó:**
- **Contratos compartidos:**
  - `shared/contracts/auth.ts`: login, `Principal`, `SessionGrant` y emparejamiento.
  - `catalogs.ts`.
  - `problem.ts`: los 15 códigos de error de E6 §3.
  - Tipos comunes en `common.ts`.
- **Plataforma:**
  - `http-errors.ts`: `AppError` se convierte en RFC 9457. Los errores inesperados responden 500 sin detalles internos, y el JSON mal formado responde 400.
  - `http-validation.ts`: validación con Zod.
  - `rate-limit.ts`: contadores de ventana fija.
- **Módulo `auth`:**
  - `secrets.ts`: tokens de 32 bytes, códigos con generador criptográfico y comparación de hashes en tiempo constante.
  - `repository.ts`, `service.ts`, `routes.ts` (con el middleware `requireSession` por rol) e `index.ts`.
- **`GET /catalogs`** en el módulo `incidents`, con las etiquetas aprobadas en E5 §4 y E2 (P-03, P-04).
- **Socket.IO `/`:** acepta sesiones válidas con el mismo `authenticate` que REST; sin token o con un token inválido, `UNAUTHENTICATED`.
- **Migración `0002_provisional_priority_colors.sql`:** colores **provisionales** de prioridad, porque el contrato exige `colorHex`. `iconKey` se deriva del código (`FIRE` → `fire`). Ambos se sustituyen con la simbología (H8).

**Reglas de seguridad implementadas (docs/06 §5, ADR-004):**
- Mismo mensaje y mismo coste (siempre se calcula un scrypt) para "usuario inexistente" y "contraseña incorrecta".
- Los brigadistas no entran con contraseña; solo se emparejan.
- El token, el código y el secreto de consulta solo se guardan como hash SHA-256.
- El token del emparejamiento se entrega **una sola vez**, protegido con `SELECT … FOR UPDATE`.
- Los códigos pendientes caducados pasan a `EXPIRED` y liberan el código.
- Un usuario desactivado pierde sus sesiones.

| Comprobación | Resultado |
|---|---|
| Pruebas totales | 65 de 65 (7 de contratos y 58 del backend) |
| Login, `/me`, logout y revocación; token guardado solo como hash | Sí |
| Mismo error para usuario inexistente y contraseña incorrecta; brigadista sin login por contraseña | Sí |
| Límites: 6.º intento de login tras 5 fallos → 429 con `Retry-After`; 6.º código erróneo → 429; 11.º código por IP → 429 | Sí |
| Reloj: código → 202 pendiente → aprobación con brigadista → token una vez → 410 en el segundo intento | Sí |
| TV: sesión `DISPLAY` sin usuario ni brigadista | Sí |
| Reloj sin `brigadistId` o TV con `brigadistId` → 400; un reloj no puede aprobar → 403 | Sí |
| Secreto incorrecto → 401; id inexistente o mal formado → 404; código caducado → 404 al aprobar y 410 al recoger | Sí |
| Dos recogidas simultáneas tras aprobar → exactamente una 200 y una 410 | Sí |
| Catálogos: exigen sesión y cumplen el contrato | Sí |
| Socket.IO `/`: rechaza sin token o con un token inválido; acepta una sesión válida | Sí |
| Stack de Docker por la LAN (192.168.1.83): login del administrador de las semillas, emparejamiento completo del reloj B-01, catálogos y logout | Sí |
| Cliente Kotlin (JVM) contra Docker: `/vt` funciona y `/` rechaza sin sesión | 3 de 3 |

**Ajuste en las pruebas:** cada archivo de pruebas de integración usa su propia base (`rescuenet_test_<archivo>`), porque `node --test` ejecuta los archivos en paralelo.

**Pendientes detectados:**
- **Cierre de sockets al hacer logout.** Al revocar una sesión no se desconectan todavía sus sockets abiertos (E7 §1.2). Va en H3, con las salas `session:{id}`.
- **Varios relojes para un brigadista.** Emparejar un segundo reloj con el mismo brigadista no revoca la sesión del primero; ningún documento lo define. Se propondrá al construir H5. *Resuelto en H5.1 (H5-E1): un reloj por brigadista.*
- **IP real detrás de Docker.** Los límites por IP usan la IP que ve el backend. Desde la LAN Docker conserva la IP de origen, pero no se comprobó con varios dispositivos a la vez.
- **Desviación de H1 respecto a ADR-011.** ADR-011 pide una *Network Security Config* que permita HTTP **solo** hacia la red de la demo. En H1 las apps usan `usesCleartextTraffic="true"`, que lo permite hacia cualquier destino. Se corrige en H4.

## Resultados de H2.3

**Qué se construyó:**
- **Contratos compartidos:** `incidents.ts` (alta, edición, lista, detalle, tiempos, asignación, bitácora y esquema de `details` por tipo de evento), `personnel.ts`, `support.ts` y `geo.ts`.
- **Máquina de estados** (`modules/incidents/state-machine.ts`): función pura, fuente única de las transiciones (M-05). Dice si un actor puede pasar de una etapa a otra y qué efecto tiene sobre la disponibilidad del brigadista. La usará `dispatch` en H2.4.
- **Módulo `incidents`:** alta idempotente (CU-02), lista con filtros y cursor (CU-03), detalle con asignación, tiempos y apoyos (CU-04), bitácora, edición (CU-06) y notas (P-02). `GET /catalogs` pasó a sus rutas.
- **Módulo `audit`:** único punto de escritura de la bitácora; valida `details` con el esquema de su tipo antes de guardar.
- **Módulo `personnel`:** lectura de brigadistas en el formato del contrato. Se completa en H2.4.

**Reglas implementadas:**
- Alta: el mismo `id` con el mismo contenido devuelve 200 con el existente, aunque el incidente se haya editado después (se compara con los valores registrados, que se recuperan de la bitácora). Con otro contenido, 409 `IDEMPOTENCY_MISMATCH`.
- Lista: orden prioridad (desc), antigüedad (asc) e id; cursor opaco que conserva los microsegundos de `created_at`, para no repetir ni saltar elementos.
- Edición: solo en etapas activas; `expectedVersion` desfasada da 409 `VERSION_MISMATCH` con el estado vigente en `current`; los mismos valores no cambian la versión ni escriben en la bitácora; una entrada por campo cambiado.
- La TV no recibe `displayName` de brigadistas en ninguna respuesta (R-05).
- Un brigadista solo ve el detalle de incidentes en los que tiene o tuvo una asignación.

| Comprobación | Resultado |
|---|---|
| Pruebas totales | 93 de 93 (7 de contratos y 86 del backend) |
| Máquina de estados: las 162 combinaciones (9 × 9 etapas × 2 actores); solo las 15 de E1 §4 son válidas | Sí |
| Alta: folio, versión 1, entrada `INCIDENT_REGISTERED` con actor y dispositivo | Sí |
| Alta idempotente: reintento 200; 3 envíos simultáneos del mismo id → un solo incidente; otro contenido → 409 | Sí |
| Validación: tipo inexistente, coordenadas, descripción vacía, campos extra → 400 con el campo | Sí |
| Lista: orden, filtros por alcance, etapa y prioridad; paginación completa sin repetir ni saltar | Sí |
| Detalle: asignación con brigadista completo, apoyos y tiempos | Sí |
| TV sin nombres de brigadistas (detalle y lista); reloj solo en sus incidentes | Sí |
| Edición: una entrada por campo; sin cambios no hay versión nueva; 2 ediciones simultáneas con la misma versión → 200 y 409 | Sí |
| Notas: también con el incidente cerrado; reenviar no duplica; otro texto con el mismo id → 409 | Sí |
| Stack de Docker por la LAN: alta, reintento, edición, lista y bitácora | Sí |

**Propuestas aprobadas (2026-12-09), ya reflejadas en E1 y E5:**
1. **Cancelar desde *Controlado*.** E1 §4 se contradice: la tabla y CU-07 dicen "desde cualquier etapa activa" (y *Controlado* es activa), pero el diagrama no dibuja *Controlado → Cancelado*. Se implementó como dicen la tabla y CU-07, y se corrigió el diagrama.
2. **Umbral "sin conexión"** (E1 §5 deja N sin definir): 60 s, en `OFFLINE_AFTER_SECONDS`. *Revisado en H5.6: 150 s (ver `H5-reloj.md`).*
3. **Id de las notas** (P-02): E5 no tiene columna para el `id` que genera el cliente. Se guarda en `details` como `{ noteId, text }`, sin cambiar el esquema; E5 §3.8 dice `{ text }`.

**Pendientes detectados:**
- La alerta al subir una prioridad a *Crítica* (CU-06) es un evento de tiempo real: va en H3.
- La prueba de humo dejó un incidente de prueba (`INC-000001`) en la base de la demo.

## Resultados de H2.4

**Qué se construyó:**
- **Contratos compartidos:** `dispatch.ts` (asignación, `StageCommand` como unión discriminada por `target`, `CommandResult`), `tracking.ts`, y en `personnel.ts` la disponibilidad y la lista de brigadistas.
- **Módulo `dispatch`:** `POST /incidents/{id}/assignment` y `POST /incidents/{id}/stage`. Cada comando hace en **una transacción** el cambio de etapa, la asignación, la disponibilidad del brigadista y la bitácora. Bloquea siempre primero el incidente y después el brigadista (ADR-010). Las reglas salen de la máquina de estados de H2.3; no se repiten.
- **Módulo `personnel`:** `GET /brigadists` (filtro por disponibilidad; con `nearLat`/`nearLon`, distancia haversine y orden por cercanía) y `PUT /me/availability`.
- **Módulo `tracking`:** `POST /me/location` (última ubicación; recorrido solo con misión activa, D-06) y `GET /incidents/{id}/track`.
- **`src/services.ts`:** crea todos los servicios sobre un mismo pool; lo usan `main.ts` y las pruebas.
- **Migración `0003_last_location_recorded_at.sql`** (propuesta, ver abajo).

**Reglas implementadas:**
- Destino explícito (ADR-010): repetir asignar, aceptar, rechazar, cerrar o cancelar responde 200 con `changed: false`, sin cambiar la versión ni la bitácora.
- Permiso por destino: el brigadista acepta, rechaza y avanza; el administrador cierra y cancela. Lo contrario da 403.
- Un reloj que actúa sobre una misión cancelada o reasignada recibe 409 `NOT_ASSIGNED_TO_YOU`, sin datos del incidente.
- Disponibilidad (E1 §8.1): en misión al asignar; disponible al rechazar, cerrar o cancelar. Con misión activa, el brigadista no puede cambiarla (409 `ON_MISSION`).
- Ubicación: fuera de servicio, 409 `NOT_IN_SERVICE`; un punto con `recordedAt` anterior al último aceptado se ignora.

| Comprobación | Resultado |
|---|---|
| Pruebas totales | 117 de 117 (7 de contratos y 110 del backend) |
| Recorrido completo: 7 entradas de bitácora con etapas, versiones 1…7 y dispositivo correctos; tiempos calculados | Sí |
| Idempotencia de asignar, aceptar, rechazar y cerrar | Sí |
| Rechazo con motivo, liberación y reasignación a otro brigadista; el primero recibe `NOT_ASSIGNED_TO_YOU` | Sí |
| Cancelación desde Registrado, Asignado, Aceptado y Controlado; libera al brigadista | Sí |
| Permisos por destino (403), transiciones inválidas (409 con `current`), incidente no asignable, brigadista no disponible (409 con el brigadista en `current`), validación de cuerpos | Sí |
| **Concurrencia (RSK-09):** mismo brigadista a dos incidentes a la vez; dos brigadistas al mismo incidente a la vez; aceptar y cancelar a la vez. 20 rondas cada una, repetidas 3 veces más (240 rondas en total): siempre un ganador y un estado coherente | Sí |
| Disponibilidad, lista con distancia, TV sin `displayName`, ubicación con y sin misión, punto antiguo ignorado, recorrido | Sí |
| Stack de Docker por la LAN: reloj B-01 emparejado, en servicio, ubicación, alta, asignación, las 4 etapas del reloj (con un reintento), cierre del administrador, tiempos, recorrido y liberación | Sí |

**Propuesta aprobada (2026-12-09), ya reflejada en E5 §3.2:**
- **Columna `brigadists.last_location_recorded_at`** (migración `0003`). El contrato E6 pide ignorar los puntos con `recordedAt` anterior al último aceptado, pero E5 §3.2 solo guarda la hora del servidor. La alternativa sin migración es comparar con el último punto del recorrido, que solo existe durante una misión.

**Pendientes y riesgos detectados:**
- **Límite de envíos de ubicación.** El contrato prevé 429 en `POST /me/location`, pero H2-G no fijó un límite. No se implementó; se propondrá con H5 (reloj), cuando se conozca el intervalo de envío (RF-31). *Resuelto en H5.1 (H5-E2): un punto cada 5 s por sesión.*
- **Reloj del dispositivo adelantado.** Si un reloj envía un `recordedAt` en el futuro, los puntos siguientes se ignorarán hasta que su hora lo alcance. Se revisará con la corrección de desfase de ADR-011 (H5). *Resuelto en H5.1 (H5-E3).*
- **Reintento de un rechazo antiguo.** Si un brigadista rechaza, se le reasigna el mismo incidente y llega tarde un reintento del primer rechazo, se rechaza la asignación nueva: el comando no lleva el id de la asignación. Es poco probable en la demo.
- Las pruebas de humo dejaron en la base de la demo el incidente cerrado `INC-000002`, y B-01 quedó *Disponible* con una ubicación.
- Los eventos de tiempo real de cada comando (E7) se emiten en H3.

## Resultados de H2.5

**Qué se construyó:**
- **`GET /snapshot/operations`** (administrador y TV): incidentes activos, todos los brigadistas y los apoyos pendientes, en **una** petición (ADR-002, R-04). Las tres listas se leen en una transacción `REPEATABLE READ` de solo lectura: corresponden al mismo instante aunque haya comandos en curso. Para la TV, sin `displayName` de brigadistas.
- **`GET /me/mission`** (reloj): su disponibilidad y su misión activa, con los apoyos del incidente. La misión sigue visible en *Controlado* ("esperando cierre") y desaparece al cerrar o cancelar.
- **Contratos:** `OperationsSnapshot` (en `incidents.ts`), `WatchMission` y `WatchSnapshot` (en `dispatch.ts`).
- **Módulo `metrics`:** el cálculo de tiempos de atención (RF-64) pasó de `incidents` a `metrics`, su dueño según E3. `incidents` lo usa para el detalle.
- **Módulo `support`:** por ahora solo la lectura de solicitudes de apoyo, que antes estaba en `incidents`. Crear y atender solicitudes llega en H7.

**Ubicación de las fotos:** E3 no tiene un módulo de fotos iniciales. `/snapshot/operations` quedó en `incidents`, que ya compone el detalle con brigadistas y apoyos, y `/me/mission` en `dispatch`, dueño de las asignaciones. No se agregó ningún módulo.

| Comprobación | Resultado |
|---|---|
| Pruebas totales | 123 de 123 (7 de contratos y 116 del backend) |
| Foto de operación: solo activos, todos los brigadistas con su misión activa, solo apoyos pendientes con folio, `serverTime` actual | Sí |
| Foto de operación para la TV: sin `displayName`; el reloj no puede pedirla (403) | Sí |
| Foto del reloj: con misión (etapa, versión, prioridad y apoyos), sin misión (`null`), en *Controlado* sigue visible, al cerrar `null` y disponible | Sí |
| Stack de Docker por la LAN: foto del administrador y de una TV emparejada de verdad, sin nombres | Sí |

**Pendientes detectados:**
- **Agregados de tiempos (RF-54, prioridad C).** El contrato E6 no tiene un endpoint para ellos; se propondrá con H8.
- **Dependencia `incidents → metrics`.** El diagrama de E3 dibuja `metrics → incidents`. En el código, `metrics` solo lee la bitácora y no importa `incidents`, así que no hay ciclo. Si se prefiere seguir el diagrama al pie de la letra, el detalle tendría que componerse fuera de `incidents`.

## Resultados de H2.6

**Qué se construyó:**
- **`infrastructure/scripts/demo-http.ts`** (decisión H2-I, opción A): recorre la demo de E6 §6 contra el backend.
  - **Preparación:** administrador, catálogos, emparejamiento real del reloj y de la TV, disponibilidad y primera ubicación.
  - **D1 a D5:** alta con reintento, cercanos y asignación, misión en el reloj y aceptación con reintento, etapas con ubicación en paralelo, y cierre con tiempos, bitácora y recorrido.
  - Valida **cada respuesta** con los esquemas Zod de `shared/contracts` y comprueba las reglas clave: idempotencia, TV sin nombres, liberación del brigadista y bitácora esperada.
  - Al terminar, cierra las sesiones del reloj, la TV y el administrador.
  - Sin dependencias nuevas; se ejecuta con `npm run demo:http`.
  - Variables: `DEMO_SERVER_URL`, `DEMO_CALL_SIGN` y `DEMO_STEP_DELAY_MS` (pausa entre pasos, para seguir la demo en una pantalla).
- El script se comprueba con `npm run typecheck` (incluido en `backend/tsconfig.json`).

**Corrección encontrada con el script:** el reintento idempotente de `POST /incidents` consumía un número de folio, porque PostgreSQL evalúa el `DEFAULT` de la secuencia antes de detectar el conflicto de `ON CONFLICT`. Ahora el alta busca primero el `id`; `ON CONFLICT` queda solo para dos envíos simultáneos. Una prueba verifica que el folio siguiente al reintento es consecutivo. En la base de la demo faltan los folios 2 y 5, consumidos antes de la corrección.

| Comprobación | Resultado |
|---|---|
| Pruebas totales | 123 de 123 (7 de contratos y 116 del backend) |
| `npm run demo:http` contra Docker por la LAN | 10 pasos; todas las respuestas cumplen el contrato; código de salida 0 |
| Con `DEMO_STEP_DELAY_MS=1500` | Tiempos reales: asignación 1 s, respuesta 3 s, traslado 1 s, en sitio 1 s, total 10 s |
| Dos ejecuciones seguidas | Folios consecutivos (`INC-000006`, `INC-000007`) |
| Contraseña incorrecta o servidor apagado | Mensaje claro con el paso y la respuesta; código de salida 1 |

## Cierre de H2

**Salida del hito cumplida:** la demo completa de E6 §6 se ejecuta con un script HTTP contra el backend en Docker, sin ninguna app.

Pendientes que pasan a hitos siguientes (detalle en cada sección):

| Pendiente | Hito |
|---|---|
| Eventos de tiempo real de cada comando, salas, cierre de sockets al hacer logout, alerta al subir a *Crítica* | H3 |
| *Network Security Config* limitada a la red de la demo (ADR-011) | H4 |
| Varios relojes para un mismo brigadista; límite de envíos de ubicación; reloj del dispositivo adelantado | H5 |
| Solicitudes de apoyo (crear y atender) | H7 |
| Agregados de tiempos (RF-54) y simbología definitiva (colores e íconos) | H8 |
| VT-01 en la topología real de 4 equipos | Pospuesto por el usuario |
