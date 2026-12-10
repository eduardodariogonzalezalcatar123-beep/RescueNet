import express from 'express';
import type { Express } from 'express';
import type { MapDefaults } from '../../shared/contracts/catalogs.ts';
import type { HealthResponse } from '../../shared/contracts/health.ts';
import type { Pool } from './platform/db.ts';
import { errorHandler, notFoundHandler } from './platform/http-errors.ts';
import { createVerificationRouter } from './platform/verification-routes.ts';
import { createTvRouter } from './platform/tv-static.ts';
import { createAuthRouter } from './modules/auth/index.ts';
import type { AuthService } from './modules/auth/index.ts';
import { createIncidentsRouter } from './modules/incidents/index.ts';
import type { IncidentsService } from './modules/incidents/index.ts';
import { createDispatchRouter } from './modules/dispatch/index.ts';
import type { DispatchService } from './modules/dispatch/index.ts';
import { createPersonnelRouter } from './modules/personnel/index.ts';
import type { PersonnelService } from './modules/personnel/index.ts';
import { createReferenceRouter } from './modules/reference/index.ts';
import { createSupportRouter } from './modules/support/index.ts';
import type { SupportService } from './modules/support/index.ts';
import { createTrackingRouter } from './modules/tracking/index.ts';
import type { TrackingService } from './modules/tracking/index.ts';

export interface AppDependencies {
  readonly pool: Pool;
  readonly auth: AuthService;
  readonly incidents: IncidentsService;
  readonly dispatch: DispatchService;
  readonly personnel: PersonnelService;
  readonly tracking: TrackingService;
  readonly support: SupportService;
  /** Monta /api/v1/vt (puntos de verificación de la Fase 2). */
  readonly verificationsEnabled?: boolean;
  /** Carpeta de la compilación de la TV web; sin ella no se monta /tv. */
  readonly tvDir?: string;
  /** Zona de la demo (H7-A); sin ella, la de los ejemplos (CDMX). Solo la pasa main.ts. */
  readonly mapDefaults?: MapDefaults;
}

// Construye la aplicación HTTP sin abrir puertos, para poder probarla aislada.
export function createApp(deps: AppDependencies): Express {
  const app = express();
  app.disable('x-powered-by');

  const api = express.Router();

  // GET /api/v1/health: estado y hora del servidor (contrato E6, docs/api/openapi.yaml).
  api.get('/health', (_req, res) => {
    const body = { status: 'ok', serverTime: new Date().toISOString() } satisfies HealthResponse;
    res.json(body);
  });

  api.use(createAuthRouter(deps.auth));
  api.use(createIncidentsRouter(deps));
  api.use(createDispatchRouter(deps));
  api.use(createPersonnelRouter(deps));
  api.use(createTrackingRouter(deps));
  api.use(createSupportRouter(deps));
  api.use(createReferenceRouter(deps));

  if (deps.verificationsEnabled) {
    api.use('/vt', createVerificationRouter());
  }

  api.use(notFoundHandler);
  app.use('/api/v1', api);
  if (deps.tvDir) {
    app.use('/tv', createTvRouter(deps.tvDir));
  }
  app.use(errorHandler);
  return app;
}
