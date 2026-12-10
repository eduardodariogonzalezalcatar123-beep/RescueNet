# ADR-008 — Cartografía: OpenStreetMap con MapLibre

**Estado:** Aceptado (2026-12-09)

## Contexto

- La rúbrica pide **cartografía real** (RUB-X1) y un mapa en la TV (RUB-T1).
- El smartphone necesita un mapa para fijar la ubicación del incidente y ver al brigadista (RF-02, CU-04).
- El reloj **no** necesita mapa: en pantalla redonda sería ilegible y contradice RNF-11. Muestra distancia y dirección.

## Decisión 1 — Datos: OpenStreetMap

| Opción | Ventajas | Desventajas |
|---|---|---|
| **A. OpenStreetMap** | Datos abiertos; sin clave ni facturación | El servidor público de teselas tiene política de uso |
| B. Google Maps | Calidad y SDK conocidos | Clave de API, cuenta de facturación y términos comerciales, para una demo académica |
| C. Proveedor comercial con nivel gratuito (MapTiler, Stadia, etc.) | Teselas vectoriales y estilos | Registro y clave; límites del plan gratuito |

**Se elige A** con las teselas ráster públicas (`tile.openstreetmap.org`),
respetando su política de uso [1]:
- **User-Agent identificable** de la app; los genéricos se bloquean [1][2];
- **atribución** visible "© OpenStreetMap contributors";
- uso **ligero**: una demo cumple; una app de uso intensivo necesitaría permiso previo [1];
- **URL de teselas configurable**: si se bloquea o se quiere otro proveedor (opción C), se cambia sin tocar el código.

## Decisión 2 — Biblioteca de mapas: MapLibre en smartphone y TV

| Cliente | Opción | Evaluación |
|---|---|---|
| Smartphone | osmdroid | En contra: **Repositorio archivado** el 20/11/2024 [3]: sin mantenimiento |
| Smartphone | **MapLibre Native Android** | A favor: Activo; versiones publicadas en Maven Central en 2026 [4] |
| Smartphone | Google Maps SDK | En contra: Requiere clave y facturación (ver arriba) |
| TV | Leaflet | Simple y ligero; solo ráster |
| TV | **MapLibre GL JS** | A favor: Misma familia que en Android: **mismo estilo JSON** y misma simbología en ambos mapas (RF-71) |

**Se elige MapLibre en ambos.** Un único **archivo de estilo** con fuente ráster
de OSM, capas e íconos se comparte entre smartphone y TV.

**Integración con Compose:** existe `maplibre-compose`, pero su documentación
advierte que la **API aún cambia** y que versiones menores pueden romper
compatibilidad [5]. Propuesta: usar MapLibre Native directamente dentro de un
`AndroidView` de Compose, aislado en `core/map`. Si más adelante se quiere
`maplibre-compose`, el cambio queda confinado a ese módulo.

## Decisión 3 — Simbología

- **Colores de prioridad e íconos de tipo** se diseñan tomando como referencia la NOM-003-SSPC-2011 (E0 §4.2).
- La simbología **específica para mapas** (atlas de riesgos de CENAPRED o SNIEG, catálogo del INEGI) queda **pendiente de verificar**. Tiene prioridad S, así que no bloquea el diseño.
- Los íconos son **recursos propios** en SVG guardados en el repositorio y compartidos entre apps (E9).

## Consecuencias

- **Ventaja:** Sin claves, sin facturación, sin cuentas.
- **Ventaja:** Misma apariencia de mapa en smartphone y TV.
- **Atención:** Dependencia de la disponibilidad del servidor público de OSM durante la demo. Se mitiga con la URL configurable; el riesgo va en E8.
- **Atención:** MapLibre Native es una dependencia **grande**. Se justifica porque la única alternativa abierta mantenida, osmdroid, está archivada.

## Fuentes

1. OSMF, *Tile Usage Policy*: https://operations.osmfoundation.org/policies/tiles/
2. OSM Wiki, *Blocked tiles*: https://wiki.openstreetmap.org/wiki/Blocked_applications
3. OSM Wiki, *Osmdroid* (estado del repositorio): https://wiki.openstreetmap.org/wiki/Osmdroid
4. Maven Central, *org.maplibre.gl:android-sdk*: https://central.sonatype.com/artifact/org.maplibre.gl/android-sdk/13.8.0 (línea principal 13.x con versionado semántico; se usa 13.8.0. Las versiones `-AAAA.MM.D-globe` son otra línea, sin documentación de estabilidad. Corregido en H1.7, aprobado 2026-12-09)
5. MapLibre Compose, *Roadmap*: https://maplibre.org/maplibre-compose/roadmap/
