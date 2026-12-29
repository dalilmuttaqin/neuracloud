import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
dotenv.config({ path: process.env.ENV_FILE || path.join(root, '.env'), quiet: true });

const bool = z.enum(['true', 'false', '1', '0', '']).default('false').transform((v) => v === 'true' || v === '1');
const optional = z.string().default('');

const schema = z.object({
  APP_NAME: z.string().default('NeuraCloud'),
  APP_ENV: z.enum(['production', 'development', 'test']).default('production'),
  APP_URL: z.url(),
  API_URL: z.url(),
  PORT: z.coerce.number().int().default(4009),
  HOST: z.string().default('127.0.0.1'),
  FRONTEND_URL: z.url(),
  CORS_ORIGINS: optional,
  TRUST_PROXY: z.coerce.number().int().min(0).default(1),
  APP_TIMEZONE: z.string().default('Asia/Jakarta'),
  LOG_LEVEL: z.string().default('info'),
  APP_KEY: z.string().regex(/^[0-9a-f]{64}$/i, 'APP_KEY harus 64 karakter hex (openssl rand -hex 32)'),
  DB_HOST: z.string().default('127.0.0.1'),
  DB_PORT: z.coerce.number().int().default(3306),
  DB_DATABASE: z.string(),
  DB_USERNAME: z.string(),
  DB_PASSWORD: optional,
  DB_TLS_VERIFY: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
  DB_POOL_SIZE: z.coerce.number().int().default(15),
  REDIS_HOST: z.string().default('127.0.0.1'),
  REDIS_PORT: z.coerce.number().int().default(6379),
  REDIS_PASSWORD: optional,
  REDIS_PREFIX: z.string().default('neuracloud'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET minimal 32 karakter'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET minimal 32 karakter'),
  JWT_ACCESS_EXPIRES: z.string().default('15m'),
  JWT_REFRESH_EXPIRES: z.string().default('30d'),
  COOKIE_DOMAIN: optional,
  REQUIRE_EMAIL_VERIFICATION: bool,
  SMTP_HOST: optional,
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_USER: optional,
  SMTP_PASSWORD: optional,
  SMTP_FROM: z.string().default('NeuraCloud <no-reply@neuracloud.web.id>'),
  PAYMENT_PROVIDER: z.enum(['midtrans', 'none']).default('none'),
  MIDTRANS_SERVER_KEY: optional,
  MIDTRANS_CLIENT_KEY: optional,
  MIDTRANS_IS_PRODUCTION: bool,
  WINGS_API_URL: optional,
  WINGS_API_TOKEN: optional,
  NODE_ID: optional,
  INSTALLER_URL: optional,
  STORAGE_PATH: z.string().default(path.join(root, 'storage')),
  WORKER_CONCURRENCY: z.coerce.number().int().default(5),
}).refine((v) => v.JWT_SECRET !== v.JWT_REFRESH_SECRET, { message: 'JWT_SECRET dan JWT_REFRESH_SECRET harus berbeda' })
  .refine((v) => v.PAYMENT_PROVIDER !== 'midtrans' || v.MIDTRANS_SERVER_KEY, { message: 'MIDTRANS_SERVER_KEY wajib diisi bila PAYMENT_PROVIDER=midtrans' });

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Konfigurasi .env tidak valid:');
  for (const issue of parsed.error.issues) console.error(`  - ${issue.path.join('.') || 'env'}: ${issue.message}`);
  process.exit(1);
}

export const env = Object.freeze({
  ...parsed.data,
  API_URL: parsed.data.API_URL.replace(/\/(api\/?)?$/, ''),
  isProduction: parsed.data.APP_ENV === 'production',
  isTest: parsed.data.APP_ENV === 'test',
  root,
});

export const allowedOrigins = [
  ...new Set([env.FRONTEND_URL, env.APP_URL, ...env.CORS_ORIGINS.split(',')].map((o) => o.trim()).filter(Boolean).map((o) => new URL(o).origin)),
];

/** "15m", "30d", "3600" → detik */
export function durationSeconds(value) {
  const m = /^(\d+)\s*([smhd]?)$/.exec(value);
  if (!m) throw new Error(`Durasi tidak valid: ${value}`);
  return Number(m[1]) * { '': 1, s: 1, m: 60, h: 3600, d: 86400 }[m[2]];
}
