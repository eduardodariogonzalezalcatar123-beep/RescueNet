// Sirve la compilación de la TV web en /tv (ADR-009, H6-A): mismo origen que la API,
// así el WebView de Android TV no necesita CORS.
import { existsSync } from 'node:fs';
import { join, sep } from 'node:path';
import express from 'express';
import type { Router } from 'express';

/** Vite pone un hash en el nombre de lo que hay en assets/: si cambia el archivo, cambia el nombre. */
const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

export const TV_NOT_BUILT_MESSAGE =
  'La TV web no está compilada. Compílala con: npm run tv:build (desde la raíz del repositorio).';

export function createTvRouter(dir: string): Router {
  const router = express.Router();
  const serve = express.static(dir, {
    index: 'index.html',
    // /tv sin barra final redirige a /tv/: las rutas relativas de Vite (base '/tv/') lo necesitan.
    redirect: true,
    fallthrough: true,
    setHeaders(res, path) {
      if (path.endsWith('index.html')) {
        // Siempre se pide de nuevo: así una compilación nueva llega a la TV al recargar.
        res.setHeader('Cache-Control', 'no-cache');
      } else if (path.includes(`${sep}assets${sep}`)) {
        res.setHeader('Cache-Control', `public, max-age=${ONE_YEAR_SECONDS}, immutable`);
      }
    },
  });

  router.use((req, res, next) => {
    // Se comprueba en cada petición: en desarrollo la web puede compilarse con el servidor ya en marcha.
    if (!existsSync(join(dir, 'index.html'))) {
      res.status(404).type('text/plain; charset=utf-8').send(TV_NOT_BUILT_MESSAGE);
      return;
    }
    serve(req, res, next);
  });
  router.use((_req, res) => {
    res.status(404).type('text/plain; charset=utf-8').send('No existe en la TV web.');
  });
  return router;
}
