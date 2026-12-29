import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { applyBalance } from '../src/services/balanceService.js';
import { closeOrder } from '../src/services/orderService.js';
import { reconcile } from '../src/services/paymentService.js';
import { app, fakeWings, first, insert, makeUser, orderBody, orderRow, query } from './helpers.js';

let wings;
beforeAll(async () => { wings = await fakeWings(); });
afterAll(() => wings.close());
afterEach(() => vi.unstubAllGlobals());

const ledgerSum = async (id) => Number((await first('SELECT COALESCE(SUM(delta), 0) AS s FROM balance_ledger WHERE user_id = ?', [id])).s);
const balance = async (id) => (await first('SELECT balance FROM users WHERE id = ?', [id])).balance;
const fund = (u, n) => applyBalance({ userId: u.id, delta: n, reason: 'uji', dedupeKey: `fund-${u.id}` });

/** Midtrans tiruan; request ke host lain tetap diteruskan. */
function stubMidtrans(status) {
  const real = globalThis.fetch;
  vi.stubGlobal('fetch', async (url, opts) => {
    const u = String(url);
    if (!u.includes('midtrans.com')) return real(url, opts);
    if (u.includes('/snap/')) return Response.json({ token: 't', redirect_url: 'https://app.sandbox.midtrans.com/snap/v4/x' });
    if (u.endsWith('/status')) return Response.json({ status_code: '200', transaction_id: 'mt-1', ...status() });
    return Response.json({ status_code: '200' });
  });
}
const webhookBody = (ref, amount, over = {}) => {
  const b = { order_id: ref, status_code: '200', gross_amount: `${amount}.00`, transaction_status: 'settlement', ...over };
  return { ...b, signature_key: over.signature_key ?? crypto.createHash('sha512').update(`${b.order_id}${b.status_code}${b.gross_amount}test-midtrans-key`).digest('hex') };
};
const hook = (b) => request(app).post('/api/payments/webhook/midtrans').send(b);

describe('saldo', () => {
  it('30 debit bersamaan tidak pernah membuat saldo negatif dan cocok dengan ledger', async () => {
    const u = await makeUser();
    await fund(u, 100_000);
    const r = await Promise.allSettled(Array.from({ length: 30 }, (_, i) => applyBalance({ userId: u.id, delta: -10_000, reason: 'debit', dedupeKey: `d-${u.id}-${i}` })));
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(10);
    expect(await balance(u.id)).toBe(0);
    expect(await ledgerSum(u.id)).toBe(0);
  });
  it('dedupe key yang sama hanya diproses sekali', async () => {
    const u = await makeUser();
    await Promise.all(Array.from({ length: 5 }, () => fund(u, 5000)));
    expect(await balance(u.id)).toBe(5000);
  });
  it('database sendiri menolak saldo negatif', async () => {
    const u = await makeUser();
    await expect(query('UPDATE users SET balance = -1 WHERE id = ?', [u.id])).rejects.toThrow(/ck_users_balance/);
  });
});

describe('order & pembayaran', () => {
  it('harga dari frontend diabaikan', async () => {
    const u = await makeUser();
    const r = await u.post('/orders', await orderBody({ price: 1, total: 1 }));
    expect(r.body.data.total).toBe(50_000);
  });
  it('saldo kurang ditolak tanpa mengubah order', async () => {
    const u = await makeUser();
    const { number } = (await u.post('/orders', await orderBody())).body.data;
    expect((await u.post('/payments/create', { orderNumber: number, method: 'balance' })).body.error.code).toBe('INSUFFICIENT_BALANCE');
    expect((await orderRow(number)).status).toBe('pending');
    expect((await first('SELECT COUNT(*) AS n FROM payments WHERE user_id = ?', [u.id])).n).toBe(0);
  });
  it('customer tidak dapat melihat atau membayar order orang lain', async () => {
    const [a, b] = [await makeUser(), await makeUser()];
    const { number } = (await a.post('/orders', await orderBody())).body.data;
    expect((await b.get(`/orders/${number}`)).status).toBe(404);
    expect((await b.post('/payments/create', { orderNumber: number, method: 'balance' })).status).toBe(404);
    expect((await b.post(`/orders/${number}/cancel`)).status).toBe(404);
  });
});

describe('webhook Midtrans', () => {
  async function topup(u, amount = 75_000, status = () => ({ transaction_status: 'settlement', gross_amount: `${amount}.00` })) {
    stubMidtrans(status);
    return (await u.post('/billing/topup', { amount, method: 'qris' })).body.data;
  }
  it('menyelesaikan pembayaran sekali saja walau webhook datang berkali-kali bersamaan', async () => {
    const u = await makeUser();
    const p = await topup(u);
    expect(p.checkoutUrl).toMatch(/midtrans/);
    const rs = await Promise.all(Array.from({ length: 6 }, (_, i) => hook(webhookBody(p.reference, 75_000, { transaction_time: String(i % 3) }))));
    expect(rs.every((r) => r.status === 200)).toBe(true);
    expect(await balance(u.id)).toBe(75_000);
    expect((await first("SELECT COUNT(*) AS n FROM transactions WHERE user_id = ? AND type = 'topup'", [u.id])).n).toBe(1);
  });
  it('menolak tanda tangan palsu', async () => {
    const u = await makeUser();
    const p = await topup(u);
    expect((await hook(webhookBody(p.reference, 75_000, { signature_key: 'a'.repeat(128) }))).status).toBe(401);
    expect(await balance(u.id)).toBe(0);
  });
  it('menolak nominal yang tidak cocok', async () => {
    const u = await makeUser();
    const p = await topup(u);
    expect((await hook(webhookBody(p.reference, 1))).body.error.code).toBe('AMOUNT_MISMATCH');
    expect(await balance(u.id)).toBe(0);
  });
  it('webhook "settlement" yang tidak dikonfirmasi API provider tidak melunasi', async () => {
    const u = await makeUser();
    const p = await topup(u, 75_000, () => ({ transaction_status: 'pending', gross_amount: '75000.00' }));
    expect((await hook(webhookBody(p.reference, 75_000))).status).toBe(200);
    expect(await balance(u.id)).toBe(0);
  });
  it('pembayaran untuk order yang sudah ditutup masuk ke saldo', async () => {
    const u = await makeUser();
    stubMidtrans(() => ({ transaction_status: 'settlement', gross_amount: '50000.00' }));
    const { number } = (await u.post('/orders', await orderBody())).body.data;
    const p = (await u.post('/payments/create', { orderNumber: number, method: 'qris' })).body.data;
    await closeOrder((await orderRow(number)).id, 'cancelled');
    expect((await hook(webhookBody(p.reference, 50_000))).status).toBe(200);
    expect((await orderRow(number)).status).toBe('cancelled');
    expect(await balance(u.id)).toBe(50_000);
  });
  it('rekonsiliasi melunasi pembayaran yang webhook-nya hilang', async () => {
    const u = await makeUser();
    const p = await topup(u, 20_000);
    await query('UPDATE payments SET created_at = created_at - INTERVAL 10 MINUTE WHERE reference = ?', [p.reference]);
    await reconcile(async () => {}, { requeueProvision: async () => {} });
    expect(await balance(u.id)).toBe(20_000);
  });
});

describe('pembayaran manual', () => {
  const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  it('bukti → verifikasi admin → saldo; hanya sekali', async () => {
    const [u, s] = [await makeUser(), await makeUser('super_admin')];
    await s.put('/admin/settings', { manualPayment: { enabled: true, note: '', accounts: [{ bank: 'BCA', number: '1234567890', holder: 'NeuraCloud' }] } });
    const p = (await u.post('/billing/topup', { amount: 30_000, method: 'manual' })).body.data;
    expect(p.instructions.accounts[0].bank).toBe('BCA');
    expect((await u.post(`/payments/${p.reference}/proof`, { senderName: 'Budi', image: Buffer.from('<svg/>').toString('base64') })).body.error.code).toBe('INVALID_IMAGE');
    expect((await u.post(`/payments/${p.reference}/proof`, { senderName: 'Budi', image: PNG })).body.data.status).toBe('review');
    expect((await s.get(`/admin/payments/${p.reference}/proof`)).headers['content-type']).toMatch('image/png');
    const rs = await Promise.all([1, 2, 3].map(() => s.post(`/admin/payments/${p.reference}/verify`, { approve: true })));
    expect(rs.filter((r) => r.status === 200)).toHaveLength(1);
    expect(await balance(u.id)).toBe(30_000);
  });
});

describe('voucher', () => {
  it('kuota tidak terlampaui oleh order bersamaan dan kembali saat order batal', async () => {
    const id = await insert('vouchers', { code: 'HEMAT', discount_type: 'percent', discount_value: 50, max_discount: 10_000, usage_limit: 1, per_user_limit: 1 });
    const us = await Promise.all([1, 2, 3].map(() => makeUser()));
    const body = await orderBody({ voucherCode: 'hemat' });
    const rs = await Promise.all(us.map((u) => u.post('/orders', body)));
    const won = rs.filter((r) => r.status === 201);
    expect(won).toHaveLength(1);
    expect(won[0].body.data).toMatchObject({ discount: 10_000, total: 40_000 });
    await closeOrder((await orderRow(won[0].body.data.number)).id, 'cancelled');
    expect((await first('SELECT COUNT(*) AS n FROM voucher_usages WHERE voucher_id = ?', [id])).n).toBe(0);
  });
});
