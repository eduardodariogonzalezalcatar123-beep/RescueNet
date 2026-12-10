// Rutas del ciclo operativo (docs/06 §2.4).
import express from 'express';
import type { Request, Router } from 'express';
import { Uuid } from '../../../../shared/contracts/common.ts';
import { AssignRequest, StageCommand } from '../../../../shared/contracts/dispatch.ts';
import { AppError } from '../../platform/http-errors.ts';
import { parseBody } from '../../platform/http-validation.ts';
import { principalOf, requireSession } from '../auth/index.ts';
import type { AuthService } from '../auth/index.ts';
import type { DispatchService } from './service.ts';

export function createDispatchRouter(deps: { auth: AuthService; dispatch: DispatchService }): Router {
  const { auth, dispatch } = deps;
  const router = express.Router();
  const json = express.json({ limit: '4kb' });

  router.post('/incidents/:incidentId/assignment', requireSession(auth, 'ADMIN'), json, async (req, res) => {
    const incidentId = incidentIdOf(req);
    const { brigadistId } = parseBody(AssignRequest, req.body);
    res.json(await dispatch.assign(incidentId, brigadistId, principalOf(res)));
  });

  // El permiso fino (qué rol lleva a qué destino) lo decide el servicio con la máquina de estados.
  router.post('/incidents/:incidentId/stage', requireSession(auth, 'ADMIN', 'BRIGADIST'), json, async (req, res) => {
    const incidentId = incidentIdOf(req);
    res.json(await dispatch.changeStage(incidentId, parseBody(StageCommand, req.body), principalOf(res)));
  });

  router.get('/me/mission', requireSession(auth, 'BRIGADIST'), async (_req, res) => {
    res.json(await dispatch.mission(principalOf(res)));
  });

  return router;
}

function incidentIdOf(req: Request): string {
  const parsed = Uuid.safeParse(req.params.incidentId);
  if (!parsed.success) throw new AppError('NOT_FOUND', 'Incidente inexistente');
  return parsed.data;
}
