import { useEffect, useRef } from 'react';
import { Map as MapLibreMap, Marker, setWorkerUrl } from 'maplibre-gl';
// MapLibre busca su worker junto a su propio archivo, que Vite empaqueta en otro lugar:
// se copia como recurso y se le indica dónde está. Sin worker, las capas GeoJSON no se ven.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { GeoJSONSource, StyleSpecification } from 'maplibre-gl';
// Tipos GeoJSON que el propio MapLibre usa (@types/geojson llega con maplibre-gl).
import type { FeatureCollection } from 'geojson';
import 'maplibre-gl/dist/maplibre-gl.css';
import { mapFrame, mapLayers, sameFrame } from '../operations/map-view.ts';
import type { MapFrame, MapLayers, PointCollection, PointFeature } from '../operations/map-view.ts';
import type { MapPoints } from '../operations/view.ts';
import type { MapDefaults } from '../../../../../shared/contracts/catalogs.ts';

/** El mismo estilo ráster de OSM que el teléfono (ADR-008); provisional hasta G-05 (H8). */
const OSM_RASTER_STYLE: StyleSpecification = {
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
};

setWorkerUrl(workerUrl);

/** Margen del encuadre: a la derecha, sitio para las etiquetas; abajo, para la leyenda. */
const FIT_PADDING = { top: 40, left: 40, right: 170, bottom: 80 };
const MAX_FIT_ZOOM = 16;

/**
 * Mapa sin interacción (RNF-12): incidentes y brigadistas como capas GeoJSON (no como
 * elementos del DOM, por el WebGL por software del emulador); solo las etiquetas van en el DOM.
 */
export function OpsMap({ points, area }: { points: MapPoints; area: MapDefaults | undefined }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const ready = useRef(false);
  const labels = useRef(new Map<string, Marker>());
  const frame = useRef<MapFrame | null>(null);
  const latest = useRef(points);
  latest.current = points;
  const latestArea = useRef(area);
  latestArea.current = area;

  useEffect(() => {
    if (!container.current) return;
    const created = new MapLibreMap({
      container: container.current,
      style: OSM_RASTER_STYLE,
      interactive: false,
      attributionControl: { compact: false },
      fadeDuration: 0,
    });
    map.current = created;
    created.on('load', () => {
      created.addSource('incidents', { type: 'geojson', data: emptyCollection() });
      created.addSource('brigadists', { type: 'geojson', data: emptyCollection() });
      created.addLayer({
        id: 'incidents',
        type: 'circle',
        source: 'incidents',
        paint: { 'circle-radius': 11, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 3 },
      });
      created.addLayer({
        id: 'brigadists',
        type: 'circle',
        source: 'brigadists',
        paint: {
          'circle-radius': 7,
          'circle-color': ['get', 'color'],
          'circle-stroke-color': '#0b0f14',
          'circle-stroke-width': 2,
          // Sin conexión: atenuado (además de la etiqueta).
          'circle-opacity': ['case', ['get', 'online'], 1, 0.35],
          'circle-stroke-opacity': ['case', ['get', 'online'], 1, 0.35],
        },
      });
      ready.current = true;
      apply(created, latest.current);
    });
    const markers = labels.current;
    return () => {
      ready.current = false;
      for (const marker of markers.values()) marker.remove();
      markers.clear();
      frame.current = null;
      created.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    if (map.current && ready.current) apply(map.current, points);
  }, [points, area]);

  function apply(target: MapLibreMap, current: MapPoints) {
    const layers = mapLayers(current);
    (target.getSource('incidents') as GeoJSONSource).setData(toGeoJson(layers.incidents));
    (target.getSource('brigadists') as GeoJSONSource).setData(toGeoJson(layers.brigadists));
    syncLabels(target, layers);
    const next = mapFrame(current, latestArea.current);
    if (sameFrame(frame.current, next)) return;
    frame.current = next;
    if (next.kind === 'center') target.jumpTo({ center: [...next.center], zoom: next.zoom });
    else target.fitBounds([[...next.southWest], [...next.northEast]], { padding: FIT_PADDING, maxZoom: MAX_FIT_ZOOM, duration: 0 });
  }

  function syncLabels(target: MapLibreMap, layers: MapLayers) {
    const wanted = new Map<string, { feature: PointFeature; kind: 'incident' | 'brigadist' }>();
    for (const feature of layers.incidents.features) wanted.set(`i:${feature.id}`, { feature, kind: 'incident' });
    for (const feature of layers.brigadists.features) wanted.set(`b:${feature.id}`, { feature, kind: 'brigadist' });
    for (const [key, marker] of labels.current) {
      if (!wanted.has(key)) {
        marker.remove();
        labels.current.delete(key);
      }
    }
    for (const [key, { feature, kind }] of wanted) {
      let marker = labels.current.get(key);
      if (!marker) {
        // MapLibre posiciona el elemento con sus propias clases: el texto va en un hijo.
        // La etiqueta del brigadista va una línea más abajo: en sitio no tapa la del incidente.
        const element = document.createElement('div');
        element.append(document.createElement('span'));
        marker = new Marker({ element, anchor: 'left', offset: kind === 'incident' ? [16, 0] : [11, 22] });
        marker.setLngLat([...feature.geometry.coordinates]).addTo(target);
        labels.current.set(key, marker);
      }
      const text = marker.getElement().firstElementChild as HTMLSpanElement;
      text.className = `map-label map-label-${kind}${feature.properties.online ? '' : ' map-label-offline'}`;
      text.textContent = feature.properties.online ? feature.properties.label : `${feature.properties.label} (sin conexión)`;
      marker.setLngLat([...feature.geometry.coordinates]);
    }
  }

  return <div ref={container} className="ops-map" aria-label="Mapa de incidentes y brigadistas" />;
}

function emptyCollection(): FeatureCollection {
  return { type: 'FeatureCollection', features: [] };
}

/** Copia mutable para MapLibre (las capas se calculan como datos inmutables). */
function toGeoJson(collection: PointCollection): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: collection.features.map((feature) => ({
      type: 'Feature',
      id: feature.id,
      geometry: { type: 'Point', coordinates: [...feature.geometry.coordinates] },
      properties: { ...feature.properties },
    })),
  };
}
