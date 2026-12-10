// API pública del módulo auth (docs/03, docs/09 §A.1).
export { AuthService } from './service.ts';
export type { AuthServiceOptions } from './service.ts';
export { createAuthRouter, principalOf, requireSession } from './routes.ts';
