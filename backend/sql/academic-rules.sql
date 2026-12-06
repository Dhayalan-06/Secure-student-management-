-- Academic rules: subject credits, the official grade scale, student attendance,
-- medical-certificate condonation and hall-ticket eligibility settings.
-- Additive and rerunnable: every statement is guarded, and no existing row is removed.

-- 1. Subject credits (needed for credit-weighted SGPA / CGPA).
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS credits NUMERIC(3,1);
-- First-run default guessed from the subject name (Anna University R2021 pattern).
-- Only rows without credits are touched, so admin edits survive reruns.
UPDATE subjects SET credits = CASE
    WHEN name ~* '(project|internship)' THEN 10
    WHEN name ~* '(heritage of tamils|tamils and technology)' THEN 1
    WHEN name ~* '(environmental sciences|human values|ethics)' THEN 2
    WHEN name ~* '(calculus|mathematics|numerical|transforms|probability|random processes|linear algebra|statistics|engineering graphics)' THEN 4
    ELSE 3
  END
WHERE credits IS NULL;
ALTER TABLE subjects ALTER COLUMN credits SET DEFAULT 3;
ALTER TABLE subjects ALTER COLUMN credits SET NOT NULL;
ALTER TABLE subjects DROP CONSTRAINT IF EXISTS subjects_credits_range_check;
ALTER TABLE subjects ADD CONSTRAINT subjects_credits_range_check CHECK (credits > 0 AND credits <= 20);

-- 2. Official marks-to-grade-point chart (Anna University R2021). Pass mark is 50.
CREATE TABLE IF NOT EXISTS grade_scale (
  grade VARCHAR(4) PRIMARY KEY,
  min_percentage NUMERIC(5,2) NOT NULL CHECK (min_percentage >= 0 AND min_percentage <= 100),
  grade_point SMALLINT NOT NULL CHECK (grade_point BETWEEN 0 AND 10),
  is_pass BOOLEAN NOT NULL,
  description VARCHAR(40) NOT NULL
);
INSERT INTO grade_scale (grade, min_percentage, grade_point, is_pass, description) VALUES
  ('O', 91, 10, TRUE, 'Outstanding'),
  ('A+', 81, 9, TRUE, 'Excellent'),
  ('A', 71, 8, TRUE, 'Very Good'),
  ('B+', 61, 7, TRUE, 'Good'),
  ('B', 56, 6, TRUE, 'Average'),
  ('C', 50, 5, TRUE, 'Satisfactory'),
  ('U', 0, 0, FALSE, 'Re-appearance')
ON CONFLICT (grade) DO NOTHING;

-- 3. Marks: absent flag and who entered the mark (staff enter, head/admin publish).
ALTER TABLE semester_marks ADD COLUMN IF NOT EXISTS is_absent BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE semester_marks ADD COLUMN IF NOT EXISTS entered_by INTEGER REFERENCES users(id) ON DELETE SET NULL;

-- 4. Institution-wide academic settings (one row).
CREATE TABLE IF NOT EXISTS academic_settings (
  singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
  minimum_attendance NUMERIC(5,2) NOT NULL DEFAULT 75 CHECK (minimum_attendance > 0 AND minimum_attendance <= 100),
  condonation_minimum NUMERIC(5,2) NOT NULL DEFAULT 60 CHECK (condonation_minimum >= 0 AND condonation_minimum <= 100),
  enforce_attendance BOOLEAN NOT NULL DEFAULT TRUE,
  enforce_fees BOOLEAN NOT NULL DEFAULT TRUE,
  enforce_results BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (condonation_minimum <= minimum_attendance)
);
INSERT INTO academic_settings (singleton) VALUES (TRUE) ON CONFLICT (singleton) DO NOTHING;

-- 5. Student attendance: one session per class period, one record per student.
CREATE TABLE IF NOT EXISTS attendance_sessions (
  id SERIAL PRIMARY KEY,
  subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  semester SMALLINT NOT NULL CHECK (semester BETWEEN 1 AND 8),
  attendance_date DATE NOT NULL,
  period_no SMALLINT NOT NULL CHECK (period_no BETWEEN 1 AND 8),
  marked_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Re-submitting the same subject/date/period updates the session instead of duplicating it,
-- and one class (department + semester) cannot have two subjects in the same period.
CREATE UNIQUE INDEX IF NOT EXISTS uq_attendance_sessions_subject_slot
  ON attendance_sessions (subject_id, attendance_date, period_no);
CREATE UNIQUE INDEX IF NOT EXISTS uq_attendance_sessions_class_slot
  ON attendance_sessions (department_id, semester, attendance_date, period_no);

CREATE TABLE IF NOT EXISTS attendance_records (
  id SERIAL PRIMARY KEY,
  session_id INTEGER NOT NULL REFERENCES attendance_sessions(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  status VARCHAR(10) NOT NULL CHECK (status IN ('present', 'absent')),
  UNIQUE (session_id, student_id)
);
CREATE INDEX IF NOT EXISTS idx_attendance_records_student ON attendance_records (student_id);

CREATE TABLE IF NOT EXISTS attendance_audit (
  id SERIAL PRIMARY KEY,
  session_id INTEGER REFERENCES attendance_sessions(id) ON DELETE SET NULL,
  actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action VARCHAR(20) NOT NULL CHECK (action IN ('create', 'update')),
  before_data JSONB,
  after_data JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Medical-certificate condonation (students between the condonation minimum and the minimum).
CREATE TABLE IF NOT EXISTS attendance_condonations (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  semester SMALLINT NOT NULL CHECK (semester BETWEEN 1 AND 8),
  reason TEXT NOT NULL,
  from_date DATE NOT NULL,
  to_date DATE NOT NULL,
  file_path VARCHAR(500) NOT NULL,
  original_filename VARCHAR(255) NOT NULL,
  status VARCHAR(10) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  review_note TEXT,
  reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (to_date >= from_date)
);
CREATE INDEX IF NOT EXISTS idx_attendance_condonations_student ON attendance_condonations (student_id, semester);

-- 7. Semester promotion log: who moved which class from one semester to the next.
CREATE TABLE IF NOT EXISTS semester_promotions (
  id SERIAL PRIMARY KEY,
  department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL,
  from_semester SMALLINT CHECK (from_semester BETWEEN 0 AND 8),
  to_semester SMALLINT NOT NULL CHECK (to_semester BETWEEN 1 AND 8),
  student_count INTEGER NOT NULL CHECK (student_count >= 0),
  source VARCHAR(20) NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'backfill')),
  promoted_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
