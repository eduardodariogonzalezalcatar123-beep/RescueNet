-- 0003: hora del DISPOSITIVO del último punto aceptado. POST /me/location ignora los
-- puntos con recordedAt anterior a este (docs/06 §4, contrato E6); E5 §3.2 solo
-- guardaba la hora del servidor (last_location_at). Aprobada en H2.4.
ALTER TABLE brigadists ADD COLUMN last_location_recorded_at timestamptz;
ALTER TABLE brigadists ADD CONSTRAINT brigadists_recorded_at_with_location
  CHECK ((last_location_recorded_at IS NULL) = (last_location_at IS NULL));
