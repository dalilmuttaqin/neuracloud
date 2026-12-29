import crypto from 'node:crypto';
import { env } from '../config/env.js';

export const rupiah = (n) => `Rp${Number(n).toLocaleString('id-ID')}`;
export const formatDate = (d) => new Date(d).toLocaleString('id-ID', { timeZone: env.APP_TIMEZONE, dateStyle: 'long', timeStyle: 'short' });
export const addDays = (date, days) => new Date(new Date(date).getTime() + days * 86400_000);
export const addMinutes = (date, m) => new Date(new Date(date).getTime() + m * 60_000);

/** Nomor dokumen yang mudah dibaca dan tidak bisa ditebak urutannya: ORD-260105-7K3QX9 */
export function documentNumber(prefix) {
  const abc = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const d = new Date().toISOString().slice(2, 10).replaceAll('-', '');
  return `${prefix}-${d}-${Array.from({ length: 6 }, () => abc[crypto.randomInt(abc.length)]).join('')}`;
}

/** Selisih zona waktu aplikasi terhadap UTC pada saat tertentu (menit). */
export function tzOffsetMinutes(at = new Date(), timeZone = env.APP_TIMEZONE) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(at).map((x) => [x.type, Number(x.value)]));
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(at.getTime() / 1000) * 1000) / 60000);
}

/** "1.21.8" → kunci yang dapat diurutkan sebagai string. */
export const versionSortKey = (v) => v.split('-')[0].split('.').slice(0, 4).map((n) => String(parseInt(n, 10) || 0).padStart(5, '0')).join('.').padEnd(23, '.00000');
