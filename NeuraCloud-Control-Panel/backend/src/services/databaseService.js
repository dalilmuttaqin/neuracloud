import mysql from 'mysql2/promise';
import { first, insert, query, scalar, transaction } from '../config/database.js';
import { secureOptions } from '../config/mysqlOptions.js';
import { decrypt, encrypt, randomHex, randomPassword } from '../utils/crypto.js';
import { AppError, conflict, notFound, unavailable, unprocessable } from '../utils/errors.js';
import * as servers from '../repositories/servers.js';

async function withHost(host, fn) {
  let conn;
  try {
    conn = await mysql.createConnection({ host: host.host, port: host.port, user: host.username, password: decrypt(host.password_encrypted), connectTimeout: 8000, ...secureOptions(host.host) });
  } catch (err) {
    throw unavailable(`Host database ${host.name} tidak dapat dihubungi (${err.code || err.message}).`, 'DB_HOST_UNREACHABLE');
  }
  try { return await fn(conn); } finally { await conn.end().catch(() => {}); }
}

const present = (d, withPassword = false) => ({
  id: d.id, name: d.name, username: d.username, host: d.public_host, port: d.port, createdAt: d.created_at,
  ...(withPassword && { password: decrypt(d.password_encrypted), jdbc: `jdbc:mysql://${d.public_host}:${d.port}/${d.name}` }),
});
const SELECT = 'SELECT d.*, h.host, h.public_host, h.port, h.name AS host_name, h.username AS host_user, h.password_encrypted AS host_password FROM `databases` d JOIN database_hosts h ON h.id = d.database_host_id';
const hostOf = (d) => ({ name: d.host_name, host: d.host, port: d.port, username: d.host_user, password_encrypted: d.host_password });

export const listDatabases = async (serverId) => (await query(`${SELECT} WHERE d.server_id = ? ORDER BY d.id`, [serverId])).map((d) => present(d));
async function find(serverId, id) {
  const d = await first(`${SELECT} WHERE d.server_id = ? AND d.id = ?`, [serverId, id]);
  if (!d) throw notFound('Database tidak ditemukan.');
  return d;
}
export const credentials = async (serverId, id) => present(await find(serverId, id), true);

export async function createDatabase(server, label) {
  if (server.database_limit < 1) throw unprocessable('Paket Anda tidak menyertakan database.', 'DATABASE_DISABLED');
  const host = await first('SELECT * FROM database_hosts WHERE is_active = 1 AND (node_id = ? OR node_id IS NULL) ORDER BY node_id IS NULL LIMIT 1', [server.node_id]);
  if (!host) throw unavailable('Layanan database belum tersedia untuk node server ini.', 'NO_DATABASE_HOST');
  // Nama dibentuk dari karakter yang sudah divalidasi (a-z0-9_) dan awalan ID server.
  const name = `s${server.id}_${label}`;
  const username = `u${server.id}_${randomHex(5)}`;
  const password = randomPassword();
  const id = await transaction(async () => {
    await servers.lock(server.id);
    if (Number(await scalar('SELECT COUNT(*) FROM `databases` WHERE server_id = ?', [server.id])) >= server.database_limit) throw conflict(`Kuota ${server.database_limit} database sudah terpakai.`, 'DATABASE_QUOTA');
    return insert('databases', { server_id: server.id, database_host_id: host.id, name, username, password_encrypted: encrypt(password) });
  }).catch((err) => { throw err.code === 'ER_DUP_ENTRY' ? conflict('Nama database ini sudah dipakai.', 'DATABASE_EXISTS') : err; });
  try {
    await withHost(host, async (c) => {
      await c.query('CREATE DATABASE ?? CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci', [name]);
      await c.query("CREATE USER ?@'%' IDENTIFIED BY ? WITH MAX_USER_CONNECTIONS 30", [username, password]);
      // Garis bawah di GRANT adalah wildcard, jadi harus di-escape agar tidak menjangkau database lain.
      await c.query(`GRANT ALTER, ALTER ROUTINE, CREATE, CREATE ROUTINE, CREATE TEMPORARY TABLES, CREATE VIEW, DELETE, DROP, EVENT, EXECUTE, INDEX, INSERT, LOCK TABLES, REFERENCES, SELECT, SHOW VIEW, TRIGGER, UPDATE ON \`${name.replaceAll('_', '\\_')}\`.* TO ?@'%'`, [username]);
    });
  } catch (err) {
    await withHost(host, async (c) => { await c.query('DROP DATABASE IF EXISTS ??', [name]); await c.query("DROP USER IF EXISTS ?@'%'", [username]); }).catch(() => {});
    await query('DELETE FROM `databases` WHERE id = ?', [id]);
    if (err instanceof AppError) throw err;
    throw new AppError(502, 'DATABASE_CREATE_FAILED', 'Host database menolak pembuatan database. Hubungi dukungan.');
  }
  return credentials(server.id, id);
}

async function drop(d) {
  await withHost(hostOf(d), async (c) => { await c.query('DROP DATABASE IF EXISTS ??', [d.name]); await c.query("DROP USER IF EXISTS ?@'%'", [d.username]); });
  await query('DELETE FROM `databases` WHERE id = ?', [d.id]);
}
export const deleteDatabase = async (serverId, id) => { const d = await find(serverId, id); await drop(d); return d; };
export async function dropAllForServer(serverId) { for (const d of await query(`${SELECT} WHERE d.server_id = ?`, [serverId])) await drop(d); }

export async function rotatePassword(serverId, id) {
  const d = await find(serverId, id);
  const password = randomPassword();
  await withHost(hostOf(d), (c) => c.query("ALTER USER ?@'%' IDENTIFIED BY ?", [d.username, password]));
  await query('UPDATE `databases` SET password_encrypted = ? WHERE id = ?', [encrypt(password), id]);
  return credentials(serverId, id);
}

// ── Host database (admin) ──
export const listHosts = async () => (await query('SELECT h.*, (SELECT COUNT(*) FROM `databases` d WHERE d.database_host_id = h.id) AS total FROM database_hosts h ORDER BY h.id'))
  .map((h) => ({ id: h.id, name: h.name, host: h.host, publicHost: h.public_host, port: h.port, username: h.username, nodeId: h.node_id, isActive: Boolean(h.is_active), databases: Number(h.total) }));
export async function createHost(data) {
  const row = { name: data.name, host: data.host, public_host: data.publicHost, port: data.port, username: data.username, password_encrypted: encrypt(data.password), node_id: data.nodeId ?? null };
  await withHost(row, async (c) => {
    const [grants] = await c.query('SHOW GRANTS');
    const text = grants.map((g) => Object.values(g)[0]).join('\n');
    if (!/CREATE USER|ALL PRIVILEGES ON \*\.\*/.test(text) || !/WITH GRANT OPTION/.test(text)) throw unprocessable('Akun host database memerlukan hak CREATE USER dan GRANT OPTION.', 'DB_HOST_PRIVILEGES');
  });
  try { return await insert('database_hosts', row); } catch (err) { throw err.code === 'ER_DUP_ENTRY' ? conflict('Host database ini sudah terdaftar.') : err; }
}
export async function removeHost(id) {
  if (Number(await scalar('SELECT COUNT(*) FROM `databases` WHERE database_host_id = ?', [id]))) throw conflict('Host masih menyimpan database customer.');
  const r = await query('DELETE FROM database_hosts WHERE id = ?', [id]);
  if (!r.affectedRows) throw notFound();
}
