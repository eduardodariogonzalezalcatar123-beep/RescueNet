// Configuración leída de variables de entorno (ADR-011).
// Falla al arrancar si un valor es inválido, en lugar de fallar más tarde.

export interface AppConfig {
  readonly host: string;
  readonly port: number;
  /** Activa los puntos de verificación de la Fase 2 (p. ej. el espacio de nombres /vt de VT-02). */
  readonly verificationsEnabled: boolean;
  /** Conexión a PostgreSQL, p. ej. postgres://usuario:clave@postgres:5432/rescuenet. */
  readonly databaseUrl: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const host = env.HOST ?? '0.0.0.0';
  const port = parsePort(env.PORT ?? '3000');
  const verificationsEnabled = parseBoolean('RESCUENET_VERIFICATIONS', env.RESCUENET_VERIFICATIONS ?? 'false');
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL es obligatoria (la define infrastructure/docker/compose.yaml)');
  }
  return { host, port, verificationsEnabled, databaseUrl };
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
