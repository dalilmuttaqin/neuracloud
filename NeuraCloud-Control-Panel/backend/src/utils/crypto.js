import crypto from 'node:crypto';
import argon2 from 'argon2';
import { env } from '../config/env.js';

const key = Buffer.from(env.APP_KEY, 'hex');

export const sha256 = (v) => crypto.createHash('sha256').update(v).digest('hex');
export const hmac = (v, secret) => crypto.createHmac('sha256', secret).update(v).digest('hex');
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
export const randomHex = (bytes) => crypto.randomBytes(bytes).toString('hex');
export const uuid = () => crypto.randomUUID();

/** Password acak tanpa karakter yang perlu di-escape. */
export function randomPassword(length = 24) {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  return Array.from({ length }, () => abc[crypto.randomInt(abc.length)]).join('');
}

export function safeEqual(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

/** AES-256-GCM: versi.iv.tag.ciphertext */
export function encrypt(plain) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
}
export function decrypt(value) {
  const [v, iv, tag, data] = value.split('.');
  if (v !== 'v1') throw new Error('Format ciphertext tidak dikenal');
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(data, 'base64url')), d.final()]).toString('utf8');
}

const argon = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 };
export const hashPassword = (p) => argon2.hash(p, argon);
export const verifyPassword = (hash, p) => argon2.verify(hash, p).catch(() => false);
let dummy;
/** Menyamakan waktu respons saat email tidak terdaftar. */
export async function burnPasswordCheck(p) {
  dummy ??= await hashPassword(randomToken());
  await verifyPassword(dummy, p);
}
