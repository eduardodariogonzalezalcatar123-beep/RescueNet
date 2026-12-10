import { useEffect, useState } from 'react';
import type { ServerClock } from '../sync/server-clock.ts';

/**
 * Hora del servidor que avanza sola cada `everyMs`: mueve los cronómetros (RF-53) y
 * recalcula "sin conexión" (H6-D), que no tiene evento propio.
 */
export function useServerNow(clock: ServerClock, everyMs = 1_000): number {
  const [now, setNow] = useState(() => clock.nowMs());
  useEffect(() => {
    const timer = setInterval(() => setNow(clock.nowMs()), everyMs);
    return () => clearInterval(timer);
  }, [clock, everyMs]);
  return now;
}
