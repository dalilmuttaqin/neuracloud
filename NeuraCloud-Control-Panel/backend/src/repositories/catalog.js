import { first, query, scalar } from '../config/database.js';

const PRODUCT = `SELECT p.*, l.memory_mb, l.cpu_percent, l.disk_mb, l.backup_limit, l.database_limit,
  (SELECT COUNT(*) FROM servers s WHERE s.product_id = p.id) AS sold,
  (SELECT GROUP_CONCAT(node_id) FROM product_nodes pn WHERE pn.product_id = p.id) AS node_ids
  FROM products p JOIN product_limits l ON l.product_id = p.id WHERE p.deleted_at IS NULL`;

export const products = ({ activeOnly = false } = {}) => query(`${PRODUCT} ${activeOnly ? 'AND p.is_active = 1' : ''} ORDER BY p.sort_order, p.price`);
export const product = (id) => first(`${PRODUCT} AND p.id = ?`, [id]);
export const lockProduct = (id) => first('SELECT id FROM products WHERE id = ? FOR UPDATE', [id]);
/** Order berbayar yang belum menjadi server ikut menghabiskan stok. */
export const reservedStock = async (id) => Number(await scalar(
  `SELECT COUNT(*) FROM orders o JOIN order_items i ON i.order_id = o.id
   WHERE i.product_id = ? AND o.type = 'new' AND o.status IN ('pending','paid') AND o.server_id IS NULL`, [id],
));

export const software = ({ activeOnly = false } = {}) => query(`SELECT sw.*, (SELECT COUNT(*) FROM software_versions v WHERE v.software_id = sw.id AND v.is_active = 1) AS version_count FROM software sw ${activeOnly ? 'WHERE sw.is_active = 1' : ''} ORDER BY sw.sort_order`);
export const versions = (softwareId) => query('SELECT version, java_version FROM software_versions WHERE software_id = ? AND is_active = 1 ORDER BY sort_key DESC', [softwareId]);
export const version = (slug, v) => first(
  `SELECT sv.*, sw.slug, sw.name AS software_name FROM software_versions sv JOIN software sw ON sw.id = sv.software_id
   WHERE sw.slug = ? AND sv.version = ? AND sw.is_active = 1 AND sv.is_active = 1`, [slug, v],
);
