# H1 — Registro de avance y verificaciones

**Hito:** H1 · Esqueleto y verificaciones tempranas ([E9](../09-monorepo-y-roadmap.md) §B.2)
**Verificaciones definidas en:** [E8 §5](../08-riesgos.md)

Estados:
- Pendiente
- Parcial
- Verificado
- Falló (se aplica la contingencia de E8)

## Pasos

| Paso | Contenido | Estado | Fecha |
|---|---|---|---|
| H1.1 | Backend mínimo (`GET /api/v1/health`) + PostgreSQL en Docker | Verificado | 2026-12-09 |
| H1.2 | `shared/contracts/` + TV web mínima | Verificado | 2026-12-09 |
| H1.3 | Proyecto Gradle en `apps/` | Verificado | 2026-12-09 |
| H1.4 | Socket.IO desde Kotlin | Verificado | 2026-12-09 |
| H1.5 | Servicio en primer plano en el reloj | Verificado | 2026-12-09 |
| H1.6 | WebView + MapLibre en Android TV | Verificado | 2026-12-09 |
| H1.7 | MapLibre en el teléfono | Verificado | 2026-12-09 |
| H1.8 | Prueba de red completa | Pendiente | |

## Verificaciones

| ID | Verificación | Estado | Evidencia |
|---|---|---|---|
| VT-01 | Red: los 3 dispositivos llegan al servidor | Parcial | **Máquina única: verificado** (2026-12-09). Teléfono físico por la LAN; emuladores de Wear OS (API 37) y Android TV (API 36) en M1, por la IP de la LAN y por `10.0.2.2`, 20 de 20 cada uno. **Falta:** la topología de 4 máquinas (emuladores en M2 y M3). Ver "Resultados de VT-01". |
| VT-02 | Socket.IO desde Kotlin | Verificado | 2026-12-09: emulador de Wear OS y Pixel 8. Ver "Resultados de H1.4". |
| VT-03 | Servicio en primer plano en Wear OS | Verificado | 2026-12-09: 10 min con pantalla apagada y 3 min en Doze profundo, sin pérdidas. Ver "Resultados de H1.5". |
| VT-04 | WebView y WebGL en Android TV | Verificado | 2026-12-09: Chromium 143, WebGL 2, mapa OSM sin errores en el emulador de Android TV (API 36). Ver "Resultados de H1.6". |
| VT-05 | MapLibre en el teléfono | Verificado | 2026-12-09: Pixel 8, mapa OSM con marcador en 0,9 s. Ver "Resultados de H1.7". |
| VT-06 | Contratos compartidos backend ↔ TV web | Verificado | 2026-12-09: ver "Resultados de H1.2". **No hace falta el plan B** (compilar `shared/contracts/` con `tsc`). |

## Datos del entorno (M1, servidor)

| Dato | Valor |
|---|---|
| IP en la red local | `192.168.1.83` (wlan0) |
| Node.js / npm | 26.13.0 / 12.2.2 |
| Docker / Compose | 29.9.3 / 5.7.0 |
| Cortafuegos | ufw activo; el puerto publicado por Docker es accesible desde la red local |
| Android SDK | `~/Android/Sdk`, imágenes de Wear OS (API 37) y Android TV (API 36) |
| Java | El de Android Studio (`/opt/android-studio/jbr`); no hay Java ni Gradle globales |

## Resultados de H1.1

- 5 de 5 pruebas (`npm test`), `npm run typecheck` sin errores.
- `GET /api/v1/health` → 200 en `localhost` y en la IP de la red local.
- PostgreSQL 18 *healthy*, **sin puerto publicado** (5432 cerrado en el host).
- El backend corre como el usuario `node` (no root) y cierra de forma ordenada con `SIGTERM`.
- Imagen `rescuenet-backend`: 373 MB.

## Resultados de H1.2 (VT-06)

| Comprobación | Resultado |
|---|---|
| `tsc --noEmit` del backend y de la TV recorre `shared/contracts/*.ts` | Sí (`--listFiles`), sin errores |
| Pruebas del contrato (`npm run test:contracts`) | 3 de 3 |
| Pruebas del backend: la respuesta real de `/health` se valida con el esquema Zod compartido | 5 de 5 |
| **Dentro del contenedor Docker:** Node importa `shared/contracts/health.ts` sin compilar y valida la respuesta real | Sí; `zod` se resuelve desde `/app/node_modules` |
| TV (Vite dev): el alias `@contracts` resuelve a `shared/contracts/health.ts` y Vite sirve el módulo | HTTP 200 |
| TV (Vite dev): proxy `/api` → backend | HTTP 200 |
| `vite build` de la TV | Correcto (112 módulos, 289 kB, 89 kB gzip) |

**Hallazgo y corrección:**
- Sin `"type": "module"` en el `package.json` raíz, TypeScript interpretaba `shared/contracts/*.ts` como CommonJS y fallaba la comprobación de tipos.
- Las pruebas pasaban igual porque Node **detecta solo** la sintaxis de módulo cuando no está declarada, así que el problema solo aparecía en `tsc`.
- **Corrección:** se declaró `"type": "module"` en el `package.json` raíz.

**Ajuste sobre lo aprobado:** `zod` se declara como dependencia de cada workspace que lo usa (`backend`, `apps/smart-tv/web`), con la misma versión (4.6.7). Si solo estuviera en la raíz, la imagen Docker del backend no lo instalaría. npm mantiene **una sola copia** en el `node_modules` raíz.

**Verificado después, en H1.6:** la TV web se ejecuta en el WebView de Android TV y muestra "Servidor: ok" validando la respuesta con el esquema Zod compartido.

## Resultados de H1.3 (proyecto Gradle)

| Comprobación | Resultado |
|---|---|
| Wrapper de Gradle 9.9.3 generado en `apps/`, con suma SHA-256 oficial fijada | Sí |
| AGP 9.5.3 compila Kotlin sin el plugin `kotlin-android` ("built-in Kotlin") | Sí |
| Pruebas de `core:model` (`HealthResponse` con kotlinx.serialization) | 2 de 2 |
| `assembleDebug` de `:mobile`, `:smartwatch` y `:smart-tv:android-shell` | Correcto |
| Paquetes y niveles de SDK en los APK (`aapt2 dump badging`) | `com.rescuenet.mobile`, `com.rescuenet.watch`, `com.rescuenet.tv`; minSdk 33, targetSdk 37 |
| La app de TV declara lanzador Leanback y banner; la del reloj, `android.hardware.type.watch` | Sí |

**Decisiones de H1.3:**
- **minSdk 33 (Android 13)** para las tres apps. Dispositivos de la demo: Pixel 8 con Android 17 (API 37), emulador de Wear OS (API 37) y emulador de Android TV (API 36).
- **compileSdk 37.1**, porque Compose 1.13 (Compose BOM 2026.12.00 y Wear Compose 1.7.2) exige compilar contra esa versión menor. Se instaló la plataforma Android 37.1 en el SDK. targetSdk sigue en 37.
- Paquetes `com.rescuenet.*`.

**Para compilar desde la terminal:** `cd apps && JAVA_HOME=/opt/android-studio/jbr ./gradlew assembleDebug`. También se puede abrir la carpeta `apps/` en Android Studio.

**No verificado todavía:** instalar y ejecutar los APK en los dispositivos. Se hará en H1.4 (teléfono y reloj) y H1.6 (TV).

## Resultados de H1.4 (VT-02)

**Qué se construyó:**
- **Backend:** Socket.IO 4.8.4 en la misma URL y puerto que la API (`/socket.io`).
  - El espacio de nombres `/` exige `protocol: 1` y, mientras no haya sesiones (H2), rechaza toda conexión con `UNAUTHENTICATED`, para no abrir un canal sin autenticar.
  - El espacio de nombres de verificación `/vt` emite `vt.tick` cada 2 s. Solo existe con `RESCUENET_VERIFICATIONS=true` y no forma parte del contrato de E7.
- **Kotlin:** `RealtimeClient` en `core:network`, el único sitio que conoce la biblioteca de Socket.IO (RSK-05). Expone el estado de conexión y los eventos como `Flow`.
- **Apps:** pantalla `Vt02Activity` en `src/debug/` del teléfono y del reloj; registra en Logcat con la etiqueta `VT02`.

| Comprobación | Resultado |
|---|---|
| Pruebas del backend (Socket.IO probado por long-polling, sin cliente adicional) | 11 de 11 en total |
| Cliente Kotlin en la JVM contra el backend real: recibe `vt.tick`, sube a WebSocket con OkHttp 5 y recibe `UNAUTHENTICATED` en `/` | 3 de 3 |
| Emulador de Wear OS (API 37): conecta, sube a WebSocket y recibe un evento cada 2 s | Sí |
| Reconexión tras 15 s en modo avión | Sí, sola, al volver la red (5 intentos con espera creciente) |
| Reconexión tras reiniciar el contenedor del backend | Sí, pero tardó unos 45 s (ver observación) |
| Teléfono físico (Pixel 8, Android 17, por la LAN a 192.168.1.83): conecta y recibe eventos | Sí |
| Teléfono: reconexión tras 15 s con el Wi-Fi apagado | Sí, sola (6 intentos) |
| Teléfono: reconexión tras reiniciar el backend | Sí, a los ~38 s, por el latido |

**Hallazgos:**
1. **`protocol` llega como texto.** En el cliente Java 2.x, `auth` es `Map<String, String>`, así que `protocol: 1` llega como `"1"`. El servidor acepta `1` y `"1"` y rechaza cualquier otro valor. Precisado en E7 §1 (aprobado 2026-12-09).
2. **Permiso de red local en Android 17.** Las apps con targetSdk 37 tienen bloqueada la red local por defecto. Necesitan el permiso en tiempo de ejecución `ACCESS_LOCAL_NETWORK` (grupo "Dispositivos cercanos"); sin él, las conexiones TCP a IP privadas fallan por tiempo de espera. Fuente: https://developer.android.com/privacy-and-security/local-network-permission
   - Ya está declarado en las tres apps. En las pruebas se concede con `adb shell pm grant`.
   - **Pendiente:** pedirlo al usuario dentro de cada app antes de conectar (pantallas de inicio, H4 y H5).
3. **Red cortada en segundo plano.** Si otra actividad pasa a primer plano (en el emulador, la pantalla de carga de Wear OS), Android corta la red de la app. VT-03 (servicio en primer plano) comprueba la solución prevista en ADR-003.

**Observación, sin decisión todavía:** al reiniciar el servidor, el aviso de cierre no llegó ni al emulador ni al teléfono, y el cliente lo detectó por el latido de Socket.IO. La causa probable, no verificada, es el proxy de puertos de Docker. Con los valores por defecto (`pingInterval` 25 s + `pingTimeout` 20 s) puede tardar hasta 45 s. La resincronización por versiones (ADR-002) evita perder datos, pero la TV y el reloj mostrarían "conectado" durante ese tiempo. Si se quiere acortar, sería un cambio de E7 §1 (latido) que requiere aprobación.

**Cómo repetirla:**
- `RESCUENET_VERIFICATIONS=true npm run stack:up`.
- Instalar el APK de depuración.
- `adb shell pm grant <paquete> android.permission.ACCESS_LOCAL_NETWORK`.
- `adb shell am start -n <paquete>/.vt.Vt02Activity -e server http://<IP>:3000`.
- `adb logcat -s VT02`.

**Desfase de reloj observado:** el Pixel 8 va unos 3 s adelantado respecto al servidor (recibió a las 17:12:04.0 locales un evento fechado a las 17:12:00.8). Confirma la necesidad de corregir con `serverTime` (ADR-011).

## Resultados de H1.5 (VT-03)

**Qué se construyó:**
- **Contrato:** `LocationReport` en `shared/contracts/location.ts` (TypeScript) y en `core:model` (Kotlin), igual que en `openapi.yaml`. Se reutilizará en `POST /me/location` (H5).
- **Backend:**
  - Validación de cuerpos con Zod y errores 400 en formato RFC 9457 (`platform/http-validation.ts`).
  - Endpoint de verificación `POST /api/v1/vt/location`, que solo existe con `RESCUENET_VERIFICATIONS=true`.
- **Kotlin:** `RestClient` en `core:network`, sobre OkHttp, que queda oculto a las apps igual que Socket.IO.
- **Reloj:** `Vt03Service` y `Vt03Activity` en `src/debug/`.
  - El servicio corre en primer plano con tipo `location`, notificación persistente e indicador de actividad en curso (`wear-ongoing`).
  - Vibra cada 10 eventos `vt.tick` (cada 20 s).
  - Envía la última ubicación cada 15 s (ADR-002).
  - Registra todo en Logcat con la etiqueta `VT03`.

**Condiciones de la prueba:** emulador de Wear OS (API 37), batería sin cargador, pantalla sin "siempre encendida", ubicación fijada con `adb emu geo fix` y permisos concedidos con `adb shell pm grant`.

| Comprobación | Resultado |
|---|---|
| Pruebas del backend (incluye `LocationReport` y `/vt/location`) | 21 de 21 en total |
| Pruebas Kotlin (`core:model`, `core:network`) | Correctas |
| **10 min con la pantalla apagada** (estado `Dozing` al inicio y al final) | 300 eventos, uno cada 2 s, **sin ningún hueco de más de 5 s**; 30 vibraciones; 40 ubicaciones recibidas por el servidor (HTTP 204), una cada 15 s; 0 errores de red; 0 desconexiones |
| **3 min en Doze profundo forzado** (`dumpsys deviceidle force-idle`) | 99 eventos sin huecos; 12 ubicaciones (HTTP 204); 9 vibraciones; 0 errores; 0 desconexiones |
| El servicio siguió en primer plano durante toda la prueba | Sí |

**Conclusión:** el servicio en primer plano de tipo `location` mantiene la red, la CPU y la vibración con la pantalla apagada y en Doze. ADR-003 es viable.

**Límites de la prueba:**
- Es un emulador. En un reloj físico, el fabricante puede aplicar ahorros de batería adicionales; no hay reloj físico en la demo.
- El consumo de batería no se midió.
- Los permisos se concedieron con `adb`. En H5 la app debe pedirlos: ubicación, notificaciones y red local.

## Resultados de H1.6 (VT-04)

**Qué se construyó:**
- **App contenedora de TV (ADR-009):** `MainActivity` es ahora un WebView a pantalla completa que carga `<servidor>/tv/`.
  - La URL del servidor se pasa una vez con `-e server http://<IP>:3000` y se recuerda.
  - Tiene la pantalla siempre encendida, sin barra de título, y reenvía la consola de JavaScript a Logcat.
- **Configuración compartida del WebView:** `ShellWebView.kt`.
- **Pantalla de prueba:** `Vt04Activity` en `src/debug/`, que carga cualquier URL.
- **Página de prueba:** `experiments/vt04/` (MapLibre GL JS 6.21.0 + teselas raster de OSM + marcador en el Zócalo). Se sirve con `npm run vt04` en el puerto 5174.

| Comprobación | Resultado |
|---|---|
| WebView del emulador de Android TV (API 36) | `com.google.android.webview` 143.0.7499.24 |
| WebGL 2 y WebGL 1 | Disponibles: "Android Emulator OpenGL ES Translator (Google SwiftShader)" |
| MapLibre: estilo cargado / teselas visibles | 1057 ms / 1361 ms, 0 errores; mapa y marcador visibles (captura) |
| Resolución CSS del WebView | 960x540 a 2x (pantalla 1080p) |
| La TV web (React + contrato Zod) se ejecuta en el WebView de la app real | Sí: "Servidor: ok" con la hora del servidor (Vite dev en 5173, con proxy al backend) |

**Hallazgo:**
- **MapLibre 6 y el pre-empaquetado de Vite.** Con el pre-empaquetado de dependencias de Vite, MapLibre 6 falla con "Worker failed to load", porque su worker se carga con una URL relativa a su propio módulo.
- **Corrección:** `optimizeDeps.exclude: ['maplibre-gl']`. La TV web necesitará lo mismo en H6.
- MapLibre 6 no tiene exportación por defecto: se importa con nombres (`import { Map, Marker } from 'maplibre-gl'`).

**Límites:**
- **Render por software.** El emulador corrió sin ventana y el WebGL fue por software (SwiftShader). Es el peor caso y aun así funcionó. Con ventana y GPU del equipo debería ir mejor, pero no se midió.
- **Control remoto sin probar.** No se probó mover el mapa con el D-pad; se verá en H6.
- **`/tv` todavía no lo sirve el backend.** En esta prueba la TV web se sirvió con Vite. Servir la compilación desde el backend (ADR-009) es parte de H6.

## Resultados de H1.7 (VT-05)

**Qué se construyó:**
- **Módulo nuevo `:core:map`** (biblioteca Android, aprobado 2026-12-09). Aísla MapLibre Native 13.8.0 dentro de un `AndroidView` de Compose (ADR-008).
  - Expone un solo composable, `RescueNetMap(center, zoom, markers, onEvent)`, con tipos propios (`MapPoint`, `MapMarker`, `MapEvent`). Ninguna clase de MapLibre sale del módulo.
  - Reenvía el ciclo de vida de la pantalla a `MapView`.
  - Los marcadores se dibujan con una fuente GeoJSON y una capa de círculos (sin la API de anotaciones, que está obsoleta).
  - Las teselas se piden con un User-Agent propio, como exige la política de teselas de OSM (RSK-08).
- **Estilo OSM raster provisional** en `core:map`, igual al de VT-04. El estilo final lo servirá el backend (G-05).
- **Pantalla de prueba:** `Vt05Activity` en `src/debug/` del teléfono; registra en Logcat con la etiqueta `VT05`.

| Comprobación | Resultado |
|---|---|
| Pixel 8 (Android 17): arranque en frío de la pantalla de prueba | 530 ms |
| Estilo cargado / teselas visibles (primer reposo del mapa) | 290 ms / 899 ms |
| Mapa con teselas OSM y marcador en el Zócalo, dentro de Compose | Sí (captura revisada) |
| Errores de MapLibre en Logcat | 0 (tras corregir el User-Agent) |
| Pruebas Kotlin y compilación de las tres apps | Correctas |

**Hallazgos:**
1. **User-Agent con acentos.** El primer User-Agent llevaba acentos ("simulación académica"). Las cabeceras HTTP solo admiten ASCII, así que OkHttp cancelaba todas las descargas de teselas. Se cambió a texto ASCII.
2. **Tamaño de la app.** El APK de depuración pasó de 35 a 87 MB. La causa son las bibliotecas nativas de MapLibre para 4 arquitecturas: arm64-v8a 12,5 MB, x86_64 13,0 MB, x86 12,8 MB y armeabi-v7a 9,2 MB. Cada dispositivo usa solo una.
   - **Posible ajuste, sin decidir:** limitar las arquitecturas a arm64-v8a (Pixel 8) y x86_64 (emuladores). El APK bajaría unos 22 MB.

**Límites:**
- Solo se probó la carga y la vista del mapa; los gestos (zoom, arrastre) no se midieron.
- La pantalla de prueba conserva la barra de título del tema por defecto. El diseño final del teléfono llega en H4.

## Resultados de VT-01 (prueba de red)

**Qué se construyó:** `experiments/vt01/probe.sh`. Se ejecuta dentro del dispositivo con `adb shell` y usa el `nc` de toybox del sistema, sin instalar ninguna app. Hace 20 peticiones `GET /api/v1/health` e informa cuántas respondieron `status: ok` y el tiempo medio.

**Variante de máquina única (todo en M1, 2026-12-09):**

| Dispositivo | Ruta | Resultado | Tiempo medio por petición |
|---|---|---|---|
| Teléfono físico (Pixel 8) | `192.168.1.83` por Wi-Fi | `status: ok` (navegador, confirmado por el responsable) | No medido |
| Emulador de Wear OS (API 37) | `192.168.1.83` (IP de la LAN) | 20 de 20 | 57 ms |
| Emulador de Wear OS (API 37) | `10.0.2.2` (anfitrión) | 20 de 20 | 35 ms |
| Emulador de Android TV (API 36) | `192.168.1.83` (IP de la LAN) | 20 de 20 | 44 ms |
| Emulador de Android TV (API 36) | `10.0.2.2` (anfitrión) | 20 de 20 | 33 ms |

**Conclusiones:**
- Los emuladores salen a la red por su anfitrión, como supone ADR-011: llegan a M1 por la IP de la LAN y no solo por `10.0.2.2`.
- El cortafuegos de M1 (ufw activo) no bloquea el puerto 3000 publicado por Docker.
- El Wi-Fi no aísla a los clientes entre sí: el teléfono llega a M1.
- Los tiempos incluyen abrir una conexión TCP nueva por petición, dentro de un emulador sin aceleración gráfica. Sobran para la demo: el objetivo de RNF-01 es 2 s.

**Restricción de recursos observada:** M1 tiene 7 GB de RAM y, con Docker y Android Studio abiertos, quedaban unos 760 MB libres y 8 GB en swap. Los emuladores se probaron **de uno en uno** y sin ventana (`-no-window`). Con los dos emuladores, Docker y el IDE a la vez, la máquina única no tiene memoria suficiente. Esto refuerza la recomendación de ADR-011: en la demo, los emuladores corren en M2 y M3 (RSK-12).

**Pendiente (topología de 4 máquinas):** en M2 (TV) y en M3 (reloj), con el emulador arrancado en esa máquina:
1. `curl http://192.168.1.83:3000/api/v1/health` desde la propia máquina.
2. `adb push experiments/vt01/probe.sh /data/local/tmp/` y `adb shell sh /data/local/tmp/probe.sh 192.168.1.83`.

Se espera 20 de 20 en ambas. Si M2 o M3 están en otra red, o en un Wi-Fi con aislamiento de clientes, aquí se detectaría (RSK-01).
