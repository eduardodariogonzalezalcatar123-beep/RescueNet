// Dependencias de la app para pruebas que no tocan la base de datos:
// el pool apunta a un puerto cerrado y nunca se conecta mientras no se consulte.
import { createPool } from '../../src/platform/db.ts';
import { createServices } from '../../src/services.ts';
import type { AppDependencies } from '../../src/app.ts';

export function offlineDeps(overrides: Partial<AppDependencies> = {}): AppDependencies {
  const pool = createPool('postgres://unused:unused@127.0.0.1:1/unused');
  return { ...createServices(pool), ...overrides };
}
