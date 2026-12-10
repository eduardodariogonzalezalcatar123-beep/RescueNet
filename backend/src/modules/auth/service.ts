// Reglas de acceso y emparejamiento (ADR-004, docs/06 §2.1 y §5).
import { withTransaction } from '../../platform/db.ts';
import type { Pool } from '../../platform/db.ts';
import { transactionWithFacts } from '../../platform/bus.ts';
import type { DomainBus } from '../../platform/bus.ts';
import { AppError } from '../../platform/http-errors.ts';
import { RATE_LIMITS, RateLimiter } from '../../platform/rate-limit.ts';
import type {
  LoginRequest,
  PairingApproveRequest,
  PairingApproved,
  PairingCreated,
  PairingDeviceType,
  PairingPending,
  Principal,
  SessionGrant,
} from '../../../../shared/contracts/auth.ts';
import { hashPassword, verifyPassword } from './password.ts';
import * as repo from './repository.ts';
import type { SessionRow } from './repository.ts';
import { generatePairingCode, generatePollSecret, generateToken, hashesEqual, sha256Hex } from './secrets.ts';

/** Caducidad del código de emparejamiento (ADR-004). */
const PAIRING_TTL_SECONDS = 5 * 60;
/** Reintentos si el código aleatorio coincide con otro pendiente (1 entre 10^6 por intento). */
const PAIRING_CODE_ATTEMPTS = 5;
const UNIQUE_VIOLATION = '23505';

export type ClaimResult = { kind: 'granted'; grant: SessionGrant } | { kind: 'pending'; pending: PairingPending };

export interface AuthServiceOptions {
  /** Reloj inyectable para los limitadores (pruebas). */
  readonly now?: () => number;
}

export class AuthService {
  private readonly pool: Pool;
  private readonly bus: DomainBus;
  private readonly loginFailuresPerUser: RateLimiter;
  private readonly loginFailuresPerIp: RateLimiter;
  private readonly pairingCreatePerIp: RateLimiter;
  private readonly pairingClaimPerIp: RateLimiter;
  private readonly approveFailuresPerSession: RateLimiter;
  /** Hash de una contraseña que no existe: iguala el tiempo de "usuario inexistente" (docs/06 §5). */
  private dummyHash: Promise<string> | undefined;

  constructor(pool: Pool, bus: DomainBus, options: AuthServiceOptions = {}) {
    this.pool = pool;
    this.bus = bus;
    this.loginFailuresPerUser = new RateLimiter(RATE_LIMITS.loginFailuresPerUser, options.now);
    this.loginFailuresPerIp = new RateLimiter(RATE_LIMITS.loginFailuresPerIp, options.now);
    this.pairingCreatePerIp = new RateLimiter(RATE_LIMITS.pairingCreatePerIp, options.now);
    this.pairingClaimPerIp = new RateLimiter(RATE_LIMITS.pairingClaimPerIp, options.now);
    this.approveFailuresPerSession = new RateLimiter(RATE_LIMITS.pairingApproveFailuresPerSession, options.now);
  }

  // ── Sesiones ─────────────────────────────────────────────────────────────

  /** Principal de un token válido, o undefined. Usado por REST y por el handshake de Socket.IO. */
  async authenticate(token: string): Promise<Principal | undefined> {
    const row = await repo.findActiveSessionByTokenHash(this.pool, sha256Hex(token));
    // Un usuario desactivado pierde sus sesiones (E5 §3.1).
    if (!row || row.userActive === false) return undefined;
    if (Date.now() - row.lastUsedAt.getTime() > 60_000) {
      await repo.touchSession(this.pool, row.sessionId);
    }
    return toPrincipal(row);
  }

  /** Revoca la sesión y, ya confirmado el cambio, pide desconectar sus sockets (E7 §1.2). */
  async logout(sessionId: string): Promise<void> {
    await repo.revokeSession(this.pool, sessionId);
    this.bus.publish({ type: 'SessionRevoked', sessionId });
  }

  // ── Login del administrador (CU-01) ──────────────────────────────────────

  async login(request: LoginRequest, ip: string): Promise<SessionGrant> {
    const userKey = request.username.toLowerCase();
    this.loginFailuresPerUser.assertAllowed(userKey);
    this.loginFailuresPerIp.assertAllowed(ip);

    const user = await repo.findUserByUsername(this.pool, request.username);
    // Solo los administradores entran con contraseña; los brigadistas se emparejan (ADR-004).
    const candidateHash = user?.role === 'ADMIN' && user.active ? user.passwordHash : null;
    // Siempre se calcula un scrypt, exista o no el usuario: mismo tiempo de respuesta.
    const valid = await verifyPassword(request.password, candidateHash ?? (await this.getDummyHash()));

    if (!valid || !candidateHash || !user) {
      this.loginFailuresPerUser.record(userKey);
      this.loginFailuresPerIp.record(ip);
      // Mismo mensaje para "usuario inexistente" y "contraseña incorrecta" (docs/06 §5).
      throw new AppError('UNAUTHENTICATED', 'Usuario o contraseña incorrectos');
    }

    this.loginFailuresPerUser.reset(userKey);
    return this.createSession({ userId: user.id, role: 'ADMIN', deviceType: 'PHONE' });
  }

  // ── Emparejamiento de reloj y TV (CU-01, CU-17) ──────────────────────────

  async createPairing(deviceType: PairingDeviceType, ip: string): Promise<PairingCreated> {
    this.pairingCreatePerIp.hit(ip);
    await repo.expireStalePairings(this.pool);

    const pollSecret = generatePollSecret();
    for (let attempt = 1; ; attempt++) {
      const code = generatePairingCode();
      try {
        const created = await repo.insertPairing(this.pool, {
          codeHash: sha256Hex(code),
          pollSecretHash: sha256Hex(pollSecret),
          deviceType,
          ttlSeconds: PAIRING_TTL_SECONDS,
        });
        return { pairingId: created.id, code, pollSecret, expiresAt: created.expiresAt.toISOString() };
      } catch (error) {
        const collision = (error as { code?: string }).code === UNIQUE_VIOLATION;
        if (!collision || attempt >= PAIRING_CODE_ATTEMPTS) throw error;
      }
    }
  }

  /**
   * El dispositivo consulta su emparejamiento. Con APPROVED se crea la sesión y el
   * token se entrega una sola vez: el emparejamiento queda CONSUMED (docs/06 §5).
   * Un reloj nuevo cierra las sesiones de los relojes anteriores del mismo
   * brigadista: un reloj por brigadista (H5-E1). Sus sockets se cortan al
   * publicarse SessionRevoked, después del COMMIT.
   */
  async claimPairing(pairingId: string, pollSecret: string, ip: string): Promise<ClaimResult> {
    this.pairingClaimPerIp.hit(ip);

    return transactionWithFacts(this.pool, this.bus, async (client, facts) => {
      const pairing = await repo.lockPairingById(client, pairingId);
      if (!pairing) throw new AppError('NOT_FOUND', 'Emparejamiento inexistente');
      // Sin el secreto nadie recoge el token, aunque conozca el código (D-09).
      if (!hashesEqual(sha256Hex(pollSecret), pairing.pollSecretHash)) {
        throw new AppError('UNAUTHENTICATED', 'Secreto de emparejamiento incorrecto');
      }
      if (pairing.status === 'CONSUMED' || pairing.status === 'EXPIRED') {
        throw new AppError('PAIRING_EXPIRED', 'El emparejamiento caducó o ya se usó; pide un código nuevo');
      }
      if (pairing.expired) {
        await repo.markPairingExpired(client, pairing.id);
        throw new AppError('PAIRING_EXPIRED', 'El emparejamiento caducó; pide un código nuevo');
      }
      if (pairing.status === 'PENDING') {
        return { kind: 'pending', pending: { status: 'PENDING', expiresAt: pairing.expiresAt.toISOString() } };
      }

      if (pairing.deviceType === 'WATCH' && pairing.brigadistId) {
        for (const sessionId of await repo.revokeWatchSessionsOf(client, pairing.brigadistId)) {
          facts.push({ type: 'SessionRevoked', sessionId });
        }
      }
      const grant = await this.createSession(
        pairing.deviceType === 'WATCH'
          ? { userId: pairing.brigadistId, role: 'BRIGADIST', deviceType: 'WATCH' }
          : { userId: null, role: 'DISPLAY', deviceType: 'TV' },
        client,
      );
      await repo.markPairingConsumed(client, pairing.id, grant.principal.sessionId);
      return { kind: 'granted', grant };
    });
  }

  /** El administrador aprueba un código; para un reloj elige el brigadista (CU-01). */
  async approvePairing(request: PairingApproveRequest, admin: Principal): Promise<PairingApproved> {
    this.approveFailuresPerSession.assertAllowed(admin.sessionId);
    await repo.expireStalePairings(this.pool);

    return withTransaction(this.pool, async (client) => {
      const pairing = await repo.lockPendingPairingByCodeHash(client, sha256Hex(request.code));
      if (!pairing) {
        // Solo los códigos fallidos cuentan: así se frena adivinar 6 dígitos (docs/06 §5).
        this.approveFailuresPerSession.record(admin.sessionId);
        throw new AppError('NOT_FOUND', 'Código inválido o caducado');
      }

      if (pairing.deviceType === 'TV') {
        if (request.brigadistId !== undefined) {
          throw validationError('brigadistId', 'Debe omitirse al emparejar una TV');
        }
        await repo.markPairingApproved(client, pairing.id, admin.user!.id, null);
        return { pairingId: pairing.id, deviceType: 'TV' };
      }

      if (request.brigadistId === undefined) {
        throw validationError('brigadistId', 'Es obligatorio al emparejar un reloj');
      }
      const brigadist = await repo.findActiveBrigadist(client, request.brigadistId);
      if (!brigadist) throw new AppError('NOT_FOUND', 'Brigadista inexistente o inactivo');
      await repo.markPairingApproved(client, pairing.id, admin.user!.id, brigadist.id);
      return { pairingId: pairing.id, deviceType: 'WATCH', brigadist };
    });
  }

  // ── Interno ──────────────────────────────────────────────────────────────

  private async createSession(
    session: { userId: string | null; role: 'ADMIN' | 'BRIGADIST' | 'DISPLAY'; deviceType: 'PHONE' | 'WATCH' | 'TV' },
    db: Parameters<typeof repo.insertSession>[0] = this.pool,
  ): Promise<SessionGrant> {
    const token = generateToken();
    const sessionId = await repo.insertSession(db, { ...session, tokenHash: sha256Hex(token) });
    const row = await repo.findSessionRowById(db, sessionId);
    return { token, principal: toPrincipal(row!) };
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= hashPassword(generateToken());
    return this.dummyHash;
  }
}

function toPrincipal(row: SessionRow): Principal {
  const principal: Principal = { sessionId: row.sessionId, role: row.role, deviceType: row.deviceType };
  if (row.userId && row.displayName) {
    principal.user = { id: row.userId, displayName: row.displayName };
  }
  if (row.role === 'BRIGADIST' && row.userId && row.callSign && row.displayName) {
    principal.brigadist = { id: row.userId, callSign: row.callSign, displayName: row.displayName };
  }
  return principal;
}

function validationError(path: string, message: string): AppError {
  return new AppError('VALIDATION_FAILED', 'Datos inválidos', { errors: [{ path, message }] });
}
