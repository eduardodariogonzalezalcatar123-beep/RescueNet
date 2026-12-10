// Acceso y emparejamiento (docs/api/openapi.yaml: /auth/*, /me, /pairing*; ADR-004).
import { z } from 'zod';
import { DeviceType, Role, Timestamp, Uuid } from './common.ts';

export const LoginRequest = z.strictObject({
  username: z.string().min(3).max(32),
  password: z.string().min(8).max(128),
});
export type LoginRequest = z.infer<typeof LoginRequest>;

/** Referencia a un brigadista. `displayName` se omite para la TV (RNF-09, R-05). */
export const BrigadistRef = z.object({
  id: Uuid,
  callSign: z.string(),
  displayName: z.string().optional(),
});
export type BrigadistRef = z.infer<typeof BrigadistRef>;

/** Quién es la sesión actual (GET /me). */
export const Principal = z.object({
  sessionId: Uuid,
  role: Role,
  deviceType: DeviceType,
  /** Ausente para DISPLAY. */
  user: z.object({ id: Uuid, displayName: z.string() }).optional(),
  brigadist: BrigadistRef.optional(),
});
export type Principal = z.infer<typeof Principal>;

export const SessionGrant = z.object({
  /** Token opaco; se entrega una sola vez y el servidor solo guarda su hash (D-10). */
  token: z.string(),
  principal: Principal,
});
export type SessionGrant = z.infer<typeof SessionGrant>;

export const PairingDeviceType = z.enum(['WATCH', 'TV']);
export type PairingDeviceType = z.infer<typeof PairingDeviceType>;

export const PairingCreateRequest = z.strictObject({ deviceType: PairingDeviceType });
export type PairingCreateRequest = z.infer<typeof PairingCreateRequest>;

export const PairingCode = z.string().regex(/^[0-9]{6}$/);

export const PairingCreated = z.object({
  pairingId: Uuid,
  code: PairingCode,
  pollSecret: z.string().min(32),
  expiresAt: Timestamp,
});
export type PairingCreated = z.infer<typeof PairingCreated>;

export const PairingClaimRequest = z.strictObject({ pollSecret: z.string() });
export type PairingClaimRequest = z.infer<typeof PairingClaimRequest>;

/** 202: todavía sin aprobar. */
export const PairingPending = z.object({ status: z.literal('PENDING'), expiresAt: Timestamp });
export type PairingPending = z.infer<typeof PairingPending>;

/** Para WATCH es obligatorio `brigadistId`; para TV debe omitirse. */
export const PairingApproveRequest = z.strictObject({ code: PairingCode, brigadistId: Uuid.optional() });
export type PairingApproveRequest = z.infer<typeof PairingApproveRequest>;

export const PairingApproved = z.object({
  pairingId: Uuid,
  deviceType: PairingDeviceType,
  brigadist: BrigadistRef.optional(),
});
export type PairingApproved = z.infer<typeof PairingApproved>;
