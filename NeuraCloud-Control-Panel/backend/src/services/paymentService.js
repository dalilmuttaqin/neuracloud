import fs from 'node:fs/promises';
import path from 'node:path';
import { afterCommit, first, insert, json, parseJson, query, transaction, update } from '../config/database.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { availableMethods, providerForMethod, providers } from '../integrations/payments/index.js';
import * as billing from '../repositories/billing.js';
import * as users from '../repositories/users.js';
import { sha256, uuid } from '../utils/crypto.js';
import { AppError, badRequest, conflict, notFound, unprocessable } from '../utils/errors.js';
import { documentNumber, rupiah } from '../utils/format.js';
import { applyBalance, recordTransaction } from './balanceService.js';
import { notify, pushRefresh } from './notificationService.js';
import { closeOrder, refreshBilling, settleOrder } from './orderService.js';
import { getSettings } from './settingsService.js';

export async function paymentMethods({ purpose }) {
  const methods = availableMethods(await getSettings());
  return purpose === 'topup' ? methods : [{ id: 'balance', label: 'Saldo NeuraCloud', description: 'Dipotong langsung dari saldo akun', provider: 'balance' }, ...methods];
}

/** Membuat tagihan untuk order atau top up. Nominal selalu dihitung backend. */
export async function createPayment(user, { orderNumber, topupAmount, method, idempotencyKey }) {
  if (idempotencyKey) {
    const same = await first('SELECT reference FROM payments WHERE user_id = ? AND idempotency_key = ?', [user.id, idempotencyKey]);
    if (same) return billing.payment(same.reference);
  }
  const settings = await getSettings();
  let order = null;
  if (orderNumber) {
    order = await billing.order(orderNumber);
    if (!order || order.user_id !== user.id) throw notFound('Order tidak ditemukan.');
    if (order.status !== 'pending') throw conflict('Order ini sudah dibayar atau ditutup.', 'ORDER_NOT_PENDING');
    if (order.expires_at < new Date()) throw conflict('Order sudah kedaluwarsa. Buat order baru.', 'ORDER_EXPIRED');
    if (method === 'balance') return payWithBalance(user, order, idempotencyKey);
  } else {
    const { topupMin, topupMax } = settings.billing;
    if (topupAmount < topupMin || topupAmount > topupMax) throw unprocessable(`Nominal top up harus antara ${rupiah(topupMin)} dan ${rupiah(topupMax)}.`, 'INVALID_AMOUNT');
  }
  const provider = providerForMethod(method, settings);
  const expires = new Date(Math.min(order ? order.expires_at.getTime() : Infinity, Date.now() + settings.billing.orderExpiryHours * 3600_000));

  // Baris pembayaran dibuat lebih dulu supaya webhook yang datang sangat cepat tetap dikenali.
  const { id, reused, replaced } = await transaction(async () => {
    const stale = [];
    if (order) {
      await billing.lockOrder(order.id);
      for (const p of await query("SELECT * FROM payments WHERE order_id = ? AND status IN ('pending','review')", [order.id])) {
        if (p.status === 'review') throw conflict('Bukti transfer Anda untuk order ini sedang diperiksa admin.', 'PAYMENT_IN_REVIEW');
        if (p.method === method && (p.checkout_url || p.provider === 'manual') && p.expires_at > new Date()) return { id: p.id, reused: true };
        await update('payments', { id: p.id }, { status: 'cancelled' });
        stale.push(p);
      }
    }
    const pid = await insert('payments', {
      reference: documentNumber(order ? 'PAY' : 'TOP'), user_id: user.id, purpose: order ? 'order' : 'topup', order_id: order?.id ?? null,
      provider: provider.name, method, amount: order ? order.total : topupAmount, idempotency_key: idempotencyKey ?? null, expires_at: expires,
    });
    return { id: pid, replaced: stale };
  });
  const row = await first('SELECT * FROM payments WHERE id = ?', [id]);
  if (reused) return billing.payment(row.reference);
  for (const p of replaced ?? []) await providers[p.provider]?.cancel(p.reference);
  try {
    const r = await provider.create({ payment: row, user, settings, description: order ? order.item_description : 'Top up saldo NeuraCloud', expiryMinutes: Math.max(5, Math.floor((expires - Date.now()) / 60_000)) });
    await update('payments', { id }, { provider_reference: r.providerReference, checkout_url: r.checkoutUrl, instructions: json(r.instructions) });
  } catch (err) {
    await query("UPDATE payments SET status = 'failed', note = ?, idempotency_key = NULL WHERE id = ? AND status = 'pending'", [err.message.slice(0, 500), id]);
    throw err;
  }
  return billing.payment(row.reference);
}

async function payWithBalance(user, order, idempotencyKey) {
  const reference = await transaction(async () => {
    const locked = await billing.lockOrder(order.id);
    if (locked.status !== 'pending') throw conflict('Order ini sudah dibayar atau ditutup.', 'ORDER_NOT_PENDING');
    if (await first("SELECT id FROM payments WHERE order_id = ? AND status = 'review'", [order.id])) throw conflict('Bukti transfer Anda untuk order ini sedang diperiksa admin.', 'PAYMENT_IN_REVIEW');
    await query("UPDATE payments SET status = 'cancelled' WHERE order_id = ? AND status = 'pending'", [order.id]);
    const ref = documentNumber('PAY');
    const pid = await insert('payments', { reference: ref, user_id: user.id, purpose: 'order', order_id: order.id, provider: 'balance', method: 'balance', amount: locked.total, status: 'paid', paid_at: new Date(), idempotency_key: idempotencyKey ?? null });
    const txId = await recordTransaction({ user_id: user.id, type: order.type === 'renewal' ? 'renewal' : 'purchase', direction: 'out', amount: locked.total, payment_id: pid, order_id: order.id, description: order.item_description });
    await applyBalance({ userId: user.id, delta: -locked.total, reason: `Pembayaran ${locked.number}`, dedupeKey: `order-${order.id}-pay`, transactionId: txId });
    await settleOrder(order.id, pid);
    await afterCommit(() => refreshBilling(user.uuid));
    return ref;
  });
  return billing.payment(reference);
}

/**
 * Menyelesaikan pembayaran yang sudah dipastikan diterima (gateway atau admin).
 * Aman dipanggil berkali-kali dan bersamaan.
 */
export async function settlePayment(paymentId, { amount, providerReference = null, verifiedBy = null, note = null }) {
  return transaction(async () => {
    const pay = await billing.lockPayment(paymentId);
    if (['paid', 'refunded'].includes(pay.status)) return { alreadySettled: true };
    if (amount !== undefined && Number(amount) !== pay.amount) throw new AppError(422, 'AMOUNT_MISMATCH', `Nominal ${amount} tidak sama dengan tagihan ${pay.amount}.`);
    await update('payments', { id: pay.id }, { status: 'paid', paid_at: new Date(), verified_by: verifiedBy, ...(providerReference && { provider_reference: providerReference }), ...(note && { note }) });
    const user = await users.findById(pay.user_id);

    if (pay.purpose === 'topup') {
      const tx = await recordTransaction({ user_id: user.id, type: 'topup', direction: 'in', amount: pay.amount, payment_id: pay.id, description: `Top up saldo ${pay.reference}` });
      await applyBalance({ userId: user.id, delta: pay.amount, reason: `Top up ${pay.reference}`, dedupeKey: `payment-${pay.id}-topup`, transactionId: tx, actorId: verifiedBy });
      await notify(user.id, { category: 'billing', level: 'success', emailPref: 'emailBilling', dedupeKey: `topup-${pay.id}`, title: 'Top up berhasil', body: `${rupiah(pay.amount)} sudah masuk ke saldo Anda.`, link: '/billing' });
    } else {
      const order = await billing.lockOrder(pay.order_id);
      if (order.status === 'pending') {
        await recordTransaction({ user_id: user.id, type: order.type === 'renewal' ? 'renewal' : 'purchase', direction: 'out', amount: pay.amount, payment_id: pay.id, order_id: order.id, description: `Pembayaran ${order.number}` });
        await query("UPDATE payments SET status = 'cancelled' WHERE order_id = ? AND id <> ? AND status IN ('pending','review')", [order.id, pay.id]);
        await settleOrder(order.id, pay.id);
      } else {
        // Uang sudah diterima tetapi order terlanjur lunas/ditutup: kembalikan sebagai saldo, jangan hilang.
        const tx = await recordTransaction({ user_id: user.id, type: 'refund', direction: 'in', amount: pay.amount, payment_id: pay.id, order_id: order.id, description: `Pembayaran ${pay.reference} dialihkan ke saldo` });
        await applyBalance({ userId: user.id, delta: pay.amount, reason: `Pembayaran ${pay.reference} untuk order yang sudah ditutup`, dedupeKey: `payment-${pay.id}-late`, transactionId: tx });
        await notify(user.id, { category: 'billing', level: 'info', emailPref: 'emailBilling', dedupeKey: `late-${pay.id}`, title: 'Pembayaran dialihkan ke saldo', body: `Order ${order.number} sudah ditutup saat pembayaran masuk, jadi ${rupiah(pay.amount)} kami tambahkan ke saldo Anda.`, link: '/billing' });
      }
    }
    await afterCommit(() => refreshBilling(user.uuid));
    return { alreadySettled: false };
  });
}

async function markUnpaid(paymentId, status) {
  await query("UPDATE payments SET status = ? WHERE id = ? AND status = 'pending'", [status, paymentId]);
}

/** Webhook: verifikasi tanda tangan → cegah duplikat → konfirmasi ulang ke API provider → selesaikan. */
export async function handleWebhook(providerName, body) {
  const provider = Object.hasOwn(providers, providerName) ? providers[providerName] : null;
  if (!provider || !provider.enabled(await getSettings())) throw notFound('Provider tidak dikenal.');
  const event = provider.parseWebhook(body);
  const eventKey = sha256(JSON.stringify(body ?? {}));
  if (!event.valid) {
    logger.warn({ provider: providerName, reference: event.reference }, 'Webhook dengan tanda tangan tidak valid ditolak');
    throw new AppError(401, 'INVALID_SIGNATURE', 'Tanda tangan webhook tidak valid.');
  }
  const pay = await first('SELECT * FROM payments WHERE reference = ? AND provider = ?', [event.reference, providerName]);
  await query('INSERT IGNORE INTO payment_webhooks (provider, event_key, payment_id, reference, signature_valid, payload) VALUES (?, ?, ?, ?, 1, ?)', [providerName, eventKey, pay?.id ?? null, event.reference, json(body)]);
  const log = await first('SELECT * FROM payment_webhooks WHERE provider = ? AND event_key = ?', [providerName, eventKey]);
  if (log.processed_at) return { duplicate: true };
  const done = (result) => update('payment_webhooks', { id: log.id }, { result, processed_at: new Date() });
  if (!pay) { await done('referensi tidak dikenal'); return { ignored: true }; } // tombol "test notification" di dashboard Midtrans
  if (event.amount !== pay.amount) { await done(`nominal tidak cocok: ${event.amount}`); throw unprocessable('Nominal tidak cocok.', 'AMOUNT_MISMATCH'); }
  const result = await syncFromProvider(pay);
  await done(result);
  return { result };
}

/** Status resmi diambil dari API provider, bukan dari isi webhook atau frontend. */
export async function syncFromProvider(pay) {
  const s = await providers[pay.provider].getStatus(pay.reference);
  if (s.status === 'paid') {
    const r = await settlePayment(pay.id, { amount: s.amount, providerReference: s.providerReference });
    return r.alreadySettled ? 'sudah lunas' : 'lunas';
  }
  if (s.status === 'expired' || s.status === 'failed') { await markUnpaid(pay.id, s.status); return s.status; }
  if (s.status === 'reversed') { logger.error({ reference: pay.reference }, 'Pembayaran dibalik oleh provider (refund/chargeback). Perlu ditinjau admin.'); return 'dibalik provider, perlu ditinjau'; }
  return 'pending';
}

// ── Pembayaran manual ──
const IMAGE_TYPES = [
  { ext: 'jpg', type: 'image/jpeg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: 'png', type: 'image/png', test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: 'webp', type: 'image/webp', test: (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' },
];
const proofDir = path.join(env.STORAGE_PATH, 'payment-proofs');

export async function submitProof(user, reference, { senderName, note, image }) {
  const pay = await billing.payment(reference);
  if (!pay || pay.user_id !== user.id) throw notFound('Pembayaran tidak ditemukan.');
  if (pay.provider !== 'manual' || !['pending', 'review'].includes(pay.status)) throw conflict('Pembayaran ini tidak menerima bukti transfer.');
  let file = parseJson(pay.proof)?.file ?? null;
  if (image) {
    const buf = Buffer.from(image, 'base64');
    const kind = IMAGE_TYPES.find((t) => t.test(buf));
    if (!kind) throw badRequest('Bukti harus berupa gambar JPG, PNG, atau WebP.', 'INVALID_IMAGE');
    await fs.mkdir(proofDir, { recursive: true, mode: 0o750 });
    file = `${uuid()}.${kind.ext}`;
    await fs.writeFile(path.join(proofDir, file), buf, { mode: 0o640 });
  }
  if (!file) throw badRequest('Unggah foto atau tangkapan layar bukti transfer.', 'PROOF_REQUIRED');
  await update('payments', { id: pay.id, status: pay.status }, { status: 'review', proof: json({ senderName, note, file, submittedAt: new Date().toISOString() }) });
  return billing.payment(reference);
}

export async function readProof(pay) {
  const file = parseJson(pay.proof)?.file;
  if (!file) throw notFound('Bukti transfer tidak ada.');
  const name = path.basename(file);
  const data = await fs.readFile(path.join(proofDir, name)).catch(() => { throw notFound('File bukti transfer tidak ditemukan.'); });
  return { data, type: IMAGE_TYPES.find((t) => name.endsWith(t.ext)).type };
}

export async function verifyManual(admin, reference, { approve, note }) {
  const pay = await billing.payment(reference);
  if (!pay) throw notFound('Pembayaran tidak ditemukan.');
  if (pay.provider !== 'manual') throw conflict('Hanya pembayaran manual yang diverifikasi di sini.');
  if (approve) {
    const r = await settlePayment(pay.id, { amount: pay.amount, verifiedBy: admin.id, note });
    if (r.alreadySettled) throw conflict('Pembayaran ini sudah diverifikasi.');
  } else {
    await transaction(async () => {
      const p = await billing.lockPayment(pay.id);
      if (!['pending', 'review'].includes(p.status)) throw conflict('Pembayaran ini sudah diproses.');
      await update('payments', { id: p.id }, { status: 'failed', verified_by: admin.id, note });
      await notify(p.user_id, { category: 'billing', level: 'error', emailPref: 'emailBilling', dedupeKey: `reject-${p.id}`, title: `Pembayaran ${p.reference} ditolak`, body: note || 'Bukti transfer tidak dapat diverifikasi.', link: `/billing/payments/${p.reference}` });
    });
    await pushRefresh(pay.user_uuid, ['billing']);
  }
  return billing.payment(reference);
}

/** Refund penuh ke saldo atau ke provider (bila didukung). */
export async function refundOrder(admin, orderNumber, { destination, reason }) {
  const order = await billing.order(orderNumber);
  if (!order) throw notFound('Order tidak ditemukan.');
  await transaction(async () => {
    const o = await billing.lockOrder(order.id);
    if (!['paid', 'failed', 'completed'].includes(o.status)) throw conflict('Order ini tidak dapat direfund.', 'NOT_REFUNDABLE');
    if (['queued', 'provisioning', 'installing'].includes(o.provisioning_status)) throw conflict('Tunggu provisioning selesai atau gagal sebelum refund.', 'IN_PROGRESS');
    if (o.server_id && o.type === 'new') throw conflict('Hapus server dari order ini lebih dulu, lalu refund.', 'SERVER_EXISTS');
    const paid = await first("SELECT * FROM payments WHERE order_id = ? AND status = 'paid' ORDER BY id LIMIT 1 FOR UPDATE", [o.id]);
    if (!paid) throw conflict('Tidak ada pembayaran yang dapat dikembalikan.');
    await update('orders', { id: o.id }, { status: 'refunded' });
    await update('payments', { id: paid.id }, { status: 'refunded', refunded_amount: paid.amount, note: reason });
    const tx = await recordTransaction({ user_id: o.user_id, type: 'refund', direction: 'in', amount: paid.amount, payment_id: paid.id, order_id: o.id, description: `Refund ${o.number}: ${reason}`.slice(0, 255) });
    if (destination === 'provider') {
      const p = providers[paid.provider];
      if (!p?.refund) throw conflict('Metode pembayaran ini tidak mendukung refund otomatis. Pilih refund ke saldo.', 'REFUND_UNSUPPORTED');
      // refund_key tetap per pembayaran, jadi pengulangan tidak menggandakan refund di Midtrans.
      await p.refund({ reference: paid.reference, amount: paid.amount, reason, key: `refund-${paid.reference}` });
    } else {
      await applyBalance({ userId: o.user_id, delta: paid.amount, reason: `Refund ${o.number}: ${reason}`.slice(0, 255), dedupeKey: `order-${o.id}-refund`, transactionId: tx, actorId: admin.id });
    }
    await notify(o.user_id, { category: 'billing', emailPref: 'emailBilling', dedupeKey: `refund-${o.id}`, title: `Refund ${o.number} diproses`, body: `${rupiah(paid.amount)} dikembalikan ${destination === 'provider' ? 'melalui metode pembayaran semula' : 'ke saldo Anda'}.`, link: '/billing' });
  });
  await refreshBilling(order.user_uuid);
}

/** Dijalankan berkala: webhook yang hilang, order kedaluwarsa, dan job provisioning yang tidak sempat dibuat. */
export async function reconcile(log, { requeueProvision }) {
  const pending = await query("SELECT * FROM payments WHERE status IN ('pending','cancelled','expired') AND provider NOT IN ('manual','balance') AND checkout_url IS NOT NULL AND created_at BETWEEN UTC_TIMESTAMP() - INTERVAL 3 DAY AND UTC_TIMESTAMP() - INTERVAL 3 MINUTE LIMIT 200");
  let settled = 0;
  for (const p of pending) {
    try { if ((await syncFromProvider(p)) === 'lunas') settled++; } catch (err) { await log(`Gagal cek ${p.reference}: ${err.message}`); }
  }
  const expired = await query("SELECT o.id FROM orders o WHERE o.status = 'pending' AND o.expires_at < UTC_TIMESTAMP() - INTERVAL 10 MINUTE AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.status = 'review')");
  for (const o of expired) await closeOrder(o.id, 'expired').catch(() => {});
  await query("UPDATE payments SET status = 'expired' WHERE status = 'pending' AND expires_at < UTC_TIMESTAMP() - INTERVAL 10 MINUTE");
  const lost = await query("SELECT id FROM orders WHERE status = 'paid' AND provisioning_status = 'queued' AND updated_at < UTC_TIMESTAMP() - INTERVAL 3 MINUTE");
  for (const o of lost) await requeueProvision(o.id);
  await log(`Dicek ${pending.length} pembayaran, ${settled} dilunasi, ${expired.length} order kedaluwarsa, ${lost.length} provisioning diantrekan ulang.`);
}
