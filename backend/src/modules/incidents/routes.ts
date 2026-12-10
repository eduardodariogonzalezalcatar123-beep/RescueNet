// Rutas de incidentes (docs/06 §2.3) y catálogos (§2.1).
import express from 'express';
import type { Request, Router } from 'express';
import { Uuid } from '../../../../shared/contracts/common.ts';
import { IncidentCreate, IncidentListQuery, IncidentUpdate, NoteCreate } from '../../../../shared/contracts/incidents.ts';
import type { Pool } from '../../platform/db.ts';
import { AppError } from '../../platform/http-errors.ts';
import { parseBody } from '../../platform/http-validation.ts';
import { principalOf, requireSession } from '../auth/index.ts';
import type { AuthService } from '../auth/index.ts';
import type { MapDefaults } from '../../../../shared/contracts/catalogs.ts';
import { loadCatalogs } from './catalogs.ts';
import type { IncidentsService } from './service.ts';

export function createIncidentsRouter(deps: {
  pool: Pool;
  auth: AuthService;
  incidents: IncidentsService;
  mapDefaults?: MapDefaults;
}): Router {
  const { auth, incidents } = deps;
  const router = express.Router();
  const json = express.json({ limit: '16kb' });
  const admin = requireSession(auth, 'ADMIN');
  const adminOrDisplay = requireSession(auth, 'ADMIN', 'DISPLAY');

  router.get('/catalogs', requireSession(auth), async (_req, res) => {
    res.json(await loadCatalogs(deps.pool, deps.mapDefaults));
  });

  router.get('/snapshot/operations', adminOrDisplay, async (_req, res) => {
    res.json(await incidents.operationsSnapshot(principalOf(res)));
  });

  router.get('/incidents', adminOrDisplay, async (req, res) => {
    res.json(await incidents.list(parseBody(IncidentListQuery, { ...req.query }), principalOf(res)));
  });

  router.post('/incidents', admin, json, async (req, res) => {
    const result = await incidents.register(parseBody(IncidentCreate, req.body), principalOf(res));
    res.status(result.created ? 201 : 200).json(result.value);
  });

  router.get('/incidents/:incidentId', requireSession(auth), async (req, res) => {
    res.json(await incidents.detail(incidentIdOf(req), principalOf(res)));
  });

  router.patch('/incidents/:incidentId', admin, json, async (req, res) => {
    const incidentId = incidentIdOf(req);
    res.json(await incidents.update(incidentId, parseBody(IncidentUpdate, req.body), principalOf(res)));
  });

  router.get('/incidents/:incidentId/events', admin, async (req, res) => {
    res.json({ items: await incidents.events(incidentIdOf(req)) });
  });

  router.post('/incidents/:incidentId/notes', admin, json, async (req, res) => {
    const incidentId = incidentIdOf(req);
    const result = await incidents.addNote(incidentId, parseBody(NoteCreate, req.body), principalOf(res));
    res.status(result.created ? 201 : 200).json(result.value);
  });

  return router;
}

/** Un id mal formado no puede existir: 404 sin consultar la base de datos. */
function incidentIdOf(req: Request): string {
  const parsed = Uuid.safeParse(req.params.incidentId);
  if (!parsed.success) throw new AppError('NOT_FOUND', 'Incidente inexistente');
  return parsed.data;
}
