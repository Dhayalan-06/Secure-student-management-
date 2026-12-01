import { diskStorage } from 'multer';
import { extname, join } from 'path';
import { mkdirSync } from 'fs';
import { randomBytes } from 'crypto';

export function uploadDir(...segments: string[]) {
  const dir = join(process.env.UPLOAD_DIR || join(process.cwd(), 'uploads'), ...segments);
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function diskStorageFor(subdir: string) {
  return diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadDir(subdir)),
    filename: (_req, file, cb) => {
      const unique = randomBytes(16).toString('hex');
      cb(null, `${Date.now()}-${unique}${extname(file.originalname) || '.pdf'}`);
    },
  });
}

export function pdfOnlyFilter(_req: any, file: Express.Multer.File, cb: (error: Error | null, accept: boolean) => void) {
  cb(null, file.mimetype === 'application/pdf');
}

export function hallTicketImageFilter(_req: any, file: Express.Multer.File, cb: (error: Error | null, accept: boolean) => void) {
  cb(null, file.mimetype === 'image/jpeg' || file.mimetype === 'image/png');
}
