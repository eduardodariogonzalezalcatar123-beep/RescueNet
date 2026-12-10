// Rutas de ubicación (docs/06 §2.3 y §2.5).
import express from 'express';
import type { Router } from 'express';
import { Uuid } from '../../../../shared/contracts/common.ts';
import { LocationReport } from '../../../../shared/contracts/location.ts';
import { AppError } from '../../platform/http-errors.ts';
import { parseBody } from '../../platform/http-validation.ts';
import { principalOf, requireSession } from '../auth/index.ts';
import type { AuthService } from '../auth/index.ts';
import type { TrackingService } from './service.ts';

export function createTrackingRouter(deps: { auth: AuthService; tracking: TrackingService }): Router {
  const { auth, tracking } = deps;
  const router = express.Router();

  router.post('/me/location', requireSession(auth, 'BRIGADIST'), express.json({ limit: '1kb' }), async (req, res) => {
    await tracking.report(parseBody(LocationReport, req.body), principalOf(res));
    res.status(204).end();
  });

  router.get('/incidents/:incidentId/track', requireSession(auth, 'ADMIN'), async (req, res) => {
    const incidentId = Uuid.safeParse(req.params.incidentId);
    if (!incidentId.success) throw new AppError('NOT_FOUND', 'Incidente inexistente');
    res.json({ items: await tracking.track(incidentId.data) });
  });

  return router;
}
