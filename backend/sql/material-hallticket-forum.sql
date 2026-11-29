-- Material Forum (Course Notes, PYQ & Model Papers) and Hallticket Forum.
-- Purely additive: new columns get defaults, new tables use CREATE TABLE IF NOT EXISTS,
-- existing students/subjects/departments/users rows are never modified or deleted.

-- A student's semester was never tracked anywhere (only inferred from published results).
-- Material Forum and Hallticket Forum both need an authoritative value, so add one here.
-- Existing students default to semester 1 (editable by an admin afterwards); this never
-- removes or overwrites data that already existed.
ALTER TABLE students ADD COLUMN IF NOT EXISTS current_semester SMALLINT NOT NULL DEFAULT 1;
ALTER TABLE students DROP CONSTRAINT IF EXISTS students_current_semester_range_check;
ALTER TABLE students ADD CONSTRAINT students_current_semester_range_check CHECK (current_semester BETWEEN 1 AND 8);

-- Course Notes + PYQ & Model Papers share one table, distinguished by material_type.
-- paper_label holds a free-text year/session ("Nov 2025") or a model-paper number label;
-- it is only meaningful for pyq/model rows and is NULL for notes.
CREATE TABLE IF NOT EXISTS course_materials (
  id SERIAL PRIMARY KEY,
  subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  material_type VARCHAR(10) NOT NULL CHECK (material_type IN ('note', 'pyq', 'model')),
  title VARCHAR(200) NOT NULL,
  paper_label VARCHAR(120),
  file_path VARCHAR(500) NOT NULL,
  original_filename VARCHAR(255) NOT NULL,
  uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_course_materials_subject_type ON course_materials(subject_id, material_type);

-- An exam session scopes a hall-ticket run to one department + semester
-- (e.g. "Nov 2026 Semester 4 CSE End Semester Exams").
CREATE TABLE IF NOT EXISTS exam_sessions (
  id SERIAL PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  semester SMALLINT NOT NULL CHECK (semester BETWEEN 1 AND 8),
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_exam_sessions_department_semester ON exam_sessions(department_id, semester);

-- Per-subject exam date/time within a session. This is the authoritative source for
-- the dates/times printed on a hall ticket -- nothing is invented or inferred.
CREATE TABLE IF NOT EXISTS exam_session_subjects (
  id SERIAL PRIMARY KEY,
  exam_session_id INTEGER NOT NULL REFERENCES exam_sessions(id) ON DELETE CASCADE,
  subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  exam_date DATE NOT NULL,
  exam_time VARCHAR(20),
  UNIQUE (exam_session_id, subject_id)
);

-- Only one hall-ticket template is "live" at a time; admins can replace it (previous rows
-- are kept for history, but only the most recent counts as the active template).
CREATE TABLE IF NOT EXISTS hall_ticket_templates (
  id SERIAL PRIMARY KEY,
  file_path VARCHAR(500),
  original_filename VARCHAR(255),
  is_official BOOLEAN NOT NULL DEFAULT FALSE,
  uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One issued ticket per student per exam session. file_path is generated at issue time
-- from the exam session's subjects + the student's own record; deleting a student or an
-- exam session removes its tickets (there is no independent record worth keeping).
CREATE TABLE IF NOT EXISTS hall_tickets (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  exam_session_id INTEGER NOT NULL REFERENCES exam_sessions(id) ON DELETE CASCADE,
  file_path VARCHAR(500) NOT NULL,
  is_official BOOLEAN NOT NULL DEFAULT FALSE,
  issued_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, exam_session_id)
);
CREATE INDEX IF NOT EXISTS idx_hall_tickets_student ON hall_tickets(student_id);
