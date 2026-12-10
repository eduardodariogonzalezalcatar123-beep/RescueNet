// API pública del módulo realtime (docs/03, docs/07).
export { createRealtime, roomsFor, SUPPORTED_PROTOCOL } from './server.ts';
export type { HandshakeErrorCode, RealtimeOptions } from './server.ts';
export { routeFact } from './fact-router.ts';
export type { Emission } from './fact-router.ts';
