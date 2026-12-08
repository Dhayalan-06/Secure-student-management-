const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const host = process.env.DB_HOST || 'localhost';
if (!['localhost', '127.0.0.1', '::1'].includes(host)) {
  throw new Error('This migration is restricted to the local PostgreSQL database.');
}

// External marks move from out of 80 to out of 100 (counted as 60% of the total).
const FILE = 'external-marks-100.sql';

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
    await client.query(fs.readFileSync(path.join(__dirname, '..', 'sql', FILE), 'utf8'));
    const { rows: [left] } = await client.query('SELECT COUNT(*)::int AS count FROM subjects WHERE max_semester = 80');
    if (left.count) throw new Error(`Migration mismatch: ${left.count} subjects are still out of 80`);
    const { rows: [over] } = await client.query(
      `SELECT COUNT(*)::int AS count FROM semester_marks sm JOIN subjects sub ON sub.id = sm.subject_id
       WHERE sm.semester_mark > sub.max_semester`,
    );
    if (over.count) throw new Error(`Migration mismatch: ${over.count} marks exceed their subject maximum`);
    if (process.argv.includes('--check')) {
      await client.query('ROLLBACK');
      console.log('External-marks-100 migration validated and rolled back.');
    } else {
      await client.query('COMMIT');
      console.log('External-marks-100 migration applied.');
    }
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(`External-marks-100 migration failed: ${error.message?.startsWith('Migration mismatch') ? error.message : error.code || error.name}`);
  process.exitCode = 1;
});
