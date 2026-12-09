# E3 — Módulos del sistema y responsabilidades

**Fase:** 1 · Análisis y arquitectura
**Estado:** Aprobado (2026-12-09), incluidas las decisiones M-01…M-08 de §8
**Depende de:** [E1](01-requisitos.md), [E2](02-casos-de-uso.md)

Este documento divide el sistema en **módulos lógicos** y asigna a cada uno sus
responsabilidades y casos de uso. Todavía **no** fija tecnologías internas
(JavaScript o TypeScript, ORM, conectividad del reloj). Esas decisiones van en
E4 con su ADR.

---

## 1. Visión de conjunto

```mermaid
flowchart TB
    subgraph Clientes
        PH[📱 App Smartphone<br/>Administrador]
        WA[⌚ App Smartwatch<br/>Brigadista]
        TV[📺 App Smart TV<br/>Observador]
    end

    subgraph Backend["Backend (un proceso)"]
        API[Capa HTTP<br/>REST]
        RT[Capa tiempo real<br/>Socket.IO]
        DOM[Módulos de dominio]
        BUS[(Bus de eventos<br/>interno)]
    end

    DB[(PostgreSQL)]

    PH -- REST: comandos y consultas --> API
    WA -- REST: comandos y consultas --> API
    TV -- REST: consulta inicial --> API
    RT -- eventos --> PH & WA & TV
    API --> DOM
    DOM --> DB
    DOM -- tras commit --> BUS --> RT
```

### Principio de reparto: quién decide qué

| Capa | Responsabilidad | **No** hace |
|---|---|---|
| **Backend, dominio** | Reglas de negocio, transiciones, permisos, persistencia, bitácora, tiempos | Presentación |
| **Backend, tiempo real** | Autenticar sockets, organizar salas y reenviar eventos de dominio ya confirmados | Decidir reglas ni escribir en la base |
| **Clientes** | Presentar el estado, capturar intenciones del usuario, anticipar en la interfaz qué acciones están disponibles | Decidir si una acción es válida. El backend tiene la última palabra (RNF-07) |

### Propuesta de dirección de los mensajes `[PRO]`, a justificar en E4

- **Las acciones van por REST.** Registrar, asignar, aceptar, avanzar, etc., son peticiones HTTP con respuesta explícita: éxito o error con código.
- **Los avisos van por Socket.IO.** El servidor informa a los clientes lo que **ya ocurrió**.
- **Ubicación del brigadista: pendiente.** Puede ir por REST o por socket; lo evalúa E4 por su frecuencia.

Así cada acción tiene una respuesta clara para manejar errores, reintentos e
idempotencia, y Socket.IO se usa para lo que mejor hace: difundir.

## 2. Backend: módulos de dominio

### 2.1 Mapa de módulos y dependencias

```mermaid
flowchart LR
    auth[auth]
    personnel[personnel<br/>brigadistas]
    incidents[incidents<br/>incidentes]
    dispatch[dispatch<br/>ciclo operativo]
    tracking[tracking<br/>ubicación]
    support[support<br/>apoyo]
    audit[audit<br/>bitácora]
    metrics[metrics<br/>tiempos]
    reference[reference<br/>directorio y guías]
    realtime[realtime<br/>Socket.IO]
    platform[platform<br/>db · validación · errores · config · bus]

    dispatch --> incidents
    dispatch --> personnel
    dispatch --> audit
    support --> dispatch
    support --> audit
    incidents --> audit
    personnel --> audit
    tracking --> personnel
    tracking --> dispatch
    metrics --> audit
    metrics --> incidents
    realtime --> auth

    auth & personnel & incidents & dispatch & tracking & support & audit & metrics & reference & realtime --> platform
```

**Reglas de dependencia:**
- Sin ciclos.
- `platform` y `audit` son hojas: no dependen de ningún módulo de dominio.
- **Ningún módulo de dominio depende de `realtime`.** El dominio publica hechos en el bus interno y `realtime` los escucha. Así las reglas de negocio se pueden probar sin Socket.IO (RNF-15) y el canal de tiempo real se puede cambiar sin tocar el dominio.

### 2.2 Ficha por módulo

| Módulo | Responsabilidad | Casos de uso | Datos que posee |
|---|---|---|---|
| **auth** | Inicio de sesión, emisión y verificación de credenciales, roles, token de pantalla de la TV. Permite que REST y socket identifiquen al actor. | CU-01, CU-17 | Credenciales y sesiones |
| **personnel** | Catálogo de brigadistas y **disponibilidad** (Disponible, En misión, Fuera de servicio). Consulta de disponibles. Solo `dispatch` puede poner o quitar *En misión*. | CU-16, apoyo a CU-05 | Usuarios con rol brigadista y su disponibilidad |
| **incidents** | Alta, edición y consulta de incidentes. Contiene la **máquina de estados pura**: una función que, dado un estado, una acción y un actor, devuelve el nuevo estado o un error. | CU-02, CU-03, CU-06 | Incidentes (tipo, prioridad, ubicación, etapa) |
| **dispatch** | **Ciclo operativo**: asignar, aceptar, rechazar, avanzar etapa, cerrar y cancelar. Orquesta en **una transacción** la etapa del incidente, la asignación, la disponibilidad del brigadista y la bitácora. Aplica la idempotencia. | CU-05, CU-07, CU-08, CU-11, CU-12, CU-13 | Asignaciones |
| **tracking** | Recibir ubicaciones, guardar la **última conocida** y el **recorrido** de la misión, calcular distancias (RF-14) y detectar brigadistas sin conexión. | CU-14, apoyo a CU-05 y CU-18 | Ubicaciones |
| **support** | Crear y atender solicitudes de apoyo; evitar duplicados pendientes (P-05). | CU-09, CU-15 | Solicitudes de apoyo |
| **audit** | Escribir entradas de bitácora **dentro de la transacción del llamador** y leer el historial de un incidente. Solo agregar (RF-61). | Transversal (RT-01…03), CU-04 | Bitácora |
| **metrics** | Calcular los tiempos de atención (RF-64) por incidente y los agregados (RF-54). | CU-04, CU-18 | Ninguno: lee de otros |
| **reference** | Servir el directorio público y las guías de actuación, guardados como contenido fijo versionado (P-08). | CU-20 | Archivos fijos del repositorio |
| **realtime** | Pasarela Socket.IO: autentica la conexión con `auth`, une cada socket a sus **salas** según rol y usuario, y traduce los hechos del bus a eventos para los clientes. | Transversal (RF-55), CU-10, CU-19 | Ninguno |
| **platform** | Infraestructura común: pool y transacciones de base de datos, validación de esquemas, formato de errores, configuración, registro de logs y bus interno. | — | — |

**Fuera del backend:** un **script de datos semilla** que crea usuarios
ficticios y algunos incidentes de ejemplo (RF-83, P-07). Es herramienta de
desarrollo, no un módulo de dominio.

### 2.3 ¿Por qué `dispatch` está separado de `incidents`?

Las acciones del ciclo operativo cambian **varias cosas a la vez**: la etapa del
incidente, la asignación, la disponibilidad del brigadista y la bitácora. Si
cada módulo hiciera su parte por separado:
- la lógica de "asignar" quedaría repartida en tres sitios;
- sería fácil dejar datos inconsistentes, como un incidente *Asignado* con un brigadista que sigue *Disponible*.

`dispatch` es el **único lugar** que coordina esas operaciones, dentro de una
transacción. `incidents` conserva lo que es solo del incidente (datos y
máquina de estados pura) y `personnel` lo que es solo del brigadista. Esto
cumple con "evitar lógica de negocio duplicada" (CLAUDE.md §4).

### 2.4 Capas dentro de cada módulo `[PRO]`

| Capa | Contenido | Depende de |
|---|---|---|
| **rutas** (HTTP) | Definir endpoints, validar entrada con esquema, traducir errores a códigos HTTP | servicio |
| **servicio** (casos de uso) | Orquestar: abrir transacción, aplicar reglas, escribir, registrar bitácora, publicar hecho tras commit | dominio, repositorio |
| **dominio** | Reglas puras sin E/S (máquina de estados, cálculos de tiempo y distancia). **Aquí se concentran las pruebas unitarias.** | nada |
| **repositorio** | Consultas SQL de los datos del módulo | platform/db |

Un módulo pequeño, como `reference`, puede no necesitar todas las capas.

### 2.5 Hechos de dominio (bus interno)

Los servicios publican **hechos en pasado** después de confirmar la transacción
(RT-04). `realtime` los convierte en eventos Socket.IO; el contrato se define en E7.

| Hecho (provisional) | Lo publica | Interesados (salas) |
|---|---|---|
| IncidentRegistered | incidents | administradores, TV |
| IncidentUpdated | incidents | administradores, TV, brigadista asignado |
| IncidentStageChanged | dispatch | administradores, TV, brigadista asignado |
| AssignmentCreated | dispatch | brigadista asignado, administradores, TV |
| AssignmentEnded | dispatch | brigadista afectado, administradores, TV |
| AvailabilityChanged | personnel, dispatch | administradores, TV |
| LocationUpdated | tracking | administradores, TV |
| SupportRequested / SupportResolved | support | administradores, TV, brigadista solicitante |

**Bus interno en memoria `[PRO]`.** Es el emisor de eventos del propio proceso
Node, sin Redis ni colas externas. Alcanza mientras haya **un solo proceso**
de backend (RNF-17). El riesgo de escalar a varios procesos se documenta en E8.

## 3. App Smartphone (Administrador)

| Módulo | Responsabilidad | CU |
|---|---|---|
| **feature/auth** | Inicio de sesión y almacenamiento seguro de la sesión | CU-01 |
| **feature/incidents** | Lista con filtros, detalle con bitácora y tiempos, formulario de alta y edición, cancelar, cerrar, notas | CU-02, 03, 04, 06, 07, 08, P-02 |
| **feature/dispatch** | Selector de brigadistas disponibles con distancia; asignar y reasignar | CU-05 |
| **feature/support** | Lista de solicitudes pendientes; marcar como atendida | CU-09 |
| **feature/alerts** | Mostrar alertas: incidente crítico, rechazo y apoyo | CU-19 |
| **feature/reference** | Directorio y guías (solo lectura, sin botón de llamar) | CU-20 |
| **core/map** | Componente de mapa: mostrar marcadores y elegir un punto | CU-02, 04, 05 |
| **core/sync** | Estado local = foto inicial por REST + eventos de socket; resincronizar al reconectar; indicador de conexión | CU-S1 |
| **core/network** | Cliente REST, cliente de socket, manejo uniforme de errores | — |
| **core/ui** | Tema, componentes, simbología, aviso visible de **simulación** | RNF-10 |

## 4. App Smartwatch (Brigadista)

| Módulo | Responsabilidad | CU |
|---|---|---|
| **feature/auth** | Inicio de sesión del brigadista. El mecanismo en un reloj (teclado mínimo) se define en E4 | CU-01 |
| **feature/mission** | Asignación entrante con vibración; aceptar o rechazar con motivo; misión activa con botón de etapa siguiente y confirmación; estados "Esperando cierre", "Misión cancelada" y "Misión cerrada" | CU-10, 11, 12, 13 |
| **feature/support** | Solicitar apoyo (2 toques) y ver su estado | CU-15 |
| **feature/availability** | Alternar entre *Disponible* y *Fuera de servicio* | CU-16 |
| **core/location** | Interfaz única de **fuente de ubicación** con implementaciones GPS, red y **simulada**. Envío periódico; se detiene *Fuera de servicio* (P-06) | CU-14 |
| **core/sync** | Igual que en el smartphone, más mantener la conexión durante la misión (pendiente de E4: servicio en primer plano o *push*) | CU-S1, CU-10 |
| **core/network** | Cliente REST y de socket | — |
| **core/ui** | Componentes para pantalla redonda, botones grandes y patrones de vibración | RNF-11 |

## 5. App Smart TV (Observador)

| Módulo | Responsabilidad | CU |
|---|---|---|
| **features/map** | Mapa con incidentes y brigadistas, simbología por tipo, prioridad y disponibilidad, atenuado si no hay conexión | CU-18 |
| **features/incident-board** | Lista de activos ordenada, con etapa, brigadista y tiempos | CU-18 |
| **features/units** | Conteo y lista de brigadistas por disponibilidad | CU-18 |
| **features/metrics** | Indicadores de tiempos (C) | CU-18 |
| **features/alerts** | Banda de alertas destacadas: crítico, rechazo, apoyo | CU-19 |
| **core/store** | Estado en memoria = foto inicial + eventos; resincronizar al reconectar | CU-S1 |
| **core/clock** | Recalcular cada segundo los tiempos transcurridos a partir de las marcas del servidor (sin pedir datos) | RF-53 |
| **core/connection** | Token de pantalla, cliente de socket e indicador de conexión | CU-17 |

## 6. Código compartido entre aplicaciones

Hay tres candidatos. Se deciden en E4 y E9; aquí solo se identifican.

| Candidato | Qué compartiría | Por qué importa |
|---|---|---|
| **Módulo Kotlin compartido** (smartphone y reloj) | Modelos de datos, cliente REST y de socket, sesión, sincronización | Ambas apps hablan con el mismo backend y la misma API. Sin compartir, esa lógica de cliente se escribiría dos veces. |
| **Contratos** (backend y TV) | Esquemas y tipos de las peticiones y eventos | Si el backend usa TypeScript, la TV puede reutilizar los mismos tipos. Esto depende de la decisión JavaScript o TypeScript de E4. |
| **Recursos de simbología** | Íconos de tipos de incidente y prioridades | Que el mapa del smartphone y el de la TV usen los mismos símbolos (RF-71) |

## 7. Matriz de responsabilidades por aplicación

| Capacidad | Smartphone | Smartwatch | Smart TV | Backend |
|---|---|---|---|---|
| Registrar, editar, cancelar, cerrar | ✍️ inicia | — | 👁 ve | ✅ decide y persiste |
| Asignar | ✍️ inicia | 👁 recibe | 👁 ve | ✅ decide y persiste |
| Aceptar, rechazar, avanzar etapa | 👁 ve | ✍️ inicia | 👁 ve | ✅ decide y persiste |
| Ubicación del brigadista | 👁 ve | ✍️ envía | 👁 ve | ✅ guarda y difunde |
| Solicitud de apoyo | ✍️ atiende | ✍️ solicita | 👁 ve | ✅ decide y persiste |
| Disponibilidad | 👁 ve | ✍️ cambia | 👁 ve | ✅ decide y persiste |
| Tiempos de atención | 👁 ve | — | 👁 ve (reloj local) | ✅ calcula |
| Bitácora | 👁 ve | — | — | ✅ escribe |
| Alertas | 👁 notifica | 📳 vibra (asignación) | 👁 destaca | ✅ origina el hecho |

## 8. Decisiones de este entregable

| # | Decisión | Propuesta | Razón principal |
|---|---|---|---|
| M-01 | Forma del backend | **Monolito modular**: un solo proceso con módulos de fronteras claras, no microservicios | Una sola base de datos, escala de demo y operaciones que cruzan módulos en **una transacción** (asignar). Con microservicios harían falta transacciones distribuidas. Se formaliza como ADR en E4. |
| M-02 | `dispatch` separado de `incidents` | Sí | Un único lugar para las operaciones que cruzan módulos (§2.3) |
| M-03 | El dominio no conoce Socket.IO; bus interno en memoria | Sí | Dominio que se puede probar sin red; tiempo real reemplazable |
| M-04 | Acciones por REST, avisos por Socket.IO | Sí, salvo la ubicación, que se evalúa en E4 | Respuesta explícita por acción; manejo claro de errores y reintentos |
| M-05 | Máquina de estados como función pura en `incidents` | Sí | Se puede probar con pruebas unitarias sin base de datos |
| M-06 | Tiempos **calculados al consultar**, no guardados como columnas aparte | Sí, sujeto a E5 | Con la escala de la demo calcular es barato, y no se duplica información que ya está en la bitácora |
| M-07 | Directorio y guías servidos por el backend (módulo `reference`) | Sí | Una sola fuente para smartphone y TV; se actualiza sin publicar una nueva versión de la app |
| M-08 | Identificar el módulo Kotlin compartido como candidato | Sí; la decisión final en E4 y E9 | Evitar duplicar la lógica de cliente entre smartphone y reloj |
