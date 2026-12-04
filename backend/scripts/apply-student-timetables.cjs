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
    const sql = fs.readFileSync(path.join(__dirname, '..', 'sql', 'student-timetables.sql'), 'utf8');
    await client.query(sql);
    console.log('Local student timetable table is ready.');
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(`Student timetable migration failed: ${error.code || error.name || 'unknown error'}${error.message ? `: ${error.message}` : ''}`);
  process.exitCode = 1;
});
