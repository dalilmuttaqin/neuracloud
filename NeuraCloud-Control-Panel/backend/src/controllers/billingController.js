import * as repo from '../repositories/billing.js';
import * as catalog from '../repositories/catalog.js';
import { serializeOrder, serializePayment } from '../models/serializers.js';
import * as orders from '../services/orderService.js';
import * as payments from '../services/paymentService.js';
import { validateVoucher } from '../services/voucherService.js';
import { notFound } from '../utils/errors.js';
import { created, ok } from '../utils/http.js';

export const balance = (req, res) => ok(res, { balance: req.user.balance });
export async function transactions(req, res) { const r = await repo.transactions({ ...req.valid.query, userId: req.user.id }); ok(res, r.rows, r.meta); }
export async function ledger(req, res) { const r = await repo.ledger({ ...req.valid.query, userId: req.user.id }); ok(res, r.rows, r.meta); }
export async function methods(req, res) { ok(res, await payments.paymentMethods(req.valid.query)); }
export async function topup(req, res) { const b = req.valid.body; created(res, serializePayment(await payments.createPayment(req.user, { topupAmount: b.amount, method: b.method, idempotencyKey: b.idempotencyKey }))); }
export async function renew(req, res) { created(res, serializeOrder(await orders.createRenewal(req.user, req.valid.body.serverId, req.valid.body.voucherCode))); }

async function ownOrder(req) {
  const o = await repo.order(req.valid.params.id);
  if (!o || o.user_id !== req.user.id) throw notFound('Order tidak ditemukan.');
  return o;
}
async function ownPayment(req) {
  const p = await repo.payment(req.valid.params.id);
  if (!p || p.user_id !== req.user.id) throw notFound('Pembayaran tidak ditemukan.');
  return p;
}
export async function createOrder(req, res) { created(res, serializeOrder(await orders.createOrder(req.user, req.valid.body))); }
export async function listOrders(req, res) { const r = await repo.orders({ ...req.valid.query, userId: req.user.id }); ok(res, r.rows.map((o) => serializeOrder(o)), r.meta); }
export async function showOrder(req, res) {
  const o = await ownOrder(req);
  const pays = await repo.payments({ page: 1, perPage: 20, userId: req.user.id, orderId: o.id });
  // Nota: data pembeli & baris item untuk invoice.
  ok(res, { ...serializeOrder(o), config: { serverName: orders.itemConfig(o).serverName }, billedTo: { name: req.user.name, email: req.user.email }, durationDays: o.duration_days, payments: pays.rows.map((p) => serializePayment(p)) });
}
export async function cancelOrder(req, res) { const o = await ownOrder(req); await orders.closeOrder(o.id, 'cancelled'); ok(res); }
export async function checkVoucher(req, res) {
  const p = await catalog.product(req.valid.body.productId);
  if (!p) throw notFound('Paket tidak ditemukan.');
  const { voucher, discount } = await validateVoucher(req.valid.body.code, req.user.id, p.price);
  ok(res, { code: voucher.code, discount, total: p.price - discount });
}
export async function createPayment(req, res) { created(res, serializePayment(await payments.createPayment(req.user, req.valid.body))); }
export async function listPayments(req, res) { const r = await repo.payments({ ...req.valid.query, userId: req.user.id }); ok(res, r.rows.map((p) => serializePayment(p)), r.meta); }
export async function showPayment(req, res) { ok(res, serializePayment(await ownPayment(req))); }
export async function submitProof(req, res) { ok(res, serializePayment(await payments.submitProof(req.user, req.valid.params.id, req.valid.body))); }
/** Tombol "cek status": backend bertanya ke gateway, klaim dari browser tidak pernah dipakai. */
export async function refreshPayment(req, res) {
  const p = await ownPayment(req);
  if (p.status === 'pending' && p.checkout_url) await payments.syncFromProvider(p);
  ok(res, serializePayment(await repo.payment(p.reference)));
}
export async function webhook(req, res) { ok(res, await payments.handleWebhook(req.params.provider, req.body)); }
