import { first, like, paginate, query, update } from '../config/database.js';

const FROM = `servers s
  JOIN users u ON u.id = s.user_id
  JOIN nodes n ON n.id = s.node_id
  JOIN software sw ON sw.id = s.software_id
  LEFT JOIN products p ON p.id = s.product_id
  LEFT JOIN node_allocations a ON a.server_id = s.id AND a.node_id = s.node_id`;
const COLS = `s.*, u.uuid AS user_uuid, u.name AS user_name, u.email AS user_email,
  n.name AS node_name, n.location AS node_location, n.health AS node_health,
  sw.slug AS software_slug, sw.name AS software_name, sw.uuid AS software_uuid, sw.install_image,
  p.name AS product_name, p.price AS product_price, p.duration_days AS product_duration, p.is_active AS product_active, p.deleted_at AS product_deleted,
  a.ip AS alloc_ip, a.alias AS alloc_alias, a.port AS alloc_port`;

export const findById = (id) => first(`SELECT ${COLS} FROM ${FROM} WHERE s.id = ?`, [id]);
export const findByUuid = (uuid) => first(`SELECT ${COLS} FROM ${FROM} WHERE s.uuid = ?`, [uuid]);
export const findByOrder = (orderId) => first(`SELECT ${COLS} FROM ${FROM} WHERE s.origin_order_id = ?`, [orderId]);
export const findByPublicId = (id) => first(`SELECT ${COLS} FROM ${FROM} WHERE ${id.length === 8 ? 's.short_id' : 's.uuid'} = ?`, [id]);
/** Filter kepemilikan berada di SQL, bukan hanya di controller. */
export const findOwned = (id, userId) => first(`SELECT ${COLS} FROM ${FROM} WHERE ${id.length === 8 ? 's.short_id' : 's.uuid'} = ? AND s.user_id = ?`, [id, userId]);
export const lock = (id) => first('SELECT * FROM servers WHERE id = ? FOR UPDATE', [id]);
export const patch = (id, data) => update('servers', { id }, data);
export const setStatus = (id, status, extra = {}) => patch(id, { status, status_changed_at: new Date(), ...extra });

export function list({ page, perPage, search, status, userId, nodeId }) {
  const where = [], params = [];
  if (userId) { where.push('s.user_id = ?'); params.push(userId); }
  if (nodeId) { where.push('s.node_id = ?'); params.push(nodeId); }
  if (search) { where.push('(s.name LIKE ? OR s.short_id = ? OR s.uuid = ? OR u.email LIKE ?)'); params.push(like(search), search, search, like(search)); }
  if (status === 'running' || status === 'offline') { where.push("s.status = 'active' AND s.power_state = ?"); params.push(status); }
  else if (status === 'error') where.push("s.status = 'install_failed'");
  else if (status) { where.push('s.status = ?'); params.push(status); }
  return paginate({ select: COLS, from: FROM, where, params, orderBy: 's.id DESC', page, perPage });
}

export async function forNode(nodeId, page, perPage) {
  const where = ["(s.node_id = ? OR s.transfer_node_id = ?) AND s.status <> 'deleting'"];
  return paginate({ select: COLS, from: FROM, where, params: [nodeId, nodeId], orderBy: 's.id', page, perPage });
}

export const allocationFor = (serverId, nodeId) => first('SELECT * FROM node_allocations WHERE server_id = ? AND node_id = ?', [serverId, nodeId]);

export const usageHistory = (serverId, hours, bucketSeconds) => query(
  `SELECT FROM_UNIXTIME(FLOOR(UNIX_TIMESTAMP(recorded_at) / ?) * ?) AS at,
     ROUND(AVG(cpu_percent), 2) AS cpu, ROUND(AVG(memory_bytes)) AS memory, MAX(disk_bytes) AS disk, MAX(rx_bytes) AS rx, MAX(tx_bytes) AS tx
   FROM server_resources WHERE server_id = ? AND recorded_at > UTC_TIMESTAMP() - INTERVAL ? HOUR
   GROUP BY at ORDER BY at`,
  [bucketSeconds, bucketSeconds, serverId, hours],
);
export const latestUsage = (serverIds) => (serverIds.length
  ? query('SELECT r.* FROM server_resources r JOIN (SELECT server_id, MAX(id) AS id FROM server_resources WHERE server_id IN (?) GROUP BY server_id) m ON m.id = r.id', [serverIds])
  : Promise.resolve([]));
