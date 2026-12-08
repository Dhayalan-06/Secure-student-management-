# Semester results database setup

From the `backend` directory, apply both scripts to the PostgreSQL database configured in `backend/.env`. The core `students` table must already exist.

```sh
psql -U YOUR_DB_USERNAME -d YOUR_DB_NAME -f sql/semester-results.sql
psql -U YOUR_DB_USERNAME -d YOUR_DB_NAME -f sql/student-registration-number.sql
```

Apply `sql/semester-results.sql` again when upgrading an existing installation to
the Issue Results workflow. It creates `semester_marks` with `published` and `published_at`.
Marks that existed before this column are kept visible; newly saved marks start as
drafts and only an administrator can publish them. Apply this SQL before deploying
the updated API, because results queries now read those columns. The older imported
`student_marks` table is preserved.

The same script links imported subject codes to their departments and keeps the
historical marksheets intact. Where historical `student_marks.imported_internal_mark`
is empty, `sql/backfill-imported-internal-marks.sql` fills it once with random marks
from 0 to 40; existing values are never overwritten. New students enter internal
marks in Issue Results. Semester 8 subjects can be added by an administrator in
Issue Results because the imported catalogue contains only semesters 1 through 7.
New semester results use fixed maxima of 40 internal and 100 external. Only 60% of the
external mark is counted, so the weighted percentage is `internal + external * 0.6`
(for example 40 + 100 × 0.6 = 100). Subjects that were out of 80 are moved to 100, and
their saved external marks are rescaled × 1.25, by `npm run db:external-marks-100`.
SGPA and CGPA are credit-weighted grade-point averages (see `src/results/grading.ts`).

Existing student records initially have an empty registration number. An administrator assigns the institution-issued hall ticket or registration number when creating or editing a student. Leading zeroes are preserved. The API trims surrounding whitespace and stores letters in uppercase. Each assigned number is unique. Clearing it in the admin editor disables lookup for that record.

After sign-in, the Results section sends `POST /api/results/lookup` with the bearer token and a JSON body such as `{"registrationNumber":"CS/24-019"}`. It returns `student` and the student's published, graded `marks` across semesters. A valid number with no published marks yet returns an empty array. Student sessions can match only their own linked profile. Unmatched numbers and records belonging to another student produce the same 404 response. Admin and staff sessions can retrieve any assigned record. Direct mark listing, editing, and publishing routes are restricted to administrators.

Then restart the backend. The app supports semesters 1 through 8. Administrators can create subjects with a name, code, internal maximum, and semester exam maximum in Issue Results, then enter each student's marks as drafts and explicitly publish the semester. Subject codes must be unique. Student accounts can view only their own published results.

Grades are calculated from the combined marks as a percentage: O (90%+), A+ (80%+), A (70%+), B+ (60%+), B (50%+), C (40%+), and Fail (below 40%).
