// Rutas de brigadistas y disponibilidad propia (docs/06 §2.5).
import express from 'express';
import type { Router } from 'express';
import { AvailabilityUpdate, BrigadistListQuery } from '../../../../shared/contracts/personnel.ts';
import { parseBody } from '../../platform/http-validation.ts';
import { principalOf, requireSession } from '../auth/index.ts';
import type { AuthService } from '../auth/index.ts';
import type { PersonnelService } from './service.ts';

export function createPersonnelRouter(deps: { auth: AuthService; personnel: PersonnelService }): Router {
  const { auth, personnel } = deps;
  const router = express.Router();

  router.get('/brigadists', requireSession(auth, 'ADMIN', 'DISPLAY'), async (req, res) => {
    const query = parseBody(BrigadistListQuery, { ...req.query });
    res.json(await personnel.list(query, { includeNames: principalOf(res).role !== 'DISPLAY' }));
  });

  router.put('/me/availability', requireSession(auth, 'BRIGADIST'), express.json({ limit: '1kb' }), async (req, res) => {
    res.json(await personnel.setOwnAvailability(parseBody(AvailabilityUpdate, req.body), principalOf(res)));
  });

  return router;
}
