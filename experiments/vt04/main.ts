// VT-04 (docs/08 §5): ¿el WebView de Android TV ejecuta MapLibre GL JS con teselas OSM?
// Muestra los resultados en pantalla y los escribe en la consola con el prefijo "VT04",
// que la app contenedora reenvía a Logcat.
import { Map as MapLibreMap, Marker } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';

const results = document.getElementById('results')!;
const startedAt = performance.now();

function report(label: string, value: string, ok?: boolean): void {
  const dt = document.createElement('dt');
  dt.textContent = label;
  const dd = document.createElement('dd');
  dd.textContent = value;
  if (ok !== undefined) dd.className = ok ? 'ok' : 'fail';
  results.append(dt, dd);
  console.log(`VT04 ${label}: ${value}`);
}

function webglInfo(version: 'webgl2' | 'webgl'): string | null {
  const gl = document.createElement('canvas').getContext(version) as WebGLRenderingContext | null;
  if (!gl) return null;
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  return debug ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : 'sí (renderer oculto)';
}

const chrome = /Chrome\/([\d.]+)/.exec(navigator.userAgent)?.[1] ?? 'desconocida';
report('Versión de Chromium (WebView)', chrome);
const webgl2 = webglInfo('webgl2');
report('WebGL 2', webgl2 ?? 'no disponible', webgl2 !== null);
const webgl1 = webglInfo('webgl');
report('WebGL 1', webgl1 ?? 'no disponible', webgl1 !== null);
report('Pantalla', `${window.innerWidth}x${window.innerHeight} @${window.devicePixelRatio}x`);

// Estilo mínimo con teselas raster de OSM (ADR-008). El estilo final lo servirá el backend (G-05).
const map = new MapLibreMap({
  container: 'map',
  center: [-99.1332, 19.4326], // Zócalo, Ciudad de México
  zoom: 14,
  style: {
    version: 8,
    sources: {
      osm: {
        type: 'raster',
        tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
        tileSize: 256,
        attribution: '© OpenStreetMap contributors',
        maxzoom: 19,
      },
    },
    layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
  },
});

new Marker({ color: '#d32f2f' }).setLngLat([-99.1332, 19.4326]).addTo(map);

let tileErrors = 0;
map.on('error', (event) => {
  tileErrors += 1;
  if (tileErrors <= 3) report('Error del mapa', String(event.error?.message ?? event.error), false);
});

map.once('load', () => {
  report('Mapa cargado (estilo)', `${Math.round(performance.now() - startedAt)} ms`, true);
});

map.once('idle', () => {
  const elapsed = Math.round(performance.now() - startedAt);
  report('Teselas visibles (primer idle)', `${elapsed} ms, errores: ${tileErrors}`, tileErrors === 0);
  report('Resultado', tileErrors === 0 ? 'MapLibre funciona' : 'MapLibre con errores', tileErrors === 0);
});
