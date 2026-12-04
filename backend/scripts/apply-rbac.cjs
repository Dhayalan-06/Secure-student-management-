const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const host = process.env.DB_HOST || 'localhost';
if (!['localhost', '127.0.0.1', '::1'].includes(host)) {
  throw new Error('This migration is restricted to the local PostgreSQL database.');
}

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
    const sql = fs.readFileSync(path.join(__dirname, '..', 'sql', 'rbac-migration.sql'), 'utf8');
    await client.query('BEGIN');
    await client.query(sql);
    const required = {
      users: ['is_active'],
      user_department_assignments: ['user_id', 'department_id'],
      faculty_assignments: ['user_id', 'subject_id', 'section'],
      faculty_attendance: ['user_id', 'attendance_date', 'status', 'notes', 'recorded_by'],
      faculty_substitution_requests: ['requester_id', 'subject_id', 'class_date', 'reason', 'substitute_id', 'status', 'approved_by', 'updated_at'],
      substitution_audit: ['request_id', 'actor_id', 'action', 'notes'],
      password_reset_tokens: ['user_id', 'token_hash', 'expires_at', 'used'],
    };
    const columns = await client.query(
      `SELECT table_name, column_name FROM information_schema.columns
       WHERE table_schema = current_schema() AND table_name = ANY($1)`,
      [Object.keys(required)],
    );
    const present = new Set(columns.rows.map(({ table_name, column_name }) => `${table_name}.${column_name}`));
    const missing = Object.entries(required).flatMap(([table, names]) =>
      names.filter((name) => !present.has(`${table}.${name}`)).map((name) => `${table}.${name}`),
    );
    if (missing.length) throw new Error(`Migration schema mismatch: ${missing.join(', ')}`);
    if (process.argv.includes('--check')) {
      await client.query('ROLLBACK');
      console.log('Local RBAC migration validated and rolled back.');
    } else {
      await client.query('COMMIT');
      console.log('Local RBAC migration applied.');
    }
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  const reason = error.message?.startsWith('Migration schema mismatch:')
    ? error.message
    : error.code || error.name || 'unknown error';
  console.error(`RBAC migration failed: ${reason}`);
  process.exitCode = 1;
});
