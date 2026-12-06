-- Student suspension and conduct history schema (no UI/API yet). Additive, rerunnable. Local PostgreSQL only.
-- Authorization model for the future API (see assertDisciplineAccess in common/utils/dept-scope.ts):
--   admin: every department; department_head: only students whose students.department_id equals the
--   head's user_department_assignments.department_id (read from the database, never from the browser).
-- The student's department is always derived by joining students; it is deliberately not copied here.
-- Conduct score = base score + SUM(score_change) over student_conduct_events (history, never overwritten).

CREATE TABLE IF NOT EXISTS student_suspensions (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  state VARCHAR(12) NOT NULL DEFAULT 'active' CHECK (state IN ('scheduled', 'active', 'lifted', 'cancelled')),
  reason TEXT NOT NULL CHECK (BTRIM(reason) <> ''),
  starts_on DATE NOT NULL,
  ends_on DATE,
  created_by INTEGER NOT NULL REFERENCES users(id),
  updated_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (ends_on IS NULL OR ends_on >= starts_on)
);
CREATE INDEX IF NOT EXISTS idx_student_suspensions_student ON student_suspensions (student_id, starts_on DESC);

CREATE TABLE IF NOT EXISTS student_conduct_events (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  score_change INTEGER NOT NULL CHECK (score_change <> 0),
  reason TEXT NOT NULL CHECK (BTRIM(reason) <> ''),
  event_date DATE NOT NULL DEFAULT CURRENT_DATE,
  recorded_by INTEGER NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_student_conduct_events_student ON student_conduct_events (student_id, event_date DESC);

CREATE TABLE IF NOT EXISTS student_discipline_audit (
  id SERIAL PRIMARY KEY,
  entity_type VARCHAR(20) NOT NULL,
  entity_id INTEGER NOT NULL,
  student_id INTEGER NOT NULL,
  action VARCHAR(10) NOT NULL,
  actor_id INTEGER,
  before_data JSONB,
  after_data JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_student_discipline_audit_student ON student_discipline_audit (student_id, created_at DESC);

-- Audit every change at the database level so the trail survives any code path.
CREATE OR REPLACE FUNCTION trg_student_discipline_audit() RETURNS trigger AS $$
DECLARE
  rec JSONB;
  actor INTEGER;
BEGIN
  IF TG_OP = 'DELETE' THEN rec := to_jsonb(OLD); ELSE rec := to_jsonb(NEW); END IF;
  actor := COALESCE((rec->>'updated_by')::int, (rec->>'recorded_by')::int, (rec->>'created_by')::int);
  INSERT INTO student_discipline_audit (entity_type, entity_id, student_id, action, actor_id, before_data, after_data)
  VALUES (TG_ARGV[0], (rec->>'id')::int, (rec->>'student_id')::int, TG_OP, actor,
          CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE to_jsonb(OLD) END,
          CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE to_jsonb(NEW) END);
  RETURN NULL;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS student_suspensions_audit ON student_suspensions;
CREATE TRIGGER student_suspensions_audit
  AFTER INSERT OR UPDATE OR DELETE ON student_suspensions
  FOR EACH ROW EXECUTE FUNCTION trg_student_discipline_audit('suspension');

DROP TRIGGER IF EXISTS student_conduct_events_audit ON student_conduct_events;
CREATE TRIGGER student_conduct_events_audit
  AFTER INSERT ON student_conduct_events
  FOR EACH ROW EXECUTE FUNCTION trg_student_discipline_audit('conduct_event');

-- Conduct events are append-only: corrections are new compensating events.
CREATE OR REPLACE FUNCTION trg_student_conduct_append_only() RETURNS trigger AS $$
BEGIN
  -- Allow only the cascade that removes a student's own record.
  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM students WHERE id = OLD.student_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'student_conduct_events is append-only; record a new compensating event' USING ERRCODE = '23514';
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS student_conduct_events_append_only ON student_conduct_events;
CREATE TRIGGER student_conduct_events_append_only
  BEFORE UPDATE OR DELETE ON student_conduct_events
  FOR EACH ROW EXECUTE FUNCTION trg_student_conduct_append_only();
