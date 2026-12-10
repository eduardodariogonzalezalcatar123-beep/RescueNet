# ADR-009 — Smart TV: interfaz React servida por el backend, mostrada en un contenedor WebView de Android TV

**Estado:** Aceptado (2026-12-09) (revisado 2026-12-09: la TV de la demo es el **emulador de Android TV de Android Studio**; revisado 2026-12-09 en H6, ver la nota al final)

## Contexto

- CLAUDE.md fija **React + TypeScript** para la Smart TV.
- En la demo, la TV es el **emulador de Android TV incluido en Android Studio**, en su propia máquina (M2, ADR-011).
- Las imágenes estándar de ese emulador **no suelen traer navegador web**. La solución habitual es instalar a mano un APK de navegador con `adb` [1], lo cual es frágil para una demo.

## Decisión 1 — La interfaz es una app web React

Se mantiene: toda la interfaz del centro de operaciones es React + TypeScript,
compilada con Vite. **No** se reescribe nada en Kotlin.

## Decisión 2 — La sirve el propio backend en `/tv`

| Opción | Ventajas | Desventajas |
|---|---|---|
| **A. Express sirve la compilación estática en `/tv`** | **Mismo origen**: sin CORS; un contenedor menos; una sola URL | Acopla el despliegue de la TV al del backend |
| B. Contenedor nginx aparte | Separación de despliegue | Más configuración sin beneficio en la demo |

**Se elige A.** En desarrollo, el servidor de Vite redirige `/api` y `/socket.io`
al backend.

## Decisión 3 — Cómo llega a la pantalla de Android TV

| Opción | Ventajas | Desventajas |
|---|---|---|
| **A. App contenedora mínima en Kotlin con WebView** a pantalla completa que carga `http://<IP-M1>:3000/tv` | Fiable y repetible; aparece en el lanzador de Android TV como una app más; sin barra de direcciones; arranca directo en el centro de operaciones; la interfaz sigue siendo 100 % React | Un módulo Android extra, muy pequeño: una actividad, un WebView y una pantalla de ajuste de URL |
| B. Instalar a mano un APK de navegador en el emulador | Sin código extra | Frágil: origen y versión del APK, controles con D-pad, barra de direcciones visible; hay que repetirlo en cada emulador nuevo |
| C. Navegador de escritorio en modo kiosco | Lo más simple | Ya no es un emulador de TV; no coincide con lo que planteaste para la demo |

**Se propone A.** La app contenedora:
- **no contiene lógica de negocio ni de interfaz**: solo muestra la web;
- declara la categoría `LEANBACK_LAUNCHER` y un *banner*, que es lo que Android TV exige para que una app aparezca en su lanzador;
- permite editar la URL del servidor (ADR-011);
- habilita JavaScript y almacenamiento DOM en el WebView: hacen falta para React y para guardar el token de pantalla en `localStorage` (ADR-004).

### Por qué no viola "React para la TV"

El código de la TV sigue siendo React. La app Kotlin es solo el **marco** que
la muestra, igual que lo sería un navegador. Además, la misma interfaz sigue
funcionando en cualquier navegador: si un día la TV real tiene navegador, la
app contenedora no hace falta.

## Consecuencias

- **Ventaja:** Demo fiable en el emulador de Android TV sin instalar software extra.
- **Ventaja:** Sin duplicar interfaz: una sola implementación React.
- **Atención:** El motor de JavaScript es el **WebView del sistema** de la imagen de Android TV. Hay que verificar su versión en la primera tarea de la Fase 2 y ajustar el objetivo de compilación de Vite si fuera antigua. Va como riesgo en E8.
- **Atención:** WebGL, que MapLibre GL JS necesita (ADR-008), debe funcionar en el WebView del emulador. **Se verifica en la Fase 2.** Si fallara, el plan B es Leaflet con teselas ráster, que no necesita WebGL, solo para la TV.
- **Atención:** Es un módulo más en el monorepo (E9), muy pequeño.

## Fuentes

1. Stack Overflow (archivo), *Google TV emulator without Chrome browser*: https://kiwix.lema.org/stackoverflow.com_en_all_2023-11/questions/8209387/google-tv-emulator-without-chrome-browser

## Revisión (H6, 2026-12-09)

- **URL del servidor (H6-H):** la app contenedora **no** tiene pantalla para editar la URL. Se fija al compilar, como en el reloj (H5-A): `-Prescuenet.tvServerUrl`, por omisión `http://10.0.2.2:3000`, con una *Network Security Config* que solo permite ese host sin cifrar. Escribir una URL con el control remoto es incómodo, y para la demo en 4 máquinas basta compilar con la IP de M1.
- **Decisión 2 implementada (H6.1):** el backend sirve la compilación en `/tv`, y la imagen de Docker la compila en una etapa previa (`docs/fase2/H6-tv.md`).

## Revisión (2026-12-10): URL del servidor editable en la TV

Aprobada por el usuario el 2026-12-10. **Sustituye la revisión H6-H anterior** en lo que toca a la URL del servidor.

- **Motivo:** con la URL fijada al compilar, cada cambio de red (y cada máquina de la demo) obligaba a recompilar, y el botón *Run* de Android Studio la devolvía al valor por omisión.
- **Decisión:** la app contenedora tiene una pantalla nativa **Servidor** (IP y puerto) que aparece la primera vez, desde **Cambiar servidor** en la pantalla de reintento y con la tecla Menú. La dirección se guarda en el dispositivo (`SharedPreferences`; no es un dato sensible).
- **Validación compartida:** `ServerAddress` pasa del teléfono a `core:model` y la usan el teléfono y la TV. La TV solo admite la red local (IP privadas o `localhost`), sin la confirmación para otras direcciones que sí ofrece el teléfono.
- **Network Security Config:** deja de generarse por host; es fija y permite HTTP sin cifrar, como en el teléfono (revisión H4). La restricción a la red local la hace la app. Riesgo aceptado RSK-10, sin cambios en su alcance: datos ficticios en una red local.
- `-Prescuenet.tvServerUrl` se conserva solo como valor sugerido la primera vez (`BuildConfig.DEFAULT_SERVER_URL`).
