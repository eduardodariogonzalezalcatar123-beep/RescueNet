# H3: Tiempo real, registro de avance

**Hito:** H3 de la [hoja de ruta](../09-monorepo-y-roadmap.md).
**Salida esperada:** los eventos de E7 verificados por prueba automática, incluido qué evento llega a qué sala y que la TV no recibe `displayName`.

## Estado

| Paso | Contenido | Estado | Fecha |
|---|---|---|---|
| H3.1 | Bus interno, contratos `Rt*`, corrección de RT-01 | Verificado | 2026-12-09 |
| H3.2 | Módulo `realtime`: salas, enrutamiento por sala, desconexión al hacer logout | Verificado | 2026-12-09 |
| H3.3 | Publicar hechos desde `incidents`, `dispatch`, `personnel` y `tracking` | Verificado | 2026-12-09 |
| H3.4 | Pruebas de integración por sala y latencia | Verificado | 2026-12-09 |
| H3.5 | La demo por HTTP escucha y verifica los eventos | Verificado | 2026-12-09 |

**H3 cerrado (2026-12-09).** Ver el cierre al final.

## Decisiones aprobadas (2026-12-09)

| # | Decisión |
|---|---|
| H3-A | Cada hecho del bus lleva el **estado resultante, leído dentro de la misma transacción**; `realtime` solo enruta y quita lo que una sala no debe ver |
| H3-B | `socket.io-client` 4.8.4 como dependencia de **desarrollo** del backend, para pruebas y para la demo |
| H3-C | Una sola entrada de bitácora por edición: `INCIDENT_UPDATED` con `details: { changes: [{ field, old, new }, …] }` (RT-01). E5 §3.8 actualizado |
| H3-D | Los eventos de apoyo (`support.*` y `SUPPORT_CHANGED`) quedan con contrato y enrutamiento listos y se verifican en H7 |

Aclaración de E7 aplicada sin cambiar el documento: la sala `brigadist:{id}` no recibe `brigadist.changed` (catálogo de §3); el reloj conoce su disponibilidad por `mission.ended` y por la respuesta de su propio `PUT /me/availability`.

## Resultados de H3.1

**Qué se construyó:**
- **`backend/src/platform/bus.ts`:** bus de hechos en memoria (`DomainBus`) con los hechos de E3 §2.5, tipados como unión discriminada. Un suscriptor que falla no afecta a los demás ni a la petición. `transactionWithFacts` junta los hechos durante la transacción y los publica **solo después del COMMIT** (RT-04).
- **`shared/contracts/realtime.ts`:** los 9 eventos de E7 §3 con su esquema (`RealtimeEvents`), `RtIncidentChange`, `RtMissionEnded` y `RtConnectError`. Una prueba compara la lista con el catálogo de E7 y los valores con `openapi.yaml`.
- **Corrección de RT-01 (H3-C):** `PATCH /incidents/{id}` escribe una sola entrada aunque cambie descripción y prioridad. El alta idempotente recupera los valores originales desde el nuevo formato.

**Dependencia instalada:** `socket.io-client` 4.8.4, solo de desarrollo y con versión exacta.
- `npm audit` encontró una vulnerabilidad alta en `ws` 8.21.3 ([GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr)): un servidor malicioso puede agotar la memoria del **cliente**. La trae `engine.io-client` 6.6.8 (la última), que fija `ws ~8.18.3`. El servidor ya usaba `ws` 8.23.2, que no está afectada.
- La solución que propone `npm audit fix --force` (bajar a `socket.io-client` 4.2.0) no se aplicó, porque rompe la compatibilidad.
- Se agregó en el `package.json` raíz un `override` que fuerza `ws` 8.23.2 solo dentro de `engine.io-client` (misma versión mayor). Resultado: `npm audit` sin vulnerabilidades y el cliente recibe eventos por WebSocket.

| Comprobación | Resultado |
|---|---|
| Pruebas totales | 132 de 132 (10 de contratos y 122 del backend) |
| Bus: orden de entrega, suscriptor que falla, cancelar suscripción | Sí |
| RT-04: publica después del COMMIT; nada si falla el COMMIT o el trabajo | Sí |
| Contratos: los 9 eventos coinciden con E7 §3; `change` y `reason` coinciden con `openapi.yaml`; todos exigen `serverTime` | Sí |
| RT-01: una edición de dos campos genera una sola entrada | Sí |
| `npm audit` | 0 vulnerabilidades |

**Notas:**
- Las entradas `INCIDENT_UPDATED` que ya estaban en la base de la demo (`INC-000001`, de la prueba de humo de H2.3) conservan el formato anterior, porque la bitácora es de solo agregar. No afectan ningún cálculo.

## Resultados de H3.2

**Qué se construyó:**
- **Módulo `backend/src/modules/realtime/`** (E3 lo define como módulo; antes era `platform/realtime.ts`):
  - **`server.ts`:**
    - El handshake de H2.2 se mantiene.
    - Al conectar, cada socket se une a sus salas según la sesión: `session:{id}` más `admins`, `displays` o `brigadist:{id}`. El cliente no puede pedir salas: no hay manejadores de eventos del cliente (E7 §8).
    - Se suscribe al bus. Cada hecho se emite a sus salas, y `SessionRevoked` desconecta los sockets de esa sesión con `disconnectSockets(true)`.
  - **`fact-router.ts`:** función pura que convierte cada hecho en los eventos de E7 §3 por sala, con `serverTime`. Para `displays` quita el `displayName` de los brigadistas en incidentes, brigadistas y apoyos, sin modificar el hecho original.
- **`auth`:** `logout` publica `SessionRevoked` después de revocar la sesión en la base.
- **`createServices`** crea un `DomainBus` compartido; `main.ts` se lo pasa a `realtime`.
- **Ayudas de prueba:** `tests/helpers/socket-client.ts` (cliente que registra eventos y espera uno concreto con plazo, sin pausas fijas) y `tests/helpers/realtime-samples.ts`.

| Comprobación | Resultado |
|---|---|
| Pruebas totales | 148 de 148 (10 de contratos y 138 del backend) |
| Enrutador: cada uno de los hechos produce exactamente los eventos y salas de E7 §3; cargas validadas con `shared/contracts/realtime.ts`; ninguna carga a `displays` lleva `displayName`; el hecho original no se modifica | 11 de 11 |
| Sockets reales: cada rol en sus salas; un hecho llega a las salas correctas y a ninguna otra; otro reloj no ve misiones ajenas; la TV nunca recibe nombres | Sí |
| El cliente no puede unirse a salas ni emitir acciones | Sí |
| Logout: desconecta todos los sockets de esa sesión (`io server disconnect`) y solo esos | Sí |
| `POST /auth/logout` publica `SessionRevoked` con la sesión ya revocada en la base | Sí |
| Stack de Docker por la LAN: administrador y TV emparejada por WebSocket; token inventado rechazado; logout de la TV la desconecta y el administrador sigue conectado; reconectar con el token revocado da `UNAUTHENTICATED` | Sí |

**Notas:**
- Con varios sockets de una misma sesión (p. ej. la TV recargada), el logout cierra todos.
- Todavía ningún módulo publica hechos de dominio: eso es H3.3.

## Resultados de H3.3

**Qué se construyó:**
- Los cuatro módulos publican con `transactionWithFacts`. Los hechos se arman **dentro de la transacción, después de escribir** (H3-A) y se publican tras el COMMIT (RT-04):

| Comando | Hechos |
|---|---|
| `POST /incidents` (nuevo) | `IncidentRegistered` |
| `PATCH /incidents/{id}` (con cambios) | `IncidentUpdated`, con `previousPriorityCode` si cambió la prioridad y la misión si hay asignación activa |
| `POST …/assignment` | `AssignmentCreated` (con la misión del reloj), `AvailabilityChanged` |
| `stage` ACCEPTED, EN_ROUTE, ON_SITE, CONTROLLED | `IncidentStageChanged` (`ACCEPTED` o `STAGE_CHANGED`) con la misión del reloj |
| `stage` REJECTED, CLOSED, CANCELLED | `IncidentStageChanged`; si había asignación activa, `AssignmentEnded` con su motivo y `AvailabilityChanged` |
| `PUT /me/availability` (con cambio) | `AvailabilityChanged` |
| `POST /me/location` (punto aceptado) | `LocationUpdated`, con la hora del servidor |

- **`incidents/mission-view.ts`:** la misión vista desde el reloj (`WatchMission`), compartida por `GET /me/mission` y los eventos `mission.*`. Vive en `incidents`, dueño de los datos del incidente, para que `dispatch` e `incidents` la usen sin dependencias circulares. Sustituye la consulta que estaba dentro de `/me/mission`.
- **`findIncidentSummary`:** el resumen de un incidente, el mismo formato de la lista y de los eventos.
- Las notas (P-02) no publican nada: E7 no tiene evento para ellas.

| Comprobación | Resultado |
|---|---|
| Pruebas totales | 154 de 154 (10 de contratos y 144 del backend) |
| Cada comando publica exactamente sus hechos, en orden, con la versión confirmada | Sí |
| La misión del reloj acompaña los cambios mientras la asignación está activa y desaparece al terminar | Sí |
| `previousPriorityCode` solo cuando cambió la prioridad | Sí |
| Reintentos, comandos rechazados (403, 409) y valores sin cambio no publican nada | Sí |
| Ubicación: un punto más antiguo no publica; `receivedAt` es la hora del servidor | Sí |
| Stack de Docker por la LAN: con un administrador escuchando por WebSocket, `npm run demo:http` produjo 13 eventos en el orden de la demo, con 0 a 2 ms entre `serverTime` y la recepción (RNF-01: menos de 2 s) | Sí |

## Resultados de H3.4

**Qué se construyó:**
- **`backend/tests/realtime-e2e.test.ts`:** la demo por HTTP con PostgreSQL real y cuatro clientes Socket.IO reales conectados por WebSocket: administrador, TV y dos relojes (R-01 y R-02).
- **`tests/helpers/http-app.ts`:** con el bus en las dependencias, monta Socket.IO sobre el mismo servidor HTTP que la API, igual que `main.ts`.
- **Cómo se comprueba que algo no llegó, sin pausas fijas:** al final se envía una asignación de "marca" a cada reloj. Socket.IO conserva el orden en cada conexión, así que al recibir la marca ya llegó todo lo anterior y lo que falte no llegará.

| Comprobación | Resultado |
|---|---|
| Administrador y TV reciben la misma secuencia: `REGISTERED`, `ASSIGNED`, `UPDATED`, `ACCEPTED`, 3 × `STAGE_CHANGED`, `CLOSED` | Sí |
| Versiones del incidente estrictamente crecientes, de 1 a 8 (ADR-010) | Sí |
| "Subió a crítico": `UPDATED` con `previousPriorityCode = HIGH` (E7 §4) | Sí |
| Disponibilidad (`ON_MISSION` y `AVAILABLE`) y las 4 ubicaciones de R-01 en las salas de operación | Sí |
| **Privacidad:** la TV no recibe ningún `displayName`; el administrador sí | Sí |
| Ni el administrador ni la TV reciben eventos `mission.*` | Sí |
| El reloj de R-01 recibe solo `mission.*` de su misión: asignada, 5 cambios con versiones 3 a 7, y `mission.ended` (`CLOSED`, versión 8, disponible) | Sí |
| El reloj de R-02 no recibe nada de la misión de R-01 | Sí |
| Todas las cargas cumplen `shared/contracts/realtime.ts` | Sí |
| **Latencia (RNF-01):** cada evento llega en menos de 2 s desde su `serverTime`, y desde la petición HTTP hasta el evento | Sí |
| Al recibir `incident.registered`, el incidente ya está confirmado en la base (RT-04) | Sí |
| Rechazo: administrador y TV ven `REJECTED` sin brigadista asignado; el reloj recibe `mission.ended` con motivo `REJECTED` | Sí |
| **Resincronización (CU-S1):** la TV se desconecta, pierde 2 cambios, se reconecta, la foto inicial trae la etapa y versión vigentes y el siguiente evento en vivo tiene una versión mayor | Sí |
| Estabilidad: la prueba repetida 5 veces seguidas | 5 de 5, unos 0,8 s cada una |
| **Prueba de mutación:** con el filtro de nombres de la TV roto a propósito, la prueba falla con "la TV recibió un displayName"; restaurado, vuelve a pasar | Sí |
| Pruebas totales | 157 de 157 (10 de contratos y 147 del backend) |

**Salida de H3:**
- Los **7 eventos** que producen los módulos actuales quedan verificados por prueba automática.
- `support.requested`, `support.resolved` y el cambio `SUPPORT_CHANGED` tienen contrato y enrutamiento probados (prueba unitaria del enrutador) y se verificarán de punta a punta en H7 (decisión H3-D).

## Resultados de H3.5

**Qué se construyó:**
- **`infrastructure/scripts/demo-http.ts`** ahora también se conecta por Socket.IO como smartphone (sala `admins`), TV (`displays`) y reloj (`brigadist:{id}`), con WebSocket y sin reconexión automática.
- En cada paso espera los eventos de E7 que ese paso debe producir, con un plazo de 5 s. Si un evento no llega, o una carga no cumple `shared/contracts/realtime.ts`, la demo termina con código 1 y dice qué faltó.
- **Paso final "Tiempo real · lo que cada sala recibió":**
  - Las versiones del incidente llegan del 1 al 7, sin duplicados por los reintentos.
  - La TV no recibe ningún `displayName`.
  - El reloj recibe solo `mission.*` de su misión, y nadie más recibe `mission.*`.
  - Todas las latencias están por debajo de 2 s.
- **Cierre:** el logout de las tres sesiones desconecta sus sockets desde el servidor (`io server disconnect`).
- No hubo dependencias nuevas: usa `socket.io-client` (decisión H3-B).

| Comprobación | Resultado |
|---|---|
| Stack de Docker por la LAN, sin pausas: 11 pasos, 31 eventos verificados, latencia máxima 2 ms | Sí, código 0 |
| Con pausas de 1 s entre pasos: latencia máxima 4 ms | Sí, código 0 |
| **Prueba de fallo:** con `mission.assigned` suprimido a propósito en un backend local, la demo termina con "reloj: no llegó mission.assigned (el reloj vibra (CU-10)) en 5000 ms" y código 1. Código restaurado después | Sí |
| Pruebas totales | 157 de 157 (10 de contratos y 147 del backend) |

**Nota sobre la base de la demo:** la prueba de fallo dejó `INC-000010` asignado a B-01. Se canceló por la API (motivo "Simulación: limpieza tras prueba de fallo de la demo") y B-01 quedó *Disponible*.

## Cierre de H3

| Salida esperada (hoja de ruta) | Evidencia |
|---|---|
| Los eventos de E7 verificados por prueba automática | `backend/tests/realtime-e2e.test.ts` (punta a punta), `facts.test.ts` (hechos por comando), `fact-router.test.ts` (enrutamiento de los 9 eventos) |
| Qué evento llega a qué sala | Pruebas de punta a punta con 4 sockets reales y `npm run demo:http` contra Docker |
| La TV no recibe `displayName` | Prueba automática, prueba de mutación y la demo |
| Latencia menor a 2 s (RNF-01) | Medida en cada evento; de 0 a 4 ms en red local |

**Pendientes que pasan a otros hitos:**
- **H7:** verificación de punta a punta de los eventos de apoyo (`support.*` y `SUPPORT_CHANGED`) (H3-D).
- **H5:** límite de frecuencia de ubicación, reloj del dispositivo adelantado y varios relojes por brigadista.
- **H8:** agregados de RF-54.
- **H1:** VT-01, pospuesta por decisión del usuario.
