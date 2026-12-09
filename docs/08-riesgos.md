# E8 — Riesgos técnicos

**Fase:** 1 · Análisis y arquitectura
**Estado:** Aprobado (2026-12-09), incluidas las decisiones K-01…K-05 de §6
**Depende de:** E0–E7

Este documento reúne los riesgos que fueron apareciendo en la Fase 1, los evalúa
y propone cómo reducirlos. También define las **verificaciones tempranas** de la
Fase 2: pruebas pequeñas que confirman o descartan los supuestos más riesgosos
antes de construir sobre ellos.

**Escala:**
- **Probabilidad (P)** e **impacto (I)** de 1 (bajo) a 3 (alto).
- **Exposición** = P × I. Alta si es 6 o más, media de 3 a 4, baja de 1 a 2.

---

## 1. Matriz de riesgos

| ID | Riesgo | P | I | Exp. | Verificación |
|---|---|---|---|---|---|
| RSK-01 | La red del lugar de la demo impide que los dispositivos se vean entre sí | 2 | 3 | **6** | VT-01 |
| RSK-02 | **No hay internet** en el lugar de la demo, así que no cargan las teselas del mapa | 1 | 2 | 2 | ✅ Confirmado: **habrá internet** (§4) |
| RSK-03 | El alcance (5 componentes) no cabe en el tiempo disponible, con fecha y equipo sin definir | 3 | 3 | **9** | Hoja de ruta E9 |
| RSK-04 | El reloj deja de recibir asignaciones o de enviar ubicación en segundo plano | 2 | 3 | **6** | VT-03 |
| RSK-05 | El cliente Java de Socket.IO falla con el servidor actual o en Android moderno | 1 | 3 | 3 | VT-02 |
| RSK-06 | El WebView del emulador de Android TV es antiguo o no soporta WebGL, y el mapa de la TV falla | 2 | 2 | 4 | VT-04 |
| RSK-07 | Un emulador en otra máquina no alcanza la IP del servidor | 1 | 3 | 3 | VT-01 |
| RSK-08 | El servidor público de teselas de OSM bloquea o limita la app | 1 | 2 | 2 | — |
| RSK-09 | Errores de concurrencia (estados inconsistentes, interbloqueos) | 2 | 3 | **6** | Pruebas |
| RSK-10 | Tokens visibles en la red por usar HTTP sin cifrar | 1 | 2 | 2 | Aceptado |
| RSK-11 | MapLibre Native en Android: integración con Compose, tamaño de la app | 2 | 2 | 4 | VT-05 |
| RSK-12 | La máquina única (si se usa) no mueve con fluidez dos emuladores y Docker | 2 | 2 | 4 | VT-01 |
| RSK-13 | GPS del teléfono impreciso en interiores al registrar un incidente | 2 | 1 | 2 | — |
| RSK-14 | Los cronómetros salen mal por el desfase de reloj entre máquinas | 1 | 2 | 2 | Diseño |
| RSK-15 | Desalineación entre el contrato (OpenAPI) y la implementación (Zod y Kotlin) | 2 | 2 | 4 | Pruebas de contrato |
| RSK-16 | Adivinar códigos de emparejamiento por fuerza bruta | 1 | 2 | 2 | Diseño |
| RSK-17 | Necesidad futura de varios procesos de backend | 1 | 1 | 1 | Fuera de alcance |
| RSK-18 | Restricciones de TypeScript nativo en Node (sintaxis borrable) | 1 | 1 | 1 | Configuración |
| RSK-19 | La demo se confunde con un sistema real, o se contacta un servicio real | 1 | 3 | 3 | Diseño |

## 2. Detalle de los riesgos de exposición alta y media

### RSK-03 — Alcance frente a tiempo (exposición 9, la más alta)

**Causa:** son 5 piezas de software:
- backend;
- app de teléfono;
- app de reloj;
- interfaz React de TV;
- app contenedora de TV.

Cada una usa una tecnología distinta, y todavía no hay fecha ni equipo definidos (V-13).

**Mitigación:**
- La hoja de ruta (E9) construye **primero el camino de la demo de extremo a extremo** (D1→D5) en su versión mínima, y después amplía.
- Los requisitos ya tienen prioridad M/S/C (E1). Los C, y si hace falta los S, se recortan sin afectar la demo.
- Lo que más reduce el trabajo ya está decidido: un solo backend con toda la lógica, el módulo Kotlin compartido y la app contenedora de TV sin lógica.

**Contingencia:** cuando haya fecha, recortar por prioridad, en este orden: RF-73 (guías), RF-54 (indicadores), RF-33 (recorrido), RF-14 (distancia).

### RSK-01 — Red del lugar de la demo (exposición 6)

**Causa:** las redes universitarias o de invitados suelen activar el
**aislamiento de clientes**, que impide que los dispositivos se vean entre sí.

**Mitigación:**
- Router o punto de acceso **propio** para la demo (ADR-011).
- IP fija o reservada para el servidor.
- Prueba con `GET /health` desde cada dispositivo antes de empezar.
- Lista de comprobación de red en la guía de demostración (Fase 2).

**Contingencia:** punto de acceso del **teléfono físico**: las máquinas se
conectan a él y el teléfono sigue siendo cliente del servidor. Hay que
verificarlo en VT-01.

### RSK-02 — Sin internet en la demo (exposición 6 → 2: habrá internet, ver §4)

**Causa:** las teselas del mapa vienen de `tile.openstreetmap.org`. Sin internet,
el mapa de la TV y del teléfono queda vacío, y el mapa es un requisito
explícito de la rúbrica (RUB-T1).

**Lo que la política de OSM prohíbe:** descargar teselas por adelantado. La
política define la descarga masiva como cualquier obtención anticipada de
teselas distintas de las que el usuario está viendo, y **prohíbe** funciones
como "descargar ciudad para uso sin conexión" [1]. Por eso **no** se puede
"precargar" la zona desde el servidor de OSM.

**Mitigación si habrá internet:** router con salida a internet; el diseño actual
funciona tal cual.

**Contingencia si no habrá internet:** servir **teselas propias de la zona de
la demo** desde el backend, generadas a partir de un **extracto regional de datos
OSM**. La wiki de OSM recomienda usar extractos de datos en lugar de descargar
teselas [2]. Como la URL de teselas ya es configurable (ADR-008), las apps no
cambian. **Costo:** trabajo extra en la Fase 2 y una decisión técnica nueva
(formato y herramienta). Solo se aborda si se confirma que no habrá internet.

### RSK-04 — Reloj en segundo plano (exposición 6)

**Causa:** el diseño (ADR-003) depende de un servicio en primer plano con
*Ongoing Activity*. En Android 14 o superior:
- Hay que **declarar el tipo** de servicio `location` y el permiso `FOREGROUND_SERVICE_LOCATION` [3].
- La app debe tener permiso de ubicación concedido [3].
- **No se puede iniciar** un servicio de ubicación en primer plano **desde segundo plano** sin el permiso de ubicación en segundo plano. Debe iniciarse mientras la app tiene una actividad visible [4].

**Impacto en el diseño:** compatible, porque el servicio se inicia cuando el
brigadista toca **"Iniciar servicio"** con la app abierta. Pero:
- si el sistema mata el proceso, **no podrá reiniciarse solo** en segundo plano;
- la app debe detectarlo al volver a abrirse y pedir reanudar el servicio.

**Mitigación:**
- VT-03 lo prueba en el emulador de Wear OS que se usará en la demo.
- Notificación persistente clara: "En servicio · compartiendo ubicación".
- Permiso de notificaciones (Android 13+), necesario para mostrar la notificación del servicio.

**Contingencia:** durante la demo, mantener la app del reloj en primer plano
con la pantalla siempre encendida en el emulador. La resincronización de
ADR-002 cubre cualquier corte.

### RSK-09 — Errores de concurrencia (exposición 6)

**Causa:** asignar, aceptar y cancelar pueden coincidir en el tiempo (RNF-05).

**Mitigación**, ya incluida en el diseño:
- bloqueo de fila con orden fijo incidente → brigadista (ADR-010);
- índices únicos parciales como red de seguridad (E5);
- máquina de estados pura y probada.

**Pruebas obligatorias en la Fase 2:** dos asignaciones simultáneas al mismo
brigadista; cancelar mientras se acepta; reintento de aceptar.

### RSK-05 — Cliente Java de Socket.IO (exposición 3, impacto alto)

**Hallazgos:**
- La serie 2.x es la compatible con servidores Socket.IO 3.x y 4.x [5].
- La versión más reciente encontrada es la **2.1.2** (Maven Central, febrero de 2025). El registro de cambios oficial solo llega a 2.1.1 (julio de 2024) [6].
- Hay actividad en el repositorio, pero **no encontré una declaración explícita** del estado de mantenimiento.

**Mitigación:**
- VT-02 conecta el cliente Java con el servidor real en la primera semana.
- Todo el uso de Socket.IO en Kotlin queda **aislado** en `core/network` (E3). Si hubiera que cambiar de biblioteca, el cambio queda confinado ahí.

**Contingencia:** el cliente Kotlin solo **recibe** eventos (ADR-002), que es
la parte más simple del protocolo. Si la biblioteca fallara, se puede valorar
otra implementación de cliente sin tocar el servidor. Sería una decisión nueva,
con tu aprobación.

### RSK-06 — WebView y WebGL en el emulador de Android TV (exposición 4)

**Mitigación:**
- VT-04 comprueba la versión del WebView y WebGL en la imagen de Android TV de la demo.
- Objetivo de compilación de Vite configurable.

**Contingencia:** Leaflet con teselas ráster **solo en la TV**. No necesita
WebGL; se pierde la igualdad de estilo con el teléfono (ADR-008/009).

### RSK-11 — MapLibre en Android (exposición 4)

**Mitigación:**
- MapLibre Native dentro de un `AndroidView`, aislado en `core/map` (ADR-008).
- VT-05 integra un mapa con un marcador en el teléfono físico al inicio.

### RSK-12 — Recursos de la máquina única (exposición 4)

Solo aplica si se consigue esa máquina (ADR-011).

**Mitigación:** VT-01 mide la fluidez con los dos emuladores y Docker a la vez.

**Contingencia:** volver a la topología de 4 máquinas, sin cambiar código.

### RSK-15 — Desalineación del contrato (exposición 4)

**Mitigación:** pruebas de contrato:
- Zod frente a OpenAPI (ADR-007);
- DTO de Kotlin frente a ejemplos validados (R-06).

Deben ejecutarse en cada cambio.

## 3. Riesgos de exposición baja: resumen

| ID | Tratamiento |
|---|---|
| RSK-07 | Emulador en otra máquina: el emulador sale a la red a través de su anfitrión. Se comprueba en VT-01 |
| RSK-08 | Bloqueo de teselas de OSM: User-Agent identificable, atribución, uso ligero y URL configurable (ADR-008) |
| RSK-10 | **Riesgo aceptado:** HTTP sin cifrar solo hacia los hosts de la demo, en una red local con datos ficticios. HTTPS queda como mejora |
| RSK-13 | GPS impreciso: el administrador puede fijar el punto en el mapa (RF-02) |
| RSK-14 | Desfase de reloj: `serverTime` en cada mensaje (ADR-011) |
| RSK-16 | Fuerza bruta: caducidad de 5 min, secreto de consulta, límites de intentos (E6 §5) |
| RSK-17 | Varios procesos: **fuera de alcance**. Si algún día hiciera falta, adaptador de Socket.IO y bus distribuido (ADR-001) |
| RSK-18 | TypeScript nativo: `erasableSyntaxOnly` en `tsconfig` hace que `tsc` lo verifique (ADR-005) |
| RSK-19 | Confusión con un sistema real: aviso visible de **simulación** en las 3 interfaces (RNF-10), directorio sin botón de marcar, tipos de apoyo como simples etiquetas |

## 4. Pregunta resuelta: internet en la demo

**Respuesta (2026-12-09): sí habrá internet.** RSK-02 baja a exposición 2
(queda un riesgo residual de una caída puntual). La contingencia de teselas
propias **no se planifica** (K-05). Con un router propio con salida a internet
(RSK-01) se cubren los dos riesgos a la vez.

## 5. Verificaciones tempranas para el inicio de la Fase 2

Pruebas mínimas que se ejecutan **antes** de construir funcionalidades, porque
confirman supuestos de los que depende todo lo demás. Cada una es un experimento
pequeño y desechable, sin lógica de negocio.

| ID | Verificación | Confirma | Riesgos |
|---|---|---|---|
| VT-01 | **Prueba de red:** desde el emulador de Wear OS, el emulador de Android TV y el teléfono físico, `GET /health` contra el servidor, en la topología real (4 máquinas y, si existe, la máquina única) | Conectividad, cortafuegos, ausencia de aislamiento de clientes, fluidez | RSK-01, RSK-07, RSK-12 |
| VT-02 | **Socket.IO desde Kotlin:** el emulador de Wear OS y el teléfono reciben un evento de prueba del servidor y se reconectan tras cortar la red | Compatibilidad del cliente Java 2.x | RSK-05 |
| VT-03 | **Servicio en primer plano en Wear OS:** iniciar servicio, apagar la pantalla, recibir un evento con vibración y enviar ubicación simulada durante 10 minutos | Viabilidad de ADR-003 | RSK-04 |
| VT-04 | **WebView de Android TV:** app contenedora que carga una página con MapLibre GL JS y muestra la versión del WebView y el soporte de WebGL | Viabilidad de ADR-009 y ADR-008 en la TV | RSK-06 |
| VT-05 | **MapLibre en el teléfono:** mapa con teselas OSM y un marcador, en el teléfono físico | Integración con Compose | RSK-11 |
| VT-06 | **Contratos compartidos:** el backend (Node, con *type stripping*) y la TV (Vite) importan un esquema Zod desde la carpeta `shared/contracts/` (E9 §A.3) | Que el código compartido TypeScript funciona sin paso de compilación | RSK-15 |

Si alguna verificación falla, se aplica su contingencia y **se te consulta
antes** de cambiar la arquitectura (CLAUDE.md §6).

## 6. Decisiones de este entregable

| # | Decisión | Propuesta |
|---|---|---|
| K-01 | Aceptar RSK-10 (HTTP sin cifrar en la red local de la demo) | Sí, por ser una simulación con datos ficticios |
| K-02 | Hacer las verificaciones VT-01…VT-06 como **primer hito** de la Fase 2 (VT-06 añadida en E9) | Sí |
| K-03 | Orden de recorte del alcance si falta tiempo | RF-73 → RF-54 → RF-33 → RF-14 |
| K-04 | Contingencia de red: punto de acceso del teléfono físico | Sí, a verificar en VT-01 |
| K-05 | Teselas propias **solo** si se confirma que no habrá internet | Sí |

## Fuentes

1. OSMF, *Tile Usage Policy*: https://operations.osmfoundation.org/policies/tiles/
2. OSM Wiki, *Tile Clients*: https://wiki.openstreetmap.org/wiki/Tile_Clients
3. Android Developers, *Foreground service types are required* (Android 14): https://developer.android.com/about/versions/14/changes/fgs-types-required
4. Android Developers, *Restrictions on starting a foreground service from the background*: https://developer.android.com/develop/background-work/services/fgs/restrictions-bg-start
5. socket.io-client-java, *Installation*: https://socketio.github.io/socket.io-client-java/installation.html
6. socket.io-client-java, *Changelog*: https://socketio.github.io/socket.io-client-java/changelog.html · Maven: https://mvnrepository.com/artifact/io.socket/socket.io-client
