// Rutas de apoyo (docs/api/openapi.yaml: tag support).
import express from 'express';
import type { Router } from 'express';
import { z } from 'zod';
import { Uuid } from '../../../../shared/contracts/common.ts';
import { SupportRequestCreate, SupportResolveRequest } from '../../../../shared/contracts/support.ts';
import type { SupportRequestList } from '../../../../shared/contracts/support.ts';
import { AppError } from '../../platform/http-errors.ts';
import { parseBody } from '../../platform/http-validation.ts';
import { principalOf, requireSession } from '../auth/index.ts';
import type { AuthService } from '../auth/index.ts';
import type { SupportService } from './service.ts';

const ListQuery = z.object({ status: z.enum(['PENDING', 'RESOLVED']).default('PENDING') });

export function createSupportRouter(deps: { auth: AuthService; support: SupportService }): Router {
  const { auth, support } = deps;
  const router = express.Router();
  const json = express.json({ limit: '4kb' });

  router.post('/incidents/:incidentId/support-requests', requireSession(auth, 'BRIGADIST'), json, async (req, res) => {
    const incidentId = idOf(req.params.incidentId, 'Incidente inexistente');
    const { supportType } = parseBody(SupportRequestCreate, req.body);
    const result = await support.request(incidentId, supportType, principalOf(res));
    res.status(result.created ? 201 : 200).json(result.supportRequest);
  });

  router.get('/support-requests', requireSession(auth, 'ADMIN', 'DISPLAY'), async (req, res) => {
    const { status } = parseBody(ListQuery, { ...req.query });
    const body: SupportRequestList = { items: await support.list(status, principalOf(res)) };
    res.json(body);
  });

  router.post('/support-requests/:supportRequestId/resolve', requireSession(auth, 'ADMIN'), json, async (req, res) => {
    const id = idOf(req.params.supportRequestId, 'Solicitud de apoyo inexistente');
    // Cuerpo opcional: sin cuerpo, se atiende sin nota.
    const { note } = parseBody(SupportResolveRequest, req.body ?? {});
    res.json(await support.resolve(id, note, principalOf(res)));
  });

  return router;
}

function idOf(raw: unknown, notFound: string): string {
  const parsed = Uuid.safeParse(raw);
  if (!parsed.success) throw new AppError('NOT_FOUND', notFound);
  return parsed.data;
}
