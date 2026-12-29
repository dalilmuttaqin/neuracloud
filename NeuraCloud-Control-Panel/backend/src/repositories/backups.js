import { first, insert, like, paginate, query, scalar, update } from '../config/database.js';

export const create = (data) => insert('backups', data);
export const patch = (id, data) => update('backups', { id }, data);
export const findByUuid = (uuid) => first('SELECT * FROM backups WHERE uuid = ?', [uuid]);
export const findForServer = (uuid, serverId) => first('SELECT * FROM backups WHERE uuid = ? AND server_id = ?', [uuid, serverId]);
export const forServer = (serverId) => query('SELECT * FROM backups WHERE server_id = ? ORDER BY id DESC', [serverId]);
export const countActive = async (serverId) => Number(await scalar("SELECT COUNT(*) FROM backups WHERE server_id = ? AND status <> 'failed'", [serverId]));
export const remove = (id) => query('DELETE FROM backups WHERE id = ?', [id]);
export const schedule = (serverId) => first('SELECT * FROM backup_schedules WHERE server_id = ?', [serverId]);

export function list({ page, perPage, status, search }) {
  const where = [], params = [];
  if (status) { where.push('b.status = ?'); params.push(status); }
  if (search) { where.push('(b.name LIKE ? OR s.name LIKE ? OR u.email LIKE ?)'); params.push(like(search), like(search), like(search)); }
  return paginate({
    select: 'b.*, s.short_id AS server_short_id, s.name AS server_name, u.email AS user_email, n.name AS node_name',
    from: 'backups b JOIN servers s ON s.id = b.server_id JOIN users u ON u.id = s.user_id JOIN nodes n ON n.id = b.node_id',
    where, params, orderBy: 'b.id DESC', page, perPage,
  });
}
