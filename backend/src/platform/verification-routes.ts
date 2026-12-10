// Rutas de verificación de la Fase 2. Solo se montan con RESCUENET_VERIFICATIONS=true
// y no forman parte del contrato de E6.
import express from 'express';
import type { Router } from 'express';
import { LocationReport } from '../../../shared/contracts/location.ts';
import { parseBody } from './http-validation.ts';

export function createVerificationRouter(): Router {
  const router = express.Router();

  // VT-03: el reloj envía su ubicación simulada desde un servicio en primer plano.
  // Mismo cuerpo que POST /me/location (LocationReport), sin sesión.
  let received = 0;
  router.post('/location', express.json({ limit: '4kb' }), (req, res) => {
    const report = parseBody(LocationReport, req.body);
    received += 1;
    console.log(
      `[vt] ubicación #${received} lat=${report.latitude} lng=${report.longitude} ` +
        `fuente=${report.source} dispositivo=${report.recordedAt}`,
    );
    res.status(204).end();
  });

  return router;
}
