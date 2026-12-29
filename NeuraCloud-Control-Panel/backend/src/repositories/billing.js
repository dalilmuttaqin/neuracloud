import { first, like, paginate } from '../config/database.js';

const ORDER_FROM = `orders o JOIN users u ON u.id = o.user_id LEFT JOIN servers s ON s.id = o.server_id
  LEFT JOIN vouchers v ON v.id = o.voucher_id LEFT JOIN order_items i ON i.order_id = o.id`;
const ORDER_COLS = `o.*, u.uuid AS user_uuid, u.name AS user_name, u.email AS user_email, s.short_id AS server_short_id,
  v.code AS voucher_code, i.description AS item_description, i.config AS item_config, i.product_id, i.duration_days`;
const PAY_FROM = 'payments p JOIN users u ON u.id = p.user_id LEFT JOIN orders o ON o.id = p.order_id';
const PAY_COLS = 'p.*, u.uuid AS user_uuid, u.name AS user_name, u.email AS user_email, o.number AS order_number';

export const order = (number) => first(`SELECT ${ORDER_COLS} FROM ${ORDER_FROM} WHERE o.number = ?`, [number]);
export const orderById = (id) => first(`SELECT ${ORDER_COLS} FROM ${ORDER_FROM} WHERE o.id = ?`, [id]);
export const lockOrder = (id) => first('SELECT * FROM orders WHERE id = ? FOR UPDATE', [id]);
export const payment = (ref) => first(`SELECT ${PAY_COLS} FROM ${PAY_FROM} WHERE p.reference = ?`, [ref]);
export const lockPayment = (id) => first('SELECT * FROM payments WHERE id = ? FOR UPDATE', [id]);

export function orders({ page, perPage, userId, status, provisioning, search }) {
  const where = [], params = [];
  if (userId) { where.push('o.user_id = ?'); params.push(userId); }
  if (status) { where.push('o.status = ?'); params.push(status); }
  if (provisioning) { where.push('o.provisioning_status = ?'); params.push(provisioning); }
  if (search) { where.push('(o.number LIKE ? OR u.email LIKE ?)'); params.push(like(search), like(search)); }
  return paginate({ select: ORDER_COLS, from: ORDER_FROM, where, params, orderBy: 'o.id DESC', page, perPage });
}

export function payments({ page, perPage, userId, status, provider, purpose, orderId, search }) {
  const where = [], params = [];
  for (const [col, v] of [['p.user_id', userId], ['p.status', status], ['p.provider', provider], ['p.purpose', purpose], ['p.order_id', orderId]]) {
    if (v) { where.push(`${col} = ?`); params.push(v); }
  }
  if (search) { where.push('(p.reference LIKE ? OR u.email LIKE ? OR o.number = ?)'); params.push(like(search), like(search), search); }
  return paginate({ select: PAY_COLS, from: PAY_FROM, where, params, orderBy: 'p.id DESC', page, perPage });
}

export function transactions({ page, perPage, userId, type }) {
  const where = [], params = [];
  if (userId) { where.push('t.user_id = ?'); params.push(userId); }
  if (type) { where.push('t.type = ?'); params.push(type); }
  return paginate({
    select: 't.number, t.type, t.direction, t.amount, t.description, t.created_at AS createdAt, o.number AS orderNumber, p.reference AS paymentReference, p.method',
    from: 'transactions t LEFT JOIN orders o ON o.id = t.order_id LEFT JOIN payments p ON p.id = t.payment_id', where, params, orderBy: 't.id DESC', page, perPage,
  });
}

export const ledger = ({ page, perPage, userId }) => paginate({
  select: 'l.id, l.delta, l.balance_before AS balanceBefore, l.balance_after AS balanceAfter, l.reason, l.created_at AS createdAt, a.name AS actor',
  from: 'balance_ledger l LEFT JOIN users a ON a.id = l.actor_id', where: ['l.user_id = ?'], params: [userId], orderBy: 'l.id DESC', page, perPage,
});
