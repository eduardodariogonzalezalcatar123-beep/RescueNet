import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App.tsx';
import type { RescueNetTv } from './app/App.tsx';
import { TvApp } from './app/tv-app.ts';
import { OperationsSession } from './app/operations-session.ts';
import { RescueNetApi } from './net/api.ts';
import { PairingFlow } from './session/pairing-flow.ts';
import { browserStorage, SessionStore } from './session/session-store.ts';
import './ui/tv.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('No se encontró el elemento #root en index.html');
}

// La lógica vive fuera de React (H6-C): se crea y arranca una sola vez, aunque StrictMode
// monte los componentes dos veces en desarrollo. Mismo origen que el servidor (ADR-009).
const api = new RescueNetApi();
const app: RescueNetTv = new TvApp({
  store: new SessionStore(browserStorage()),
  createPairing: (onGranted) => new PairingFlow(api, onGranted),
  createOperations: (token, onSessionLost) =>
    new OperationsSession({ token, onSessionLost, log: (message) => console.info(`[RescueNet] ${message}`) }),
});
app.start();

createRoot(rootElement).render(
  <StrictMode>
    <App app={app} />
  </StrictMode>,
);
