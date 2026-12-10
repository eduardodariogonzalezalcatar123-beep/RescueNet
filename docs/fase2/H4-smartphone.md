# H4: Smartphone mínimo, registro de avance

**Hito:** H4 de la [hoja de ruta](../09-monorepo-y-roadmap.md).
**Salida esperada:** en el teléfono físico se completan D1, D2 y D5 contra el backend real, y la lista se actualiza sola.
**Casos de uso:** CU-01…05, CU-08 y CU-S1.

## Estado

| Paso | Contenido | Estado | Fecha |
|---|---|---|---|
| H4.1 | `core:model`: tipos de Kotlin del teléfono y ejemplos JSON compartidos validados con Zod | Verificado | 2026-12-09 |
| H4.2 | `core:network` (REST completo, eventos con tipo) y `core:sync` (foto inicial, versiones, CU-S1, desfase de reloj) | Verificado | 2026-12-09 |
| H4.3 | Base de la app: pantalla de conexión, aviso de simulación, permiso de red local, login con token cifrado, sesión | Verificado | 2026-12-09 |
| H4.4 | Lista de activos en vivo (CU-03) y detalle con bitácora y tiempos (CU-04) | Verificado | 2026-12-09 |
| H4.5 | Alta con mapa (CU-02), asignación (CU-05), cierre (CU-08) y aprobación de códigos de emparejamiento | Verificado (la atribución de OSM, en H4.6) | 2026-12-09 |
| H4.6 | Prueba de salida en el Pixel 8, con `demo:brigadist` haciendo de reloj | Verificado | 2026-12-09 |

## Decisiones aprobadas (2026-12-09)

| ID | Decisión |
|---|---|
| H4-A | **Pantalla de conexión** en el teléfono, antes del login: IP o nombre y puerto, *Probar conexión* con `GET /health`, y memoria de la última dirección que funcionó. Las IP privadas y `localhost` conectan directamente; cualquier otra dirección pide confirmación, con aviso de tráfico sin cifrar. En el **reloj y la TV**, la IP va **fija en el código** (valor de compilación) y su *Network Security Config* solo permite esos hosts. Se modificaron las decisiones 2 y 3 de ADR-011 |
| H4-B | Token guardado cifrado con **Android Keystore** (AES-GCM) y `SharedPreferences`, sin dependencias nuevas |
| H4-C | Estado de pantallas con **`lifecycle-viewmodel-compose`** (mismo grupo y versión que `lifecycle`, 2.11.1), y navegación propia y simple, sin `navigation-compose`. Es la única dependencia nueva de H4 |
| H4-D | Un script del backend genera **ejemplos JSON en `shared/fixtures/`**, validados con los esquemas Zod; las pruebas de Kotlin los leen (R-06). Si cambia un contrato y no el tipo de Kotlin, falla una prueba |
| H4-E | **Pantalla de aprobación de códigos** de emparejamiento en H4, para que H5 y H6 no dependan del script |

## Resultados de H4.1

**Qué se construyó:**
- **Ejemplos JSON reales del servidor** (`shared/fixtures/*.json`), uno por cada forma que usan las apps: 20 respuestas REST y 8 eventos de Socket.IO.
  - `npm run fixtures:generate` (`backend/scripts/generate-fixtures.ts`) levanta la app completa sobre la base temporal `rescuenet_test_fixtures` y recorre el flujo de la demo: login, emparejamiento del reloj, disponibilidad, ubicación, alta, error de validación, cercanos, asignación, subida a crítico, aceptación, transición inválida (409), fotos iniciales del administrador y de la TV, nota y cierre. Guarda lo que el servidor respondió y emitió de verdad.
  - Antes de escribir, valida cada ejemplo con su esquema Zod y **normaliza** lo que cambia en cada ejecución: UUID, horas (conservando su orden), tokens y código de emparejamiento. Dos ejecuciones seguidas producen archivos idénticos.
  - `shared/fixtures/schemas.ts` asigna a cada ejemplo su esquema. `fixtures.test.ts` comprueba que haya un archivo por esquema, que todos cumplan su esquema y que no contengan tokens reales. Se ejecuta con `npm run test:contracts`.
  - Los ejemplos de `support.*` se agregarán en H7, cuando el servidor los produzca.
- **Tipos de Kotlin en `core:model`**, escritos a mano con `kotlinx.serialization` (R-06) y agrupados como los contratos: `Common`, `Auth`, `Catalogs`, `Problem`, `Personnel`, `Incidents`, `Dispatch` y `Realtime`.
  - `StageCommand`: la unión discriminada del contrato se representa con un solo tipo cuyas combinaciones válidas solo se crean con `accept()`, `reject(reason)`, `close(note)`, `cancel(reason)`, etc.
  - `IncidentUpdate` exige al menos un campo, como el contrato.
  - `RealtimeEvent` asocia los 9 nombres de E7 con el tipo de su carga, y todas las cargas exponen `serverTime`.
  - `Problem.current` queda como JSON genérico, porque su forma depende del error; quien lo usa lo lee con el tipo que espera.
- **Pruebas de Kotlin** (`FixturesTest`, `RequestEncodingTest`):
  - Cada ejemplo se lee con su tipo en **modo estricto**: todo campo que envía el servidor debe existir en Kotlin. La app, en cambio, ignora campos nuevos para tolerar un servidor más reciente.
  - Los cuerpos que envía el teléfono producen exactamente el JSON que aceptan los esquemas estrictos del servidor, sin `null` ni campos de más.

**Corrección en el backend:** `findIncidentDetail` lanzaba tres consultas en paralelo; dentro de una transacción van por la misma conexión. `pg` 8 lo encola con un aviso de obsolescencia y `pg` 9 lo rechazará. Ahora van en secuencia. El aviso apareció al generar los ejemplos (al leer el incidente vigente para el 409) y ya no aparece.

| Comprobación | Resultado |
|---|---|
| Ejemplos generados y estables (dos ejecuciones, mismos archivos) | 28; sí |
| Pruebas de contratos (las 10 anteriores y 30 de los ejemplos) | 40 de 40 |
| Pruebas del backend | 147 de 147 |
| Pruebas de Android (17 de `core:model` y 3 de `core:network`) y compilación de las tres apps | 20 de 20; compila |
| **Mutación 1:** un campo nuevo en un ejemplo, como si el servidor lo agregara | La prueba de Kotlin falla; restaurado, pasa |
| **Mutación 2:** un campo renombrado en un tipo de Kotlin | La prueba de Kotlin falla; restaurado, pasa |

**Cómo se mantiene:** si cambia un contrato de `shared/contracts`, falla `npm run test:contracts` hasta regenerar los ejemplos con `npm run fixtures:generate`; después falla `./gradlew :core:model:test` hasta actualizar los tipos de Kotlin.

## Resultados de H4.2

**Qué se construyó:**
- **`core:network`:**
  - **`RestClient`** con GET, POST, PUT y PATCH, el token de la sesión en `Authorization` y resultados con tipo (`ApiResult`). No lanza excepciones; cada fallo es un `ApiError`:
    - `Server`: el `problem+json` del servidor, con su código (por ejemplo, `BRIGADIST_UNAVAILABLE` con el estado vigente en `current`).
    - `Network`: no hubo respuesta (servidor apagado, IP equivocada, red local bloqueada).
    - `Unexpected`: hubo respuesta, pero fuera del contrato.
    - `isSessionLost` reconoce una sesión que ya no vale, para volver al login.
  - **`RescueNetApi`**: los endpoints del teléfono con su tipo: salud, login, `/me`, logout, aprobación de códigos, catálogos, foto inicial, lista con filtros, detalle, bitácora, brigadistas cercanos, alta, edición, notas, asignación y etapas. Las rutas y los cuerpos solo se escriben aquí.
  - **`RealtimeClient.messages()`**: los 9 eventos de E7 decodificados con su tipo y en orden de llegada, con un búfer sin límite. Un evento ilegible llega como `Malformed`. La reconexión usa los valores de E7 §5: 1 s al principio, como mucho 10 s, con aleatorización 0.5.
  - Se conserva `postJson`, que usa la verificación VT-03 del reloj.
- **`core:sync`** (Kotlin puro, probado en la JVM):
  - **`OperationsState`**: incidentes activos, brigadistas y apoyos pendientes. Es inmutable y aplica las reglas de orden de E7 §5:
    - incidentes y brigadistas por versión;
    - ubicación por `receivedAt`;
    - un apoyo `RESOLVED` nunca vuelve a `PENDING`;
    - un incidente cerrado sale de la lista y un evento viejo no lo hace reaparecer, ni siquiera después de una foto nueva.
    - Ordena la lista igual que el servidor: prioridad, antigüedad e id.
  - **`OperationsSync`**: el flujo de E7 §5 en **cada** conexión: guardar eventos, pedir la foto, aplicarla, aplicar los guardados y pasar a vivo.
    - Ignora una foto que llega tarde de una conexión anterior.
    - Resincroniza ante un evento ilegible.
    - Reintenta si la foto falla.
    - Se detiene con `SessionLost` si la sesión ya no vale.
    - Todo el estado se modifica desde un único bucle, así que no hay carreras.
  - **`ServerClock`**: `desfase = serverTime - horaLocal` con cada foto y cada evento, y los cronómetros con `horaLocal + desfase` (ADR-011, decisión 4).
- **Corrección menor:** el comentario de `PriorityLevelItem.rank` decía que 1 era la más urgente. En el catálogo, 4 es `CRITICAL`, la más urgente.

| Comprobación | Resultado |
|---|---|
| `RestClient` contra un servidor HTTP local del JDK, sin dependencias nuevas: éxito, token, cuerpo exacto de los comandos, `problem+json`, sesión perdida, error que no es `problem+json`, respuesta fuera de contrato, servidor apagado, 204 y parámetros de consulta | 9 de 9 |
| Reglas de orden del estado y orden de la lista | 8 de 8 |
| Sincronización: eventos durante la foto, reconexión, foto tardía de otra conexión, evento ilegible, reintento, sesión perdida, desfase de reloj | 7 de 7 |
| **Contra el backend real** (Docker por la LAN, en la JVM): credenciales incorrectas, login, sincronización, alta que aparece en la lista por el evento en vivo, 409 con el estado vigente, cancelación que la saca de la lista, logout que deja la vista sin conexión y la sesión inválida | 4 de 4 ejecuciones; de la petición a la lista entre **16 y 39 ms** |
| **Mutación:** sin la regla de versiones del incidente | 3 pruebas fallan; restaurado, pasan |
| Todas las pruebas de Android, más la compilación de las tres apps | 48 pruebas, 0 fallos (3 omitidas: necesitan un servidor definido en el entorno) |

**Prueba contra el backend real:**

```bash
set -a; . infrastructure/docker/.env; set +a
cd apps && RESCUENET_IT_SERVER=http://<IP>:3000 JAVA_HOME=/opt/android-studio/jbr ./gradlew :core:sync:test --rerun
```

**Nota sobre la base de la demo:** la primera ejecución de esa prueba falló por un error de la propia prueba. Esperaba `INVALID_TRANSITION` al pedir `ON_SITE` como administrador, pero el servidor responde, con razón, `FORBIDDEN`, porque ese comando es del brigadista. Dejó `INC-000012` registrado, que se canceló por la API, y una sesión de administrador sin cerrar.

## Resultados de H4.3

**Qué se construyó** (`apps/mobile`):
- **Pantalla de conexión** (H4-A):
  - Campos de IP o nombre y de puerto. Acepta también `http://IP/` e `IP:puerto`.
  - *Probar conexión* llama a `GET /health` y muestra "respondió en N ms" o la causa del fallo.
  - Una dirección que no es privada (`10/8`, `172.16/12`, `192.168/16`) ni `localhost` abre un diálogo de confirmación antes de conectar; la confirmación se recuerda para esa dirección.
  - *Continuar* solo se habilita tras una prueba correcta y se deshabilita si se cambia lo escrito.
  - Guarda la última dirección que funcionó.
- **Permiso de red local** (Android 17): se pide al pulsar *Probar conexión*. Si se niega, la app explica dónde concederlo en vez de esperar un tiempo de espera.
- **Login** (CU-01):
  - Solo entra un `ADMIN` desde el teléfono.
  - Errores claros: credenciales incorrectas, demasiados intentos, sin respuesta del servidor y un servidor que no es RescueNet.
  - La contraseña usa `OutlinedSecureTextField` y no se guarda en el estado de la pantalla.
- **Sesión** (H4-B): el token se guarda cifrado con AES-GCM y una clave del Android Keystore. `allowBackup="false"`.
  - Al abrir la app, la sesión guardada se comprueba con `GET /me`.
  - Si el servidor no responde, la app va a la pantalla de conexión **sin borrar** la sesión.
  - Si la sesión ya no vale, va al login con aviso.
  - *Cerrar sesión* (con confirmación) la cierra en el servidor y en el teléfono.
- **Aviso de simulación** fijo arriba en todas las pantallas.
- **Inicio provisional:** muestra la sesión y el servidor. La lista llega en H4.4.
- **Navegación propia** (H4-C) con `AppViewModel`. `lifecycle-viewmodel-compose` 2.11.1 es la única dependencia nueva.
  - Los ViewModel reciben su `CoroutineScope`, lo que permite probarlos en la JVM sin dependencias de prueba adicionales.
- **Network Security Config** explícita, con el criterio de la revisión H4 de ADR-011. Sustituye a `usesCleartextTraffic` de H1.

| Comprobación | Resultado |
|---|---|
| Pruebas de la app en la JVM: direcciones (4), conexión (7), login (5) y navegación y sesión (9), con un servidor HTTP falso que responde con los ejemplos reales de `shared/fixtures` | 25 de 25 |
| **Pixel 8 (Android 17), app recién instalada y sin datos:** pantalla de conexión con aviso de simulación | Sí |
| Solicitud del permiso de red local del sistema al probar; concedido | Sí |
| `192.168.1.83:3000` respondió en 161 ms (la primera vez) y en 94 ms (después) | Sí |
| Contraseña incorrecta: "Usuario o contraseña incorrectos." | Sí |
| Login correcto: inicio con "Sesión: Coordinación (demo)" | Sí |
| El token guardado está cifrado (base64 del texto cifrado; nunca en claro) | Sí |
| Cerrar la app por completo y abrirla: entra directo, con la sesión comprobada por el servidor | Sí, 447 ms hasta la primera pantalla |
| *Cerrar sesión* con confirmación: vuelve al login con "Sesión cerrada." y el archivo de sesión queda vacío | Sí |
| `100.64.0.10`: diálogo "Dirección fuera de la red local"; al confirmar, "Sin respuesta del servidor…" | Sí |

**Correcciones durante la prueba en el teléfono:**
- La app usaba el tema por omisión, que tiene barra de título. Con la pantalla completa (*edge-to-edge*), al abrir un diálogo el contenido se desplazaba bajo la barra y tapaba el aviso de simulación. Ahora usa un tema sin barra.
- El teclado quedaba abierto tras *Probar conexión* y tapaba el resultado. Ahora se cierra.

## Resultados de H4.4

**Qué se construyó:**
- **`RealtimeConnection`** (`core:network`): interfaz con lo que las apps usan del tiempo real. La implementa `RealtimeClient`. Las pruebas usan una conexión falsa, y Socket.IO sigue sin salir del módulo (RSK-05).
- **`OperationsViewModel`** (`apps/mobile`): une la sincronización de H4.2 (foto inicial, eventos y reconexión), el catálogo, los filtros y el historial.
  - El catálogo se pide al quedar en vivo y se reintenta en la siguiente sincronización si falla.
  - Mientras no llega, los textos usan los nombres de E1.
- **Lista de incidentes** (CU-03):
  - *Activos*: en vivo, con contador, filtros por prioridad y etapa, y orden por prioridad y antigüedad.
  - *Cerrados* y *Cancelados*: historial por REST, paginado con *Cargar más* y sin tiempo real.
  - Cada fila muestra folio, tipo, prioridad (con barra de color y nombre: no depende solo del color), etapa, tiempo en la etapa, brigadista y referencia.
  - Un rechazo se marca como "necesita reasignación".
- **Cronómetros** con la hora del servidor (desfase corregido, ADR-011). Se recalculan cada segundo y nunca muestran tiempos negativos.
- **Indicador de conexión** en palabras y con color: "En vivo", "Sincronizando…", "Reintentando…", "Sin conexión: los datos pueden estar desactualizados. Reconectando…".
- **Detalle** (CU-04): prioridad, etapa, descripción, ubicación, quién lo registró, brigadista y estado de la asignación; los cinco tiempos de atención (E5 §5) y la bitácora en lenguaje claro, con hora, actor, dispositivo y versión.
  - Se recarga solo cuando el tiempo real trae una versión **más nueva** de ese incidente; no recarga por eventos repetidos o viejos.
- **Sesión perdida:** si el servidor rechaza la sesión, la app vuelve al login con aviso.

| Comprobación | Resultado |
|---|---|
| Pruebas nuevas de la app: formatos y cronómetros (4), etiquetas (2), bitácora (2), operación en vivo (5), detalle (3) | 16 de 16 |
| Todas las pruebas de Android (`./gradlew test assembleDebug`) | 89, 0 fallos (3 omitidas: requieren el servidor real) |
| Mutación: el detalle recarga con cualquier versión | La prueba lo detecta |
| **Pixel 8:** login y lista "En vivo" con INC-000001 y su cronómetro | Sí |
| `npm run demo:http` con pausas de 2.5 s, sin tocar el teléfono: INC-000017 aparece, avanza por Asignado, Aceptado, En sitio y Controlado con su brigadista, y al cerrarse sale de los activos | Sí; la demo terminó bien (31 eventos, latencia máxima 5 ms) |
| Historial de cerrados y detalle de INC-000017: tiempos (2 s, 5 s, 2 s, 2 s; total 17 s) y bitácora de 7 entradas con actor y dispositivo | Sí |
| Wi-Fi del teléfono apagado: "Sin conexión…" en menos de 2 s; al encenderlo, "En vivo" de nuevo a los 18 s (reconexión del Wi-Fi más la espera máxima de 10 s de E7) | Sí |

**Aplazado (no prioritario):** el historial usa el orden del contrato aprobado para todas las listas (`GET /incidents`: prioridad descendente y antigüedad ascendente). En *Cerrados* esto deja el incidente más reciente al final. Ordenar el historial del más reciente al más antiguo requiere cambiar el contrato REST.

## Resultados de H4.5

**Qué se construyó:**
- **`core:map`:**
  - toque en el mapa (para fijar la ubicación);
  - color por marcador;
  - modo fijo, sin gestos, para mapas dentro de pantallas que se desplazan;
  - atribución visible "© OpenStreetMap contributors" (ADR-008). Para ese texto se usa `compose-foundation`, de la misma BOM, que la app ya tenía a través de `material3`; no es una biblioteca nueva.
- **Nuevo incidente** (CU-02):
  - El mapa centrado en la zona de la demo; un toque fija o mueve el punto, que toma el color de la prioridad.
  - Tipo (del catálogo), prioridad, descripción (1 a 500) y referencia opcional (hasta 200).
  - El formulario valida antes de enviar y marca cada campo, incluidos los errores por campo del servidor.
  - El `id` se genera al abrir el formulario y se reutiliza en cada reintento (D-01): un reintento no duplica.
  - Sin red, el formulario se conserva (CU-02 6b).
  - Con el teclado abierto, el mapa se achica para dejar sitio al formulario.
  - Al registrar, se abre el detalle del incidente nuevo.
- **Acciones en el detalle**, según la etapa (`AdminActions`; la regla la aplica el servidor):
  - **Asignar o reasignar** (CU-05): brigadistas disponibles, del más cercano al más lejano, con la distancia (RF-14) y si están en línea. Si el brigadista dejó de estar disponible (409), se muestra el motivo y la lista se refresca (4a, RNF-05).
  - **Cerrar** (CU-08), solo en *Controlado*, con nota opcional.
  - **Cancelar** (CU-07), en cualquier etapa activa, con motivo obligatorio.
- **Mapa del detalle:** el incidente y la última ubicación del brigadista, que llega en vivo desde la operación ("ubicación de hace N s").
- **Vincular dispositivo** (H4-E): código de seis dígitos, reloj (con brigadista) o TV.

| Comprobación | Resultado |
|---|---|
| Pruebas nuevas de la app: alta (5), acciones del detalle (5), emparejamiento (3) | 13 de 13 |
| Todas las pruebas de Android (`./gradlew test assembleDebug`) | 102, 0 fallos (3 omitidas: requieren el servidor real) |
| Mutación: un `id` nuevo en cada envío del alta | Dos pruebas lo detectan |
| **Pixel 8:** enviar el formulario vacío marca los cuatro campos que faltan | Sí |
| Alta de INC-000018 con toque en el mapa; se abre su detalle | Sí |
| Asignar a B-01 (221 m) | Sí |
| Un reloj simulado por terminal pide un código; el teléfono lo aprueba en *Vincular* para B-01, y el reloj obtiene su sesión | Sí |
| El reloj simulado acepta y avanza hasta *Controlado* con ubicaciones: el detalle abierto se actualiza solo, y el punto azul y su antigüedad también | Sí |
| *Cerrar incidente* con nota: *Cerrado*, total 2 min 18 s, bitácora de 7 entradas; el reloj se queda sin misión y B-01 queda disponible | Sí |
| INC-000019: el reloj rechaza ("Demasiado lejos"); el teléfono ofrece *Reasignar*. Cancelar sin motivo se bloquea; con motivo queda *Cancelado* | Sí |
| Atribución de OSM visible sobre el mapa | Sin verificar en el teléfono (se bloqueó la pantalla); compila y las pruebas pasan |

**Para la prueba en el teléfono** se usó un **reloj simulado** con `curl`: un script temporal, fuera del repositorio, que hace las mismas llamadas que `demo:http`. En H4.6 se sustituye por `npm run demo:brigadist`.

**Fuera de H4.5:**
- Editar la prioridad o la descripción (`PATCH /incidents/{id}`): el cliente ya lo tiene, falta la pantalla.
- "Usar mi ubicación actual" en el alta (CU-02 paso 3): necesita el permiso de ubicación.
- El estilo de mapa servido por el backend (G-05): sigue el estilo provisional de H1.7.

## Resultados de H4.6

**`npm run demo:brigadist`** (`infrastructure/scripts/demo-brigadist.ts`): un brigadista simulado que sustituye al reloj hasta H5, con las mismas llamadas de la API.
- Pide un código de emparejamiento, lo muestra y consulta cada 3 s hasta que el teléfono lo aprueba. Si el código vence, pide otro.
- Se pone en servicio y envía una ubicación simulada cada 10 s, para figurar "en línea" (era cada 5 s; se cambió en H5.1 por el límite de envíos).
- Escucha por Socket.IO como reloj. Con cada evento de misión, o al (re)conectar, lee `GET /me/mission` y actúa según la etapa:
  - por omisión acepta y avanza En camino, En sitio y Controlado, acercándose al incidente en tres tramos;
  - con `DEMO_BRIGADIST_MODE=reject` rechaza ("Demasiado lejos").

  Así, un evento repetido o perdido no repite ni salta pasos (E7 §5). Un 409 hace que relea la misión.
- Espera el cierre o la cancelación del administrador y vuelve a esperar misión.
- Con Ctrl+C cierra la sesión del reloj.
- Valida cada respuesta y cada evento con los esquemas de `shared/contracts`.
- Variables: `DEMO_SERVER_URL`, `DEMO_BRIGADIST_MODE` y `DEMO_STEP_DELAY_MS` (por omisión 4000).

**Prueba de salida en el Pixel 8** (Android 17), contra el backend en Docker en M1 por la red local:

| Paso | Qué se hizo | Resultado |
|---|---|---|
| Preparación | `demo:brigadist` mostró el código; se aprobó en el teléfono (*Vincular*, reloj de B-01) | El script obtuvo su sesión de reloj de B-01 y quedó esperando misión |
| **D1** | *Nuevo incidente* en el teléfono: Emergencia, Crítica, punto en el mapa, descripción y referencia | INC-000020 registrado; se abrió su detalle |
| **D2** | *Asignar brigadista*: B-01 a 935 m, "en línea" | Asignado; el reloj simulado recibió la misión en el mismo segundo |
| D3 y D4 (simulados) | El script aceptó y avanzó hasta *Controlado* en 22 s, con tres ubicaciones en camino | Sin tocar el teléfono, la lista pasó de *Aceptado* a *Controlado*. El mapa del detalle mostró a B-01 con su ubicación al día y la atribución "© OpenStreetMap contributors" |
| **D5** | *Cerrar incidente* con nota | *Cerrado*; tiempos 24 s, 28 s, 10 s y 4 s, total 2 min 05 s; bitácora de 7 entradas. El script recibió "misión cerrada" y volvió a esperar |
| Rechazo | `DEMO_BRIGADIST_MODE=reject`: INC-000021 asignado a B-01 | El script lo rechazó en 2 s; el teléfono mostró *Rechazado* y *Reasignar*. Se canceló con motivo |
| Salida del script | Ctrl+C en las dos ejecuciones | Desconectó el tiempo real y cerró la sesión del reloj |

Al terminar quedó un solo incidente activo (INC-000001), B-01 disponible y ninguna sesión de reloj abierta.

## Cierre de H4

| Salida esperada (hoja de ruta) | Evidencia |
|---|---|
| En el teléfono físico se completan D1, D2 y D5 contra el backend real | Prueba de salida de H4.6 en el Pixel 8 |
| La lista se actualiza sola | H4.4 (`demo:http`, sin tocar el teléfono) y H4.6 (`demo:brigadist`) |
| Login, lista en vivo, alta con mapa, asignación, detalle con bitácora y tiempos, cierre | H4.3, H4.4 y H4.5 |
| URL del servidor editable | Pantalla de conexión (H4.3, decisión H4-A) |
| Aviso de simulación | En todas las pantallas (H4.3) |
| `core:model`, `core:network` y `core:sync` compartidos | H4.1 y H4.2; los usará el reloj en H5 |

**Pruebas al cierre:** 102 de Android (0 fallos; 3 omitidas porque requieren el servidor real) y la verificación de tipos del backend y los scripts sin errores.

**Pendientes que pasan a otros hitos o esperan decisión:**
- **Aplazado (no prioritario, 2026-12-09):** orden del historial (*Cerrados* y *Cancelados*) del más reciente al más antiguo; requeriría cambiar el contrato REST (ver H4.4).
- Editar la prioridad o la descripción desde el teléfono (el cliente ya tiene `updateIncident`).
- "Usar mi ubicación actual" en el alta (CU-02 paso 3).
- Estilo de mapa e íconos servidos por el backend (G-05) y simbología (RF-71).
- Cuando el brigadista está en el punto del incidente, su marcador tapa el del incidente; el texto bajo el mapa lo explica.
- **H5:** el reloj real sustituye a `demo:brigadist`; este queda como herramienta de prueba.
