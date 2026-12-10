# ADR-003 — Conectividad del reloj y sesión de servicio

**Estado:** Aceptado (2026-12-09)

## Contexto

- El brigadista (reloj) y el administrador (smartphone) son **personas distintas** (E0 §6.1). El reloj no puede depender de la app del administrador.
- El reloj debe:
  - recibir asignaciones en tiempo real, con vibración (CU-10);
  - enviar su ubicación de forma periódica (CU-14);
  - seguir funcionando cuando el brigadista baja la muñeca y la pantalla vuelve a la esfera del reloj.

## Decisión 1 — App independiente con red directa al backend

| Opción | Descripción | Evaluación |
|---|---|---|
| **A. Independiente** | El reloj habla HTTP/WebSocket directo con el backend | A favor: No depende de otra app |
| B. Data Layer API | El reloj habla con una app compañera en el teléfono, que reenvía al backend | En contra: El teléfono del proyecto es del administrador; habría que crear una tercera app compañera para el brigadista |

**Se elige A.** Ser independiente **no** significa "sin teléfono". Según la guía
oficial, cuando el reloj tiene Bluetooth con un teléfono emparejado, su tráfico
de red **suele pasar a través del teléfono**. Sin teléfono, usa Wi-Fi o datos
móviles según su hardware, y la plataforma gestiona los cambios entre redes [1].
Para la app es transparente: solo abre conexiones HTTP/WebSocket normales.

## Decisión 2 — Recibir asignaciones con la app en segundo plano

El problema: Android y Wear OS detienen o limitan las apps en segundo plano.
Si el socket se cierra, el reloj no se entera de la asignación hasta volver a
abrir la app.

| Opción | Cómo funciona | Ventajas | Desventajas |
|---|---|---|---|
| **A. Sesión de servicio con *Ongoing Activity*** | Mientras el brigadista está "en servicio", la app ejecuta un servicio en primer plano con una notificación persistente, presentada como *Ongoing Activity*, que mantiene el socket y la ubicación | Sin dependencias externas; tiempo real verdadero; encaja con la guía de Wear OS | Consumo de batería mientras dura el turno |
| B. Notificaciones push con Firebase Cloud Messaging (FCM) | El backend envía un *push* al asignar; la app se despierta | Mejor batería; la guía de Wear OS lo menciona para notificaciones [1] | Proyecto de Firebase, credenciales de servidor, servicios de Google Play en el dispositivo o emulador, una dependencia importante más |
| C. Sin solución | El reloj solo recibe con la app abierta | Lo más simple | Una asignación puede pasar desapercibida, lo que contradice CU-10 |

**Se elige A.** La guía oficial de Wear OS:
- recomienda una *Ongoing Activity* para experiencias que **duran más de un minuto** o en las que el usuario puede salir de la app, y lo exige en las pautas de calidad [2];
- ofrece la categoría `CATEGORY_LOCATION_SHARING`, pensada para compartir ubicación de forma temporal [2];
- indica que la *Ongoing Activity* mantiene la app visible más tiempo, en lugar de volver a la esfera [2].

Un turno de servicio es justo eso: una actividad larga que comparte ubicación.

FCM (B) queda como **mejora futura** si la batería resulta un problema real.

**Comportamiento propuesto:**

| Estado del brigadista | Servicio en primer plano | Socket | Ubicación |
|---|---|---|---|
| Fuera de servicio | No | Solo con la app abierta | No |
| Disponible (en servicio) | **Sí** | Activo | Cada 60 s |
| En misión | **Sí** | Activo | Cada 15 s |

## Decisión 3 — Fuente de ubicación

Una interfaz única `LocationSource` con tres implementaciones (E3, `core/location`):

| Implementación | Cuándo se usa |
|---|---|
| GPS / Fused Location | Dispositivo real con permiso concedido, con prioridad de precisión equilibrada [3] |
| Red | Si el GPS no está disponible |
| **Simulada** | Emulador o modo demo: posición fija o ruta hacia el incidente (V-12) |

Cada punto se envía con su `source` para no confundir datos simulados con reales.

## Consecuencias

- **Ventaja:** Cumple CU-10 (vibración ante asignación) sin servicios externos.
- **Ventaja:** El brigadista ve en la esfera que está "en servicio", y eso le recuerda que comparte ubicación (privacidad, RNF-09).
- **Atención:** La batería se desgasta durante el turno. Se mitiga con intervalos configurables y se mide en la Fase 2 con `dumpsys batterystats`, como sugiere la guía [3].
- **Atención:** La API de *Ongoing Activity* está en la biblioteca `androidx.wear:wear-ongoing`. Es una dependencia oficial de Jetpack, menor.
- **Atención:** En la demo, el reloj es un **emulador en una máquina distinta del servidor** y sin teléfono emparejado (ADR-011). Hay que verificar en la primera tarea de la Fase 2 que el emulador de Wear OS llega a la IP del servidor en la red local. La documentación indica que el emulador sale a la red a través de su anfitrión [4], pero no lo confirmé para Wear OS en modo independiente. Va como riesgo en E8.

## Fuentes

1. Android Developers, *Communicate directly over a network on standalone devices*: https://developer.android.com/training/wearables/data/network-access
2. Android Developers, *Display ongoing activities*: https://developer.android.com/training/wearables/notifications/ongoing-activity
3. Android Developers, *Detect location on Wear OS* y *Conserve power*: https://developer.android.com/training/wearables/apps/location-detection · https://developer.android.com/training/wearables/apps/power
4. Android Developers, *Set up Android Emulator networking*: https://developer.android.com/studio/run/emulator-networking
