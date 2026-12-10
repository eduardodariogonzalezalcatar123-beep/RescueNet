# ADR-011 — Entorno de ejecución y red de la demostración

**Estado:** Aceptado (2026-12-09) (revisado 2026-12-09: topología de **4 máquinas**; revisado 2026-12-09 en H4: configuración de la URL y HTTP sin cifrar, decisiones 2 y 3)

## Contexto

CLAUDE.md pide Docker. Las apps Android y Wear OS corren en emuladores o
dispositivos, no en contenedores.

**Topología de la demo (dato del responsable del proyecto, 2026-12-09):**

| Máquina | Qué ejecuta | Rol |
|---|---|---|
| M1 | Docker Compose: backend + PostgreSQL | Servidor |
| M2 | Emulador de TV | Observador |
| M3 | Emulador de Wear OS (sin teléfono emparejado) | Brigadista |
| Teléfono físico | App Android | Administrador |

**Topología alternativa (si se consigue una máquina con recursos suficientes):**

| Máquina | Qué ejecuta |
|---|---|
| M-única | Docker Compose (backend + PostgreSQL) **+** emulador de Android TV **+** emulador de Wear OS |
| Teléfono físico | App Android (administrador) |

El diseño soporta **ambas topologías sin cambios de código**: solo cambia la
URL del servidor configurada en cada app (Decisión 2).

## Decisión 1 — Docker Compose en el servidor

| Servicio | Imagen | Notas |
|---|---|---|
| `postgres` | PostgreSQL oficial | Volumen con nombre; **sin puerto publicado** hacia la red local, solo accesible desde el backend |
| `backend` | Node.js 26 (imagen oficial *slim*) | Aplica migraciones al arrancar; sirve la TV en `/tv`; puerto 3000 publicado en la red local |

- Un solo comando levanta todo (RNF-13).
- Los **datos semilla** se cargan con un comando aparte y explícito.
- Configuración por **variables de entorno**, con `.env.example` en el repositorio y el `.env` real ignorado por git (RNF-08).

## Decisión 2 — Red: todos los clientes van a la IP del servidor

```mermaid
flowchart LR
    subgraph LAN["Red local (router propio recomendado)"]
        M1["M1 · Servidor<br/>IP fija o reservada<br/>:3000"]
        M2["M2 · Emulador TV"]
        M3["M3 · Emulador Wear OS"]
        PH["Teléfono físico"]
    end
    M2 -- "http://IP-M1:3000/tv" --> M1
    M3 -- "http://IP-M1:3000" --> M1
    PH -- "http://IP-M1:3000" --> M1
```

- **Todas las conexiones las inicia el cliente:** REST y el WebSocket de Socket.IO. El servidor **nunca** necesita conectarse a los emuladores, así que no hace falta redirección de puertos hacia ellos.
- Un emulador sale a la red a través de la máquina que lo ejecuta: su router virtual lo aísla de las interfaces del anfitrión, pero le da salida de red [1]. Por eso un emulador en M2 o M3 puede llegar a la IP de M1. **Se verifica en la primera tarea de la Fase 2** (prueba de red).
- **Topología de 4 máquinas:** la dirección especial `10.0.2.2` **no sirve**, porque solo apunta al anfitrión del propio emulador [1] y el servidor está en otra máquina.

### URL del servidor según la topología

| Cliente | 4 máquinas | Una sola máquina |
|---|---|---|
| Emulador Wear OS | `http://<IP-M1>:3000` | `http://10.0.2.2:3000`, dirección del emulador hacia su anfitrión [1] |
| Emulador Android TV (app contenedora) | `http://<IP-M1>:3000/tv` | `http://10.0.2.2:3000/tv` |
| Teléfono físico | `http://<IP-M1>:3000` | `http://<IP-LAN-de-la-máquina>:3000` (el teléfono físico siempre usa la red local) |

**Recursos de la máquina única:** dos emuladores más Docker consumen mucha
memoria. Antes de elegir esta opción conviene comprobar que la máquina los
mantiene fluidos a la vez, porque un emulador lento arruina la demo de tiempo
real. Lo verifica la prueba de red de la Fase 2.

### Requisitos de la red para la demo

| Requisito | Motivo |
|---|---|
| Las 4 máquinas en la **misma red local** | Conectividad directa |
| Sin **aislamiento de clientes** en el Wi-Fi | Muchas redes universitarias o de invitados impiden que los dispositivos se vean entre sí. **Se recomienda un router o punto de acceso propio para la demo.** |
| **IP fija o reservada** para M1 | Las apps apuntan a ella |
| Cortafuegos de M1 con el **puerto 3000** abierto en la red local | Si no, el servidor es inalcanzable aunque funcione localmente |

### Configuración de la URL del servidor

| Cliente | Cómo se configura |
|---|---|
| TV | La app contenedora tiene la URL **fija en el código**, como valor de compilación; la página web usa el mismo origen (ADR-009). Si la IP cambia, se recompila |
| Teléfono físico | **Pantalla de conexión** antes del login: IP o nombre y puerto, botón *Probar conexión* (`GET /health`, con resultado y tiempo) y memoria de la última dirección que funcionó. Así se corrige en el lugar de la demo sin recompilar, en una red que puede ser compleja |
| Wear OS | URL **fija en el código**, como valor de compilación, sin ajuste en la app. Si la IP cambia, se recompila |

*Revisión H4 (aprobada 2026-12-09):* antes, el reloj tenía un ajuste editable con teclado numérico y el teléfono un valor por defecto más un ajuste. Ahora solo el teléfono tiene formulario; el reloj y la TV la llevan en el código.

## Decisión 3 — HTTP sin cifrar en Android, restringido

Android bloquea por defecto el tráfico HTTP sin cifrar en apps modernas.
Para la demo en red local:

| App | Cómo se restringe el HTTP sin cifrar |
|---|---|
| Wear OS y app contenedora de la TV | *Network Security Config* que permite HTTP **solo** hacia los hosts fijos de la compilación (la IP del servidor y `10.0.2.2`) |
| Teléfono | La *Network Security Config* de Android solo acepta hosts fijos, no rangos, y la IP se escribe en la app. Por eso el sistema permite HTTP y **la app restringe**: conecta directamente a IP privadas (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`) o a `localhost`; cualquier otra dirección exige una **confirmación explícita**, con el aviso de que el tráfico y la contraseña viajan sin cifrar fuera de la red local. El mapa usa HTTPS |

*Revisión H4 (aprobada 2026-12-09):* la versión original pedía, para todas las apps, permitir HTTP solo hacia la red de la demo y nunca de forma global. En el teléfono eso era incompatible con escribir la IP en el lugar de la demo. La app solo se comunica con el servidor configurado.

HTTPS en red local queda como mejora (E8).

## Decisión 4 — Relojes de sistema distintos en cada máquina

Cuatro dispositivos implican cuatro relojes de sistema. Las marcas de tiempo
**siempre** las pone el servidor (RF-62), pero la TV y el teléfono calculan en
pantalla el **tiempo transcurrido** (RF-53) con su propia hora local. Si esa
hora difiere de la del servidor, los tiempos de atención salen mal.

**Solución:**
- Cada respuesta de foto inicial y cada evento incluyen `serverTime`.
- El cliente calcula `desfase = serverTime − horaLocal` al recibirlo.
- Para los cronómetros usa siempre `horaLocal + desfase`.

No depende de que las máquinas tengan NTP configurado. Detalle en ADR-002.

## Consecuencias

- **Ventaja:** El despliegue de la demo refleja un escenario realista: cada actor en su propio dispositivo.
- **Ventaja:** Las dos topologías funcionan con el mismo código; solo cambia la configuración.
- **Atención:** La demo depende de la red del lugar. Mitigación: router propio y una **lista de comprobación de red** en la guía de demostración (Fase 2).
- **Atención:** La ubicación del emulador de Wear OS es simulada: modo simulado de la app (V-12) o controles del emulador. El teléfono físico usa **GPS real** para fijar incidentes en su posición actual (RF-02).

## Fuentes

1. Android Developers, *Set up Android Emulator networking*: https://developer.android.com/studio/run/emulator-networking
