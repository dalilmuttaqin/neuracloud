import { first, insert, query, scalar } from '../config/database.js';
import { unprocessable } from '../utils/errors.js';
import { rupiah } from '../utils/format.js';

export function computeDiscount(v, subtotal) {
  let d = v.discount_type === 'percent' ? Math.floor((subtotal * Math.min(v.discount_value, 100)) / 100) : v.discount_value;
  if (v.max_discount != null) d = Math.min(d, v.max_discount);
  return Math.min(d, subtotal);
}

/** lock=true dipakai saat order dibuat agar batas pemakaian tidak terlampaui bersamaan. */
export async function validateVoucher(code, userId, subtotal, { lock = false } = {}) {
  const v = await first(`SELECT * FROM vouchers WHERE code = ?${lock ? ' FOR UPDATE' : ''}`, [code.trim().toUpperCase()]);
  if (!v || !v.is_active) throw unprocessable('Kode voucher tidak ditemukan atau tidak aktif.', 'VOUCHER_INVALID');
  if (v.expires_at && v.expires_at < new Date()) throw unprocessable('Voucher sudah kedaluwarsa.', 'VOUCHER_EXPIRED');
  if (subtotal < v.min_purchase) throw unprocessable(`Voucher berlaku untuk pembelian minimal ${rupiah(v.min_purchase)}.`, 'VOUCHER_MIN_PURCHASE');
  if (v.usage_limit != null && Number(await scalar('SELECT COUNT(*) FROM voucher_usages WHERE voucher_id = ?', [v.id])) >= v.usage_limit) throw unprocessable('Kuota voucher sudah habis.', 'VOUCHER_EXHAUSTED');
  if (v.per_user_limit != null && Number(await scalar('SELECT COUNT(*) FROM voucher_usages WHERE voucher_id = ? AND user_id = ?', [v.id, userId])) >= v.per_user_limit) throw unprocessable('Anda sudah memakai voucher ini.', 'VOUCHER_USED');
  return { voucher: v, discount: computeDiscount(v, subtotal) };
}
export const recordUsage = (voucherId, userId, orderId, discount) => insert('voucher_usages', { voucher_id: voucherId, user_id: userId, order_id: orderId, discount });
/** Order batal/kedaluwarsa mengembalikan kuota voucher. */
export const releaseUsage = (orderId) => query('DELETE FROM voucher_usages WHERE order_id = ?', [orderId]);
