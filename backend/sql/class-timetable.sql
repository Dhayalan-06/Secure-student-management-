-- Class timetable: single table storing the full week as JSONB.
-- The days column holds a 6×8 array: days[d][p] where d=0 is Monday, p=0 is period 1.
-- A null slot is a free period; a slot object has {subject, teacher, type}.
-- Re-runnable: DROP + CREATE handles both first-run and re-migration.

DROP TABLE IF EXISTS class_timetables CASCADE;

CREATE TABLE class_timetables (
  id               SERIAL PRIMARY KEY,
  academic_session VARCHAR(7) NOT NULL
    CHECK (academic_session ~ '^[0-9]{4}-[0-9]{2}$'),
  department_id    INTEGER NOT NULL
    REFERENCES departments(id) ON DELETE RESTRICT,
  semester         SMALLINT NOT NULL CHECK (semester BETWEEN 1 AND 8),
  days             JSONB NOT NULL DEFAULT '[]',
  updated_by       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (academic_session, department_id, semester)
);

CREATE INDEX IF NOT EXISTS idx_class_timetables_dept_sem
  ON class_timetables (department_id, semester, academic_session DESC);
