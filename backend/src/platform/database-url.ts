// URL de PostgreSQL para lo que corre FUERA de Docker (semillas y pruebas), construida
// con las mismas variables POSTGRES_* de infrastructure/docker/.env. Así la contraseña
// vive en un solo archivo. PostgreSQL solo está publicado en 127.0.0.1 (decisión H2-C).

export function hostDatabaseUrl(env: NodeJS.ProcessEnv, database?: string): string | undefined {
  const password = env.POSTGRES_PASSWORD;
  if (!password) return undefined;
  const user = env.POSTGRES_USER ?? 'rescuenet';
  const port = env.POSTGRES_PORT ?? '5432';
  const name = database ?? env.POSTGRES_DB ?? 'rescuenet';
  return `postgres://${encodeURIComponent(user)}:${encodeURIComponent(password)}@127.0.0.1:${port}/${encodeURIComponent(name)}`;
}
