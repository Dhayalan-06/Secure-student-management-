-- RBAC migration: additive only, no destructive changes.
-- Apply once to the local PostgreSQL database.

-- 1. Add is_active to users
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

-- 2. Department assignment: one row per dept-scoped user (dept_head or staff)
CREATE TABLE IF NOT EXISTS user_department_assignments (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id)
);

-- 3. Faculty assignments to subjects/classes
CREATE TABLE IF NOT EXISTS faculty_assignments (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  section VARCHAR(30),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, subject_id)
);
ALTER TABLE faculty_assignments ADD COLUMN IF NOT EXISTS section VARCHAR(30);
-- Older local schemas required these fields, while the current API derives
-- department and semester from the subject and does not submit a session.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'faculty_assignments' AND column_name = 'department_id') THEN
    ALTER TABLE faculty_assignments ALTER COLUMN department_id DROP NOT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'faculty_assignments' AND column_name = 'semester') THEN
    ALTER TABLE faculty_assignments ALTER COLUMN semester DROP NOT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'faculty_assignments' AND column_name = 'academic_session') THEN
    ALTER TABLE faculty_assignments ALTER COLUMN academic_session DROP NOT NULL;
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS uq_faculty_assignments_user_subject ON faculty_assignments (user_id, subject_id);

-- 4. Faculty attendance
CREATE TABLE IF NOT EXISTS faculty_attendance (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  attendance_date DATE NOT NULL,
  status VARCHAR(10) NOT NULL CHECK (status IN ('present', 'absent', 'half_day')),
  notes TEXT,
  recorded_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, attendance_date)
);
ALTER TABLE faculty_attendance ADD COLUMN IF NOT EXISTS notes TEXT;
ALTER TABLE faculty_attendance ADD COLUMN IF NOT EXISTS recorded_by INTEGER REFERENCES users(id);
ALTER TABLE faculty_attendance DROP CONSTRAINT IF EXISTS faculty_attendance_status_check;
ALTER TABLE faculty_attendance ADD CONSTRAINT faculty_attendance_status_check CHECK (status IN ('present', 'absent', 'half_day'));

-- 5. Faculty substitution requests
CREATE TABLE IF NOT EXISTS faculty_substitution_requests (
  id SERIAL PRIMARY KEY,
  requester_id INTEGER NOT NULL REFERENCES users(id),
  subject_id INTEGER NOT NULL REFERENCES subjects(id),
  class_date DATE NOT NULL,
  reason TEXT,
  substitute_id INTEGER REFERENCES users(id),
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  approved_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE faculty_substitution_requests ADD COLUMN IF NOT EXISTS requester_id INTEGER REFERENCES users(id);
ALTER TABLE faculty_substitution_requests ADD COLUMN IF NOT EXISTS subject_id INTEGER REFERENCES subjects(id);
ALTER TABLE faculty_substitution_requests ADD COLUMN IF NOT EXISTS class_date DATE;
ALTER TABLE faculty_substitution_requests ADD COLUMN IF NOT EXISTS reason TEXT;
ALTER TABLE faculty_substitution_requests ADD COLUMN IF NOT EXISTS substitute_id INTEGER REFERENCES users(id);
ALTER TABLE faculty_substitution_requests ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'faculty_substitution_requests' AND column_name = 'absent_faculty_id') THEN
    ALTER TABLE faculty_substitution_requests ALTER COLUMN absent_faculty_id DROP NOT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'faculty_substitution_requests' AND column_name = 'attendance_id') THEN
    ALTER TABLE faculty_substitution_requests ALTER COLUMN attendance_id DROP NOT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'faculty_substitution_requests' AND column_name = 'department_id') THEN
    ALTER TABLE faculty_substitution_requests ALTER COLUMN department_id DROP NOT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'faculty_substitution_requests' AND column_name = 'semester') THEN
    ALTER TABLE faculty_substitution_requests ALTER COLUMN semester DROP NOT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'faculty_substitution_requests' AND column_name = 'academic_session') THEN
    ALTER TABLE faculty_substitution_requests ALTER COLUMN academic_session DROP NOT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'faculty_substitution_requests' AND column_name = 'substitution_date') THEN
    ALTER TABLE faculty_substitution_requests ALTER COLUMN substitution_date DROP NOT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'faculty_substitution_requests' AND column_name = 'period_index') THEN
    ALTER TABLE faculty_substitution_requests ALTER COLUMN period_index DROP NOT NULL;
  END IF;
END $$;

-- 6. Substitution audit log
CREATE TABLE IF NOT EXISTS substitution_audit (
  id SERIAL PRIMARY KEY,
  request_id INTEGER NOT NULL REFERENCES faculty_substitution_requests(id),
  actor_id INTEGER NOT NULL REFERENCES users(id),
  action VARCHAR(20) NOT NULL CHECK (action IN ('approved', 'rejected')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE substitution_audit ADD COLUMN IF NOT EXISTS actor_id INTEGER REFERENCES users(id);
ALTER TABLE substitution_audit ADD COLUMN IF NOT EXISTS action VARCHAR(20);
ALTER TABLE substitution_audit ADD COLUMN IF NOT EXISTS notes TEXT;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'substitution_audit' AND column_name = 'original_faculty_id') THEN
    ALTER TABLE substitution_audit ALTER COLUMN original_faculty_id DROP NOT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'substitution_audit' AND column_name = 'outcome') THEN
    ALTER TABLE substitution_audit ALTER COLUMN outcome DROP NOT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'substitution_audit' AND column_name = 'approver_id') THEN
    ALTER TABLE substitution_audit ALTER COLUMN approver_id DROP NOT NULL;
  END IF;
END $$;

-- 7. Password reset tokens
CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash VARCHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
