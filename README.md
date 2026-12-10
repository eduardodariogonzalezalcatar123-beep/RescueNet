# RescueNet

Sistema académico de coordinación de protección civil: **simulación**.
Nunca contacta servicios de emergencia reales.

Conecta tres aplicaciones en tiempo real:

| Dispositivo | Rol | Tecnología |
|---|---|---|
| Smartphone | Administrador: registra, asigna y da seguimiento a incidentes | Kotlin · Jetpack Compose |
| Smartwatch | Brigadista: acepta misiones, avanza etapas, envía ubicación, pide apoyo | Kotlin · Compose for Wear OS |
| Smart TV | Centro de operaciones: mapa, incidentes activos, unidades y tiempos | React · TypeScript (en Android TV mediante una app contenedora WebView) |
| Servidor | Reglas, persistencia y tiempo real | Node.js · Express · Socket.IO · PostgreSQL · Docker |

## Estado

- **Fase 1, análisis y arquitectura:** cerrada (2026-12-09).
- **Fase 2, implementación:** en curso, hito H1 de la [hoja de ruta](docs/09-monorepo-y-roadmap.md).

Implementado hasta ahora (detalle en [docs/fase2/H1-verificaciones.md](docs/fase2/H1-verificaciones.md)):

- H1.1: backend mínimo (`GET /api/v1/health`) con PostgreSQL en Docker.
- H1.2: contratos compartidos en `shared/contracts/` (Zod) y TV web mínima (React + Vite) que los usa.
- H1.3–H1.7: apps Android mínimas y verificaciones VT-02 a VT-06 (VT-01 queda parcial, pendiente de la topología real).
- H2.1: modelo de datos E5 en PostgreSQL, migraciones al arrancar y semillas de demo ([registro de H2](docs/fase2/H2-backend-nucleo.md)).
- H2.2: login del administrador, sesiones, emparejamiento de reloj y TV por código, catálogos.
- H2.3: incidentes (alta idempotente, lista, detalle, edición, notas, bitácora) y máquina de estados.
- H2.4: ciclo operativo (asignar, aceptar, rechazar, avanzar, cerrar, cancelar), disponibilidad, ubicación y recorrido.
- H2.5: fotos iniciales de la operación (smartphone y TV) y del reloj; tiempos de atención en el módulo `metrics`.
- H2.6: script de demo por HTTP. **H2 cerrado:** la demo de E6 §6 se ejecuta sin ninguna app.
- H3.1: bus interno de hechos (publicados solo tras el commit) y contratos de los eventos de tiempo real ([registro de H3](docs/fase2/H3-tiempo-real.md)).
- H3.2: módulo `realtime` con salas por rol, eventos por sala (la TV sin nombres) y desconexión al hacer logout.
- H3.3: los módulos publican sus cambios: los clientes conectados los reciben en vivo.
- H3.4: prueba de punta a punta con sockets reales por rol: entrega por sala, privacidad de la TV, versiones, latencia y resincronización.
- H3.5: la demo por HTTP también escucha por Socket.IO como smartphone, TV y reloj. **H3 cerrado:** los eventos de E7 llegan en vivo y verificados.
- H4.1: tipos de Kotlin compartidos (`core:model`), probados contra ejemplos reales del servidor en `shared/fixtures/` ([registro de H4](docs/fase2/H4-smartphone.md)).
- H4.2: cliente REST y de eventos con tipo (`core:network`), y sincronización compartida (`core:sync`): foto inicial, versiones, reconexión y desfase de reloj.
- H4.3: app del smartphone con pantalla de conexión (IP editable y prueba del servidor), permiso de red local, login y sesión guardada cifrada.
- H4.4: lista de incidentes en vivo con filtros, cronómetros e indicador de conexión; historial de cerrados y cancelados; detalle con tiempos y bitácora.
- H4.5: alta de incidentes con mapa, asignación y reasignación con distancia, cierre, cancelación y vinculación de relojes y TV por código.
- H4.6: prueba de salida en el Pixel 8 (D1, D2 y D5), con `npm run demo:brigadist` haciendo de reloj. **H4 cerrado.**
- H5.1 ([registro de H5](docs/fase2/H5-reloj.md)): un reloj por brigadista, límite de envíos de ubicación y tolerancia a relojes adelantados.
- H5.2: sincronización de la misión del reloj (`MissionSync`, mismo motor que el teléfono), endpoints del reloj en `core:network` y sesión cifrada compartida (`core:session`).
- H5.3: app del reloj con aviso de simulación, permisos, vinculación por código, sesión guardada y *En servicio* / *Fuera de servicio*; servidor fijado al compilar.
- H5.4: servicio en primer plano del reloj: misión en vivo, ubicación real por GPS (60 s disponible, 15 s en misión) y aviso de misión nueva con vibración, con la pantalla apagada.
- H5.5: pantallas de misión del reloj: misión nueva (aceptar o rechazar con motivo), pasos con confirmación, espera del cierre y finales (cerrada, cancelada, rechazada).
- H5.6: prueba de salida del reloj con el Pixel 8 (D1 a D5, rechazo y reasignación, cancelación) superada; con ella, el reloj envía cada punto nuevo al llegar, el servicio se reinicia solo si Android cierra el proceso, y "sin conexión" pasa a 150 s.
- H6.1: el backend sirve la TV web en `/tv` (la imagen de Docker la compila); el umbral "sin conexión" vive en los contratos compartidos ([registro de H6](docs/fase2/H6-tv.md)).
- H6.2: lógica de la TV web sin React (sincronización con foto inicial, versiones, reconexión y hora del servidor; datos del tablero, unidades y mapa), probada con `node --test` y contra el servidor real.
- H6.3: vinculación de la TV por código, sesión guardada en el navegador y vuelta al código con aviso si la sesión se cierra; probada en Chrome contra el servidor en Docker.
- H6.4: centro de operaciones en la TV: mapa con incidentes y brigadistas, tablero de activos con cronómetros y panel de unidades con "sin conexión"; probado en Chrome con un escenario simulado.
- H6.5: app de Android TV con el servidor fijado al compilar, red sin cifrar solo hacia ese servidor y pantalla de reintento; probada en un emulador de Android TV con la aprobación desde el teléfono.
- H6.6: prueba de salida en el emulador de Android TV con el Pixel 8: D1 a D5 en la TV en unos 250 ms sin tocarla, rechazo y corrección del desfase de reloj. **H6 cerrado.**
- H7.1 ([registro de H7](docs/fase2/H7-funciones-s.md)): zona de la demo configurable (`RESCUENET_DEMO_AREA` en `.env`): los mapas del teléfono y de la TV y los guiones de demo abren donde estén los dispositivos.
- H7.2: backend de solicitudes de apoyo (pedir, listar, atender, con sus eventos en tiempo real) y directorio público de emergencias (911 y 089, con fuente oficial; solo consulta).
- H7.3: reloj: *Pedir apoyo* (dos toques) con el estado de cada solicitud en vivo, y vibración breve si la misión sube a crítica.
- H7.4: teléfono: editar descripción y prioridad, añadir notas, atender apoyos, directorio (solo consulta) y notificaciones de alerta (crítico nuevo, subida a crítico, rechazo, apoyo).
- H7.5: TV: franja de alertas (apoyo pendiente, rechazo, crítico nuevo o subido) y borde en la fila del incidente.
- H7.6: prueba de salida con el Pixel 8, el emulador de TV y `demo:brigadist` como reloj (modo nuevo `support`): apoyo, subida a crítico, notas, rechazo y reasignación, con las alertas en los tres. **H7 cerrado.**

## Levantar el servidor

Requisitos: Docker con Compose y Node.js 26+.

```bash
npm install                                                    # dependencias (workspaces)
cp infrastructure/docker/.env.example infrastructure/docker/.env   # y cambia las contraseñas
npm run stack:up                                               # construye y levanta backend + PostgreSQL
curl http://localhost:3000/api/v1/health                       # {"status":"ok","serverTime":"…"}
npm run db:seed                                                # usuarios de demo (una vez)
npm run demo:http                                              # demo completa (E6 §6) por HTTP y Socket.IO, sin apps
npm run demo:brigadist                                         # brigadista simulado (hace de reloj): muestra un código para aprobar en el teléfono
DEMO_BRIGADIST_MODE=support npm run demo:brigadist             # igual, pero en el sitio pide apoyo y espera a que lo atiendan (también: reject)
npm run stack:down                                             # detener
```

Desde otros dispositivos de la red local: `http://<IP-del-servidor>:3000/api/v1/health`.

App del reloj (Wear OS). La dirección del servidor se fija al compilar (decisión H5-A):

```bash
cd apps
./gradlew :smartwatch:installDebug                                                # emulador en la misma máquina (http://10.0.2.2:3000)
./gradlew :smartwatch:installDebug -Prescuenet.watchServerUrl=http://192.168.1.83:3000   # reloj real o emulador en otra máquina
```

App de la TV (Android TV, WebView con la web de `/tv/`). La dirección del servidor se escribe en la propia TV (revisión de H6-H): no hace falta recompilar al cambiar de red.

```bash
cd apps
./gradlew :smart-tv:android-shell:installDebug       # Windows: .\gradlew.bat :smart-tv:android-shell:installDebug
```
- La primera vez, la TV muestra la pantalla **Servidor**: IP y puerto del equipo donde corre el servidor (en un emulador de la misma máquina, `10.0.2.2`). Se guarda en la TV.
- Para cambiarla: **Cambiar servidor** en la pantalla de reintento (aparece sola si el servidor guardado no responde) o la tecla **Menú** del control. Atrás vuelve al servidor guardado sin cambiarlo.
- Solo admite IP de la red local (10.x, 172.16-31.x, 192.168.x) o `localhost`.
- Opcional: `-Prescuenet.tvServerUrl=http://<IP>:3000` cambia el valor sugerido la primera vez.

Si el servidor no responde, la TV lo dice y reintenta cada 5 s; la vinculación se hace con el código que muestra.
Zona de los mapas: `RESCUENET_DEMO_AREA=latitud,longitud` en `infrastructure/docker/.env` (vacía, el Centro de la CDMX).

PostgreSQL **no** se expone a la red: solo se publica en `127.0.0.1` para las pruebas y las semillas.

Usuarios de demo (ficticios): `admin`, con la contraseña `SEED_DEMO_PASSWORD` de
`infrastructure/docker/.env`, y los brigadistas `b01`…`b03`, que entran por
emparejamiento desde el reloj.

La demo por HTTP usa `http://127.0.0.1:3000` por omisión. Otro servidor: `DEMO_SERVER_URL=http://<IP>:3000`.
Para seguirla en una pantalla: `DEMO_STEP_DELAY_MS=2000`. Cada ejecución crea y cierra un incidente nuevo.
Además de las respuestas REST, verifica que cada paso produzca sus eventos de tiempo real en el smartphone, la TV y el reloj, en menos de 2 s; si falta uno, termina con código 1.

Pruebas: `npm test` (las de base de datos usan bases `rescuenet_test_*` y necesitan el stack levantado). Tipos: `npm run typecheck`.
La prueba de la TV contra el servidor real se activa con `RESCUENET_IT_SERVER=http://127.0.0.1:3000` y `SEED_DEMO_PASSWORD` en el entorno.
Si cambia un contrato de `shared/contracts`: `npm run fixtures:generate` regenera los ejemplos de `shared/fixtures/` que usan las pruebas de Kotlin.

TV web en desarrollo (con el backend corriendo): `npm run dev -w apps/smart-tv/web` y abrir
`http://localhost:5173/tv/`. La versión compilada la sirve el backend en `http://<servidor>:3000/tv/`:
dentro de Docker se compila sola; fuera, con `npm run tv:build`.

## Compilar las apps Android

Requisitos: Android Studio (aporta el JDK) y el SDK con las plataformas Android 37 y 37.1.

```bash
cd apps
JAVA_HOME=/opt/android-studio/jbr ./gradlew test assembleDebug
```

También se puede abrir la carpeta `apps/` en Android Studio.

## Documentación (Fase 1)

| # | Documento | Contenido |
|---|---|---|
| — | [Rúbrica](docs/fuentes/rubrica.md) | Fuente primaria de requisitos |
| E0 | [Fuentes y vacíos](docs/00-fuentes-y-vacios.md) | Análisis de la rúbrica y decisiones iniciales |
| E1 | [Requisitos](docs/01-requisitos.md) | Funcionales, no funcionales y máquina de estados |
| E2 | [Casos de uso](docs/02-casos-de-uso.md) | Actores, casos de uso y recorrido de la demo |
| E3 | [Módulos](docs/03-modulos.md) | Módulos del backend y de cada app |
| E4 | [Arquitectura](docs/04-arquitectura.md) | C4, flujos, despliegue y [ADR](docs/adr/) |
| E5 | [Modelo ER](docs/05-modelo-er.md) | Entidades, restricciones y cálculo de tiempos |
| E6 | [API REST](docs/06-api-rest.md) | Explicación del contrato [`openapi.yaml`](docs/api/openapi.yaml) |
| E7 | [Eventos Socket.IO](docs/07-eventos-socketio.md) | Salas, eventos y sincronización |
| E8 | [Riesgos](docs/08-riesgos.md) | Matriz de riesgos y verificaciones tempranas |
| E9 | [Monorepo y hoja de ruta](docs/09-monorepo-y-roadmap.md) | Estructura de carpetas e hitos H0…H9 |

## Estructura

```text
apps/            proyecto Gradle (mobile, smartwatch, smart-tv/android-shell, core/*) + smart-tv/web
backend/         API REST + Socket.IO
shared/          contratos (Zod) y simbología compartidos
infrastructure/  Docker Compose y scripts
docs/            documentación de la Fase 1
```
