// Tipos primitivos comunes del contrato (docs/api/openapi.yaml, components.schemas).
//
// Esta carpeta NO es un paquete npm (docs/09 §A.3): el backend la importa con
// rutas relativas y extensión .ts, y la TV web con el alias "@contracts" de Vite.
// Solo se admite sintaxis TypeScript borrable (ADR-005): nada de enum ni namespace.
import { z } from 'zod';

/** Fecha ISO 8601 en UTC, asignada por el servidor (RF-62). */
export const Timestamp = z.iso.datetime();
export type Timestamp = z.infer<typeof Timestamp>;

export const Uuid = z.uuid();
export type Uuid = z.infer<typeof Uuid>;

export const Role = z.enum(['ADMIN', 'BRIGADIST', 'DISPLAY']);
export type Role = z.infer<typeof Role>;

export const DeviceType = z.enum(['PHONE', 'WATCH', 'TV']);
export type DeviceType = z.infer<typeof DeviceType>;

/** Etapas del incidente (E5 §4). */
export const Stage = z.enum([
  'REGISTERED', 'ASSIGNED', 'REJECTED', 'ACCEPTED', 'EN_ROUTE', 'ON_SITE', 'CONTROLLED', 'CLOSED', 'CANCELLED',
]);
export type Stage = z.infer<typeof Stage>;

export const PriorityCode = z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);
export type PriorityCode = z.infer<typeof PriorityCode>;

export const RejectionReason = z.enum(['BUSY', 'TOO_FAR', 'NO_EQUIPMENT', 'OTHER']);
export type RejectionReason = z.infer<typeof RejectionReason>;

export const SupportType = z.enum(['MEDICAL', 'FIRE', 'SECURITY', 'STAFF', 'OTHER']);
export type SupportType = z.infer<typeof SupportType>;
