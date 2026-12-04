-- Additive storage for a student's generated weekly timetable.
-- Apply once to the local PostgreSQL database; existing class timetables stay intact.
CREATE TABLE IF NOT EXISTS student_timetables (
  id BIGSERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  academic_session VARCHAR(7) NOT NULL
    CHECK (academic_session ~ '^[0-9]{4}-[0-9]{2}$'),
  semester SMALLINT NOT NULL CHECK (semester BETWEEN 1 AND 8),
  days JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, academic_session, semester)
);

CREATE TABLE IF NOT EXISTS student_timetable_overrides (
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  academic_session VARCHAR(7) NOT NULL,
  semester SMALLINT NOT NULL CHECK (semester BETWEEN 1 AND 8),
  class_date DATE NOT NULL,
  slots JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (student_id, academic_session, semester, class_date)
);
