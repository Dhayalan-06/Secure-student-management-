const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const host = process.env.DB_HOST || 'localhost';
if (!['localhost', '127.0.0.1', '::1'].includes(host)) {
  throw new Error('This migration is restricted to the local PostgreSQL database.');
}

// Academic rules build on the subjects, semester_marks and users tables.
const FILES = ['academic-rules.sql'];
const REQUIRED = {
  subjects: ['credits'],
  grade_scale: ['grade', 'min_percentage', 'grade_point', 'is_pass'],
  semester_marks: ['is_absent', 'entered_by'],
  academic_settings: ['minimum_attendance', 'condonation_minimum', 'enforce_attendance', 'enforce_fees', 'enforce_results'],
  attendance_sessions: ['subject_id', 'department_id', 'semester', 'attendance_date', 'period_no', 'marked_by', 'updated_by'],
  attendance_records: ['session_id', 'student_id', 'status'],
  attendance_audit: ['session_id', 'actor_id', 'action', 'before_data', 'after_data'],
  attendance_condonations: ['student_id', 'semester', 'reason', 'from_date', 'to_date', 'file_path', 'status', 'reviewed_by'],
  semester_promotions: ['department_id', 'from_semester', 'to_semester', 'student_count', 'source', 'promoted_by'],
};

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
    for (const file of FILES) {
      await client.query(fs.readFileSync(path.join(__dirname, '..', 'sql', file), 'utf8'));
    }
    const columns = await client.query(
      `SELECT table_name, column_name FROM information_schema.columns
       WHERE table_schema = current_schema() AND table_name = ANY($1)`,
      [Object.keys(REQUIRED)],
    );
    const present = new Set(columns.rows.map((r) => `${r.table_name}.${r.column_name}`));
    const missing = Object.entries(REQUIRED).flatMap(([table, names]) =>
      names.filter((n) => !present.has(`${table}.${n}`)).map((n) => `${table}.${n}`));
    if (missing.length) throw new Error(`Migration schema mismatch: ${missing.join(', ')}`);
    if (process.argv.includes('--check')) {
      await client.query('ROLLBACK');
      console.log('Academic-rules migration validated and rolled back.');
    } else {
      await client.query('COMMIT');
      console.log('Academic-rules migration applied.');
    }
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(`Academic-rules migration failed: ${error.message?.startsWith('Migration schema') ? error.message : error.code || error.name}`);
  process.exitCode = 1;
});
