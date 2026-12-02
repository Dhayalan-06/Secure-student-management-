import { NotFoundException } from '@nestjs/common';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { memoryStorage } from 'multer';
import { extname, join } from 'path';
import { mkdirSync } from 'fs';
import { readFile, unlink, writeFile } from 'fs/promises';
import { randomBytes } from 'crypto';

/*
 * Uploaded and generated files live in one of two places:
 *
 *  - Supabase Storage, when FILE_STORAGE=supabase (the deployed API, whose own
 *    disk is wiped on every restart). Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.
 *  - The local `uploads` folder otherwise (development on a laptop).
 *
 * The database keeps one string per file, the "stored reference": an object key
 * such as `materials/1700000000000-ab12.pdf` in Supabase Storage, or a disk path
 * locally. Callers never build that string themselves; they keep whatever
 * saveFile/saveUpload returned and hand it back to readStoredFile/removeStoredFile.
 */

let client: SupabaseClient | null | undefined;

function supabase(): SupabaseClient | null {
  if (client !== undefined) return client;
  if (process.env.FILE_STORAGE !== 'supabase') return (client = null);
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error('FILE_STORAGE=supabase needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY');
  }
  client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
}

function bucket() {
  return process.env.SUPABASE_STORAGE_BUCKET || 'uploads';
}

export function uploadDir(...segments: string[]) {
  const dir = join(process.env.UPLOAD_DIR || join(process.cwd(), 'uploads'), ...segments);
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** Uploads are held in memory just long enough to be handed to saveUpload. */
export const uploadStorage = memoryStorage();

function uniqueName(originalName: string) {
  const extension = extname(originalName).toLowerCase().replace(/[^.a-z0-9]/g, '') || '.pdf';
  return `${Date.now()}-${randomBytes(16).toString('hex')}${extension}`;
}

/** Stores bytes under `folder/filename` and returns the stored reference. */
export async function saveFile(folder: string, filename: string, data: Buffer, contentType: string): Promise<string> {
  const storage = supabase();
  if (!storage) {
    const filePath = join(uploadDir(folder), filename);
    await writeFile(filePath, data);
    return filePath;
  }
  const key = `${folder}/${filename}`;
  const { error } = await storage.storage.from(bucket()).upload(key, data, { contentType, upsert: true });
  if (error) throw new Error(`Could not store ${key}: ${error.message}`);
  return key;
}

/** Stores a file received from an upload form under a unique name. */
export function saveUpload(folder: string, file: Express.Multer.File): Promise<string> {
  return saveFile(folder, uniqueName(file.originalname), file.buffer, file.mimetype);
}

/** Returns the file's bytes, or a 404 when the record exists but its file does not. */
export async function readStoredFile(reference: string): Promise<Buffer> {
  const storage = supabase();
  if (!storage) {
    try {
      return await readFile(reference);
    } catch (error: any) {
      if (error?.code === 'ENOENT') throw new NotFoundException('The file for this record is no longer available.');
      throw error;
    }
  }
  const { data, error } = await storage.storage.from(bucket()).download(reference);
  if (error || !data) throw new NotFoundException('The file for this record is no longer available.');
  return Buffer.from(await data.arrayBuffer());
}

/** Best-effort cleanup: a file that is already gone is not an error. */
export async function removeStoredFile(reference: string | null | undefined): Promise<void> {
  if (!reference) return;
  const storage = supabase();
  if (!storage) {
    await unlink(reference).catch(() => undefined);
    return;
  }
  try {
    await storage.storage.from(bucket()).remove([reference]);
  } catch {
    // Leaving an orphaned object behind is harmless; failing the request is not.
  }
}

export function pdfOnlyFilter(_req: any, file: Express.Multer.File, cb: (error: Error | null, accept: boolean) => void) {
  cb(null, file.mimetype === 'application/pdf');
}

export function hallTicketImageFilter(_req: any, file: Express.Multer.File, cb: (error: Error | null, accept: boolean) => void) {
  cb(null, file.mimetype === 'image/jpeg' || file.mimetype === 'image/png');
}
