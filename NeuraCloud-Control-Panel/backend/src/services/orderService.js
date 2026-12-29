import { afterCommit, first, insert, json, parseJson, query, transaction, update } from '../config/database.js';
import { env } from '../config/env.js';
import { enqueue, requeue } from '../jobs/queues.js';
import * as billing from '../repositories/billing.js';
import * as catalog from '../repositories/catalog.js';
import * as servers from '../repositories/servers.js';
import { conflict, forbidden, notFound, unprocessable } from '../utils/errors.js';
import { addDays, documentNumber, formatDate, rupiah } from '../utils/format.js';
import { findCapacity } from './capacityService.js';
import { notify, pushRefresh } from './notificationService.js';
import { getSettings } from './settingsService.js';
import { recordUsage, releaseUsage, validateVoucher } from './voucherService.js';

const orderExpiry = async () => new Date(Date.now() + (await getSettings()).billing.orderExpiryHours * 3600_000);

function assertVerified(user) {
  if (env.REQUIRE_EMAIL_VERIFICATION && !user.email_verified_at) throw forbidden('Verifikasi email Anda sebelum memesan.', 'EMAIL_UNVERIFIED');
}

async function insertOrder({ user, type, serverId = null, product, description, config, voucherCode }) {
  const v = voucherCode ? await validateVoucher(voucherCode, user.id, product.price, { lock: true }) : null;
  const discount = v?.discount ?? 0;
  const id = await insert('orders', {
    number: documentNumber(type === 'renewal' ? 'RNW' : 'ORD'), user_id: user.id, type, server_id: serverId,
    subtotal: product.price, discount, total: product.price - discount, voucher_id: v?.voucher.id ?? null, expires_at: await orderExpiry(),
  });
  await insert('order_items', { order_id: id, product_id: product.id, description, unit_price: product.price, duration_days: product.duration_days, config: json(config) });
  if (v) await recordUsage(v.voucher.id, user.id, id, discount);
  const order = await billing.orderById(id);
  if (order.total === 0) await settleOrder(id, null); // voucher menutup seluruh harga
  return billing.orderById(id);
}

export async function createOrder(user, { productId, software, version, serverName, voucherCode }) {
  assertVerified(user);
  return transaction(async () => {
    await catalog.lockProduct(productId);
    const product = await catalog.product(productId);
    if (!product || !product.is_active) throw notFound('Paket tidak ditemukan atau tidak lagi dijual.');
    if (product.stock != null && Number(product.sold) + (await catalog.reservedStock(product.id)) >= product.stock) throw conflict('Stok paket ini sedang habis.', 'OUT_OF_STOCK');
    const ver = await catalog.version(software, version);
    if (!ver) throw unprocessable('Versi software ini tidak tersedia.', 'VERSION_UNAVAILABLE');
    if (!(await findCapacity(product))) throw conflict('Kapasitas node untuk paket ini sedang penuh. Coba paket lain atau hubungi kami.', 'NO_CAPACITY');
    return insertOrder({
      user, type: 'new', product, voucherCode,
      description: `${product.name} (${product.duration_days} hari), ${ver.software_name} ${version}`,
      config: {
        serverName, software, version,
        limits: { memory_mb: product.memory_mb, cpu_percent: product.cpu_percent, disk_mb: product.disk_mb, backup_limit: product.backup_limit, database_limit: product.database_limit },
        eulaAcceptedAt: new Date().toISOString(),
      },
    });
  });
}

export async function createRenewal(user, serverPublicId, voucherCode) {
  const server = await servers.findOwned(serverPublicId, user.id);
  if (!server) throw notFound('Server tidak ditemukan.');
  if (server.status === 'deleting') throw conflict('Server ini sedang dihapus.');
  if (server.suspend_reason === 'admin') throw forbidden('Server ditangguhkan oleh admin. Hubungi dukungan.', 'SUSPENDED_BY_ADMIN');
  if (!server.expires_at) throw unprocessable('Server ini tidak memiliki masa aktif.');
  const product = server.product_id && (await catalog.product(server.product_id));
  if (!product) throw unprocessable('Paket server ini sudah tidak tersedia. Hubungi dukungan untuk perpanjangan.', 'PRODUCT_GONE');
  return transaction(async () => {
    await servers.lock(server.id);
    const open = await first("SELECT number FROM orders WHERE server_id = ? AND type = 'renewal' AND status = 'pending' AND expires_at > UTC_TIMESTAMP()", [server.id]);
    if (open) return billing.order(open.number);
    return insertOrder({ user, type: 'renewal', serverId: server.id, product, voucherCode, description: `Perpanjangan ${server.name} (${product.duration_days} hari)`, config: { serverUuid: server.uuid } });
  });
}

/** Menandai order lunas dan memicu efeknya. Harus dipanggil di dalam transaksi dengan order terkunci. */
export async function settleOrder(orderId, paymentId) {
  const order = await billing.lockOrder(orderId);
  if (order.status !== 'pending') throw new Error(`settleOrder: order ${order.number} berstatus ${order.status}`);
  const item = await first('SELECT * FROM order_items WHERE order_id = ?', [orderId]);
  const now = new Date();
  if (order.type === 'new') {
    await update('orders', { id: orderId }, { status: 'paid', paid_at: now, provisioning_status: 'queued' });
    await afterCommit(() => enqueue('provisioning', 'provision', { orderId }, { jobId: `order-${orderId}`, subject: ['order', orderId] }));
  } else {
    await update('orders', { id: orderId }, { status: 'completed', paid_at: now, completed_at: now });
    await extendServer(order.server_id, item.duration_days, order.id);
  }
  await notify(order.user_id, {
    category: 'billing', level: 'success', emailPref: 'emailBilling', dedupeKey: `order-paid-${orderId}`,
    title: `Pembayaran ${order.number} diterima`,
    body: order.type === 'new' ? `${rupiah(order.total)} sudah kami terima. Server Anda sedang disiapkan.` : `${rupiah(order.total)} sudah kami terima dan masa aktif server telah diperpanjang.`,
    link: `/billing/orders/${order.number}`,
  });
  return { order, paymentId };
}

async function extendServer(serverId, days, orderId) {
  const s = await servers.lock(serverId);
  const now = new Date();
  // Server yang belum dibekukan melanjutkan dari tanggal lama; yang sudah dibekukan mulai dari sekarang.
  const base = s.status === 'suspended' || s.expires_at < addDays(now, -30) ? now : s.expires_at;
  const wasExpired = s.status === 'suspended' && s.suspend_reason === 'expired';
  const expires = addDays(base, days);
  await servers.patch(serverId, { expires_at: expires, delete_after: null, expiry_notice_stage: 0, ...(wasExpired && { status: 'active', suspend_reason: null, status_changed_at: now }) });
  if (wasExpired) await afterCommit(() => enqueue('expiration', 'sync-server', { serverId }, { jobId: `unsuspend-${orderId}`, subject: ['server', serverId] }));
  await notify(s.user_id, { category: 'server', level: 'success', dedupeKey: `renewed-${orderId}`, title: `Masa aktif ${s.name} diperpanjang`, body: `Server aktif sampai ${formatDate(expires)}.`, link: `/servers/${s.short_id}` });
}

/** Menutup order yang belum dibayar. status: cancelled | expired */
export async function closeOrder(orderId, status) {
  return transaction(async () => {
    const order = await billing.lockOrder(orderId);
    if (order.status !== 'pending') throw conflict('Hanya order yang belum dibayar yang dapat dibatalkan.', 'ORDER_NOT_PENDING');
    await update('orders', { id: orderId }, { status });
    await releaseUsage(orderId);
    await query("UPDATE payments SET status = ? WHERE order_id = ? AND status IN ('pending','review')", [status, orderId]);
    return order;
  });
}

export async function retryProvisioning(orderId) {
  const order = await transaction(async () => {
    const o = await billing.lockOrder(orderId);
    if (!o || o.type !== 'new') throw notFound('Order tidak ditemukan.');
    if (!['paid', 'failed'].includes(o.status) || o.provisioning_status === 'completed') throw conflict('Order ini tidak dalam kondisi yang dapat dicoba ulang.', 'NOT_RETRYABLE');
    if (['provisioning', 'installing'].includes(o.provisioning_status)) throw conflict('Provisioning order ini masih berjalan.', 'IN_PROGRESS');
    await update('orders', { id: orderId }, { status: 'paid', provisioning_status: 'queued', provisioning_error: null });
    return o;
  });
  await requeue('provisioning', 'provision', { orderId }, { jobId: `order-${orderId}`, subject: ['order', orderId] });
  return order;
}

export const itemConfig = (order) => parseJson(order.item_config, {});
export const refreshBilling = (userUuid) => pushRefresh(userUuid, ['billing', 'servers', 'dashboard']);
