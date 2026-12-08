-- External (end-semester) marks move from out of 80 to out of 100.
-- The weighted total stays internal (out of 40) + external scaled to 60, so with a
-- maximum of 100 it is: internal + external x 0.6.
--
-- Rerunnable: marks are rescaled only for subjects still at 80, and those subjects are
-- moved to 100 straight after, so a second run finds nothing to change.

-- 1. Rescale marks already entered out of 80 (x 1.25, rounded to whole marks).
UPDATE semester_marks sm
SET semester_mark = ROUND(sm.semester_mark * 1.25),
    updated_at = NOW()
FROM subjects sub
WHERE sub.id = sm.subject_id AND sub.max_semester = 80;

-- 2. Every subject still out of 80 is now out of 100.
UPDATE subjects SET max_semester = 100 WHERE max_semester = 80;

-- 3. New subjects default to 100.
ALTER TABLE subjects ALTER COLUMN max_semester SET DEFAULT 100;
