# H7 — Funciones de prioridad S y alertas

Registro del hito H7 de la hoja de ruta (`docs/09-monorepo-y-roadmap.md` §B.2). Estado: **cerrado (2026-12-10)**.

## Punto de partida

Parte de los entregables de H7 ya se construyó en H4 y H5, porque D1 a D5 los necesitaba o eran casi gratis:

| Entregable de H7 | Estado | Dónde |
|---|---|---|
| Rechazo y reasignación (CU-12, RF-22) | Hecho y probado | Reloj H5.5, teléfono H4.5, TV H6 ("Rechazado: necesita reasignación") |
| Cancelación (CU-07, RF-07) | Hecha y probada | Teléfono H4.5, reloj H5.5 ("Misión cancelada") |
| Cambio de disponibilidad (CU-16, RF-25) | Hecho y probado | Reloj H5.3 (*En servicio* / *Fuera de servicio*); teléfono y TV lo muestran |
| Edición de descripción y prioridad (CU-06, RF-08) | Solo backend | `PATCH /incidents/{id}` y bitácora (H2); falta la pantalla en el teléfono y la vibración breve del reloj si sube a crítico |
| Notas (RF-08, bitácora) | Solo backend | `POST /incidents/{id}/notes` (H2); el teléfono las muestra en la bitácora pero no permite escribirlas |
| Solicitud y atención de apoyo (CU-15, CU-09, RF-40…43) | Contrato, tabla y lectura | Contrato y eventos `support.*` aprobados (E7, OpenAPI), la tabla y la consulta existen; faltan los tres endpoints, el botón del reloj, la atención en el teléfono y el destacado en la TV |
| Alertas derivadas (CU-19, RF-56, E7 §4) | No hecho | Solo el reloj (misión nueva y cancelada) |
| Directorio de emergencias (CU-20, RF-72) | No hecho | Contrato `GET /reference/directory` aprobado |

Además, hay que corregir la **zona del mapa** (ver H7-A).

## Por qué los mapas muestran el Centro de la Ciudad de México

No es un requisito: son valores de prueba fijos en el código, sin decisión aprobada.

| Origen | Qué hace |
|---|---|
| Teléfono, alta de incidente (`DEMO_MAP_CENTER`) | El mapa abre siempre en el Zócalo. La app no usa la ubicación del teléfono (no pide ese permiso) |
| TV (`DEMO_CENTER`, H6.4) | Sin puntos, usa el mismo centro que el teléfono. Con puntos, encuadra los que haya |
| `demo:brigadist`, `demo:http` y los guiones de prueba | Coordenadas fijas cerca del Zócalo |
| Reloj real | Usa el GPS real; en el emulador, las coordenadas que se le den con `adb emu geo fix` |

Por eso, en cuanto un reloj real envía su ubicación, aparece donde está; todo lo demás aparece en la CDMX.

## Plan

| Paso | Contenido | Estado |
|---|---|---|
| H7.1 | Zona de la demo configurable (H7-A): backend, contrato, teléfono, TV y guiones | Verificado (2026-12-10) |
| H7.2 | Backend: solicitudes de apoyo (crear, listar, atender) con sus eventos, y directorio de emergencias | Verificado (2026-12-10) |
| H7.3 | Reloj: *Pedir apoyo* durante la misión; vibración breve si el incidente sube a crítico | Verificado (2026-12-10) |
| H7.4 | Teléfono: editar descripción y prioridad, añadir notas, atender apoyos, directorio y notificaciones de alerta | Verificado (2026-12-10) |
| H7.5 | TV: destacados de alertas (crítico nuevo, rechazo, apoyo pendiente) | Verificado (2026-12-10) |
| H7.6 | Prueba de salida con los tres dispositivos | Verificado (2026-12-10) |

## Decisiones aprobadas (2026-12-10)

| ID | Decisión |
|---|---|
| H7-A | **Zona de la demo en un solo lugar:** variable `RESCUENET_DEMO_AREA` (latitud, longitud y zoom) en `infrastructure/docker/.env`, que no se sube a git. El servidor la entrega en `GET /catalogs` como `mapDefaults` (cambio aditivo del contrato y de la OpenAPI). La usan el teléfono (centro del mapa al registrar), la TV (sin puntos) y los guiones (`demo:brigadist` sale de ahí; `demo:http` y las pruebas crean incidentes cerca). Sin la variable, se queda la CDMX. Las coordenadas reales **no** se escriben en documentos, ejemplos ni pruebas. El teléfono no usa su GPS: así no necesita otro permiso, y basta con fijar la zona una vez |
| H7-B | **Apoyo, como en el contrato aprobado:** el brigadista lo pide desde la pantalla de misión con dos acciones (*Pedir apoyo* → tipo del catálogo), entre *Aceptado* y *Controlado*. Una solicitud pendiente del mismo tipo no se duplica. Se guarda con la última ubicación del reloj y queda en la bitácora. El administrador la marca como atendida, con nota opcional. **Simulación:** no se contacta a nadie |
| H7-C | **Notificaciones del teléfono** (canal "Alertas"): incidente crítico nuevo, subió a crítico, misión rechazada y apoyo solicitado (E7 §4). Llegan mientras la app está abierta o en segundo plano reciente: no hay servicio en primer plano ni *push* (FCM queda fuera, como en el resto del proyecto). Nunca se repiten al resincronizar. Pide el permiso de notificaciones al entrar |
| H7-D | **Destacados de la TV** (RF-56), sin parpadeo rápido (RNF-12): una franja "Alertas" encima del tablero con cada alerta activa. Crítico nuevo durante 60 s; rechazo hasta que se reasigne o se cancele; apoyo hasta que se atienda. La fila del incidente lleva un borde del color de la alerta. Así un incidente con alerta no queda escondido en "y N más". Crítico nuevo y subida a crítico salen solo de eventos en vivo; apoyo pendiente y rechazo, del estado (ajuste aprobado en H7.5) |
| H7-E | **Edición y notas en el teléfono:** en el detalle, *Editar* (descripción y prioridad, si no está cerrado ni cancelado) y *Añadir nota*. El reloj vibra brevemente si su misión sube a crítico (E7 §4) |
| H7-F | **Directorio (RF-72):** lista fija y versionada en el backend, con su fuente oficial, que se revisará antes de escribirla. El teléfono la muestra en una pantalla de solo consulta: los números son texto, sin enlace para marcar. Las guías de actuación (RF-73, prioridad C) quedan para H8 |
| H7-G | **Prueba de salida:** emulador de TV, Pixel 8 y reloj. Si la memoria no alcanza para dos emuladores, `demo:brigadist` hace de reloj, con un modo nuevo que pide apoyo (`DEMO_BRIGADIST_MODE=support`). El botón *Pedir apoyo* del reloj real se prueba aparte en el emulador de Wear OS |

Ninguna decisión añade dependencias.

## Riesgos

| Riesgo | Mitigación |
|---|---|
| Notificaciones con la app del teléfono cerrada | Fuera del alcance (H7-C). En la demo el teléfono tiene la app abierta |
| Números del directorio desactualizados | Se toman de fuentes oficiales con fecha de consulta y se citan en la respuesta (`sources`) |
| La franja de alertas resta filas al tablero | El tablero ya mide las filas que caben (H6.4); la franja muestra como mucho 3 alertas y "y N más" |
| Coordenadas personales en el repositorio | Solo en `.env`, que está en `.gitignore` |

## Resultados de H7.1

**Qué se construyó:**

| Parte | Cambio |
|---|---|
| Contrato (`shared/contracts/catalogs.ts`, OpenAPI) | `Catalogs.mapDefaults` (`center`, `zoom`), obligatorio; `DEFAULT_MAP_DEFAULTS` = Centro de la CDMX, zoom 14 |
| Backend | `RESCUENET_DEMO_AREA="lat,lon[,zoom]"` (`platform/config.ts`); inválida, el servidor no arranca, con un mensaje que no repite el valor. El registro de arranque dice qué zona usa, sin coordenadas. Solo `main.ts` la pasa a la app: las pruebas y el generador de ejemplos usan siempre la de omisión, así que la zona real nunca llega a `shared/fixtures/` |
| Docker | `compose.yaml` pasa la variable; `.env.example` la documenta vacía |
| Kotlin (`core:model`) | `Catalogs.mapDefaults`, con valor por omisión por si el servidor es anterior |
| Teléfono | "Nuevo incidente" abre en la zona del servidor (antes, fija en el Zócalo); sin catálogos, la de omisión |
| TV | Sin puntos, encuadra la zona del servidor |
| Guiones | `demo:http` crea el incidente en el centro de la zona y el recorrido desde unos 900 m al noroeste; `demo:brigadist` sale de ese mismo punto. Leen la zona de `/catalogs` |

| Comprobación | Resultado |
|---|---|
| Pruebas | Contratos 40, backend 161 (+3: zona por omisión, configurada e inválida sin filtrar el valor), TV web 44, `core:model` 17, teléfono 54, reloj 27; tipos sin errores |
| Mutación | Si el servidor ignora la zona configurada, falla "entregan la zona de la demo configurada" |
| Ejemplos regenerados | Solo cambia `catalogs.json`, con la zona de omisión |
| Servidor con una zona de prueba (Monterrey) por la línea de comandos | `/catalogs` la entrega; `demo:http` completa D1 a D5 con el incidente en esa zona (latencia máxima 2 ms) |
| Pixel 8 | "Nuevo incidente" abre en el centro de la zona de prueba |
| Estado final | Servidor de nuevo con la zona de omisión; `.env` sin la variable |

**Para usar la zona real:** añadir `RESCUENET_DEMO_AREA=latitud,longitud` a `infrastructure/docker/.env` y reiniciar el backend (`docker compose -f infrastructure/docker/compose.yaml up -d backend`). Los incidentes ya creados conservan su ubicación.

## Resultados de H7.2

**Qué se construyó:**

| Parte | Cambio |
|---|---|
| `POST /incidents/{id}/support-requests` (CU-15) | Solo el brigadista con la asignación activa, de *Aceptado* a *Controlado*. Guarda la última ubicación del reloj (o ninguna). Un toque repetido del mismo tipo responde 200 con la pendiente (P-05). Bitácora `SUPPORT_REQUESTED` |
| `GET /support-requests?status=` | ADMIN (con nombres) y DISPLAY (sin nombres, R-05). Por omisión, las pendientes |
| `POST /support-requests/{id}/resolve` (CU-09) | Solo ADMIN, nota opcional de hasta 500 caracteres. Repetirla no cambia nada. Bitácora `SUPPORT_RESOLVED` |
| Versión del incidente | Pedir y atender suben la versión, porque cambia `pendingSupportCount`; sin eso los clientes descartarían el `incident.changed` (ADR-010) |
| Tiempo real | Los hechos `SupportRequested` / `SupportResolved` ya los enrutaba E7: `support.*` a admins, TV y el reloj solicitante; `incident.changed` `SUPPORT_CHANGED`; `mission.changed` al reloj |
| `GET /reference/directory` (CU-20) | Módulo nuevo `reference`, contenido fijo en `backend/src/modules/reference/directory.ts`. ADMIN y DISPLAY |
| Contratos | `SupportRequestCreate`, `SupportResolveRequest`, `SupportRequestList` (`shared/contracts/support.ts`); `Directory`, `SourceRef` (`shared/contracts/reference.ts`); tipos de Kotlin equivalentes en `core:model` |
| Ejemplos | 6 nuevos (`support-request.*`, `support-request-list.pending`, `directory`, `rt.support-*`). El recorrido de ejemplo ahora pide y atiende un apoyo, así que la bitácora cerrada tiene 11 eventos y versión 10 |

**Códigos de error:** fuera de etapa se responde 409 `INVALID_TRANSITION` con el incidente vigente; si la misión no es suya, 409 `NOT_ASSIGNED_TO_YOU`. No se agregó ningún código nuevo al contrato.

**Directorio (H7-F):** solo dos números nacionales, verificados el 2026-12-10 en fuentes oficiales:

| Número | Uso | Fuente |
|---|---|---|
| 911 | Emergencias médicas, de seguridad y de protección civil | [gob.mx/911](https://www.gob.mx/911/articulos/llamadas-de-denuncia-como-debes-realizarlas-para-obtener-el-mejor-resultado) |
| 089 | Denuncia anónima | [SSPC, campaña 089](https://www.gob.mx/sspc/prensa/sesnsp-lanza-campana-de-difusion-del-numero-nacional-de-denuncia-anonima-089) |

No se agregaron números locales (Cruz Roja, protección civil estatal): no se encontró una fuente oficial vigente que los confirme. La app solo los muestra como texto.

| Comprobación | Resultado |
|---|---|
| Pruebas | Contratos 46, backend 171 (+10: 9 de apoyo y directorio, 1 de tiempo real con sockets reales), TV web 44, `core:model` 17, teléfono 54, reloj 27, *shell* de la TV 6; tipos sin errores |
| Mutaciones (6, todas detectadas) | Sin subir la versión; sin P-05; sin control de etapa; re-atender una atendida; nombres a la TV; apoyo de otro brigadista |

**Resuelto en H7.5:** una solicitud pendiente sigue pendiente aunque el incidente se cierre; la TV solo destaca las de incidentes activos (el servidor no cambia).

## Resultados de H7.3

**Qué se construyó:**

| Parte | Cambio |
|---|---|
| Pantalla de misión | Botón *Pedir apoyo* de *Aceptada* a *Controlada*. Dos toques (RNF-11): *Pedir apoyo* y el tipo; se envía sin otra confirmación porque un toque repetido es inofensivo (P-05). Responde "Apoyo solicitado: Médico" o "Ya habías pedido apoyo: Médico" |
| Estado de cada apoyo | Debajo de los botones, "Apoyo médico: pendiente" (en negritas) o "atendido", al día en vivo |
| Estado del reloj (`core:sync`) | `MissionState.withSupportRequest`: aplica la respuesta del POST y los eventos `support.*` sin cambiar la versión; el `mission.changed` siguiente trae la lista completa. Una atendida nunca vuelve a pendiente por un evento atrasado |
| Subida a crítica (E7 §4, H7-E) | `DutySession` recuerda la prioridad de cada asignación y avisa una vez cuando pasa a crítica. Una misión que llega ya crítica solo tiene el aviso de misión nueva; tras reiniciar el servicio, la primera prioridad vista no cuenta como subida |
| Vibración | Dos pulsos de 200 ms (550 ms en total), sin notificación: la pantalla ya dice "Prioridad crítica". La de misión nueva sigue siendo de tres pulsos largos |
| API (`core:network`) | `requestSupport(incidentId, supportType)` |

| Comprobación | Resultado |
|---|---|
| Pruebas | `core:sync` 29 (+1), reloj 32 (+5), `core:model` 17, `core:network` 15, teléfono 54 |
| Mutaciones (5, todas detectadas) | Vibrar con una misión que llega crítica; vibrar en cada cambio; atendida que vuelve a pendiente; el repetido dice "solicitado"; ofrecer apoyo antes de aceptar |
| Emulador Wear OS contra el servidor en Docker, zona de la demo | Vincular B-01 → misión alta INC-000067 → aceptar → *Pedir apoyo* → *Médico*: el servidor la guarda pendiente, con ubicación. Repetir *Médico*: "Ya habías pedido apoyo" y sigue habiendo una sola. Atender desde la coordinación: el reloj muestra "atendido" (2,6 s medidos desde la orden, incluyendo inicio de sesión del guion y lectura de pantalla). Subir a crítica: el reloj registra la subida y Android reproduce la vibración de 553 ms con uso ALARM; avanzar a *En camino* no vuelve a vibrar |
| Estado final | INC-000067 cancelado; B-01 disponible; reloj desvinculado; emulador detenido |

**Lint del reloj:** 4 errores que vienen de H5 y no cambian en H7.3 (`MissingPermission` en la *Ongoing Activity* y en el servicio de VT-03; versión de Fragment para `registerForActivityResult`). Quedan anotados para H8.

## Resultados de H7.4

**Qué se construyó:**

| Parte | Cambio |
|---|---|
| Editar (CU-06) | *Editar* en el detalle mientras el incidente esté activo: descripción y prioridad. Envía solo lo que cambió, con la versión que se ve (`expectedVersion`); si otro administrador lo cambió antes, muestra "El incidente cambió desde que lo cargaste" y recarga |
| Añadir nota | En cualquier etapa, también cerrado o cancelado. El id lo genera el teléfono y se reutiliza al reintentar, para no duplicarla (P-02) |
| Atender apoyo (CU-09) | Sección "Apoyos solicitados" en el detalle, pendientes primero, con *Atender* y nota opcional. En la lista, "Apoyo pendiente" en rojo |
| Directorio (CU-20) | Botón *Directorio* en la lista: 911 y 089 con sus fuentes. Los números son texto seleccionable; no hay botón para marcar |
| Notificaciones (H7-C) | Canal "Alertas": crítico nuevo, subió a crítico, misión rechazada y apoyo solicitado. Tocar una abre el detalle del incidente. El permiso se pide al entrar a la lista |
| Solo eventos en vivo | `SnapshotSync` tiene un gancho `onEvent` que ve cada evento recibido y nunca la foto inicial; `PhoneAlerts` aplica las reglas de E7 §4 y no repite una alerta (clave por incidente y versión, o por solicitud) |
| API (`core:network`) | `resolveSupport` y `directory` |

| Comprobación | Resultado |
|---|---|
| Pruebas | Teléfono 64 (+10), `core:sync` 29, `core:network` 15, `core:model` 17, reloj 32, *shell* de la TV 6; contratos 40+6, backend 171, TV web 44. Lint del teléfono sin errores |
| Mutaciones (6, todas detectadas) | Alerta repetida; subida a crítico sin prioridad previa; sin alertas; alertas desde la foto; editar enviando campos sin cambio; nota con id nuevo al reintentar |
| Pixel 8 contra el servidor en Docker, zona de la demo, reloj simulado de B-02 por API | Al entrar, Android pidió el permiso de notificaciones. Crítico nuevo INC-000068: notificación. INC-000069 alta, asignado a B-02: *Editar* → *Crítica* → notificación "INC-000069 subió a crítico". El reloj acepta y pide apoyo médico: notificación "Apoyo solicitado"; el detalle lo muestra pendiente; *Atender* con nota lo deja atendido y la bitácora registra `SUPPORT_RESOLVED` con la nota. *Añadir nota*: `NOTE_ADDED` en la bitácora. INC-000070 rechazado por el reloj con la app en segundo plano: notificación "Misión rechazada". El aviso con el id del incidente abre su detalle. Directorio: 911 y 089 con fuentes |
| Estado final | Incidentes de prueba cancelados; B-02 fuera de servicio y sin sesión; B-01 disponible |

**Observaciones:**

- Quien sube un incidente a crítico desde su teléfono también recibe la notificación: la regla de E7 §4 no distingue al autor. Con un solo administrador en la demo es redundante pero inofensivo.
- Durante la prueba, la notificación de INC-000071 no quedó en la barra de notificaciones (las anteriores ya se habían descartado). Al repetir con INC-000072 llegó y se mantuvo. No se encontró la causa; si se repite en la demo, revisar si el teléfono estaba en otra pantalla del sistema.
- La apertura del detalle desde la notificación se comprobó con el mismo *intent* que usa la notificación (`com.rescuenet.mobile.INCIDENT_ID`), lanzado por `adb`.

## Resultados de H7.5

**Qué se construyó (TV web):**

| Parte | Cambio |
|---|---|
| Franja "Alertas" (RF-56) | Encima del tablero, sin animación ni parpadeo (RNF-12). Cada línea empieza con el tipo en palabras (*Apoyo*, *Rechazo*, *Crítico*) y su color, para no depender solo del color. Orden: apoyos y rechazos (los más viejos primero), luego críticos (el más reciente primero). Muestra 3 como mucho y "y N más". Si no hay alertas, no ocupa espacio |
| Borde de la fila | La fila del incidente con alerta lleva un borde del color de su alerta más importante |
| Apoyo pendiente y rechazo | Se derivan del **estado**: duran mientras el apoyo siga pendiente o el incidente siga rechazado, también después de reconectar o reiniciar la TV |
| Crítico nuevo y subida a crítico | Se derivan solo de **eventos en vivo** (`OperationsSync` tiene un gancho `onEvent`, igual que `SnapshotSync` en Kotlin): 60 s, nunca repetidos (S-09). Si el incidente se cierra o deja de ser crítico antes, se quita |
| Apoyos de incidentes cerrados | Solo se destacan los de incidentes activos |
| Ancho de la columna | `minmax(0, …)`: una línea larga se recorta con puntos suspensivos y no ensancha el panel |

**Ajuste sobre H7-D:** H7-D decía que todos los destacados salen solo de eventos en vivo. Para apoyo y rechazo se usa el estado, porque son situaciones que siguen abiertas: si salieran solo del evento, una reconexión de la TV las borraría sin que nadie las hubiera atendido. El tablero ya mostraba "necesita reasignación" a partir del estado desde H6.

| Comprobación | Resultado |
|---|---|
| Pruebas | TV web 49 (+5): reglas de E7 §4, 60 s sin repetición, franja y bordes, incidente cerrado o que deja de ser crítico, `onEvent` sin la foto. Contratos 46, backend 171. *Typecheck* sin errores |
| Mutaciones (7, todas detectadas) | Aviso repetido; sin caducidad de 60 s; apoyo de incidente cerrado; subida sin prioridad previa; crítico ya bajado; sin avisos en vivo; avisos desde la foto (la primera versión de la prueba no la detectaba; se amplió) |
| Emulador `RescueNet_TV_1080p` contra el servidor en Docker, relojes simulados de B-02 y B-03 por API | Apoyo de B-02, rechazo de B-03 y crítico nuevo: las tres líneas en la franja y el borde en las filas. A los 60 s el crítico desaparece. Reinicio del servidor y reinicio de la app de la TV 21 s después de un crítico: apoyo y rechazo siguen, el crítico no se repite. Atender el apoyo y cancelar el rechazado: sus líneas se van al momento |
| Defectos encontrados en el emulador y corregidos | El borde tapaba el cronómetro (regla CSS anulada por `.board-row`); una línea larga ensanchaba la columna lateral; "necesita reasignación" se cortaba, ahora dice "reasignar" |
| Estado final | Incidentes de prueba cancelados y su apoyo atendido; B-02 y B-03 fuera de servicio y sin sesión; B-01 disponible; emulador detenido. La TV del emulador quedó vinculada |

**Observaciones:**

- Durante la prueba, INC-000001 pasó de crítica a media desde el teléfono (sesión del Pixel 8, 07:20:10 UTC). No lo hizo ningún guion de la prueba; se dejó así.
- El mapa de la TV abarca medio país porque INC-000001, de los datos iniciales, está fuera de la zona de la demo. No es de H7.5; se revisa en H7.6.
- Un tipo de apoyo largo ("Refuerzo de personal") puede cortarse con puntos suspensivos en la franja.

## Resultados de H7.6 (prueba de salida)

**Montaje:** Pixel 8 como administrador, con todas las acciones desde su pantalla; emulador `RescueNet_TV_1080p` sin tocarlo, observado con capturas; servidor en Docker. Con Android Studio abierto quedaban unos 2,8 GB libres: no cabían el emulador de TV y el de Wear OS a la vez, así que se aplicó el plan B de H7-G. `demo:brigadist` hizo de reloj de B-01 en el modo nuevo `support` (tipo Bomberos) y otro de B-02 en modo `reject`. El botón *Pedir apoyo* del reloj ya se había probado en el emulador de Wear OS en H7.3.

**Cambio en `demo:brigadist`:** modo `DEMO_BRIGADIST_MODE=support` (tipo con `DEMO_SUPPORT_TYPE`, por omisión `MEDICAL`). Al llegar al sitio pide apoyo, espera a que la coordinación lo atienda (escucha `support.resolved`) y después marca *Controlado*.

| Paso (todo desde el teléfono salvo lo indicado) | Teléfono | TV | Reloj simulado |
|---|---|---|---|
| Vincular el reloj de B-01 (*Vincular* → código → B-01) | "Dispositivo vinculado" | B-01 disponible | Sesión de reloj, en servicio |
| Registrar INC-000083, incendio, alta | Detalle del incidente | Fila nueva, sin alerta (no es crítico) | — |
| Asignar a B-01 | — | Asignado → Aceptado → En camino → En sitio | Acepta y avanza en 4 s por paso |
| B-01 pide apoyo de bomberos al llegar | Notificación "Apoyo solicitado"; "Bomberos · pendiente" con *Atender* | "Apoyo INC-000083: B-01 pide bomberos" y borde naranja | Espera a la coordinación |
| *Editar* → *Crítica* | Notificación "INC-000083 subió a crítico" | "Crítico INC-000083: subió a crítico"; barra roja | Recibe el cambio de misión |
| *Añadir nota* | En la bitácora | — | — |
| *Atender* el apoyo con nota | "atendido" | La línea de apoyo desaparece | Marca *Controlado* 4 s después |
| *Cerrar incidente* | Cerrado | Sale del tablero | "misión cerrada", disponible otra vez |
| Crítico nuevo INC-000084 (creado por API) | Notificación "Incidente crítico nuevo" | "Crítico INC-000084: incidente nuevo" | — |
| Asignar a B-02 (modo `reject`) | Notificación "Misión rechazada"; botón *Reasignar brigadista* | "Rechazo INC-000084: reasignar" y "Rechazado: necesita reasignación" | B-02 rechaza |
| *Reasignar* a B-01 | — | El rechazo desaparece; B-01, Aceptado | B-01 acepta y luego pide apoyo |
| *Cancelar incidente* con el apoyo aún pendiente | Cancelado | El apoyo deja de destacarse aunque en el servidor sigue pendiente (regla de H7.5) | "misión cancelada" |

| Comprobación | Resultado |
|---|---|
| Bitácora de INC-000083 (API) | `NOTE_ADDED`, `SUPPORT_RESOLVED` con su nota, `STAGE_CHANGED`, `CLOSED`; versión 10 |
| Pruebas al cerrar | Contratos 46, backend 171, TV web 49; *typecheck* sin errores. Kotlin sin cambios desde H7.4 (teléfono 64, `core:sync` 29, reloj 32) |
| Estado final | Solo INC-000001 activo; ningún apoyo pendiente (el del incidente cancelado se atendió a mano); B-01 disponible; B-02 y B-03 fuera de servicio; relojes simulados con sesión cerrada; emulador detenido. La TV del emulador sigue vinculada |

**Observaciones:**

- Las notificaciones del teléfono se quedan en la barra aunque su incidente ya se haya cerrado o cancelado: Android las quita solo al tocarlas. Se puede mejorar en H8 (retirar la notificación cuando el incidente termina).
- Un apoyo pendiente de un incidente cancelado sigue pendiente en `GET /support-requests`. La TV no lo destaca (H7.5), pero alguien tiene que atenderlo a mano. Opción para H8: que cerrar o cancelar atienda los apoyos pendientes.
- En el mapa de la TV las etiquetas de dos brigadistas en el mismo punto se tapan entre sí.
- INC-000001 es el incidente de la prueba de humo de H2.3, en la CDMX. Mientras siga activo, el mapa de la TV abarca medio país. Queda pendiente decidir si se cancela.

**H7 cerrado.**
