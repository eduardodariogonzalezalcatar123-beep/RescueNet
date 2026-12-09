# E4 — Arquitectura general

**Fase:** 1 · Análisis y arquitectura
**Estado:** Aprobado (2026-12-09)
**Depende de:** [E1](01-requisitos.md), [E2](02-casos-de-uso.md), [E3](03-modulos.md)

Este documento describe la arquitectura con diagramas C4 (niveles 1 y 2), los
flujos de ejecución clave y la vista de despliegue. Cada decisión técnica está
justificada en un **ADR** (*Architecture Decision Record*) dentro de
[`adr/`](adr/), con opciones evaluadas y fuentes.

---

## 1. Índice de decisiones (ADR)

| ADR | Decisión | Estado |
|---|---|---|
| [001](adr/ADR-001-monolito-modular.md) | Backend como **monolito modular** | ✅ Aceptado (M-01, E3) |
| [002](adr/ADR-002-comunicacion-rest-socketio.md) | **Acciones por REST**, avisos por Socket.IO, ubicación por REST, **foto inicial + eventos** con resincronización propia | ✅ Aceptado |
| [003](adr/ADR-003-conectividad-reloj.md) | Reloj **independiente** conectado directo al backend; **sesión de servicio** con *Ongoing Activity* para recibir asignaciones | ✅ Aceptado |
| [004](adr/ADR-004-autenticacion.md) | Tokens opacos en BD; **emparejamiento por código** para reloj y TV | ✅ Aceptado |
| [005](adr/ADR-005-lenguaje-runtime-backend.md) | Backend en **TypeScript** sobre **Node.js 26 LTS** y **Express 5** | ✅ Aceptado |
| [006](adr/ADR-006-acceso-datos.md) | **SQL directo** con `pg` y migraciones en SQL | ✅ Aceptado |
| [007](adr/ADR-007-validacion.md) | Validación con **Zod 4** como fuente única de esquemas | ✅ Aceptado |
| [008](adr/ADR-008-cartografia.md) | Cartografía **OpenStreetMap** con **MapLibre** en smartphone y TV; sin mapa en el reloj | ✅ Aceptado |
| [009](adr/ADR-009-entrega-smart-tv.md) | Interfaz de la TV en **React** servida por el backend; en el emulador de Android TV se muestra con una **app contenedora WebView** mínima | ✅ Aceptado (revisado) |
| [010](adr/ADR-010-consistencia-concurrencia.md) | Bloqueo de fila en transacción, **versión por incidente** y comandos con **etapa destino explícita** (idempotencia) | ✅ Aceptado |
| [011](adr/ADR-011-entorno-ejecucion.md) | Docker Compose en el servidor; **4 máquinas** en red local; corrección del desfase de reloj | ✅ Aceptado (revisado) |

## 2. C4 nivel 1 — Contexto

```mermaid
flowchart TB
    ADM([👤 Administrador])
    BRG([👤 Brigadista])
    OBS([👤 Observador])

    RN[[RescueNet<br/>Sistema de coordinación simulado]]

    OSM[(Servidor de teselas<br/>OpenStreetMap)]
    REAL[Servicios de emergencia reales]

    ADM -- registra, asigna, cierra --> RN
    BRG -- acepta, avanza, pide apoyo, envía ubicación --> RN
    RN -- muestra panorama --> OBS
    RN -- solicita teselas de mapa --> OSM
    RN -. ❌ NUNCA .-> REAL
```

La única dependencia externa son las **teselas del mapa**. No hay integración
con servicios de emergencia reales (RNF-10). El directorio público es contenido
de texto fijo.

## 3. C4 nivel 2 — Contenedores

```mermaid
flowchart TB
    subgraph Dispositivos
        PH["📱 App Smartphone<br/><i>Kotlin · Jetpack Compose</i><br/>Administrador"]
        WA["⌚ App Smartwatch<br/><i>Kotlin · Compose for Wear OS</i><br/>Brigadista · independiente"]
        TVB["📺 Android TV: app contenedora WebView<br/>que muestra la interfaz <i>React · TypeScript</i><br/>Observador"]
    end

    subgraph Servidor["Docker Compose"]
        BE["⚙️ Backend<br/><i>Node.js 26 · Express 5 · Socket.IO · TypeScript</i><br/>Monolito modular<br/>+ sirve la app web de la TV"]
        DB[("🗄️ PostgreSQL<br/>Fuente de verdad")]
    end

    OSM[(Teselas OSM)]

    PH -- "HTTPS/HTTP · REST JSON" --> BE
    WA -- "REST JSON" --> BE
    TVB -- "REST JSON (foto inicial)<br/>+ descarga de la app" --> BE
    BE == "Socket.IO (WebSocket)<br/>eventos" ==> PH & WA & TVB
    BE -- "SQL (pg)" --> DB
    PH & TVB -- teselas --> OSM
```

| Contenedor | Tecnología | Responsabilidad | ADR |
|---|---|---|---|
| App Smartphone | Kotlin, Jetpack Compose, MapLibre | Interfaz del administrador | 008 |
| App Smartwatch | Kotlin, Compose for Wear OS | Interfaz del brigadista, ubicación, sesión de servicio | 003 |
| App Smart TV | React, TypeScript, MapLibre GL JS | Centro de operaciones, solo lectura | 008, 009 |
| Backend | Node.js 26, Express 5, Socket.IO, Zod, pg | Reglas, persistencia, tiempo real, auth | 001, 002, 004–007, 010 |
| PostgreSQL | PostgreSQL | Fuente de verdad | 006 |

## 4. Flujos de ejecución clave

### 4.1 Una acción del usuario (p. ej. aceptar misión)

```mermaid
sequenceDiagram
    participant W as Reloj
    participant R as Ruta REST
    participant S as Servicio dispatch
    participant DB as PostgreSQL
    participant B as Bus interno
    participant RT as realtime
    participant O as TV / Smartphone

    W->>R: POST /incidents/{id}/stage {target:"ACCEPTED"}
    R->>R: autenticar + validar esquema (Zod)
    R->>S: acceptMission(actor, id)
    S->>DB: BEGIN · SELECT … FOR UPDATE
    S->>S: máquina de estados (pura)
    S->>DB: UPDATE incidente (version+1) · INSERT bitácora
    S->>DB: COMMIT
    S->>B: IncidentStageChanged(v=n+1)
    S-->>R: estado nuevo
    R-->>W: 200 + incidente (v=n+1)
    B->>RT: hecho
    RT-->>O: evento a salas interesadas
```

Lo que garantiza este flujo:
- El cliente recibe **una respuesta explícita**, éxito o error con código, de su propia acción (ADR-002).
- El evento se emite **después del COMMIT** (RT-04), así que nunca se anuncia algo que luego se deshace.
- La **versión** permite a los clientes descartar eventos viejos o duplicados (ADR-010).

### 4.2 Conexión y reconexión de un cliente (CU-S1)

```mermaid
sequenceDiagram
    participant C as Cliente
    participant RT as Socket.IO
    participant API as REST

    C->>RT: conectar (token en handshake)
    RT->>RT: validar token · unir a salas por rol
    RT-->>C: connected
    C->>API: GET foto inicial (según rol)
    API-->>C: estado completo + versiones
    Note over C: aplica la foto; desde aquí,<br/>aplica eventos con versión > la conocida
    RT-->>C: eventos…
    Note over C,RT: ⚡ corte de red
    C->>C: muestra "Sin conexión", deshabilita acciones
    C->>RT: reconexión automática (backoff)
    C->>API: GET foto inicial otra vez
    API-->>C: estado actual
```

Los eventos que lleguen **mientras** se descarga la foto se guardan y se aplican
después, descartando los de versión menor o igual. Así no se pierde ni se
duplica nada, sin depender de la *connection state recovery* de Socket.IO
(ver ADR-002 §Por qué no).

### 4.3 Sesión de servicio del brigadista (reloj)

```mermaid
stateDiagram-v2
    [*] --> SinSesion
    SinSesion --> FueraDeServicio: emparejado (ADR-004)
    FueraDeServicio --> EnServicio: "Iniciar servicio"<br/>(Disponible)
    EnServicio --> FueraDeServicio: "Terminar servicio"<br/>(solo sin misión)
    state EnServicio {
        [*] --> Disponible
        Disponible --> EnMision: asignación
        EnMision --> Disponible: cierre / cancelación / rechazo
    }
    note right of EnServicio
        Ongoing Activity + servicio en primer plano:
        socket activo, ubicación periódica,
        vibración ante asignación
    end note
```

## 5. Vista de despliegue (demostración)

Topología definida por el responsable del proyecto: **4 máquinas** en la misma red local.

```mermaid
flowchart LR
    subgraph LAN["Red local · router propio recomendado"]
        subgraph M1["💻 M1 · Servidor (IP fija)"]
            subgraph DC["Docker Compose"]
                BE[backend :3000<br/>+ app TV en /tv]
                PG[(postgres<br/>sin puerto publicado)]
            end
        end
        M2["💻 M2 · Emulador Android TV<br/>app contenedora WebView"]
        M3["💻 M3 · Emulador Wear OS<br/>sin teléfono emparejado"]
        PH["📱 Teléfono físico<br/>Administrador · GPS real"]
    end

    M2 -- "http://IP-M1:3000/tv" --> BE
    M3 -- "http://IP-M1:3000" --> BE
    PH -- "http://IP-M1:3000" --> BE
    BE --> PG
```

- **Todas las conexiones las inicia el cliente** (REST y WebSocket). El servidor nunca se conecta a los emuladores.
- Requisitos de red: misma LAN, sin aislamiento de clientes en el Wi-Fi, IP fija o reservada para M1 y puerto 3000 abierto en su cortafuegos.
- La URL del servidor se puede **editar dentro de las apps** de teléfono y reloj, para ajustarla en el lugar sin recompilar.
- Como cada máquina tiene su propio reloj de sistema, los clientes **corrigen el desfase** con la hora del servidor para los cronómetros.
- **Topología alternativa:** si se consigue una máquina con recursos suficientes, el servidor y los dos emuladores corren en ella. Los emuladores usan `10.0.2.2:3000` y el teléfono físico la IP de esa máquina en la red local. Mismo código; solo cambia la configuración.
- Detalles en [ADR-011](adr/ADR-011-entorno-ejecucion.md).

## 6. Atributos de calidad: cómo se cumplen

| RNF | Mecanismo | ADR |
|---|---|---|
| RNF-01 Tiempo real menor de 2 s | Socket.IO con salas; evento inmediatamente después del commit | 002 |
| RNF-02 Fuente de verdad | Los clientes nunca guardan cambios como hechos locales; los eventos solo se emiten tras el commit | 002, 010 |
| RNF-03 Resiliencia | Foto inicial + eventos con versión; reconexión automática; indicador de conexión | 002 |
| RNF-04 Idempotencia | Comandos con **destino explícito**; repetirlos no tiene efecto adicional | 010 |
| RNF-05 Concurrencia | `SELECT … FOR UPDATE` dentro de la transacción | 010 |
| RNF-06 Validación | Esquemas Zod en cada ruta y en cada mensaje de socket entrante | 007 |
| RNF-07 Lógica única | Monolito modular; máquina de estados solo en backend | 001 |
| RNF-08 Seguridad | Tokens opacos con hash en BD, scrypt para contraseñas, autorización por rol | 004 |
| RNF-11 Usabilidad del reloj | Sin mapa ni teclado: emparejamiento por código, 1–2 toques por acción | 003, 004, 008 |
| RNF-13 Portabilidad | Docker Compose | 011 |
| RNF-15 Pruebas | Dominio puro sin E/S; el bus desacopla Socket.IO | 001 |

## 7. Decisiones que necesitan tu aprobación

Ordenadas por impacto. El detalle de cada una está en su ADR.

| # | Decisión | Lo que cambia si dices que no |
|---|---|---|
| 1 | **ADR-003:** el reloj se conecta directo al backend y, mientras el brigadista está "en servicio", mantiene una **Ongoing Activity** (notificación persistente con servicio en primer plano). Sin Firebase. | Usar notificaciones push con Firebase (FCM): más dependencias, una cuenta de Google Cloud y configuración, pero mejor batería. |
| 2 | **ADR-004:** el reloj y la TV se **emparejan con un código** que muestran en pantalla y que el administrador introduce en el smartphone. Nadie escribe contraseñas en el reloj. | Usuario y contraseña en el reloj (incómodo) o Credential Manager (requiere API 33 y un método de respaldo). |
| 3 | **ADR-005:** **TypeScript** en el backend. | JavaScript puro: sin tipos compartidos con la TV. |
| 4 | **ADR-006:** **SQL directo** con `pg`, sin ORM. | Prisma o Knex: menos SQL a mano, más dependencias y menos control de bloqueos. |
| 5 | **ADR-008:** **MapLibre** en smartphone y TV con teselas de OSM. | Google Maps: requiere clave y facturación. Leaflet en la TV: más simple pero distinto del smartphone. |
| 6 | **ADR-009 (revisado):** la interfaz React la **sirve el backend** en `/tv`. En el emulador de Android TV, que no trae navegador, la muestra una **app Kotlin mínima con WebView** a pantalla completa | Instalar a mano un navegador en el emulador (frágil) o usar un navegador de escritorio |
| 7 | **ADR-002:** la **ubicación se envía por REST** cada 15 s en misión y 60 s disponible (configurable). | Enviarla por socket: menos sobrecarga, pero un segundo camino de validación. |
| 8 | **ADR-010:** los comandos indican la **etapa destino** ("pasar a EN_SITIO"), no "avanzar". | Claves de idempotencia en una tabla: más genérico, más complejo. |
| 9 | ADR-007 (Zod 4) | De bajo impacto. |
| 10 | **ADR-011 (revisado):** 4 máquinas, router propio recomendado, URL del servidor editable en las apps y corrección del desfase de reloj | Depender de la red del lugar (riesgo de aislamiento de clientes) |
