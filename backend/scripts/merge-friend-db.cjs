// One-time, staging-only merge. Run from backend after restoring both source databases.
// Never point this script at secure_student_db: the destination is hard-coded below.
require('dotenv').config();
const { Client } = require('pg');

const DESTINATION = 'secure_student_merged_test';
const SOURCE = 'friend_import_test';
const connection = {
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 5432),
  user: process.env.DB_USERNAME || 'postgres',
  password: process.env.DB_PASSWORD,
};

const key = (value) => String(value || '').trim().toLowerCase();
const client = (database) => new Client({ ...connection, database });

async function main() {
  const target = client(DESTINATION);
  const friend = client(SOURCE);
  await target.connect();
  await friend.connect();
  try {
    const targetStudents = await target.query('SELECT id, email, registration_number FROM students');
    const targetDepartments = await target.query('SELECT id, name FROM departments');
    const friendStudents = await friend.query('SELECT id, name, email, age, user_id, department_id, registration_number FROM students ORDER BY id');
    const friendDepartments = await friend.query('SELECT id, name FROM departments');
    const friendMarks = await friend.query('SELECT id, reg_no, name, email, dept, sem_no, course_name, course_code, marks, internal_marks FROM student_marks ORDER BY id');
    const friendSubjects = await friend.query('SELECT dept, sem_no, course_code, MIN(course_name) AS name FROM student_marks GROUP BY dept, sem_no, course_code');

    const targetByReg = new Map(targetStudents.rows.map((s) => [key(s.registration_number), s]));
    const targetByEmail = new Map(targetStudents.rows.map((s) => [key(s.email), s]));
    const departmentByName = new Map(targetDepartments.rows.map((d) => [key(d.name), d.id]));
    const friendDepartmentById = new Map(friendDepartments.rows.map((d) => [d.id, d.name]));
    const mapped = friendStudents.rows.map((s) => {
      const byReg = targetByReg.get(key(s.registration_number));
      const byEmail = targetByEmail.get(key(s.email));
      if (byReg?.id !== byEmail?.id || Boolean(byReg) !== Boolean(byEmail)) {
        throw new Error(`Identity conflict for friend student ID ${s.id}`);
      }
      const departmentId = departmentByName.get(key(friendDepartmentById.get(s.department_id)));
      if (!departmentId) throw new Error(`Unknown department for friend student ID ${s.id}`);
      return { name: s.name, email: s.email, age: s.age, registration_number: s.registration_number, department_id: departmentId };
    });
    if (mapped.length !== 1261 || friendMarks.rows.length !== 52521 || targetStudents.rows.length !== 668) {
      throw new Error('Source counts changed since review; stop and reconcile before merging.');
    }
    const friendRegs = mapped.map((s) => s.registration_number);
    const source = JSON.stringify(mapped);

    await target.query('BEGIN');
    try {
      const updated = await target.query(`
        UPDATE students s SET name = f.name, age = f.age, department_id = f.department_id
        FROM jsonb_to_recordset($1::jsonb) AS f(name text, email text, age int, registration_number text, department_id int)
        WHERE s.registration_number = f.registration_number AND LOWER(s.email) = LOWER(f.email)
      `, [source]);
      const inserted = await target.query(`
        INSERT INTO students (name, email, age, registration_number, department_id, cgpa, current_semester)
        SELECT f.name, f.email, f.age, f.registration_number, f.department_id, 0, 1
        FROM jsonb_to_recordset($1::jsonb) AS f(name text, email text, age int, registration_number text, department_id int)
        WHERE NOT EXISTS (SELECT 1 FROM students s WHERE s.registration_number = f.registration_number)
      `, [source]);
      if (updated.rowCount !== 661 || inserted.rowCount !== 600) throw new Error('Unexpected student match count');

      // Published modern rows override historical sheets in ResultsService. The friend
      // marks are authoritative for matching students, so remove those staged rows.
      const superseded = await target.query(`
        DELETE FROM semester_marks sm USING students s
        WHERE sm.student_id = s.id AND s.registration_number = ANY($1::text[])
      `, [friendRegs]);

      // This table has no dependent foreign keys. Replace its old imported scores
      // with the friend's complete set, mapping the renamed internal-mark column.
      await target.query('TRUNCATE TABLE student_marks RESTART IDENTITY');
      for (let i = 0; i < friendMarks.rows.length; i += 400) {
        const batch = friendMarks.rows.slice(i, i + 400).map((m) => ({
          id: m.id, reg_no: m.reg_no, name: m.name, email: m.email, dept: m.dept,
          sem_no: m.sem_no, course_name: m.course_name, course_code: m.course_code,
          marks: m.marks, imported_internal_mark: m.internal_marks,
        }));
        await target.query(`
          INSERT INTO student_marks (id, reg_no, name, email, dept, sem_no, course_name, course_code, marks, imported_internal_mark)
          SELECT id, reg_no, name, email, dept, sem_no, course_name, course_code, marks, imported_internal_mark
          FROM jsonb_to_recordset($1::jsonb) AS m(id bigint, reg_no text, name text, email text,
            dept text, sem_no smallint, course_name text, course_code text, marks smallint, imported_internal_mark smallint)
        `, [JSON.stringify(batch)]);
      }
      await target.query("SELECT setval(pg_get_serial_sequence('student_marks', 'id'), (SELECT MAX(id) FROM student_marks), true)");

      // Add historical subject codes absent from the current catalogue. The suffix
      // avoids the existing unique (semester, name) constraint across departments.
      const existingCodes = new Set((await target.query('SELECT code FROM subjects')).rows.map((s) => s.code));
      let addedSubjects = 0;
      for (const row of friendSubjects.rows) {
        const departmentId = departmentByName.get(key(row.dept));
        if (!departmentId) throw new Error(`Unknown marks department ${row.dept}`);
        const code = `IMP-D${departmentId}-S${row.sem_no}-${row.course_code}`;
        if (existingCodes.has(code)) continue;
        await target.query(`
          INSERT INTO subjects (semester, name, code, department_id, max_internal, max_semester)
          VALUES ($1, $2, $3, $4, 40, 80)
        `, [row.sem_no, `${row.name} (${row.dept})`, code, departmentId]);
        existingCodes.add(code);
        addedSubjects++;
      }
      await target.query('COMMIT');
      console.log(JSON.stringify({ destination: DESTINATION, studentsUpdated: updated.rowCount,
        studentsAdded: inserted.rowCount, historicalMarksImported: friendMarks.rows.length,
        modernMarksSuperseded: superseded.rowCount, subjectsAdded: addedSubjects }));
    } catch (error) {
      await target.query('ROLLBACK');
      throw error;
    }
  } finally {
    await target.end();
    await friend.end();
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
