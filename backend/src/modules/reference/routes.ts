// Rutas de consulta (docs/api/openapi.yaml: tag reference). Las guías (RF-73) llegan en H8.
import express from 'express';
import type { Router } from 'express';
import { requireSession } from '../auth/index.ts';
import type { AuthService } from '../auth/index.ts';
import { DIRECTORY } from './directory.ts';

export function createReferenceRouter(deps: { auth: AuthService }): Router {
  const router = express.Router();
  router.get('/reference/directory', requireSession(deps.auth, 'ADMIN', 'DISPLAY'), (_req, res) => {
    res.json(DIRECTORY);
  });
  return router;
}
