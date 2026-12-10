// Lo que necesita el mapa de la TV (RF-50), sin MapLibre ni React (H6-C): capas GeoJSON
// y el encuadre que abarca todos los puntos. El componente del mapa solo lo aplica.
import { DEFAULT_MAP_DEFAULTS } from '../../../../../shared/contracts/catalogs.ts';
import type { MapDefaults } from '../../../../../shared/contracts/catalogs.ts';
import type { Availability } from '../../../../../shared/contracts/personnel.ts';
import type { MapPoints } from './view.ts';

/**
 * Brigadistas por disponibilidad. Los incidentes usan el color de su prioridad (catálogo:
 * verde, ámbar, naranja, rojo), así que aquí van colores que no se confunden con esos.
 */
export const BRIGADIST_COLORS: Readonly<Record<Exclude<Availability, 'OFF_DUTY'>, string>> = {
  AVAILABLE: '#26C6DA',
  ON_MISSION: '#B39DDB',
};

export const SINGLE_POINT_ZOOM = 15;

export interface PointFeature {
  readonly type: 'Feature';
  readonly id: string;
  readonly geometry: { readonly type: 'Point'; readonly coordinates: readonly [number, number] };
  readonly properties: { readonly color: string; readonly label: string; readonly online: boolean };
}

export interface PointCollection {
  readonly type: 'FeatureCollection';
  readonly features: readonly PointFeature[];
}

export interface MapLayers {
  readonly incidents: PointCollection;
  readonly brigadists: PointCollection;
}

const feature = (id: string, longitude: number, latitude: number, color: string, label: string, online = true): PointFeature => ({
  type: 'Feature',
  id,
  geometry: { type: 'Point', coordinates: [longitude, latitude] },
  properties: { color, label, online },
});

export function mapLayers(points: MapPoints): MapLayers {
  return {
    incidents: {
      type: 'FeatureCollection',
      features: points.incidents.map((i) => feature(i.id, i.longitude, i.latitude, i.color, i.label)),
    },
    brigadists: {
      type: 'FeatureCollection',
      features: points.brigadists.map((b) =>
        feature(b.id, b.longitude, b.latitude, BRIGADIST_COLORS[b.availability === 'ON_MISSION' ? 'ON_MISSION' : 'AVAILABLE'], b.label, b.online),
      ),
    },
  };
}

export type MapFrame =
  | { readonly kind: 'center'; readonly center: readonly [number, number]; readonly zoom: number }
  | { readonly kind: 'bounds'; readonly southWest: readonly [number, number]; readonly northEast: readonly [number, number] };

/**
 * Encuadre que abarca todos los puntos (H6-F). Coordenadas redondeadas a ~10 m: así el
 * mapa no se reajusta por cada ubicación nueva que apenas se mueve.
 */
export function mapFrame(points: MapPoints, area: MapDefaults = DEFAULT_MAP_DEFAULTS): MapFrame {
  const all = [...points.incidents, ...points.brigadists];
  // Sin puntos: la zona de la demo que fija el servidor (H7-A), la misma que usa el teléfono.
  if (all.length === 0) return { kind: 'center', center: [area.center.longitude, area.center.latitude], zoom: area.zoom };
  const round = (n: number) => Math.round(n * 10_000) / 10_000;
  const longitudes = all.map((p) => round(p.longitude));
  const latitudes = all.map((p) => round(p.latitude));
  const west = Math.min(...longitudes);
  const east = Math.max(...longitudes);
  const south = Math.min(...latitudes);
  const north = Math.max(...latitudes);
  if (west === east && south === north) return { kind: 'center', center: [west, south], zoom: SINGLE_POINT_ZOOM };
  return { kind: 'bounds', southWest: [west, south], northEast: [east, north] };
}

/** Igualdad de encuadres, para reajustar el mapa solo cuando cambia. */
export function sameFrame(a: MapFrame | null, b: MapFrame): boolean {
  return a !== null && JSON.stringify(a) === JSON.stringify(b);
}
