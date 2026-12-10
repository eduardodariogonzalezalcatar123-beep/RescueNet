// Rutas de acceso y emparejamiento (docs/06 §2.1).
import express from 'express';
import type { Request, RequestHandler, Response, Router } from 'express';
import {
  LoginRequest,
  PairingApproveRequest,
  PairingClaimRequest,
  PairingCreateRequest,
} from '../../../../shared/contracts/auth.ts';
import type { Principal } from '../../../../shared/contracts/auth.ts';
import { Uuid } from '../../../../shared/contracts/common.ts';
import type { Role } from '../../../../shared/contracts/common.ts';
import { AppError } from '../../platform/http-errors.ts';
import { parseBody } from '../../platform/http-validation.ts';
import type { AuthService } from './service.ts';

const BEARER = /^Bearer\s+(\S+)$/i;

/** Principal de la petición, puesto por requireSession. */
export function principalOf(res: Response): Principal {
  const principal = res.locals.principal as Principal | undefined;
  if (!principal) throw new Error('principalOf() sin requireSession() en la ruta');
  return principal;
}

/**
 * Exige `Authorization: Bearer <token>` válido y uno de `roles`.
 * 401 UNAUTHENTICATED sin sesión válida; 403 FORBIDDEN con otro rol (docs/06 §3).
 */
export function requireSession(auth: AuthService, ...roles: Role[]): RequestHandler {
  return async (req, res, next) => {
    const token = BEARER.exec(req.get('authorization') ?? '')?.[1];
    const principal = token ? await auth.authenticate(token) : undefined;
    if (!principal) throw new AppError('UNAUTHENTICATED', 'Sesión inválida o ausente');
    if (roles.length > 0 && !roles.includes(principal.role)) {
      throw new AppError('FORBIDDEN', 'Tu rol no puede realizar esta acción');
    }
    res.locals.principal = principal;
    next();
  };
}

export function createAuthRouter(auth: AuthService): Router {
  const router = express.Router();
  const json = express.json({ limit: '4kb' });
  const anyRole = requireSession(auth);
  const admin = requireSession(auth, 'ADMIN');

  router.post('/auth/login', json, async (req, res) => {
    const grant = await auth.login(parseBody(LoginRequest, req.body), clientIp(req));
    res.json(grant);
  });

  router.post('/auth/logout', anyRole, async (_req, res) => {
    await auth.logout(principalOf(res).sessionId);
    res.status(204).end();
  });

  router.get('/me', anyRole, (_req, res) => {
    res.json(principalOf(res));
  });

  router.post('/pairing', json, async (req, res) => {
    const { deviceType } = parseBody(PairingCreateRequest, req.body);
    res.status(201).json(await auth.createPairing(deviceType, clientIp(req)));
  });

  router.post('/pairing/approve', admin, json, async (req, res) => {
    res.json(await auth.approvePairing(parseBody(PairingApproveRequest, req.body), principalOf(res)));
  });

  router.post('/pairing/:pairingId/claim', json, async (req, res) => {
    // Un id con formato inválido no puede existir: 404, sin consultar la base de datos.
    const pairingId = Uuid.safeParse(req.params.pairingId);
    if (!pairingId.success) throw new AppError('NOT_FOUND', 'Emparejamiento inexistente');
    const { pollSecret } = parseBody(PairingClaimRequest, req.body);
    const result = await auth.claimPairing(pairingId.data, pollSecret, clientIp(req));
    if (result.kind === 'pending') {
      res.status(202).json(result.pending);
    } else {
      res.json(result.grant);
    }
  });

  return router;
}

function clientIp(req: Request): string {
  return req.ip ?? req.socket.remoteAddress ?? 'desconocida';
}
