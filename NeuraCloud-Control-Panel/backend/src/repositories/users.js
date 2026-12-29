import { first, insert, like, paginate, query, update } from '../config/database.js';

const BASE = 'users u JOIN roles r ON r.id = u.role_id';
const COLS = 'u.*, r.name AS role, r.label AS role_label';

export const findById = (id) => first(`SELECT ${COLS} FROM ${BASE} WHERE u.id = ?`, [id]);
export const findByUuid = (uuid) => first(`SELECT ${COLS} FROM ${BASE} WHERE u.uuid = ?`, [uuid]);
export const findByEmail = (email) => first(`SELECT ${COLS} FROM ${BASE} WHERE u.email = ?`, [email.toLowerCase()]);
export const roleByName = (name) => first('SELECT * FROM roles WHERE name = ?', [name]);
export const create = (data) => insert('users', data);
export const patch = (id, data) => update('users', { id }, data);

export async function permissionsOf(roleId) {
  return (await query('SELECT p.name FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ?', [roleId])).map((r) => r.name);
}

export function list({ page, perPage, search, status, role }) {
  const where = [], params = [];
  if (search) { where.push('(u.name LIKE ? OR u.email LIKE ? OR u.uuid = ?)'); params.push(like(search), like(search), search); }
  if (status) { where.push('u.status = ?'); params.push(status); }
  if (role) { where.push('r.name = ?'); params.push(role); }
  return paginate({
    select: `${COLS}, (SELECT COUNT(*) FROM servers s WHERE s.user_id = u.id) AS server_count`,
    from: BASE, where, params, orderBy: 'u.id DESC', page, perPage,
  });
}

// ── Sesi ──
export const createSession = (data) => insert('user_sessions', data);
export const findSession = (id, lock = false) => first(`SELECT * FROM user_sessions WHERE id = ?${lock ? ' FOR UPDATE' : ''}`, [id]);
export const patchSession = (id, data) => update('user_sessions', { id }, data);
export const activeSessions = (userId) => query('SELECT * FROM user_sessions WHERE user_id = ? AND revoked_at IS NULL AND expires_at > UTC_TIMESTAMP() ORDER BY last_used_at DESC', [userId]);
export const revokeSessions = (userId, exceptId = '') => query('UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE user_id = ? AND id <> ? AND revoked_at IS NULL', [userId, exceptId]);

// ── Token sekali pakai (reset & verifikasi) ──
export async function replaceToken(userId, purpose, tokenHash, expiresAt) {
  await query('UPDATE password_resets SET used_at = UTC_TIMESTAMP() WHERE user_id = ? AND purpose = ? AND used_at IS NULL', [userId, purpose]);
  await insert('password_resets', { user_id: userId, purpose, token_hash: tokenHash, expires_at: expiresAt });
}
export async function consumeToken(purpose, tokenHash) {
  const row = await first('SELECT * FROM password_resets WHERE token_hash = ? AND purpose = ? AND used_at IS NULL AND expires_at > UTC_TIMESTAMP() FOR UPDATE', [tokenHash, purpose]);
  if (row) await update('password_resets', { id: row.id }, { used_at: new Date() });
  return row;
}
