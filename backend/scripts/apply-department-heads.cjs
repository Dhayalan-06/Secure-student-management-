const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const host = process.env.DB_HOST || 'localhost';
if (!['localhost', '127.0.0.1', '::1'].includes(host)) {
  throw new Error('This migration is restricted to the local PostgreSQL database.');
}

// Order matters: RBAC tables first, then department-head accounts, then the discipline schema.
const FILES = ['rbac-migration.sql', 'department-head-accounts.sql', 'student-discipline.sql'];
const REQUIRED = {
  password_reset_tokens: ['purpose', 'created_by', 'used_at', 'token_hash', 'expires_at', 'used'],
  account_audit_log: ['actor_id', 'target_user_id', 'action', 'details'],
  student_suspensions: ['student_id', 'state', 'reason', 'starts_on', 'ends_on', 'created_by', 'updated_by'],
  student_conduct_events: ['student_id', 'score_change', 'reason', 'event_date', 'recorded_by'],
  student_discipline_audit: ['entity_type', 'entity_id', 'student_id', 'action', 'actor_id', 'before_data', 'after_data'],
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
      console.log('Department-head migrations validated and rolled back.');
    } else {
      await client.query('COMMIT');
      console.log('Department-head migrations applied.');
    }
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(`Department-head migration failed: ${error.message?.startsWith('Migration schema') ? error.message : error.code || error.name}`);
  process.exitCode = 1;
});
