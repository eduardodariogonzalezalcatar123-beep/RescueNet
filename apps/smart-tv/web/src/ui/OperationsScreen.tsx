import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { OperationsSession } from '../app/operations-session.ts';
import type { SyncStatus } from '../sync/operations-sync.ts';
import { BRIGADIST_COLORS } from '../operations/map-view.ts';
import { boardRows, formatChrono, Labels, mapPoints, unitsSummary, visibleRows } from '../operations/view.ts';
import type { BoardRow, UnitsSummary } from '../operations/view.ts';
import { alertBorders, alertStrip, MAX_STRIP_ALERTS } from '../operations/alerts.ts';
import type { StripAlert } from '../operations/alerts.ts';
import { useSubscription } from './use-subscription.ts';
import { useServerNow } from './use-server-now.ts';
import { Frame } from './Frame.tsx';
import { OpsMap } from './OpsMap.tsx';

/** Filas del tablero antes de medir; luego se ajusta a las que caben sin desplazamiento (H6-F). */
const INITIAL_BOARD_ROWS = 4;

/** Estado de la conexión en palabras (sin colores como único indicador). */
export function statusLabel(status: SyncStatus): string {
  switch (status.kind) {
    case 'live':
      return 'En vivo';
    case 'syncing':
      return 'Sincronizando…';
    case 'offline':
      return 'Sin conexión: reintentando';
    case 'retrying':
      return 'Reintentando la carga…';
    case 'session-lost':
      return 'Sesión cerrada';
    case 'rejected':
      return 'El servidor rechazó la conexión';
  }
}

/** Alto reservado para "y N más". */
const MORE_LINE_PX = 30;

const clockFormat = new Intl.DateTimeFormat('es-MX', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

/** Centro de operaciones (H6-F): mapa, tablero de activos y unidades. Sin interacción (RNF-12). */
export function OperationsScreen({ operations }: { operations: OperationsSession }) {
  const view = useSubscription((listener) => operations.sync.subscribe(listener), () => operations.sync.view);
  const catalogs = useSubscription((listener) => operations.subscribe(listener), () => operations.catalogs);
  const now = useServerNow(operations.sync.clock);
  const labels = useMemo(() => new Labels(catalogs), [catalogs]);
  const data = view.data;

  const status = (
    <>
      <span className="band-clock">{clockFormat.format(now)}</span>
      <span className={`status status-${view.status.kind}`}>{statusLabel(view.status)}</span>
    </>
  );

  if (!data) {
    return (
      <Frame status={status}>
        <p className="loading">Cargando la operación…</p>
      </Frame>
    );
  }

  const rows = boardRows(data, labels, now);
  const points = mapPoints(data, labels, now);
  const alerts = alertStrip(data, operations.alerts.recent(now), labels);
  return (
    <Frame status={status}>
      <div className="ops">
        <section className="ops-map-area">
          <OpsMap points={points} area={catalogs?.mapDefaults} />
          <MapLegend />
        </section>
        <section className="ops-side">
          <AlertStrip alerts={alerts} />
          <Board rows={rows} borders={alertBorders(alerts)} />
          <Units summary={unitsSummary(data, now)} />
        </section>
      </div>
    </Frame>
  );
}

/** RF-56: alertas activas encima del tablero, sin parpadeo (RNF-12). Nada si no hay. */
function AlertStrip({ alerts }: { alerts: readonly StripAlert[] }) {
  if (alerts.length === 0) return null;
  const { rows: shown, hidden } = visibleRows(alerts, MAX_STRIP_ALERTS);
  return (
    <div className="alerts" role="status">
      <h2>
        Alertas <span className="count">{alerts.length}</span>
      </h2>
      <ul>
        {shown.map((alert) => (
          <li key={alert.key} className="alert" style={{ borderLeftColor: alert.color }}>
            <strong style={{ color: alert.color }}>{alert.tag}</strong> {alert.text}
          </li>
        ))}
      </ul>
      {hidden > 0 && <p className="alerts-more">y {hidden} más</p>}
    </div>
  );
}

function Board({ rows, borders }: { rows: readonly BoardRow[]; borders: ReadonlyMap<string, string> }) {
  const board = useRef<HTMLDivElement>(null);
  const [maxRows, setMaxRows] = useState(INITIAL_BOARD_ROWS);
  const { rows: shown, hidden } = visibleRows(rows, maxRows);

  // Cuántas filas caben, medido en pantalla: la fuente del WebView de la TV puede ser otra.
  useLayoutEffect(() => {
    const element = board.current;
    if (!element) return;
    const measure = () => {
      const list = element.querySelector('ol');
      const row = list?.firstElementChild;
      if (!list || !row) return;
      const rowHeight = row.getBoundingClientRect().height;
      const room = element.getBoundingClientRect().bottom - list.getBoundingClientRect().top - MORE_LINE_PX;
      const fits = Math.max(1, Math.floor(room / rowHeight));
      setMaxRows((current) => (current === fits ? current : fits));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [rows.length > 0]);

  return (
    <div className="board" ref={board}>
      <h2>
        Incidentes activos <span className="count">{rows.length}</span>
      </h2>
      {rows.length === 0 && <p className="board-empty">Sin incidentes activos</p>}
      <ol>
        {shown.map((row) => (
          <li
            key={row.id}
            className={`board-row${row.needsReassignment ? ' board-row-rejected' : ''}${borders.has(row.id) ? ' board-row-alert' : ''}`}
            style={borders.has(row.id) ? { outlineColor: borders.get(row.id) } : undefined}
          >
            <span className="priority-bar" style={{ background: row.priorityColor }} />
            <div className="board-main">
              <div className="board-line">
                <strong>{row.folio}</strong>
                <span className="priority-label">{row.priority}</span>
                <span className="chrono" title="Tiempo en la etapa">
                  {formatChrono(row.secondsInStage)}
                </span>
              </div>
              <div className="board-line board-sub">
                <span>{row.type}</span>
                <span className="call-sign">{row.callSign ?? 'Sin asignar'}</span>
                <span className="chrono total" title="Tiempo total">
                  total {formatChrono(row.secondsTotal)}
                </span>
              </div>
              <div className="board-line">
                <span className="stage">{row.stage}</span>
                {row.pendingSupport > 0 && <span className="support">Apoyo pendiente: {row.pendingSupport}</span>}
              </div>
            </div>
          </li>
        ))}
      </ol>
      {hidden > 0 && <p className="board-more">y {hidden} más</p>}
    </div>
  );
}

function Units({ summary }: { summary: UnitsSummary }) {
  const { counts, available, offlineInService } = summary;
  return (
    <div className="units">
      <h2>Unidades</h2>
      <p className="units-line">
        <span>
          Disponibles <strong>{counts.AVAILABLE}</strong>
        </span>
        {available.map((unit) => (
          <span key={unit.id} className={unit.online ? 'unit' : 'unit unit-offline'}>
            {unit.online ? unit.callSign : `${unit.callSign} sin conexión`}
          </span>
        ))}
      </p>
      <p className="units-line">
        <span>
          En misión <strong>{counts.ON_MISSION}</strong>
        </span>
        <span>
          Fuera de servicio <strong>{counts.OFF_DUTY}</strong>
        </span>
      </p>
      {offlineInService > 0 && <p className="offline">En servicio sin conexión: {offlineInService}</p>}
    </div>
  );
}

function MapLegend() {
  return (
    <div className="map-legend">
      <span>
        <i className="dot dot-incident" /> Incidente (por prioridad)
      </span>
      <span>
        <i className="dot" style={{ background: BRIGADIST_COLORS.AVAILABLE }} /> Disponible
      </span>
      <span>
        <i className="dot" style={{ background: BRIGADIST_COLORS.ON_MISSION }} /> En misión
      </span>
    </div>
  );
}
