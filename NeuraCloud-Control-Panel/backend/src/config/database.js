import { AsyncLocalStorage } from 'node:async_hooks';
import mysql from 'mysql2/promise';
import { env } from './env.js';
import { logger } from './logger.js';
import { secureOptions } from './mysqlOptions.js';

export const pool = mysql.createPool({
  host: env.DB_HOST,
  port: env.DB_PORT,
  user: env.DB_USERNAME,
  password: env.DB_PASSWORD,
  database: env.DB_DATABASE,
  connectionLimit: env.DB_POOL_SIZE,
  charset: 'utf8mb4_unicode_ci',
  timezone: 'Z',
  supportBigNumbers: true,
  decimalNumbers: true,
  ...secureOptions(env.DB_HOST),
});
// Semua waktu disimpan dalam UTC, apa pun zona waktu server MySQL.
pool.pool.on('connection', (conn) => conn.query("SET time_zone = '+00:00'"));

const context = new AsyncLocalStorage();
const RETRYABLE = new Set(['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT']);

/**
 * Menjalankan SQL. Di dalam `transaction()` query otomatis memakai koneksi transaksi
 * tersebut, sehingga repository tidak perlu meneruskan objek koneksi.
 */
export async function query(sql, params = []) {
  const runner = context.getStore()?.conn ?? pool;
  const [rows] = await runner.query(sql, params);
  return rows;
}

export const first = async (sql, params) => (await query(sql, params))[0] ?? null;
export const scalar = async (sql, params) => {
  const row = await first(sql, params);
  return row ? Object.values(row)[0] : null;
};

export async function insert(table, data) {
  const res = await query('INSERT INTO ?? SET ?', [table, data]);
  return res.insertId;
}

export async function update(table, where, data) {
  const keys = Object.keys(where);
  if (!keys.length) throw new Error('update() tanpa kondisi ditolak');
  const cond = keys.map(() => '?? = ?').join(' AND ');
  const res = await query(`UPDATE ?? SET ? WHERE ${cond}`, [table, data, ...keys.flatMap((k) => [k, where[k]])]);
  return res.affectedRows;
}

/** Transaksi dengan retry otomatis untuk deadlock. Pemanggilan bersarang memakai transaksi yang sama. */
export async function transaction(fn, attempts = 3) {
  if (context.getStore()) return fn();
  for (let i = 1; ; i++) {
    const conn = await pool.getConnection();
    const store = { conn, hooks: [] };
    let result;
    try {
      await conn.beginTransaction();
      result = await context.run(store, fn);
      await conn.commit();
    } catch (err) {
      await conn.rollback().catch(() => {});
      if (RETRYABLE.has(err.code) && i < attempts) {
        await new Promise((r) => setTimeout(r, 40 * i + Math.random() * 60));
        continue;
      }
      throw err;
    } finally {
      conn.release();
    }
    for (const hook of store.hooks) {
      await context.exit(async () => hook()).catch((err) => logger.error({ err }, 'afterCommit gagal; akan ditangani proses rekonsiliasi'));
    }
    return result;
  }
}

/** Menjalankan fn setelah transaksi aktif di-commit (langsung bila tidak ada transaksi). */
export function afterCommit(fn) {
  const store = context.getStore();
  if (store) store.hooks.push(fn);
  else return Promise.resolve().then(fn);
}

export const json = (value) => (value == null ? null : JSON.stringify(value));
/** mysql2 sudah mengurai kolom JSON; helper ini menjaga kompatibilitas dengan MariaDB. */
export const parseJson = (value, fallback = null) => {
  if (value == null) return fallback;
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch { return fallback; }
};

export async function paginate({ select, from, where = [], params = [], orderBy, page = 1, perPage = 20 }) {
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = Number(await scalar(`SELECT COUNT(*) FROM ${from} ${clause}`, params));
  const rows = await query(`SELECT ${select} FROM ${from} ${clause} ORDER BY ${orderBy} LIMIT ? OFFSET ?`, [...params, perPage, (page - 1) * perPage]);
  return { rows, meta: { page, perPage, total, totalPages: Math.max(1, Math.ceil(total / perPage)) } };
}

export const like = (term) => `%${term.replace(/[\\%_]/g, '\\$&')}%`;
