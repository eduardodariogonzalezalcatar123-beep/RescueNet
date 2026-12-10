-- 0001: modelo de datos inicial (docs/05-modelo-er.md, E5).
-- Las migraciones se aplican en orden, cada una en su propia transacción
-- (backend/src/platform/migrations.ts, ADR-006). Nunca se editan una vez aplicadas:
-- los cambios van en una migración nueva.

-- ── auth (E5 §3.1, §3.3, §3.4) ──────────────────────────────────────────────

CREATE TABLE users (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  username      text        NOT NULL CHECK (char_length(username) BETWEEN 3 AND 32),
  display_name  text        NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 80),
  role          text        NOT NULL CHECK (role IN ('ADMIN', 'BRIGADIST')),
  -- Obligatorio para ADMIN; nulo para BRIGADIST, que entra por emparejamiento (ADR-004).
  password_hash text,
  active        boolean     NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_password_only_for_admin CHECK ((role = 'ADMIN') = (password_hash IS NOT NULL))
);
CREATE UNIQUE INDEX users_username_unique ON users (lower(username));

CREATE TABLE sessions (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Solo el hash SHA-256 del token; el token en claro lo tiene únicamente el cliente (D-10).
  token_hash   text        NOT NULL UNIQUE,
  user_id      uuid        REFERENCES users (id) ON DELETE RESTRICT,
  role         text        NOT NULL CHECK (role IN ('ADMIN', 'BRIGADIST', 'DISPLAY')),
  device_type  text        NOT NULL CHECK (device_type IN ('PHONE', 'WATCH', 'TV')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz NOT NULL DEFAULT now(),
  revoked_at   timestamptz,
  -- Cada rol usa su app (CU-01): ADMIN↔PHONE, BRIGADIST↔WATCH, DISPLAY↔TV.
  CONSTRAINT sessions_role_device CHECK (
    (role = 'ADMIN' AND device_type = 'PHONE') OR
    (role = 'BRIGADIST' AND device_type = 'WATCH') OR
    (role = 'DISPLAY' AND device_type = 'TV')
  ),
  -- Sin usuario solo la TV (DISPLAY).
  CONSTRAINT sessions_user_unless_display CHECK ((role = 'DISPLAY') = (user_id IS NULL))
);

-- ── personnel + tracking (E5 §3.2) ──────────────────────────────────────────

CREATE TABLE brigadists (
  user_id                 uuid        PRIMARY KEY REFERENCES users (id) ON DELETE RESTRICT,
  call_sign               text        NOT NULL UNIQUE CHECK (char_length(call_sign) BETWEEN 1 AND 16),
  availability            text        NOT NULL DEFAULT 'OFF_DUTY'
                                      CHECK (availability IN ('AVAILABLE', 'ON_MISSION', 'OFF_DUTY')),
  availability_changed_at timestamptz NOT NULL DEFAULT now(),
  version                 int         NOT NULL DEFAULT 1 CHECK (version >= 1),
  last_latitude           float8      CHECK (last_latitude BETWEEN -90 AND 90),
  last_longitude          float8      CHECK (last_longitude BETWEEN -180 AND 180),
  last_accuracy_m         float8      CHECK (last_accuracy_m >= 0),
  last_location_source    text        CHECK (last_location_source IN ('GPS', 'NETWORK', 'SIMULATED')),
  last_location_at        timestamptz,
  -- La última ubicación está completa o ausente, nunca a medias.
  CONSTRAINT brigadists_last_location_complete CHECK (
    (last_latitude IS NULL) = (last_longitude IS NULL) AND
    (last_latitude IS NULL) = (last_location_source IS NULL) AND
    (last_latitude IS NULL) = (last_location_at IS NULL)
  )
);

CREATE TABLE pairing_requests (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  code_hash        text        NOT NULL,
  -- Solo el dispositivo que inició el emparejamiento conoce el secreto (D-09).
  poll_secret_hash text        NOT NULL,
  device_type      text        NOT NULL CHECK (device_type IN ('WATCH', 'TV')),
  status           text        NOT NULL DEFAULT 'PENDING'
                               CHECK (status IN ('PENDING', 'APPROVED', 'CONSUMED', 'EXPIRED')),
  brigadist_id     uuid        REFERENCES brigadists (user_id) ON DELETE RESTRICT,
  approved_by      uuid        REFERENCES users (id) ON DELETE RESTRICT,
  session_id       uuid        REFERENCES sessions (id) ON DELETE RESTRICT,
  created_at       timestamptz NOT NULL DEFAULT now(),
  expires_at       timestamptz NOT NULL,
  -- El reloj se empareja con un brigadista concreto; la TV con ninguno.
  CONSTRAINT pairing_brigadist_only_for_watch CHECK (device_type = 'WATCH' OR brigadist_id IS NULL),
  CONSTRAINT pairing_approved_has_approver CHECK (
    status IN ('PENDING', 'EXPIRED') OR
    (approved_by IS NOT NULL AND (device_type = 'TV' OR brigadist_id IS NOT NULL))
  ),
  CONSTRAINT pairing_consumed_has_session CHECK ((status = 'CONSUMED') = (session_id IS NOT NULL))
);
-- Un código solo puede estar pendiente una vez a la vez.
CREATE UNIQUE INDEX pairing_pending_code_unique ON pairing_requests (code_hash) WHERE status = 'PENDING';

-- ── incidents + catálogos (E5 §3.5, §3.6, §4) ───────────────────────────────

CREATE TABLE incident_types (
  code     text PRIMARY KEY,
  label_es text NOT NULL
);

CREATE TABLE priority_levels (
  code      text PRIMARY KEY,
  rank      int  NOT NULL UNIQUE,
  label_es  text NOT NULL,
  -- Se define con la simbología (ADR-008 §3).
  color_hex text CHECK (color_hex ~ '^#[0-9A-Fa-f]{6}$')
);

-- Catálogos de E5 §3.5 (V-10, V-11). Son datos del modelo, no de la demo.
INSERT INTO incident_types (code, label_es) VALUES
  ('EMERGENCY', 'Emergencia'),
  ('ACCIDENT',  'Accidente'),
  ('FIRE',      'Incendio'),
  ('RISK',      'Situación de riesgo');

INSERT INTO priority_levels (code, rank, label_es) VALUES
  ('LOW',      1, 'Baja'),
  ('MEDIUM',   2, 'Media'),
  ('HIGH',     3, 'Alta'),
  ('CRITICAL', 4, 'Crítica');

-- Folio legible INC-000123 (D-02).
CREATE SEQUENCE incident_folio_seq;

CREATE TABLE incidents (
  -- Lo genera el cliente: reenviar el mismo id no crea un duplicado (D-01).
  id                 uuid        PRIMARY KEY,
  folio              text        NOT NULL UNIQUE
                                 DEFAULT 'INC-' || lpad(nextval('incident_folio_seq')::text, 6, '0'),
  type_code          text        NOT NULL REFERENCES incident_types (code) ON DELETE RESTRICT,
  priority_code      text        NOT NULL REFERENCES priority_levels (code) ON DELETE RESTRICT,
  description        text        NOT NULL CHECK (char_length(description) BETWEEN 1 AND 500),
  latitude           float8      NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude          float8      NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  location_reference text        CHECK (char_length(location_reference) <= 200),
  -- Las transiciones viven en la máquina de estados del módulo incidents (M-05);
  -- aquí solo se garantiza que el valor sea una de las 9 etapas.
  stage              text        NOT NULL DEFAULT 'REGISTERED' CHECK (stage IN (
                                   'REGISTERED', 'ASSIGNED', 'REJECTED', 'ACCEPTED', 'EN_ROUTE',
                                   'ON_SITE', 'CONTROLLED', 'CLOSED', 'CANCELLED')),
  stage_changed_at   timestamptz NOT NULL DEFAULT now(),
  version            int         NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_by         uuid        NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  created_at         timestamptz NOT NULL DEFAULT now()
);
-- Consulta más frecuente de la TV: los activos.
CREATE INDEX incidents_active ON incidents (created_at) WHERE stage NOT IN ('CLOSED', 'CANCELLED');

-- ── dispatch (E5 §3.7) ──────────────────────────────────────────────────────

CREATE TABLE assignments (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id      uuid        NOT NULL REFERENCES incidents (id) ON DELETE RESTRICT,
  brigadist_id     uuid        NOT NULL REFERENCES brigadists (user_id) ON DELETE RESTRICT,
  status           text        NOT NULL DEFAULT 'ACTIVE'
                               CHECK (status IN ('ACTIVE', 'REJECTED', 'CANCELLED', 'COMPLETED')),
  assigned_by      uuid        NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  assigned_at      timestamptz NOT NULL DEFAULT now(),
  accepted_at      timestamptz,
  ended_at         timestamptz,
  rejection_reason text        CHECK (rejection_reason IN ('BUSY', 'TOO_FAR', 'NO_EQUIPMENT', 'OTHER')),
  CONSTRAINT assignments_ended_iff_not_active CHECK ((status = 'ACTIVE') = (ended_at IS NULL)),
  CONSTRAINT assignments_reason_iff_rejected CHECK ((status = 'REJECTED') = (rejection_reason IS NOT NULL))
);
-- Red de seguridad de ADR-010: una asignación activa por incidente (V-02) y por brigadista (RF-13).
CREATE UNIQUE INDEX one_active_assignment_per_incident  ON assignments (incident_id)  WHERE status = 'ACTIVE';
CREATE UNIQUE INDEX one_active_assignment_per_brigadist ON assignments (brigadist_id) WHERE status = 'ACTIVE';

-- ── support (E5 §3.9) ───────────────────────────────────────────────────────

CREATE TABLE support_requests (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id     uuid        NOT NULL REFERENCES incidents (id) ON DELETE RESTRICT,
  assignment_id   uuid        NOT NULL REFERENCES assignments (id) ON DELETE RESTRICT,
  brigadist_id    uuid        NOT NULL REFERENCES brigadists (user_id) ON DELETE RESTRICT,
  support_type    text        NOT NULL CHECK (support_type IN ('MEDICAL', 'FIRE', 'SECURITY', 'STAFF', 'OTHER')),
  status          text        NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'RESOLVED')),
  latitude        float8      CHECK (latitude BETWEEN -90 AND 90),
  longitude       float8      CHECK (longitude BETWEEN -180 AND 180),
  created_at      timestamptz NOT NULL DEFAULT now(),
  resolved_at     timestamptz,
  resolved_by     uuid        REFERENCES users (id) ON DELETE RESTRICT,
  resolution_note text        CHECK (char_length(resolution_note) <= 500),
  CONSTRAINT support_location_complete CHECK ((latitude IS NULL) = (longitude IS NULL)),
  CONSTRAINT support_resolved_fields CHECK (
    (status = 'RESOLVED') = (resolved_at IS NOT NULL AND resolved_by IS NOT NULL) AND
    (status = 'RESOLVED' OR resolution_note IS NULL)
  )
);
-- Sin solicitudes pendientes duplicadas del mismo tipo (P-05).
CREATE UNIQUE INDEX one_pending_support_per_type
  ON support_requests (incident_id, support_type) WHERE status = 'PENDING';

-- ── audit: bitácora (E5 §3.8) ───────────────────────────────────────────────

CREATE TABLE incident_events (
  -- Define el orden de la bitácora.
  id                 bigint      PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  incident_id        uuid        NOT NULL REFERENCES incidents (id) ON DELETE RESTRICT,
  -- Hora del servidor (RF-62). now() es la hora de inicio de la transacción.
  occurred_at        timestamptz NOT NULL DEFAULT now(),
  event_type         text        NOT NULL CHECK (event_type IN (
                                   'INCIDENT_REGISTERED', 'INCIDENT_UPDATED', 'ASSIGNED', 'ACCEPTED',
                                   'REJECTED', 'STAGE_CHANGED', 'SUPPORT_REQUESTED', 'SUPPORT_RESOLVED',
                                   'NOTE_ADDED', 'CLOSED', 'CANCELLED')),
  from_stage         text,
  to_stage           text,
  actor_user_id      uuid        REFERENCES users (id) ON DELETE RESTRICT,
  actor_role         text        NOT NULL CHECK (actor_role IN ('ADMIN', 'BRIGADIST', 'SYSTEM')),
  device_type        text        CHECK (device_type IN ('PHONE', 'WATCH')),
  assignment_id      uuid        REFERENCES assignments (id) ON DELETE RESTRICT,
  support_request_id uuid        REFERENCES support_requests (id) ON DELETE RESTRICT,
  incident_version   int         NOT NULL CHECK (incident_version >= 1),
  details            jsonb,
  CONSTRAINT events_stage_pair CHECK ((from_stage IS NULL) = (to_stage IS NULL)),
  CONSTRAINT events_system_has_no_user CHECK ((actor_role = 'SYSTEM') = (actor_user_id IS NULL))
);
CREATE INDEX incident_events_by_incident ON incident_events (incident_id, id);
-- Tiempos de atención: primera entrada en cada etapa (E5 §5).
CREATE INDEX incident_events_by_stage ON incident_events (incident_id, to_stage) WHERE to_stage IS NOT NULL;

-- Solo agregar (RF-61), impuesto por la base de datos y no solo por el código (D-07).
CREATE FUNCTION forbid_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'incident_events es de solo agregar';
END $$ LANGUAGE plpgsql;

CREATE TRIGGER incident_events_append_only
  BEFORE UPDATE OR DELETE ON incident_events
  FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- ── tracking: recorrido (E5 §3.10) ──────────────────────────────────────────

CREATE TABLE location_points (
  id            bigint      PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  brigadist_id  uuid        NOT NULL REFERENCES brigadists (user_id) ON DELETE RESTRICT,
  -- Solo se guarda el recorrido durante una misión (D-06, privacidad RNF-09).
  assignment_id uuid        NOT NULL REFERENCES assignments (id) ON DELETE RESTRICT,
  latitude      float8      NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude     float8      NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  accuracy_m    float8      CHECK (accuracy_m >= 0),
  source        text        NOT NULL CHECK (source IN ('GPS', 'NETWORK', 'SIMULATED')),
  -- Hora del dispositivo, solo informativa; received_at es la del servidor (RF-62).
  recorded_at   timestamptz NOT NULL,
  received_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX location_points_by_assignment ON location_points (assignment_id, id);
