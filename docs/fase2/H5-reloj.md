# H5: Reloj mínimo, registro de avance

**Hito:** H5 de la [hoja de ruta](../09-monorepo-y-roadmap.md).
**Salida esperada:** en el emulador de Wear OS se completan D3 y D4 con la pantalla apagada entre acciones.
**Casos de uso:** CU-10, 11, 13, 14 y CU-S1; RNF-11. También CU-12 y CU-16 (H5-F).

## Estado

| Paso | Contenido | Estado | Fecha |
|---|---|---|---|
| H5.1 | Backend: un reloj por brigadista, límite de envíos de ubicación, reloj del dispositivo adelantado (H5-E) | Verificado | 2026-12-09 |
| H5.2 | `MissionSync` en `core:sync` y guardado cifrado de la sesión compartido (`core:session`) | Verificado | 2026-12-09 |
| H5.3 | Base de la app del reloj: aviso de simulación, permisos, emparejamiento por código, sesión, *En servicio* / *Fuera de servicio* | Verificado | 2026-12-09 |
| H5.4 | Sesión de servicio: servicio en primer plano con *Ongoing Activity*, tiempo real, ubicación y aviso de misión | Verificado | 2026-12-09 |
| H5.5 | Pantallas de misión: entrante, aceptar o rechazar, etapa siguiente con confirmación, esperas y finales | Verificado | 2026-12-09 |
| H5.6 | Prueba de salida: emulador de Wear OS y Pixel 8, D1 a D5 con la pantalla del reloj apagada entre acciones | Verificado (con las dos correcciones aprobadas) | 2026-12-09 |

## Decisiones aprobadas (2026-12-09)

| ID | Decisión |
|---|---|
| H5-A | **IP del servidor en el reloj** como valor de compilación: `-Prescuenet.watchServerUrl=…`, por omisión `http://10.0.2.2:3000` (emulador en la misma máquina que el servidor). Para la demo en 4 máquinas se compila con la IP de M1. La *Network Security Config* solo permite ese host y se genera al compilar (ADR-011) |
| H5-B | **Guardado cifrado de la sesión** (Keystore, de H4-B) en un módulo Android compartido, `core:session`, que usan el teléfono y el reloj |
| H5-C | **Aviso de misión con la pantalla apagada:** vibración con un patrón propio, notificación de prioridad alta con "Ver misión" y la *Ongoing Activity*. Sin *full-screen intent* (en Android 14+ está reservado a llamadas y alarmas) |
| H5-D | **Fuente de ubicación:** interfaz `LocationSource` con una sola implementación en la app, la real (Fused). **Revisada 2026-12-09:** el usuario pidió que la fuente sea la real, sin simulación dentro de la app; en el emulador las coordenadas se dan con `adb emu geo fix`. Alta precisión en los dos modos (ver resultados de H5.4). Paquete dentro del reloj, no módulo |
| H5-E1 | **Un reloj por brigadista:** al entregar la sesión a un reloj nuevo se cierran las de sus relojes anteriores y se cortan sus sockets |
| H5-E2 | **Límite de envíos de ubicación:** como mucho un punto cada 5 s por sesión; el exceso recibe 429 con `Retry-After` |
| H5-E3 | **Reloj del dispositivo adelantado:** el reloj corrige su `recordedAt` con el desfase medido (ADR-011); además, el servidor trata como hora de recepción cualquier marca más de 5 s en el futuro |
| H5-F | **Alcance:** entran *Rechazar* con motivo (CU-12) y *Disponible / Fuera de servicio* (CU-16); *Solicitar apoyo* (CU-15) queda para H7 |

No hace falta ninguna dependencia nueva: `wear-ongoing`, `play-services-location` y Compose para Wear OS ya están declaradas desde H1.

## Resultados de H5.1

**Qué se construyó (backend):**
- **H5-E1:** `POST /pairing/{id}/claim`, al crear la sesión de un reloj, cierra las sesiones de reloj activas del mismo brigadista y publica `SessionRevoked` por cada una después del COMMIT. El servidor de tiempo real ya cortaba los sockets de una sesión revocada (E7 §1.2).
  - Se hace al **recoger** el token y no al aprobar: si el reloj nuevo nunca llega a recogerlo, el anterior sigue funcionando.
- **H5-E2:** `TrackingService` limita a un punto cada 5 s por sesión (`RATE_LIMITS.locationReportsPerSession`, contador en memoria como en H2-F). El exceso recibe 429 `RATE_LIMITED` con `Retry-After`.
- **H5-E3:** `effectiveRecordedAt`: un `recordedAt` más de 5 s en el futuro se sustituye por la hora de recepción. La corrección del lado del reloj llega en H5.4.
- El intervalo y la hora del servicio son opciones (`createServices(pool, { tracking })`), para que las pruebas controlen el tiempo.
- **Contrato:** `openapi.yaml` y `docs/06` describen las tres reglas.

**Herramientas adaptadas al límite de envíos:**
- `demo:http` espera 5 s entre puntos: tarda unos 16 s en lugar de 1 a 2 s.
- `demo:brigadist` encadena sus envíos con 5 s de separación y envía la ubicación periódica cada 10 s. Si el servidor cierra su sesión (por ejemplo, porque se vinculó otro reloj), lo dice y termina.
- En las suites `personnel-tracking` y `realtime-e2e`, que envían varios puntos seguidos para probar otras cosas, el límite se desactiva. Se prueba aparte.

| Comprobación | Resultado |
|---|---|
| Pruebas del backend | 151 de 151 (4 nuevas: segundo reloj, límite, reloj adelantado y el umbral de 5 s) |
| Verificación de tipos (backend y scripts) | Sin errores |
| Mutación: sin cerrar los relojes anteriores | La prueba del segundo reloj falla |
| Mutación: sin la corrección de la hora adelantada | Fallan las dos pruebas de reloj adelantado |
| `npm run demo:http` contra Docker (backend reconstruido) | Correcta: 31 eventos, latencia máxima 6 ms, 16 s en total |
| **En vivo:** `demo:brigadist` conectado como reloj de B-01; se vincula un segundo reloj para B-01 | El servidor corta el socket del primero en el acto; el script avisa y termina |
| **En vivo:** dos puntos seguidos con la misma sesión | 204 y 429 con `Retry-After: 5`; 5 s después, 204 |
| **En vivo:** un punto con la hora 1 h adelantada y luego uno normal | Los dos se aceptan; la última ubicación es la del punto normal |

## Resultados de H5.2

**Qué se construyó:**
- **Motor de sincronización compartido.** El flujo de E7 §5 (guardar eventos, pedir la foto, aplicarlos por versión, reintentar, sesión perdida) pasó de `OperationsSync` a `SnapshotSync<foto, estado>` en `core:sync`. Cada app aporta solo su `SyncModel`:
  - `OperationsSync`: la operación del teléfono (y de la TV), con el mismo comportamiento que antes.
  - `MissionSync`: la misión del reloj, con `GET /me/mission` y los eventos `mission.*`.
  - `applyLocal` aplica respuestas REST (disponibilidad, cambio de etapa) en el mismo bucle que los eventos, sin carreras.
- **`MissionState`:** el brigadista, su misión activa y cómo terminó la última (`lastEnded`: cerrada, cancelada o rechazada).
  - Los eventos viejos se ignoran por la versión del incidente, también después de resincronizar.
  - Un cambio de otra asignación no reemplaza la actual.
  - La disponibilidad se deduce de los eventos de misión: la sala del reloj no recibe `brigadist.changed` (E7 §2).
  - La respuesta de un cambio de etapa del propio reloj se aplica sin esperar al evento; los finales (rechazo, cierre, cancelación) se dejan al evento `mission.ended`, que trae el brigadista ya disponible.
  - Si la misión terminó con el reloj desconectado, la foto ya no la trae y la interfaz mostrará "Sin misión" (no se sabe el motivo).
- **Endpoints del reloj en `RescueNetApi`:** `createPairing`, `claimPairing` (distingue 202 pendiente, 200 con token y 410 caducado), `watchSnapshot`, `setAvailability` y `reportLocation`.
- **`core:session`:** módulo Android con `SessionStore` y `KeystoreSessionStore`, movidos sin cambios de comportamiento desde el teléfono. Se conservan el nombre de las preferencias y el alias de la clave: la sesión ya guardada en un teléfono sigue valiendo.

| Comprobación | Resultado |
|---|---|
| Pruebas de Android (JVM) | 114, sin fallos (12 nuevas). Las 4 omitidas necesitan el servidor y se corrieron aparte |
| Mutación: sin la regla de versiones de la misión | Fallan 4 pruebas de `MissionStateTest` |
| `LiveServerTest` contra Docker: teléfono | Correcta: del alta a la lista en 19 ms |
| `LiveServerTest` contra Docker: reloj (nueva) | Correcta: código pendiente, aprobado y recogido; ubicación 204 y luego 429; misión en el reloj 17 ms después de asignar; aceptada; cancelada con motivo `CANCELLED` y B-01 disponible otra vez |
| Pixel 8: instalar la versión nueva sobre la anterior | La sesión guardada sigue valiendo: abre en "Incidentes", "En vivo" |
| Estado de la demo tras las pruebas | Solo INC-000001 activo; B-01 disponible; ninguna sesión de reloj abierta |

## Resultados de H5.3

**Qué se construyó (app del reloj, `apps/smartwatch`):**
- **Servidor fijado al compilar (H5-A).** `-Prescuenet.watchServerUrl=http://<host>:<puerto>` (por omisión `http://10.0.2.2:3000`) llega a `BuildConfig.SERVER_URL`. Una tarea de Gradle genera la *Network Security Config*: HTTP sin cifrar solo hacia ese host; cualquier otro exige HTTPS. Una URL con otro esquema o con ruta detiene la compilación con un mensaje claro.
- **Navegación (`WatchAppViewModel`):**
  - aviso de simulación con el mismo texto del teléfono;
  - permisos (ubicación precisa, notificaciones y red local en Android 17+), con acceso a Ajustes si se denegaron;
  - con sesión guardada se comprueba con `GET /me`; sin sesión, vinculación.
  - Sin respuesta del servidor, la sesión se conserva; solo se borra si el servidor la rechaza.
- **Vinculación (`PairingViewModel`):**
  - muestra el código en grande (`490 788`) y consulta cada 3 s;
  - si el código caduca o desaparece, pide otro solo;
  - sin red, conserva el código y lo dice.
  - Al aprobarse, guarda la sesión cifrada (`core:session`) con el indicativo del brigadista.
- **Pantalla principal (`HomeViewModel`):**
  - indicativo, disponibilidad e interruptor *En servicio* (CU-16); con misión activa el interruptor se desactiva y el servidor respondería 409;
  - folio de la misión activa (las pantallas de misión llegan en H5.5);
  - *Desvincular*: cierra la sesión en el servidor y la borra del reloj.
  - Si la sesión deja de valer (por ejemplo, porque se vinculó otro reloj, H5-E1), vuelve a la vinculación y lo explica.
  - En H5.3 el estado se consulta por REST; en H5.4 llegará en vivo desde el servicio en primer plano.
- **Tema oscuro del sistema** y fondo negro: la primera prueba mostró texto blanco sobre fondo claro.
- Las pantallas de verificación VT-02 y VT-03 (solo en depuración) usan ahora por omisión el servidor fijado al compilar.

| Comprobación | Resultado |
|---|---|
| Pruebas de Android (JVM) | 127, sin fallos (13 nuevas del reloj). Las 4 omitidas necesitan el servidor |
| Mutación: sin pedir otro código cuando caduca | Falla la prueba del código caducado |
| Generación de la configuración de red | `10.0.2.2` por omisión; `192.168.1.83` con la propiedad; `https://…/api` rechazada al compilar |
| Emulador Wear OS (`Wear_OS_XL_Round`, Android 17) contra Docker | Aviso, permisos del sistema (ubicación, red local, notificaciones) y código real del servidor |
| Aprobación del código para B-01 | El reloj pasa solo a la pantalla principal: B-01, Disponible. Se aprobó con `POST /pairing/approve` desde un script porque el Pixel 8 estaba bloqueado; la aprobación desde el teléfono ya se verificó en H4.5 |
| Interruptor *En servicio* dos veces | La base pasa a `OFF_DUTY` y vuelve a `AVAILABLE` |
| Cerrar y reabrir la app | Tras el aviso, vuelve a la pantalla principal con la sesión guardada |
| Se vincula otro reloj para B-01 (H5-E1) | Al siguiente uso, el reloj muestra "La sesión de este reloj se cerró (¿se vinculó otro reloj?)" y un código nuevo |
| *Desvincular* | Ninguna sesión de reloj abierta en el servidor; preferencias de sesión vacías en el reloj |
| HTTP a un host distinto del fijado (VT-02 hacia `192.168.1.83`, que sí acepta TCP desde el emulador) | Rechazado en el acto por el reloj; hacia `10.0.2.2` la petición llega al servidor |

**Nota:** el servidor de Docker responde "Invalid namespace" a VT-02 porque el espacio de nombres `/vt` solo existe con los puntos de verificación activados (`backend/src/platform/config.ts`). Para esta comprobación basta: demuestra que la petición llegó al servidor.

## Resultados de H5.4

**Qué se construyó (`apps/smartwatch`, paquete `duty`):**
- **`DutySession`** (Kotlin sin Android, probado en la JVM):
  - mantiene la misión con `MissionSync`;
  - envía la ubicación cada 60 s disponible y cada 15 s con misión; fuera de servicio, nada (desde H5.6, cada punto nuevo cuando la fuente lo entrega, a ese ritmo);
  - al cambiar de modo (llega o termina una misión) envía en el acto, respetando los 5 s del servidor (H5-E2);
  - corrige `recordedAt` con el desfase medido con el servidor (ADR-011, H5-E3);
  - avisa una vez por asignación nueva sin aceptar, aunque la misión cambie o se resincronice;
  - si el servidor rechaza la sesión, lo comunica y se detiene.
- **`FusedLocationSource`:** GPS del reloj a través de Fused, alta precisión. Las coordenadas inyectadas en un dispositivo marcado como simulado se envían como `SIMULATED`.
- **`DutyService`:** servicio en primer plano (tipo `location`) con *Ongoing Activity*. Su estado se ve de un vistazo: "Disponible", "INC-000027 · Asignada" o "Sin conexión".
  - Funciona mientras el brigadista está *En servicio*: se pone en marcha al abrir la pantalla principal o al pasar a *En servicio*, y se detiene al pasar a *Fuera de servicio*, al desvincular o al perder la sesión.
  - Misión nueva: notificación de prioridad alta "Misión nueva INC-…" con "Ver misión", y vibración de tres pulsos de 0,5 s.
- **`DutyHub`:** la pantalla principal ve la misión en vivo del servicio, con el indicador "En vivo" / "Sin conexión". Las acciones siguen por REST y su respuesta se aplica también al estado en vivo.
- **Cambio en `core:network` (`RealtimeClient`):** cuando el servidor cierra el socket, Socket.IO no reintenta. El cliente ahora reintenta una vez:
  - si la sesión fue revocada, el saludo se rechaza con `UNAUTHENTICATED` y la app pasa a "sesión perdida";
  - si no, la conexión vuelve.
  - Beneficia también al teléfono.
- Los permisos del servicio pasaron del manifiesto de depuración (VT-03) al principal.

**Hallazgos en el emulador, ya corregidos:**

| Hallazgo | Corrección |
|---|---|
| Con precisión equilibrada (decisión H5-D original), el sistema respondía con la ubicación por red (100 m, y en el emulador una posición lejana sin relación con el GPS). La distancia al incidente saldría mal | Alta precisión en los dos modos, manteniendo 60 s disponible y 15 s en misión |
| Wear OS añade su propia vibración breve a cada notificación importante: cortaba la vibración del aviso a los 0,4 s, y además ignora el patrón del canal | La vibración del aviso se pide con importancia de alarma; ya no se corta |
| Al vincularse otro reloj, el servicio quedaba "Sin conexión" para siempre (Socket.IO no reintenta tras un cierre del servidor) | Reintento único en `RealtimeClient` (arriba) |
| El aviso "en servicio" quedaba en la esfera después de detenerse el servicio | Se retira al detenerse el servicio |

| Comprobación | Resultado |
|---|---|
| Pruebas de Android (JVM) | 132, sin fallos (5 nuevas de `DutySession`); las 2 de integración con el servidor, contra Docker, también correctas |
| Mutación: avisar en cada cambio de la misión | Falla la prueba del aviso único |
| Emulador: servicio en marcha | Notificación en curso "RescueNet: en servicio · Disponible"; pantalla "En vivo" |
| Emulador: ubicación con `adb emu geo fix` | El servidor recibe el punto del GPS (5 m, fuente GPS) |
| **Pantalla apagada**, disponible | Un envío cada 60 s exactos (12:56:26, 12:57:26, 12:58:26 en el reloj del emulador) |
| **Pantalla apagada**, se asigna INC-000025 | Notificación "Misión nueva INC-000025 · Prioridad crítica" y estado "INC-000025 · Asignada"; recorrido con un punto cada 15 s (04:22:06, :21, :36) |
| **Pantalla apagada**, se asigna INC-000027 (con la vibración corregida) | Vibración completa de 2 s, terminada sin cortes. Al encender la pantalla: "En misión", "Misión activa: INC-000027", sin haber tocado nada |
| Cancelación de la misión | El estado vuelve a "Disponible" |
| Se pasa a *Fuera de servicio* | El servicio se detiene y su notificación desaparece |
| **Pantalla apagada**, se vincula otro reloj para B-01 | El servicio se detiene solo, sin notificaciones residuales; al encender, "La sesión de este reloj se cerró (¿se vinculó otro reloj?)" |
| *Desvincular* | Sin notificaciones; ninguna sesión de reloj abierta en el servidor |
| Estado de la demo tras las pruebas | Solo INC-000001 activo (INC-000025, 026 y 027 cancelados); B-01 disponible |

**Límite conocido (resuelto en H5.6):** si Android cerraba el proceso del reloj, el servicio no se reiniciaba solo; volvía al abrir la app. Desde H5.6 el servicio es `START_STICKY` y Android lo reinicia (ver resultados de H5.6).

## Resultados de H5.5

**Qué se construyó (`apps/smartwatch`, `ui/Mission*`):**
- **`MissionViewModel`** decide qué panel se ve a partir de la misión en vivo (`MissionPanel`):

| Panel | Cuándo | Acciones |
|---|---|---|
| Misión nueva | `ASSIGNED` | *Aceptar* (CU-11); *Rechazar* (CU-12) |
| Motivo del rechazo | Tras *Rechazar* | Ocupado, Demasiado lejos, Sin equipo adecuado, Otro (etiquetas del catálogo); *Volver* |
| En curso | `ACCEPTED`, `EN_ROUTE`, `ON_SITE` | El paso siguiente: *En camino*, *En sitio*, *Controlado* (CU-13) |
| Confirmación | Tras pulsar el paso | "¿Sales hacia el incidente?", "¿Llegaste al lugar?", "¿La situación está controlada?"; *Sí* / *No* |
| Esperando cierre | `CONTROLLED` | Ninguna: cierra la coordinación (CU-08) |
| Final | Misión cerrada, cancelada o rechazada | *Entendido*, y vuelta a la pantalla principal |

- Con misión, o con un final todavía sin ver, la app abre directamente la misión; "Ver misión" de la notificación lleva ahí.
- Lo que se lee de un vistazo va antes de los botones (folio, prioridad con su color del catálogo, tipo); la descripción y la referencia, debajo.
- Los comandos van por REST y su respuesta se aplica en el acto. Un reintento es seguro (`changed: false`).
- Si la misión cambió en el servidor (409), el reloj lo dice y el evento en vivo trae el estado vigente.
- Una confirmación o una elección de motivo a medias pertenece a su asignación: si la misión se cancela entretanto, la siguiente empieza limpia.
- Etiquetas de `GET /catalogs`, pedidas una vez; si fallan, se muestran los códigos.

**Hallazgos en el emulador, ya corregidos:**

| Hallazgo | Corrección |
|---|---|
| *Aceptar* quedaba debajo de la descripción, fuera de la pantalla redonda | Folio, prioridad y tipo, luego los botones, luego el detalle |
| Las listas empezaban con el primer elemento en el centro de la pantalla redonda | Las listas empiezan arriba |
| Al pasar a los motivos se heredaba el desplazamiento y el título quedaba oculto | Cada panel empieza con su lista arriba |
| Si la coordinación cancelaba mientras se elegía el motivo, la misión siguiente se abría en la lista de motivos | El estado a medias queda ligado a su asignación (prueba nueva) |

| Comprobación | Resultado |
|---|---|
| Pruebas de Android (JVM) | 139, sin fallos (7 nuevas de `MissionViewModel`); incluye las 2 de integración contra Docker |
| Mutación: confirmación vieja visible tras cambiar la etapa | Falla su prueba |
| Mutación: motivo a medias para cualquier misión | Falla la prueba nueva |
| Emulador: D2 con la app en segundo plano y la pantalla apagada | Aviso "Misión nueva INC-000030"; *Ver misión* abre la misión |
| D3 y D4: *Aceptar*, *En camino*, *En sitio* (antes, un *No* que no envía nada), *Controlado* | El servidor pasa por `ACCEPTED`, `EN_ROUTE`, `ON_SITE`, `CONTROLLED`; la pantalla, a "Esperando el cierre de la coordinación" |
| D5: la coordinación cierra con la pantalla apagada | Al encender, "Misión cerrada · Vuelves a estar disponible"; *Entendido* lleva a "Disponible" |
| Rechazo con "Demasiado lejos" | Servidor: `REJECTED` con motivo `TOO_FAR`; reloj: "Misión rechazada · La coordinación la reasignará" |
| Cancelación por la coordinación | "Misión cancelada · La coordinación canceló el incidente" |
| Cancelada mientras se elegía el motivo, y luego una misión nueva | La nueva abre en *Aceptar* / *Rechazar* |
| Estado de la demo tras las pruebas | Solo INC-000001 activo (INC-000030 cerrado; 031 a 036, creados para las pruebas, cancelados); B-01 disponible; ninguna sesión de reloj abierta |

**Detalle de interfaz:** en la misión nueva, *Rechazar* queda en el borde inferior y hace falta desplazar un poco (con el dedo o la corona). Es intencional: *Aceptar* es la acción principal, y rechazar exige además elegir el motivo.

## Resultados de H5.6 (prueba de salida)

**Montaje:** Pixel 8 con la app de administración (instalación al día) y el emulador `Wear_OS_XL_Round` como reloj de B-01, contra el servidor en Docker. La ubicación del reloj se dio con `adb emu geo fix`.

| Paso | Cómo se hizo | Resultado |
|---|---|---|
| Vinculación | Código del reloj escrito en el teléfono, B-01, *Aprobar código* | El reloj pasa a "B-01 · En vivo · Disponible" |
| D1 | Registro en el teléfono: mapa, Incendio, Alta, descripción y referencia | INC-000039 en *Registrado* |
| D2 | Asignación a B-01 desde el teléfono, reloj con la pantalla apagada | Aviso en el reloj 272 ms después del toque (con el sondeo por adb incluido); vibración de alarma completa (2012 ms) |
| D3 | *Ver misión*, *Aceptar*, *En camino*, *En sitio*, cada paso con confirmación | El teléfono muestra cada etapa en 2,5 s como mucho (cada lectura de su pantalla tarda unos 1,2 s, así que la cifra es una cota) |
| D4 | Trayecto simulado con la pantalla apagada | Un punto del recorrido cada 15 s, que sigue cada cambio de posición; el teléfono muestra la ubicación "de hace 1 a 8 s" |
| D5 | *Controlado* en el reloj; cierre desde el teléfono con la pantalla del reloj apagada | INC-000039 `CLOSED`, B-01 `AVAILABLE`; al encender, "Misión cerrada"; *Entendido* lleva a "Disponible" |
| Rechazo y reasignación | Rechazo "Sin equipo adecuado" en el reloj; *Reasignar brigadista* en el teléfono | El teléfono muestra "Misión rechazada: Sin equipo adecuado"; la reasignación avisa de nuevo al reloj en 266 ms |
| Cancelación durante la misión | Motivo escrito en el teléfono, con la misión aceptada | Reloj: "Misión cancelada"; B-01 disponible |
| Tiempos de atención (teléfono) | INC-000039 | Registro a asignación 4 min 16 s; traslado 2 min 04 s |

**Hallazgo corregido:** el aviso "Misión nueva" seguía en la lista de notificaciones después de aceptar o de cerrarse la misión, con un *Ver misión* que ya no correspondía. Ahora se retira en cuanto la misión deja de esperar respuesta, y también al detenerse el servicio (`DutySession.onAlertWithdrawn`, prueba nueva y mutación detectada). Comprobado en el emulador: 0 avisos tras aceptar y tras rechazar.

**Observación de uso:** si el reloj se enciende pasado un rato, se ve la esfera y no el aviso; el aviso y la notificación de servicio ("INC-000039 · Asignada") esperan en la lista de notificaciones (deslizar hacia arriba). En Wear OS, tocar un aviso lo despliega, y *Ver misión* queda al final.

**Hallazgo 1 (corregido, ver abajo): "sin conexión" intermitente.** El reloj informa cada 60 s estando disponible, y el servidor marca "sin conexión" a partir de 60 s sin ubicación (N = 60, aprobado en H2.3). Con los dos valores iguales, B-01 aparece "sin conexión" un momento antes de cada envío. Además, en la prueba un envío salió con la foto anterior (Fused aún no había entregado la nueva), el servidor lo ignoró por no ser más reciente, y B-01 estuvo 107 s sin actualizarse. No impide asignar: la lista de asignación lo ofrece igual.

**Hallazgo 2 (corregido, ver abajo): cierre del proceso.** Se cerró el proceso del reloj como lo haría el sistema (`run-as … kill -9`), con la app en segundo plano y la pantalla apagada. El servicio no volvió, no quedó ninguna notificación, y el servidor siguió con B-01 `AVAILABLE` (asignable) pero con la ubicación cada vez más vieja (97 s al comprobarlo). Al abrir la app, el servicio vuelve enseguida (ubicación de hace 4 s). Es el límite conocido de H5.4, confirmado.

| Comprobación | Resultado |
|---|---|
| Pruebas de Android (JVM) | 140, sin fallos; incluye las 2 de integración contra Docker |
| Estado de la demo tras la prueba | Solo INC-000001 activo (INC-000039 cerrado; 040 y 041 cancelados); B-01 disponible; ninguna sesión de reloj abierta; emulador apagado |

### Correcciones aprobadas (2026-12-09)

| Corrección | Qué cambió | Comprobación |
|---|---|---|
| **Envío por punto nuevo** (reloj) | `DutySession` ya no envía con un temporizador propio: envía cada punto de la fuente en cuanto llega, y nunca uno igual o anterior al último enviado. El ritmo lo marca la petición a Fused (60 s disponible, 15 s en misión, `setMinUpdateIntervalMillis` igual al intervalo); los intervalos viven solo en `LocationIntervals`. Se mantiene la espera de 5,1 s entre envíos (H5-E2) | Prueba nueva (`aFixIsSentOnceAndNeverAnOlderOne`); la mutación que quita el filtro hace fallar 2 pruebas. Emulador, 4 min con la pantalla apagada: un envío cada 64 s, cada uno con un punto nuevo; edad máxima vista en el servidor, 62 s |
| **N = 150 s** (servidor) | `OFFLINE_AFTER_SECONDS` pasa de 60 a 150 s: dos veces y media el envío estando disponible, así un punto perdido no marca "sin conexión". Cambia E1 §5 (`docs/01`) | Prueba nueva del umbral (125 s en línea, 155 s sin conexión); con 60 s, falla. Contenedor del backend reconstruido |
| **Reinicio automático** (reloj) | `DutyService` devuelve `START_STICKY`. Si Android no deja volver a ponerlo en primer plano, se detiene sin fallar y vuelve al abrir la app | Emulador (API 37): tras `kill -9` del proceso en servicio, Android lo reinicia en 1,5 s, en primer plano, y envía ubicación; tras el reinicio, una asignación nueva (INC-000044) avisa. Fuera de servicio o desvinculado, matar el proceso no lo reinicia (0 servicios) |

**Pruebas tras las correcciones:** Android 141, sin fallos (2 omitidas: las de `/vt`, desactivado); backend 152, sin fallos; *typecheck* limpio.

**Estado de la demo:** solo INC-000001 activo (INC-000044, creado para comprobar el aviso tras el reinicio, cancelado); B-01 disponible; ninguna sesión de reloj abierta; emulador apagado.
