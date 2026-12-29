import path from 'node:path';
import { badRequest } from './errors.js';

/**
 * Menormalkan path file manager. Ditolak bila mencoba keluar dari root server.
 * Wings juga mengurung akses di volume server; ini lapisan pertama.
 */
export function safePath(input = '/') {
  if (typeof input !== 'string' || input.length > 1024) throw badRequest('Path tidak valid.', 'INVALID_PATH');
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\\]/.test(input)) throw badRequest('Path mengandung karakter yang tidak diizinkan.', 'INVALID_PATH');
  if (input.split('/').includes('..')) throw badRequest('Path tidak boleh keluar dari folder server.', 'INVALID_PATH');
  return path.posix.normalize(`/${input}`).replace(/(.)\/$/, '$1');
}

/** Nama satu file/folder, tanpa pemisah path. */
export function safeName(input) {
  const clean = safePath(input);
  const name = clean.slice(1);
  if (!name || name.includes('/') || name === '.' || Buffer.byteLength(name) > 255) throw badRequest('Nama file tidak valid.', 'INVALID_PATH');
  return name;
}
