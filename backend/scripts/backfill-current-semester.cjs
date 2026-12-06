// One-off, rerunnable fix for students.current_semester, which was left at 1 for every
// imported student. Each student moves to (highest released semester + 1), capped at 8.
// "Released" means a published semester_marks row or an imported student_marks row.
// It only ever raises current_semester, so later manual promotions are never undone.
// Usage: node scripts/backfill-current-semester.cjs [--check]   (--check reports and rolls back)
const path = require('node:path');
const { Client } = require('pg');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const host = process.env.DB_HOST || 'localhost';
if (!['localhost', '127.0.0.1', '::1'].includes(host)) {
  throw new Error('This backfill is restricted to the local PostgreSQL database.');
}

const TARGETS = `
  WITH released AS (
    SELECT st.id, st.department_id, st.current_semester AS current,
           GREATEST(
             COALESCE((SELECT MAX(m.sem_no) FROM student_marks m WHERE m.reg_no = st.registration_number), 0),
             COALESCE((SELECT MAX(sub.semester) FROM semester_marks sm JOIN subjects sub ON sub.id = sm.subject_id
                       WHERE sm.student_id = st.id AND sm.published = TRUE), 0)
           ) AS highest
    FROM students st
  )
  SELECT id, department_id, current, LEAST(highest + 1, 8) AS target FROM released`;

const distribution = (client) => client.query(
  'SELECT current_semester AS semester, COUNT(*)::int AS students FROM students GROUP BY 1 ORDER BY 1',
).then((r) => r.rows);

async function main() {
  const client = new Client({
    host,
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USERNAME || 'postgres',
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE || 'secure_student_db',
  });
  await client.connect();
  try {
    await client.query('BEGIN');
    const before = await distribution(client);
    const moved = await client.query(
      `WITH t AS (${TARGETS})
       UPDATE students st SET current_semester = t.target
       FROM t WHERE t.id = st.id AND st.current_semester < t.target
       RETURNING st.id, st.department_id AS "departmentId", t.current AS "from", t.target AS "to"`,
    );
    const groups = new Map();
    for (const row of moved.rows) {
      const key = `${row.departmentId}|${row.from}|${row.to}`;
      groups.set(key, (groups.get(key) ?? 0) + 1);
    }
    for (const [key, count] of groups) {
      const [departmentId, from, to] = key.split('|');
      await client.query(
        `INSERT INTO semester_promotions (department_id, from_semester, to_semester, student_count, source)
         VALUES ($1, $2, $3, $4, 'backfill')`,
        [departmentId === 'null' ? null : Number(departmentId), Number(from), Number(to), count],
      );
    }
    const after = await distribution(client);
    console.log('Before (semester: students):', before.map((r) => `${r.semester}: ${r.students}`).join(', '));
    console.log('After  (semester: students):', after.map((r) => `${r.semester}: ${r.students}`).join(', '));
    console.log(`Students moved: ${moved.rowCount}`);
    if (process.argv.includes('--check')) {
      await client.query('ROLLBACK');
      console.log('Dry run only: rolled back.');
    } else {
      await client.query('COMMIT');
      console.log('Current semesters updated.');
    }
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(`Current-semester backfill failed: ${error.code || error.name}`);
  process.exitCode = 1;
});
