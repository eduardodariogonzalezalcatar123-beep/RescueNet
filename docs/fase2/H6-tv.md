# H6: TV mínima, registro de avance

**Hito:** H6 de la [hoja de ruta](../09-monorepo-y-roadmap.md).
**Salida esperada:** en el emulador de Android TV se ve toda la demo en tiempo real, sin tocar nada.
**Requisitos:** CU-17, CU-18; RF-50 a 53, 55 y 57; RNF-12.

## Punto de partida

| Pieza | Estado al empezar H6 |
|---|---|
| `apps/smart-tv/web` | Esqueleto de H1: React 19, Vite 8, MapLibre GL JS 6.21, Zod 4; una pantalla de prueba que consulta `/api/v1/health` con el contrato compartido |
| `apps/smart-tv/android-shell` | App contenedora de H1.6: un WebView a pantalla completa que carga `<servidor>/tv/`; la URL se pasa con `adb … -e server`; tráfico sin cifrar permitido a cualquier host |
| Backend | Ya ofrece todo lo que la TV lee: emparejamiento con `deviceType: TV`, `GET /snapshot/operations` sin `displayName`, sala `displays` con `incident.*`, `brigadist.*` y `support.*`. **Todavía no sirve `/tv`** |
| Teléfono | Ya aprueba códigos de "TV del centro de operaciones" (H4) |
| Emulador de Android TV | La imagen (API 36) está instalada; el AVD de H1.6 ya no existe y hay que crearlo |
| Comprobado en H1.6 (VT-04) | WebView Chromium 143 con WebGL 2; MapLibre carga el mapa OSM en el emulador; hace falta `optimizeDeps.exclude: ['maplibre-gl']` en Vite |

## Estado

| Paso | Contenido | Estado | Fecha |
|---|---|---|---|
| H6.1 | Backend: servir la compilación de la TV en `/tv`, imagen de Docker que la incluye, umbral "sin conexión" en los contratos compartidos | Verificado | 2026-12-09 |
| H6.2 | TV web: cliente REST y de tiempo real, y sincronización (foto inicial, eventos en espera, versiones, reconexión, desfase de reloj), sin React y con pruebas | Verificado | 2026-12-09 |
| H6.3 | Emparejamiento por código y sesión guardada; vuelta al código si se revoca | Verificado | 2026-12-09 |
| H6.4 | Centro de operaciones: mapa, tablero de activos con cronómetros, panel de unidades | Verificado | 2026-12-10 |
| H6.5 | App contenedora: URL del servidor al compilar, red restringida a ese host, pantalla de reintento; AVD de Android TV | Verificado | 2026-12-10 |
| H6.6 | Prueba de salida: emulador de Android TV y Pixel 8 (y el reloj), D1 a D5 mirando la TV sin tocarla | Verificado | 2026-12-10 |

## Decisiones aprobadas (2026-12-09)

| ID | Decisión |
|---|---|
| H6-A | **`/tv` lo sirve el backend** (ADR-009): archivos estáticos de la compilación de Vite. `index.html` sin caché; los archivos con *hash* en el nombre, con caché larga. `/tv` redirige a `/tv/`. La carpeta se configura con `RESCUENET_TV_DIR`; por omisión, `apps/smart-tv/web/dist`. Si no existe, `/tv/` responde 404 con un mensaje que dice cómo compilarla. **Docker:** el Dockerfile pasa a dos etapas, la primera compila la web; `.dockerignore` deja entrar `apps/smart-tv/web` (sin `node_modules` ni `dist`) |
| H6-B | **Una dependencia:** `socket.io-client` 4.8.4 en la TV web. Es la que nombra ADR-002 para la TV y la misma versión que ya usan las pruebas del backend. Ninguna otra |
| H6-C | **La lógica de la TV va sin React** (`src/sync/`, `src/operations/`): sincronización, "sin conexión", orden del tablero y cronómetros. Se prueba con `node --test`, que ejecuta TypeScript como en el backend, contra los mismos ejemplos de `shared/fixtures/` que usa `core:sync`. React solo presenta. Sin Vitest ni Testing Library. Es la misma regla de E7 §5 que ya implementa `core:sync` en Kotlin; se repite en TypeScript porque son lenguajes distintos (G-04b) |
| H6-D | **"Sin conexión" en la TV:** no hay evento cuando una ubicación envejece, así que la TV lo recalcula cada 5 s con la hora del servidor corregida. Para no repetir el número, `OFFLINE_AFTER_SECONDS` (150 s) pasa a `shared/contracts/personnel.ts` y lo importan el backend y la TV |
| H6-E | **Emparejamiento** (ADR-004): sin sesión, la TV pide un código (`deviceType: TV`), lo muestra en grande y consulta cada 3 s, como el reloj; al vencer, pide otro. El token se guarda en `localStorage` (ADR-009). Ante `UNAUTHENTICATED` o `io server disconnect` (sesión revocada), lo borra y vuelve al código |
| H6-F | **Pantalla única, sin interacción** (RNF-12), para 960×540 px de CSS (1080p a 2x): <ul><li>banda superior: aviso de simulación, hora del servidor y estado de la conexión;</li><li>mapa a la izquierda (60 %): incidentes con el color de su prioridad (del catálogo) y brigadistas por disponibilidad, atenuados si están sin conexión; el encuadre abarca todos los puntos y se ajusta solo;</li><li>tablero de activos a la derecha (RF-51, RF-53): orden por prioridad y luego antigüedad; folio, tipo, etapa, indicativo del brigadista, tiempo en la etapa y tiempo total. Si no caben, los primeros y "y N más";</li><li>panel de unidades abajo (RF-52): totales por disponibilidad y los disponibles con su indicativo.</li></ul>Tema oscuro de alto contraste, texto de 18 px de CSS como mínimo. Solo indicativos: la TV no recibe nombres (R-05) |
| H6-G | **Alcance:** los destacados de alertas (RF-56: crítico nuevo, apoyo) quedan para H7, como indica la hoja de ruta. En H6, un rechazo se ve en el tablero como la etapa "Rechazado: necesita reasignación". Los íconos de la simbología y el estilo de mapa servido por el backend (G-05) quedan para H8: la TV usa el mismo estilo ráster de OSM que el teléfono, igual de provisional |
| H6-H | **URL del servidor en la app contenedora**, como el reloj (H5-A): valor de compilación `-Prescuenet.tvServerUrl`, por omisión `http://10.0.2.2:3000`, y *Network Security Config* generada que solo permite ese host sin cifrar. Se quita `-e server`. Si el servidor no responde, la app muestra "No se puede conectar con …" y reintenta cada 5 s. **Cambia ADR-009**, que menciona una pantalla para editar la URL: con el control remoto escribir una URL es incómodo, y para la demo en 4 máquinas basta compilar con la IP de M1 |
| H6-I | **Prueba de salida:** AVD de Android TV nuevo con la imagen ya instalada (API 36, 2 GB de RAM) y el Pixel 8. El reloj, con el emulador de Wear OS si la memoria alcanza (la máquina tiene 7 GB y con Android Studio abierto quedan cerca de 1 GB libres); si no, `demo:brigadist` hace de reloj |

Dependencia aprobada: `socket.io-client` 4.8.4 en la TV web (H6-B), que se añade en H6.2. H6-H revisa ADR-009 (ver la nota de revisión en el ADR).

> **Revisión de H6-H (2026-12-10, aprobada):** la URL del servidor ya no se fija al compilar. La TV la pide en una pantalla **Servidor**, la guarda y solo admite la red local; `-Prescuenet.tvServerUrl` queda como valor sugerido. Detalle en la segunda nota de revisión de ADR-009.

## Riesgos

| Riesgo | Mitigación |
|---|---|
| Memoria: emulador de TV, emulador de reloj, Docker y Gradle a la vez | Gradle solo antes de arrancar los emuladores; plan B de H6-I para el reloj |
| Rendimiento del mapa con WebGL por software (SwiftShader) | VT-04 ya cargó el mapa así; los marcadores van en una capa GeoJSON, no como elementos del DOM |
| Teselas de OSM desde el WebView | El WebView envía su propio User-Agent y el `Referer` del servidor; el volumen de la demo es mínimo. La URL de teselas es configurable (ADR-008) |
| Desfase de reloj del emulador (el de Wear OS mostraba otra fecha) | Cronómetros y "sin conexión" con la hora del servidor (`serverTime` de la foto), como el teléfono |

## Resultados de H6.1

**Qué se construyó (backend):**
- **`/tv` (H6-A):** `platform/tv-static.ts` sirve la carpeta de la compilación de Vite.
  - `/tv` redirige a `/tv/`; `index.html` va con `Cache-Control: no-cache`; lo de `assets/` (nombre con *hash*), con caché de un año e `immutable`.
  - Un archivo que no existe da 404 sin tapar la API. Si la web no está compilada, `/tv/` responde 404 con el comando que falta (`npm run tv:build`). Se comprueba en cada petición, así que compilar con el servidor en marcha basta.
  - La carpeta sale de `RESCUENET_TV_DIR`; por omisión, `apps/smart-tv/web/dist` del repositorio, que es también la ruta dentro de la imagen. El arranque la escribe en el registro.
- **Docker:** el Dockerfile tiene dos etapas. La primera instala solo las dependencias de la TV web y la compila; la imagen final copia únicamente `dist/` (React, Vite y MapLibre como fuentes no entran). `.dockerignore` deja entrar `apps/smart-tv/web`, sin su `dist/` local ni `node_modules`.
- **H6-D:** `OFFLINE_AFTER_SECONDS` (150 s) pasa a `shared/contracts/personnel.ts`; el backend lo importa de ahí y lo vuelve a exportar desde `personnel`, así que nada más cambia.
- **Script nuevo:** `npm run tv:build` compila la TV web desde la raíz.

| Comprobación | Resultado |
|---|---|
| Pruebas del backend | 158, sin fallos (6 nuevas de `/tv`; 2 de configuración actualizadas por el campo `tvDir`) |
| Pruebas de los contratos | 40, sin fallos |
| Verificación de tipos (backend y TV web) | Sin errores |
| Mutación: `index.html` con caché de 60 s | Falla su prueba |
| Imagen de Docker en dos etapas | Se construye en 21 s; la TV web se compila dentro (`built in 194ms`) |
| Contenedor en marcha (`127.0.0.1:3000`) | `/tv` → 301 a `/tv/`; `/tv/` → 200 `no-cache`; el JS de `assets/` → 200 con caché de un año; `/tv/no-existe` → 404; `/api/v1/health` → 200 |
| Contenido de la imagen | En `apps/smart-tv/web` solo está `dist/` (`index.html` y `assets/`) |
| `npm run tv:build` en local | Mismo *hash* que dentro de la imagen; `dist/` sigue ignorada por git |

La pantalla que se sirve todavía es la de prueba de H1 (consulta `/health`); el centro de operaciones llega en H6.2 a H6.4.

## Resultados de H6.2

**Qué se construyó (`apps/smart-tv/web/src`, sin React):**

| Archivo | Contenido |
|---|---|
| `sync/server-clock.ts` | Hora del servidor (ADR-011): desfase con cada `serverTime`; segundos transcurridos nunca negativos |
| `sync/operations-state.ts` | Estado inmutable de la operación con las reglas de E7 §5, como `OperationsState` de `core:sync`: incidentes por versión (los cerrados salen y no vuelven, ni tras una foto nueva), brigadistas por versión, ubicación por `receivedAt`, apoyos que no vuelven a pendiente; orden del tablero igual que el servidor |
| `sync/operations-sync.ts` | Motor de sincronización, como `SnapshotSync`: en cada conexión guarda los eventos, pide la foto, la aplica con los eventos guardados y pasa a en vivo. Descarta la foto de una conexión anterior; un evento ilegible resincroniza; una foto fallida se reintenta a los 2 s; `UNAUTHENTICATED` (handshake o 401) pasa a "sesión perdida" sin reintentar |
| `sync/realtime-connection.ts` | Lo que el motor necesita del tiempo real, para probarlo con una conexión falsa |
| `net/realtime.ts` | Socket.IO: `auth { token, protocol: 1 }`, reconexión de 1 s a 10 s con aleatorización 0,5 (E7 §5), solo los 6 eventos de la sala `displays`, cada carga validada con su esquema. Ante `io server disconnect` intenta una vez más, para que el handshake diga `UNAUTHENTICATED` (como `core:network`) |
| `net/api.ts` | REST de solo lectura (RF-57): pedir código de TV, recoger el token (202 pendiente, 200 sesión), foto inicial y catálogos. Cada respuesta se valida con su esquema; los errores se distinguen en servidor (con su `code`), red y fuera de contrato |
| `operations/view.ts` | Lo que pintará la pantalla: etiquetas y colores del catálogo, filas del tablero con tiempo en la etapa y total, "Rechazado: necesita reasignación", filas que no caben ("y N más"), totales de unidades, "sin conexión" con el umbral compartido de 150 s, puntos del mapa y cronómetros `04:16` / `1:02:05` |

- **Pruebas:** `npm test -w apps/smart-tv/web` (`node --test`). Usan los ejemplos de `shared/fixtures/`, los mismos que `core:sync`. `src/test-support/` tiene el lector de ejemplos y la conexión falsa.
- **Tipos:** el código de la app se comprueba con tipos de navegador (`tsconfig.json`, que excluye las pruebas); las pruebas, con `tsconfig.test.json`, que añade los tipos de Node. `@types/node` 26.6.11 quedó declarado como dependencia de desarrollo de la TV web (aprobado al cerrar H6.2; misma versión que el backend, sin paquetes nuevos).
- **Dependencia:** `socket.io-client` 4.8.4 (H6-B). Ya estaba en el *lockfile* por las pruebas del backend: no entró ningún paquete nuevo.

| Comprobación | Resultado |
|---|---|
| Pruebas de la TV web | 25, sin fallos: estado (6), sincronización (7), pantalla (8), REST (4) |
| Prueba contra el servidor en Docker (`RESCUENET_IT_SERVER`) | Vinculación por código aprobada sin brigadista, sesión `DISPLAY`, foto sin `displayName`, incidente nuevo en la TV **9 ms** después de enviar el alta (tres corridas: 9, 9 y 9 ms), cancelado y fuera del tablero; al cerrar la sesión de la TV, "sesión perdida" |
| Mutaciones | Sin control de versión de incidentes: fallan 3. Sin aplicar los eventos en espera: falla 1. Umbral con `<=`: falla 1. Sin descartar la foto de una conexión anterior: falla 1 |
| Resto del repositorio | Contratos 40, backend 158, sin fallos; tipos sin errores |
| Imagen de Docker | Se construye con la dependencia nueva; `/tv/` sigue respondiendo 200 |
| Estado de la demo | Solo INC-000001 activo (INC-000047 a 050, de la prueba en vivo, cancelados); ninguna sesión de TV abierta |

La pantalla todavía no usa estos módulos: se conectan en H6.3 (vinculación) y H6.4 (centro de operaciones).

## Resultados de H6.3

**Qué se construyó (`apps/smart-tv/web/src`):**

| Archivo | Contenido |
|---|---|
| `session/pairing-flow.ts` | Vinculación por código, igual que el reloj: pide un código, lo muestra y consulta cada 3 s. Caducado (410) o desconocido (404): pide otro. Sin red conserva el código y sigue. Una sesión que no sea `DISPLAY` no se usa |
| `session/session-store.ts` | El token en `localStorage` (`rescuenet.tv.session.v1`). Dato corrupto = sin sesión; si el almacenamiento falla, en memoria |
| `app/operations-session.ts` | Lo que vive mientras la TV está vinculada: tiempo real, sincronización y catálogos (reintenta cada 5 s). Avisa una sola vez si el servidor rechaza la sesión |
| `app/tv-app.ts` | Decide la pantalla: con sesión guardada conecta sin pedir código; sin ella, el código; si la sesión se rechaza, la borra y vuelve al código con un aviso. Un aviso tardío de una sesión anterior no borra la nueva |
| `ui/` y `main.tsx` | React solo pinta (`useSyncExternalStore`). Pantalla del código (120 px de CSS, en dos grupos de tres) con las mismas palabras que el teléfono ("Vincular" → "TV del centro de operaciones"); banda con el aviso de simulación y el estado de la conexión en palabras. El centro de operaciones es provisional (totales): el mapa y el tablero llegan en H6.4 |

| Comprobación | Resultado |
|---|---|
| Pruebas de la TV web | 41, sin fallos (16 nuevas: vinculación 7, almacenamiento 3, pantalla 4, sesión de operación 2) |
| Mutaciones | Caducado sin pedir otro código, aceptar una sesión que no es `DISPLAY`, no borrar la sesión rechazada, aviso tardío que borra la sesión nueva, avisar más de una vez: falla 1 prueba en cada caso |
| Chrome sin ventana a 960x540 (escala 2), servido por el backend en Docker (`/tv/`) | Código visible; aprobado como administrador sin brigadista (la misma llamada que hace el teléfono): la TV pasa a "En vivo" en 0,9 s (la consulta es cada 3 s) con 1 incidente y 3 brigadistas |
| Recargar la página | Conecta con la sesión guardada, sin código |
| Servidor detenido | "Sin conexión: reintentando", conservando los datos; al arrancarlo, de nuevo "En vivo" en menos de 1 s |
| Cerrar la sesión de la TV en el servidor | La TV borra el token, muestra el aviso "La vinculación de esta pantalla se cerró…" y un código nuevo |
| Resto del repositorio | Contratos 40, backend 158, sin fallos; tipos sin errores |
| Estado de la demo | Solo INC-000001 activo; ninguna sesión de TV abierta |

**Pendiente de comprobar en H6.5/H6.6:** la aprobación desde la pantalla del Pixel 8 (no estaba conectado; se usó la misma llamada de la API) y la sesión guardada en el WebView de la TV tras reiniciar la app.

## Resultados de H6.4

**Qué se construyó (`apps/smart-tv/web/src`):**

| Archivo | Contenido |
|---|---|
| `operations/map-view.ts` | Lógica del mapa sin MapLibre: capas GeoJSON (incidentes con el color de su prioridad; brigadistas por disponibilidad y si están en línea) y el encuadre que abarca todos los puntos. Sin puntos, el centro de la demo del teléfono; con uno, centrado. Las coordenadas se redondean a ~10 m para que el mapa no se reajuste por cada ubicación casi igual |
| `ui/OpsMap.tsx` | Mapa sin interacción con el estilo ráster de OSM del teléfono y la atribución visible. Puntos en capas GeoJSON (circulares); solo las etiquetas van en el DOM. Sin conexión: punto atenuado y etiqueta "(sin conexión)" en rojo. La etiqueta del brigadista va una línea más abajo para no tapar la del incidente cuando está en sitio |
| `ui/OperationsScreen.tsx` | Banda con aviso de simulación, hora del servidor y estado; mapa al 60 % con leyenda; tablero (folio, prioridad, tiempo en la etapa / tipo, indicativo, tiempo total / etapa y apoyos pendientes) y unidades (disponibles con sus indicativos, en misión, fuera de servicio, en servicio sin conexión) |
| `ui/use-server-now.ts` | La hora del servidor avanza cada segundo: mueve los cronómetros y recalcula "sin conexión" (H6-D pedía cada 5 s como máximo) |

**Decisiones de implementación:**
- **Worker de MapLibre:** además de `optimizeDeps.exclude` (VT-04), hace falta `setWorkerUrl` con el archivo del *worker* importado como recurso (`?url`). Sin él, el mapa ráster se ve pero las capas GeoJSON no (la consola dice "Worker failed to load"). VT-04 no lo detectó porque no usaba capas GeoJSON.
- **Filas del tablero:** la pantalla mide cuántas caben (la fuente del WebView puede ser otra que la de Chrome). A 960x540 caben 3 filas de tres líneas y "y N más".
- **Colores de brigadistas:** cian (disponible) y lavanda (en misión), distintos de los cuatro de prioridad del catálogo (verde, ámbar, naranja, rojo).
- **Tamaño:** el JavaScript pesa 1,47 MB (416 kB comprimido) más 524 kB del *worker*, casi todo MapLibre. Se sirve en la red local con caché de un año (H6-A).

| Comprobación | Resultado |
|---|---|
| Pruebas de la TV web | 44, sin fallos (3 nuevas del mapa) |
| Mutaciones | Encuadre sin redondear, GeoJSON con la latitud primero, brigadista en misión con el color de disponible: falla 1 prueba en cada caso |
| Chrome sin ventana a 960x540 (escala 2), servido por el backend en Docker, con 7 incidentes de todas las prioridades | Mapa con los 7 puntos en su color y B-01; tablero en el orden del servidor con cronómetros que avanzan; 3 filas y "y 4 más" |
| Rechazo (brigadista simulado, modo `reject`) | La fila muestra "Rechazado: necesita reasignación" en rojo |
| Misión (modo `accept`) | B-01 pasa a "En misión" (lavanda) en el mapa y en las unidades, y se mueve hacia el incidente |
| Brigadista pausado (SIGSTOP) | "B-01 (sin conexión)" atenuado y "En servicio sin conexión: 1" a los 148 s de pausar (el último envío fue segundos antes: umbral de 150 s); al reanudar, en línea en menos de 1 s |
| Consola del navegador | Sin errores |
| Resto del repositorio | Contratos 40, backend 158, sin fallos; tipos sin errores |
| Estado de la demo | Solo INC-000001 activo (INC-000051 a 056, del escenario, cancelados); ninguna sesión de TV ni de reloj abierta; B-01 disponible |

**Límites conocidos (para H7/H8):**
- Con más de 3 activos, un incidente rechazado o con apoyo pendiente puede quedar en "y N más". Los destacados de alertas (RF-56) son de H7.
- Puntos muy cercanos pueden solapar sus etiquetas. La simbología por tipo (íconos) es de H8 (H6-G).

## Resultados de H6.5

**Qué se construyó (`apps/smart-tv/android-shell`):**

| Archivo | Contenido |
|---|---|
| `build.gradle.kts` | `-Prescuenet.tvServerUrl` (por omisión `http://10.0.2.2:3000`), validado al compilar (solo `http://<host>:<puerto>`, sin ruta); `BuildConfig.SERVER_URL`; tarea que genera la *Network Security Config*: sin cifrar solo hacia ese host, HTTPS para todo lo demás (las teselas de OSM) |
| `ShellGate.kt` | Lógica sin Android: consulta `/tv/` antes de cargar; si no responde, pantalla de reintento cada 5 s; si responde 404, dice que falta `npm run tv:build`. Si la página principal falla después, vuelve al reintento y recarga al recuperar |
| `ServerProbe.kt` | La consulta, con 3 s de espera máxima |
| `MainActivity.kt` | Ya no recibe `-e server` ni guarda la URL. Pide el permiso de red local en Android 17. Pantalla de reintento nativa, con el aviso de simulación. En compilaciones de depuración activa la inspección remota del WebView (`chrome://inspect`), que usan las pruebas |
| `ShellWebView.kt` | Avisa si falla la página principal (error de red o HTTP) |
| `AndroidManifest.xml` | `networkSecurityConfig` en lugar de `usesCleartextTraffic` |

**AVD:** `RescueNet_TV_1080p` (imagen `android-36;android-tv;x86`, 1920x1080 a 320 dpi, 2 GB de RAM, 2 núcleos, D-pad). No hay `cmdline-tools` en el SDK; se creó escribiendo su `config.ini` en `~/.android/avd/`, como lo hace Android Studio. Arranca en 45 s; con Android Studio abierto quedan unos 800 MB libres y se apoya en la memoria de intercambio.

**Efecto colateral:** la pantalla de depuración de VT-04 (`Vt04Activity`) solo puede cargar páginas del servidor fijado al compilar, por la nueva *Network Security Config*.

| Comprobación | Resultado |
|---|---|
| Pruebas JVM (`ShellGateTest`) | 6, sin fallos: carga, reintento cada 5 s hasta recuperar, web sin compilar, caída tras cargar, sin reintentos duplicados, detenida |
| URL con ruta (`http://…:3000/x`) | La compilación falla con un mensaje claro |
| Lint | Sin errores (6 avisos menores: orientación fija, ícono, textos en código, tamaño del banner) |
| Emulador, servidor detenido | "No se puede conectar con http://10.0.2.2:3000 … Reintentando cada 5 s." y un intento cada 5 s |
| Arrancar el servidor | La web carga sola 4 s después y muestra el código |
| Aprobación desde la pantalla del Pixel 8 (Vincular → TV del centro de operaciones) | El teléfono dice "Dispositivo vinculado"; la TV pasa al centro de operaciones "En vivo" (pendiente de H6.3, resuelto) |
| WebView | Chromium 143, 960x540 px de CSS a escala 2, WebGL 2; mapa con teselas (HTTPS) y puntos; sin errores en la consola |
| Escenario de 7 incidentes | Con la fuente del emulador caben 4 filas y "y 3 más" (en Chrome, 3): la medición en pantalla de H6.4 funciona |
| Reiniciar e incluso reinstalar la app | Entra con la sesión guardada, sin código |
| Servidor detenido con la web abierta | "Sin conexión: reintentando" (lo gestiona la web) |
| Reiniciar la app con el servidor detenido | Pantalla de reintento; al volver el servidor, carga en 2 s con la sesión guardada |
| Cerrar la sesión de la TV | Aviso y código nuevo |
| Estado de la demo | Solo INC-000001 activo (INC-000057 a 062 cancelados); ninguna sesión de TV abierta; emulador detenido |

## Resultados de H6.6 (prueba de salida)

**Montaje:** emulador `RescueNet_TV_1080p` con la app de la TV; Pixel 8 como administrador (todas las acciones de D1, D2 y D5 desde su pantalla); `demo:brigadist` como reloj de B-01 (plan B de H6-I: con Android Studio abierto no caben los dos emuladores). La TV no se tocó: un observador leía la página por la inspección remota del WebView y registraba con hora cada cambio del estado, el tablero y las unidades (sin los cronómetros).

| Paso | Acción | En la TV |
|---|---|---|
| Vinculación | Código de la TV aprobado en el teléfono (Vincular → TV del centro de operaciones) | "En vivo" 3,5 s después del toque (consulta cada 3 s) |
| Brigadista | B-01 se pone en servicio | Pasa de "B-01 sin conexión" a en línea, en el mapa y en las unidades |
| D1 | Registro en el teléfono: mapa, Incendio, Alta, descripción y referencia | INC-000063 "Registrado" en el tablero y en el mapa **244 ms** después del toque |
| D2 | Asignación a B-01 desde el teléfono | "Asignado", B-01 en la fila, "En misión 1" **228 ms** después del toque |
| D3 | Aceptar, En camino, En sitio (brigadista simulado) | Cada etapa en la TV en el mismo segundo en que el brigadista la envía (su registro va por segundos) |
| D4 | Trayecto simulado | B-01 (lavanda, en misión) se desplaza y queda sobre el incidente, con la etiqueta debajo de la del incidente |
| D5 | Controlado (brigadista) y cierre desde el teléfono | "Controlado"; al cerrar, INC-000063 sale del tablero y B-01 vuelve a "Disponible" **251 ms** después del toque |
| Rechazo | Asignación a un brigadista que rechaza | "Rechazado: necesita reasignación" en rojo; al cancelar, sale del tablero |
| Desfase de reloj | Reloj de la página adelantado 10 min (inyectado por CDP; el emulador no permite cambiar la hora sin *root*) | La banda muestra la hora del servidor (00:22 con la página en 00:32); los cronómetros siguen su curso; B-01 no aparece "sin conexión" por error |

Las latencias incluyen el toque por `adb` y la lectura por CDP: son cotas superiores.

**Comprobaciones finales:** contratos 40, backend 158, TV web 44 y app de la TV 6 pruebas, sin fallos. Estado de la demo: solo INC-000001 activo (INC-000063 cerrado, INC-000064 cancelado); ninguna sesión de TV ni de reloj abierta; B-01 disponible; emulador detenido.

**Salida de H6 cumplida:** en el emulador de Android TV se ve toda la demo en tiempo real, sin tocar nada. Quedan para H7 los destacados de alertas (RF-56) y, para H8, los íconos por tipo y el estilo de mapa servido por el backend (H6-G).
