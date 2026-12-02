/*
 * One-time tool: copies the PDFs and images in backend/uploads to Supabase Storage
 * and rewrites the matching database rows so `file_path` holds the storage key
 * (for example `materials/XYZ_Civil_S1_CY3151_Model_2024.pdf`) instead of a disk path.
 *
 * Safe to run again: rows that already hold a storage key are skipped, and uploads
 * overwrite the object with the same key. Rows whose file cannot be found on this
 * machine are reported and left untouched.
 *
 *   node scripts/migrate-uploads-to-supabase.cjs --dry-run   (report only)
 *   node scripts/migrate-uploads-to-supabase.cjs             (upload and update)
 *
 * Reads backend/.env:
 *   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_STORAGE_BUCKET (default "uploads")
 *   SUPABASE_DB_HOST, SUPABASE_DB_PORT, SUPABASE_DB_USERNAME, SUPABASE_DB_PASSWORD, SUPABASE_DB_DATABASE
 */
const path = require('node:path');
const { existsSync, readFileSync, readdirSync } = require('node:fs');
const { parse } = require('dotenv');
const { Client } = require('pg');
const { createClient } = require('@supabase/supabase-js');

const backendDir = path.join(__dirname, '..');
const env = { ...parse(readFileSync(path.join(backendDir, '.env'))), ...process.env };
const dryRun = process.argv.includes('--dry-run');
const bucket = env.SUPABASE_STORAGE_BUCKET || 'uploads';

const TABLES = ['course_materials', 'hall_tickets', 'hall_ticket_templates'];
const CONTENT_TYPES = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };

function required(name) {
  if (!env[name]) {
    console.error(`Missing ${name} in backend/.env`);
    process.exit(2);
  }
  return env[name];
}

// A value is still a disk path when it is absolute or starts inside an uploads folder.
function isDiskPath(value) {
  return /^[A-Za-z]:[\\/]/.test(value) || value.startsWith('/') || /^uploads[\\/]/.test(value);
}

// Index every file under backend/uploads by "<folder>/<filename>".
function indexLocalFiles() {
  const root = path.join(backendDir, 'uploads');
  const index = new Map();
  if (!existsSync(root)) return index;
  for (const folder of readdirSync(root, { withFileTypes: true })) {
    if (!folder.isDirectory()) continue;
    for (const file of readdirSync(path.join(root, folder.name), { withFileTypes: true })) {
      if (file.isFile()) index.set(`${folder.name}/${file.name}`, path.join(root, folder.name, file.name));
    }
  }
  return index;
}

// "D:\...\uploads\course-materials\a.pdf" and "uploads/materials/b.pdf" -> "course-materials/a.pdf", "materials/b.pdf"
function keyFor(diskPath) {
  const parts = diskPath.split(/[\\/]+/).filter(Boolean);
  return parts.slice(-2).join('/');
}

(async () => {
  // A dry run only reads the database, so it works before the storage key is available.
  const supabase = dryRun ? null : createClient(required('SUPABASE_URL'), required('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const db = new Client({
    host: required('SUPABASE_DB_HOST'),
    port: Number(env.SUPABASE_DB_PORT || 5432),
    user: required('SUPABASE_DB_USERNAME'),
    password: required('SUPABASE_DB_PASSWORD'),
    database: env.SUPABASE_DB_DATABASE || 'postgres',
    ssl: { rejectUnauthorized: false },
  });
  await db.connect();

  if (!dryRun) {
    const { data: buckets, error } = await supabase.storage.listBuckets();
    if (error) throw new Error(`Could not list buckets: ${error.message}`);
    if (!buckets.some((b) => b.name === bucket)) {
      const created = await supabase.storage.createBucket(bucket, { public: false });
      if (created.error) throw new Error(`Could not create bucket "${bucket}": ${created.error.message}`);
      console.log(`Created private bucket "${bucket}".`);
    }
  }

  const local = indexLocalFiles();
  const totals = { uploaded: 0, alreadyMigrated: 0, missing: 0, failed: 0 };
  const missing = [];

  for (const table of TABLES) {
    const { rows } = await db.query(`SELECT id, file_path FROM ${table} WHERE file_path IS NOT NULL ORDER BY id`);
    for (const row of rows) {
      if (!isDiskPath(row.file_path)) { totals.alreadyMigrated++; continue; }
      const key = keyFor(row.file_path);
      const source = local.get(key);
      if (!source) { totals.missing++; missing.push(`${table} #${row.id}: ${row.file_path}`); continue; }
      if (dryRun) { totals.uploaded++; continue; }
      const contentType = CONTENT_TYPES[path.extname(key).toLowerCase()] || 'application/octet-stream';
      const { error } = await supabase.storage.from(bucket).upload(key, readFileSync(source), { contentType, upsert: true });
      if (error) {
        totals.failed++;
        console.error(`FAILED ${table} #${row.id} (${key}): ${error.message}`);
        continue;
      }
      await db.query(`UPDATE ${table} SET file_path = $1 WHERE id = $2`, [key, row.id]);
      totals.uploaded++;
      if (totals.uploaded % 100 === 0) console.log(`  ${totals.uploaded} files done...`);
    }
  }
  await db.end();

  console.log(dryRun ? 'DRY RUN - nothing was uploaded or changed.' : 'Finished.');
  console.log(`${dryRun ? 'Would upload' : 'Uploaded'}: ${totals.uploaded}`);
  console.log(`Already in storage: ${totals.alreadyMigrated}`);
  console.log(`Upload failures: ${totals.failed}`);
  console.log(`No local file found: ${totals.missing}`);
  for (const line of missing) console.log(`  - ${line}`);
  process.exit(totals.failed ? 1 : 0);
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
