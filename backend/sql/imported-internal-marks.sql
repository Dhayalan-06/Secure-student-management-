ALTER TABLE public.student_marks
  ADD COLUMN IF NOT EXISTS imported_internal_mark smallint
  CHECK (imported_internal_mark BETWEEN 0 AND 100);
