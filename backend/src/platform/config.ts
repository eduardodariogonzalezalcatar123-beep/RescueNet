// Configuración leída de variables de entorno (ADR-011).
// Falla al arrancar si un valor es inválido, en lugar de fallar más tarde.
import { fileURLToPath } from 'node:url';
import { DEFAULT_MAP_DEFAULTS } from '../../../shared/contracts/catalogs.ts';
import type { MapDefaults } from '../../../shared/contracts/catalogs.ts';

export interface AppConfig {
  readonly host: string;
  readonly port: number;
  /** Activa los puntos de verificación de la Fase 2 (p. ej. el espacio de nombres /vt de VT-02). */
  readonly verificationsEnabled: boolean;
  /** Conexión a PostgreSQL, p. ej. postgres://usuario:clave@postgres:5432/rescuenet. */
  readonly databaseUrl: string;
  /** Carpeta con la compilación de la TV web que se sirve en /tv (ADR-009, H6-A). */
  readonly tvDir: string;
  /** Zona de la demo para los mapas (H7-A), de RESCUENET_DEMO_AREA="lat,lon[,zoom]". */
  readonly mapDefaults: MapDefaults;
}

/** Por omisión, la compilación de Vite dentro del repositorio; en la imagen de Docker, la misma ruta. */
export const DEFAULT_TV_DIR = fileURLToPath(new URL('../../../apps/smart-tv/web/dist', import.meta.url));

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const host = env.HOST ?? '0.0.0.0';
  const port = parsePort(env.PORT ?? '3000');
  const verificationsEnabled = parseBoolean('RESCUENET_VERIFICATIONS', env.RESCUENET_VERIFICATIONS ?? 'false');
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL es obligatoria (la define infrastructure/docker/compose.yaml)');
  }
  const tvDir = env.RESCUENET_TV_DIR || DEFAULT_TV_DIR;
  const mapDefaults = env.RESCUENET_DEMO_AREA ? parseDemoArea(env.RESCUENET_DEMO_AREA) : DEFAULT_MAP_DEFAULTS;
  return { host, port, verificationsEnabled, databaseUrl, tvDir, mapDefaults };
}

/** "lat,lon" o "lat,lon,zoom" (zoom 14 por omisión). */
export function parseDemoArea(raw: string): MapDefaults {
  const parts = raw.split(',').map((part) => part.trim());
  const [latitude, longitude, zoom = 14] = parts.map(Number);
  const valid =
    (parts.length === 2 || parts.length === 3) &&
    parts.every((part) => part !== '') &&
    Number.isFinite(latitude) && Math.abs(latitude!) <= 90 &&
    Number.isFinite(longitude) && Math.abs(longitude!) <= 180 &&
    Number.isFinite(zoom) && zoom >= 1 && zoom <= 19;
  if (!valid) {
    // Sin repetir el valor: son coordenadas de la demo.
    throw new Error('RESCUENET_DEMO_AREA inválida: debe ser "latitud,longitud" o "latitud,longitud,zoom" (zoom de 1 a 19)');
  }
  return { center: { latitude: latitude!, longitude: longitude! }, zoom };
}

function parseBoolean(name: string, raw: string): boolean {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  throw new Error(`${name} inválido: "${raw}" (debe ser "true" o "false")`);
}

function parsePort(raw: string): number {
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT inválido: "${raw}" (debe ser un entero entre 0 y 65535)`);
  }
  return port;
}
