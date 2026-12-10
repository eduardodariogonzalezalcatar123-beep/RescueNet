# E7 — Contratos de eventos Socket.IO

**Fase:** 1 · Análisis y arquitectura
**Estado:** Aprobado (2026-12-09), incluidas las decisiones S-01…S-09 de §9
**Depende de:** [E3](03-modulos.md) §2.5, [E4](04-arquitectura.md) (ADR-002, 004, 010, 011), [E6](06-api-rest.md)
**Esquemas formales:** [`api/openapi.yaml`](api/openapi.yaml), componentes `Rt*`

Recordatorio de ADR-002: **el socket solo transporta avisos del servidor a los
clientes.** Las acciones van siempre por REST. Este documento define qué avisos
existen, a quién llegan y cómo los procesa cada cliente.

---

## 1. Conexión

| Aspecto | Valor |
|---|---|
| URL | La misma del backend: `http://<servidor>:3000`, ruta por defecto `/socket.io` |
| Espacio de nombres | `/` (por defecto) |
| Transporte | Valores por defecto de Socket.IO: empieza con *long-polling* y sube a WebSocket |
| Handshake | `auth: { token: "<token de sesión>", protocol: 1 }`. El servidor acepta `protocol` como número `1` o como texto `"1"`, porque el cliente Java/Kotlin 2.x solo envía textos en `auth` (hallazgo de VT-02, aprobado 2026-12-09) |
| Latido | `pingInterval`/`pingTimeout` por defecto de Socket.IO; detectan conexiones muertas |
| Clientes | `socket.io-client` (TV) y `io.socket:socket.io-client` 2.x (Kotlin) (ADR-002) |

### 1.1 Autenticación del handshake (ADR-004)

1. El middleware de conexión busca la sesión por el hash del token. Si no existe o está revocada, rechaza con `connect_error` y `data: { code: "UNAUTHENTICATED" }`.
2. Si `protocol` no es una versión soportada, rechaza con `UNSUPPORTED_PROTOCOL`. Esto permite evolucionar los eventos sin romper apps instaladas, igual que `/api/v1` en REST.
3. Si todo es correcto, guarda en `socket.data` el `sessionId`, el `role` y el `brigadistId`, y **une el socket a sus salas** (§2).

**El cliente ante `UNAUTHENTICATED`:** **no** reintenta. Lleva al usuario a
iniciar sesión o a emparejar de nuevo.

### 1.2 Cierre de sesión y revocación

Al hacer `POST /auth/logout`, el servidor desconecta los sockets de esa sesión
con `disconnect(true)`. En el cliente, el motivo de desconexión es
`"io server disconnect"`, y en ese caso Socket.IO **no reconecta solo**: el
cliente vuelve a la pantalla de acceso.

## 2. Salas

| Sala | Miembros | Recibe |
|---|---|---|
| `admins` | Sockets con rol ADMIN | Todo lo operativo, con datos completos |
| `displays` | Sockets con rol DISPLAY | Todo lo operativo, **sin `displayName`** de brigadistas (R-05) |
| `brigadist:{id}` | Sockets del brigadista `{id}` | Solo su misión, su disponibilidad y sus apoyos |
| `session:{id}` | El socket de esa sesión | Uso interno: desconectar al revocar |

Las salas las asigna **solo el servidor**, a partir de la sesión. El cliente no
puede pedir unirse a una sala (RNF-08).

## 3. Catálogo de eventos (servidor → cliente)

Principio: **cada evento lleva el estado completo resultante** del recurso, no
solo la diferencia (*event-carried state transfer*). El cliente **reemplaza**
su copia si la versión es mayor. No necesita reconstruir estado a partir de
diferencias, y un evento perdido se corrige con el siguiente o con la
resincronización.

| Evento | Salas | Carga (`openapi.yaml`) | Hecho de dominio (E3 §2.5) |
|---|---|---|---|
| `incident.registered` | admins, displays | `RtIncidentRegistered` | IncidentRegistered |
| `incident.changed` | admins, displays | `RtIncidentChanged` | IncidentUpdated, IncidentStageChanged, AssignmentCreated, AssignmentEnded, SupportRequested/Resolved (contador) |
| `brigadist.changed` | admins, displays | `RtBrigadistChanged` | AvailabilityChanged |
| `brigadist.location` | admins, displays | `RtBrigadistLocation` | LocationUpdated |
| `support.requested` | admins, displays, brigadist:{id} | `RtSupportEvent` | SupportRequested |
| `support.resolved` | admins, displays, brigadist:{id} | `RtSupportEvent` | SupportResolved |
| `mission.assigned` | brigadist:{id} | `RtMissionAssigned` | AssignmentCreated |
| `mission.changed` | brigadist:{id} | `RtMissionChanged` | IncidentStageChanged, IncidentUpdated, Support* |
| `mission.ended` | brigadist:{id} | `RtMissionEnded` | AssignmentEnded |

**Todas** las cargas incluyen `serverTime` para la corrección del desfase de reloj (ADR-011).

### 3.1 `incident.changed`: el campo `change`

Un solo evento para cualquier cambio del incidente. `change` indica la causa,
para que los clientes decidan alertas sin comparar estados:

| `change` | Causa |
|---|---|
| `UPDATED` | Edición de descripción o prioridad (incluye `previousPriorityCode` si cambió la prioridad) |
| `ASSIGNED` | Asignación creada |
| `ACCEPTED` | Brigadista aceptó |
| `REJECTED` | Brigadista rechazó |
| `STAGE_CHANGED` | En camino, en sitio o controlado |
| `CLOSED` | Cerrado: los clientes lo **quitan** de los activos |
| `CANCELLED` | Cancelado: los clientes lo **quitan** de los activos |
| `SUPPORT_CHANGED` | Cambió `pendingSupportCount` |

### 3.2 Ejemplo

```jsonc
// evento "incident.changed" a la sala displays
{
  "serverTime": "2026-12-09T18:42:07.512Z",
  "change": "ACCEPTED",
  "previousPriorityCode": null,
  "incident": {
    "id": "6f1c…", "folio": "INC-000123",
    "typeCode": "FIRE", "priorityCode": "CRITICAL",
    "stage": "ACCEPTED", "stageChangedAt": "2026-12-09T18:42:07.498Z",
    "location": { "latitude": 19.4326, "longitude": -99.1332, "reference": "Zócalo" },
    "createdAt": "2026-12-09T18:40:51.003Z",
    "version": 3,
    "assignedBrigadist": { "id": "a9e2…", "callSign": "B-07" },
    "pendingSupportCount": 0
  }
}
```

## 4. Alertas (CU-19): se derivan de los eventos

Como estableció E2, una alerta **no es una entidad ni un evento propio**. Cada
cliente la deriva así:

| Alerta | Regla | Smartphone | TV | Reloj |
|---|---|---|---|---|
| Incidente crítico nuevo | `incident.registered` con `priorityCode = CRITICAL` | Notificación | Destacado | — |
| Subió a crítico | `incident.changed`, `change = UPDATED`, `previousPriorityCode ≠ CRITICAL` y ahora `CRITICAL` | Notificación | Destacado | `mission.changed` → vibración breve |
| Misión rechazada | `incident.changed`, `change = REJECTED` | Notificación | "Necesita reasignación" | — |
| Apoyo solicitado | `support.requested` | Notificación | Destacado hasta resolverse | Confirmación |
| Nueva misión | `mission.assigned` | — | — | **Vibración** + pantalla de misión (CU-10) |
| Misión cancelada | `mission.ended`, `reason = CANCELLED` | — | — | Vibración + aviso |

**Tras una resincronización no se repiten alertas.** Las alertas solo se
disparan por eventos recibidos en vivo, nunca al aplicar una foto inicial.
Excepción: el reloj **sí** muestra la pantalla de misión pendiente si la foto
trae una misión en `ASSIGNED`. Así cubre el caso de CU-10 1a: asignación
recibida mientras estaba desconectado.

## 5. Procesamiento en el cliente (ADR-002, ADR-010)

```mermaid
flowchart TD
    C[connect] --> B[Empezar a guardar eventos en espera]
    B --> S[GET foto inicial]
    S --> A[Aplicar foto · guardar versiones]
    A --> D[Aplicar los eventos en espera]
    D --> L[Modo en vivo]
    L --> E{Evento recibido}
    E --> V{¿versión mayor<br/>que la conocida?}
    V -- sí --> R[Reemplazar recurso · ¿alerta?]
    V -- no --> X[Descartar]
    E -- no se puede interpretar --> Z[Registrar y resincronizar]
    L -- disconnect --> O[Indicar sin conexión] --> C
```

**Regla de orden por tipo de recurso:**

| Recurso | Clave de orden | Regla |
|---|---|---|
| Incidente | `incident.version` | Aplicar solo si es mayor que la conocida |
| Brigadista (disponibilidad) | `brigadist.version` | Igual |
| Ubicación | `lastLocation.receivedAt` | Aplicar solo si es más reciente |
| Solicitud de apoyo | `status` | `RESOLVED` nunca vuelve a `PENDING` |
| Misión (reloj) | `mission.version` (versión del incidente) | Igual que el incidente; `mission.ended` con `incidentVersion` ≥ la conocida cierra la misión |

**Reconexión (valores propuestos):** espera inicial de 1 s, máximo de 10 s,
aleatorización de 0.5 (parámetros estándar de Socket.IO). **En cada `connect`**,
no solo en el primero, se repite la resincronización completa.

## 6. Garantías y límites

| Garantía | ¿Sí o no? | Explicación |
|---|---|---|
| Un evento se emite solo después del commit | Sí | RT-04, ADR-001 |
| Orden de llegada dentro de una conexión | Sí | Socket.IO sobre una conexión mantiene el orden de emisión |
| Orden global entre transacciones concurrentes | No | Dos commits casi simultáneos pueden emitirse en otro orden. **Las versiones lo resuelven** (§5) |
| Entrega mientras el cliente está desconectado | No | Se pierde; la **resincronización** lo recupera (ADR-002) |
| Entrega exactamente una vez | No | Puede haber duplicados tras reconectar; las versiones los vuelven inofensivos |
| El cliente es la fuente de verdad | No | Nunca; los eventos solo reflejan PostgreSQL (RNF-02) |

## 7. Volumen esperado (RNF-17)

| Evento | Frecuencia aproximada en la demo |
|---|---|
| `brigadist.location` | 1 cada 15 s por brigadista en misión; 1 cada 60 s disponible |
| Resto | Uno por acción humana |

Con decenas de brigadistas se generan unos pocos eventos por segundo como
máximo. No hace falta agrupar ni reducir eventos.

## 8. Lo que el socket **no** hace

| No | Por qué |
|---|---|
| Recibir acciones del cliente (`socket.emit` de dominio) | Un solo camino de entrada validado: REST (ADR-002) |
| Confirmaciones (*acks*) del servidor por evento | La resincronización ya cubre la pérdida; los *acks* no añaden garantías útiles aquí |
| Recuperación de estado de Socket.IO como garantía | Opcional, no se depende de ella (ADR-002) |
| Eventos de alerta separados | Las alertas se derivan (§4) |

## 9. Decisiones de este entregable

| # | Decisión | Propuesta | Razón |
|---|---|---|---|
| S-01 | Los eventos llevan el **estado completo** del recurso | Sí | Clientes simples: reemplazar si la versión es mayor |
| S-02 | Eventos separados para el reloj (`mission.*`) | Sí | El reloj recibe solo lo que muestra (RNF-11) y nada sobre otros incidentes |
| S-03 | Un único `incident.changed` con campo `change` | Sí | Menos eventos que mantener; las alertas siguen siendo precisas |
| S-04 | Alertas derivadas en el cliente, sin evento propio | Sí | Coherente con E2 (CU-19) |
| S-05 | `protocol: 1` en el handshake | Sí | Evolución sin romper apps instaladas |
| S-06 | Las salas las asigna solo el servidor | Sí | Seguridad (RNF-08) |
| S-07 | Formato del contrato: este Markdown + esquemas `Rt*` en `openapi.yaml`, **sin AsyncAPI** | Sí | Una sola fuente de esquemas y sin otra herramienta. AsyncAPI aportaría poco con 9 eventos de una sola dirección |
| S-08 | Sin *acks* ni emisiones del cliente | Sí | §8 |
| S-09 | No repetir alertas al resincronizar (salvo misión pendiente en el reloj) | Sí | Evita avalanchas de notificaciones al reconectar |
