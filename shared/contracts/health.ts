// GET /api/v1/health (docs/api/openapi.yaml, paths./health).
import { z } from 'zod';
import { Timestamp } from './common.ts';

export const HealthResponse = z.object({
  status: z.literal('ok'),
  serverTime: Timestamp,
});
export type HealthResponse = z.infer<typeof HealthResponse>;
