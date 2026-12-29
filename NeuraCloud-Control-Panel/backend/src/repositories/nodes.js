import { first, query, update } from '../config/database.js';

const USED = `(SELECT COALESCE(SUM(memory_mb), 0) FROM servers s WHERE s.node_id = n.id OR s.transfer_node_id = n.id) AS used_memory,
  (SELECT COALESCE(SUM(disk_mb), 0) FROM servers s WHERE s.node_id = n.id OR s.transfer_node_id = n.id) AS used_disk,
  (SELECT COALESCE(SUM(cpu_percent), 0) FROM servers s WHERE s.node_id = n.id OR s.transfer_node_id = n.id) AS used_cpu,
  (SELECT COUNT(*) FROM servers s WHERE s.node_id = n.id) AS server_count,
  (SELECT COUNT(*) FROM node_allocations a WHERE a.node_id = n.id) AS alloc_total,
  (SELECT COUNT(*) FROM node_allocations a WHERE a.node_id = n.id AND a.server_id IS NULL) AS alloc_free`;

export const list = () => query(`SELECT n.*, ${USED} FROM nodes n ORDER BY n.name`);
export const findById = (id) => first(`SELECT n.*, ${USED} FROM nodes n WHERE n.id = ?`, [id]);
export const findRaw = (id) => first('SELECT * FROM nodes WHERE id = ?', [id]);
export const findByTokenId = (tokenId) => first('SELECT * FROM nodes WHERE token_id = ?', [tokenId]);
export const lock = (id) => first('SELECT id FROM nodes WHERE id = ? FOR UPDATE', [id]);
export const patch = (id, data) => update('nodes', { id }, data);

/** Node yang boleh dipakai produk. Produk tanpa node khusus boleh memakai semua node. */
export const candidates = (productId) => query(
  `SELECT n.*, ${USED} FROM nodes n
   WHERE n.is_active = 1 AND n.is_maintenance = 0
     AND (NOT EXISTS (SELECT 1 FROM product_nodes pn WHERE pn.product_id = ?)
       OR EXISTS (SELECT 1 FROM product_nodes pn WHERE pn.product_id = ? AND pn.node_id = n.id))`,
  [productId ?? 0, productId ?? 0],
);

/** Mengambil satu port bebas tanpa menunggu port yang sedang diambil transaksi lain. */
export const claimFreeAllocation = (nodeId) => first('SELECT * FROM node_allocations WHERE node_id = ? AND server_id IS NULL ORDER BY port LIMIT 1 FOR UPDATE SKIP LOCKED', [nodeId]);
export const allocations = (nodeId) => query('SELECT a.id, a.ip, a.alias, a.port, s.short_id AS server_id, s.name AS server_name FROM node_allocations a LEFT JOIN servers s ON s.id = a.server_id WHERE a.node_id = ? ORDER BY a.ip, a.port', [nodeId]);
