CREATE TABLE IF NOT EXISTS subjects (
  id SERIAL PRIMARY KEY,
  semester SMALLINT NOT NULL,
  name VARCHAR(120) NOT NULL,
  code VARCHAR(30) NOT NULL,
  max_internal SMALLINT NOT NULL CHECK (max_internal > 0),
  max_semester SMALLINT NOT NULL CHECK (max_semester > 0),
  UNIQUE (semester, name)
);

ALTER TABLE subjects DROP CONSTRAINT IF EXISTS subjects_semester_check;
ALTER TABLE subjects DROP CONSTRAINT IF EXISTS subjects_semester_range_check;
ALTER TABLE subjects ADD CONSTRAINT subjects_semester_range_check CHECK (semester BETWEEN 1 AND 8);
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS code VARCHAR(30);
UPDATE subjects SET code = 'LEGACY-' || id::text WHERE code IS NULL;
ALTER TABLE subjects ALTER COLUMN code SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_subjects_code ON subjects(code);
-- Deduplicate any subjects that were accidentally added more than once for the same
-- semester and name. Keep the first-created row, repoint its marks onto it, then remove
-- the duplicates so the uniqueness index below can be created safely.
DO $$
DECLARE rec record;
BEGIN
  FOR rec IN
    SELECT s.id AS dup_id, MIN(s2.id) AS keep_id
    FROM subjects s
    JOIN subjects s2 ON s2.semester = s.semester AND s2.name = s.name AND s2.id < s.id
    GROUP BY s.id
  LOOP
    UPDATE semester_marks SET subject_id = rec.keep_id WHERE subject_id = rec.dup_id;
    DELETE FROM subjects WHERE id = rec.dup_id;
  END LOOP;
END $$;

-- Prevent duplicate subjects: the same subject name cannot exist twice in the same semester.
-- (CREATE TABLE IF NOT EXISTS above does not add constraints to pre-existing tables,
--  so this index enforces uniqueness for tables that were created before this migration ran.)
ALTER TABLE subjects DROP CONSTRAINT IF EXISTS subjects_semester_name_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_subjects_semester_name ON subjects(semester, name);

-- A subject can be shared by name across departments, but its marks belong to
-- a department-specific curriculum.
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS department_id INTEGER REFERENCES departments(id);
CREATE INDEX IF NOT EXISTS idx_subjects_department_semester ON subjects(department_id, semester);
UPDATE subjects s SET department_id = d.id FROM departments d
WHERE s.department_id IS NULL AND s.name = d.name AND s.code LIKE 'DEPT-%';

DO $$ BEGIN
  IF to_regclass('public.student_marks') IS NOT NULL THEN
    ALTER TABLE student_marks ADD COLUMN IF NOT EXISTS imported_internal_mark SMALLINT;
  END IF;
END $$;

-- Preserve imported marksheets. Seed only the subject catalogue from them.
DO $$ BEGIN
  IF to_regclass('public.student_marks') IS NOT NULL THEN
    INSERT INTO subjects (semester, name, code, department_id, max_internal, max_semester)
    SELECT m.sem_no, MIN(m.course_name),
           'IMP-D' || d.id || '-S' || m.sem_no || '-' || m.course_code,
           d.id, 40, 100
    FROM student_marks m JOIN departments d ON LOWER(d.name) = LOWER(m.dept)
    WHERE m.sem_no BETWEEN 1 AND 8 AND m.course_code IS NOT NULL
    GROUP BY d.id, m.sem_no, m.course_code
    ON CONFLICT (code) DO NOTHING;
  END IF;
END $$;

-- Keep the older imported student_marks table intact.
CREATE TABLE IF NOT EXISTS semester_marks (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  internal_mark SMALLINT NOT NULL CHECK (internal_mark >= 0),
  semester_mark SMALLINT NOT NULL CHECK (semester_mark >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, subject_id)
);

CREATE INDEX IF NOT EXISTS idx_semester_marks_student_id ON semester_marks(student_id);
UPDATE subjects SET max_internal = 40, max_semester = 100
WHERE code LIKE 'DEPT-%' AND NOT EXISTS (
  SELECT 1 FROM semester_marks sm WHERE sm.subject_id = subjects.id
);

-- Existing marks were visible before publication existed; keep those visible.
-- New marks start as drafts. This block only backfills when the column is first added.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'semester_marks' AND column_name = 'published') THEN
    ALTER TABLE semester_marks ADD COLUMN published BOOLEAN NOT NULL DEFAULT TRUE;
    ALTER TABLE semester_marks ALTER COLUMN published SET DEFAULT FALSE;
  END IF;
END $$;
ALTER TABLE semester_marks ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_semester_marks_published ON semester_marks(published);
