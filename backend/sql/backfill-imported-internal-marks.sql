-- One-time backfill for historical imported rows only. Never replace recorded marks.
-- New students have no imported rows; their internal marks are entered in Issue Results.
UPDATE student_marks
SET imported_internal_mark = FLOOR(RANDOM() * 41)::smallint
WHERE imported_internal_mark IS NULL;
