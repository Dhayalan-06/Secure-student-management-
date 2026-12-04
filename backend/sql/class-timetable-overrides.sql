-- Date-specific changes to a shared department timetable. Existing weeks are preserved.
CREATE TABLE IF NOT EXISTS class_timetable_overrides (
  department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  academic_session VARCHAR(7) NOT NULL,
  semester SMALLINT NOT NULL CHECK (semester BETWEEN 1 AND 8),
  class_date DATE NOT NULL,
  slots JSONB NOT NULL,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (department_id, academic_session, semester, class_date)
);
