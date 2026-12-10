import type { ReactNode } from 'react';

/** Marco de todas las pantallas: el aviso de simulación siempre visible (CLAUDE.md §9). */
export function Frame({ status, children }: { status?: ReactNode; children: ReactNode }) {
  return (
    <div className="frame">
      <header className="band">
        <span className="band-notice">SIMULACIÓN: no contacta servicios de emergencia reales</span>
        <span className="band-title">RescueNet</span>
        {status && <span className="band-status">{status}</span>}
      </header>
      <main className="content">{children}</main>
    </div>
  );
}
