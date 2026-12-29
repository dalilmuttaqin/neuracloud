import { first, insert, query, scalar, transaction, update } from '../config/database.js';
import { QUEUES, queues, requeue, SCHEDULES, enqueue } from '../jobs/queues.js';
import { serializeBackup, serializeNode, serializeOrder, serializePayment, serializeProduct, serializeUser } from '../models/serializers.js';
import * as backupsRepo from '../repositories/backups.js';
import * as billing from '../repositories/billing.js';
import * as catalog from '../repositories/catalog.js';
import * as nodesRepo from '../repositories/nodes.js';
import * as repo from '../repositories/servers.js';
import * as users from '../repositories/users.js';
import { audit, diff, listAudit } from '../services/auditService.js';
import { applyBalance, recordTransaction } from '../services/balanceService.js';
import { deleteBackup, requestRestore } from '../services/backupService.js';
import * as databases from '../services/databaseService.js';
import * as monitoring from '../services/monitoringService.js';
import * as nodes from '../services/nodeService.js';
import { notify, pushRefresh } from '../services/notificationService.js';
import { closeOrder, retryProvisioning } from '../services/orderService.js';
import * as payments from '../services/paymentService.js';
import * as svc from '../services/serverService.js';
import { getSettings, saveSetting } from '../services/settingsService.js';
import { parseJson } from '../config/database.js';
import { conflict, forbidden, notFound, unprocessable } from '../utils/errors.js';
import { accepted, clientIp, created, ok } from '../utils/http.js';
import { rupiah } from '../utils/format.js';

const log = (req, action, target, metadata) => audit({ actor: req.user, action, target, metadata, ip: clientIp(req) });

// ── Overview ──
export async function overview(_req, res) {
  const [u, s, rev, tx, orders, series, nodes_, review] = await Promise.all([
    first("SELECT COUNT(*) AS total, SUM(status = 'active') AS active, SUM(created_at > UTC_TIMESTAMP() - INTERVAL 7 DAY) AS fresh FROM users"),
    first("SELECT COUNT(*) AS total, COALESCE(SUM(status = 'active'),0) AS active, COALESCE(SUM(status = 'active' AND power_state = 'running'),0) AS running, COALESCE(SUM(status = 'suspended'),0) AS suspended FROM servers"),
    // Pendapatan = uang masuk dari luar (bukan pemakaian saldo) dikurangi refund ke provider.
    first("SELECT COALESCE(SUM(amount - refunded_amount),0) AS total, COALESCE(SUM(IF(paid_at > UTC_TIMESTAMP() - INTERVAL 30 DAY, amount - refunded_amount, 0)),0) AS month FROM payments WHERE status IN ('paid','refunded') AND provider <> 'balance'"),
    scalar('SELECT COUNT(*) FROM transactions'),
    first("SELECT COALESCE(SUM(status = 'pending'),0) AS pending, COALESCE(SUM(status = 'paid' AND provisioning_status = 'failed'),0) AS failed FROM orders"),
    query("SELECT DATE_FORMAT(paid_at, '%Y-%m-%d') AS day, SUM(amount - refunded_amount) AS amount FROM payments WHERE status IN ('paid','refunded') AND provider <> 'balance' AND paid_at > UTC_TIMESTAMP() - INTERVAL 30 DAY GROUP BY day ORDER BY day"),
    nodesRepo.list(),
    scalar("SELECT COUNT(*) FROM payments WHERE status = 'review'"),
  ]);
  const [failedOrders, workers] = await Promise.all([billing.orders({ page: 1, perPage: 5, status: 'paid', provisioning: 'failed' }), monitoring.workers()]);
  const n = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Number(v)]));
  ok(res, {
    users: n(u), servers: n(s), revenue: n(rev), transactions: Number(tx), orders: n(orders), paymentsInReview: Number(review),
    revenueSeries: series.map((r) => ({ day: r.day, amount: Number(r.amount) })),
    nodes: nodes_.map(serializeNode), failedProvisioning: failedOrders.rows.map((o) => serializeOrder(o, { admin: true })),
    system: { worker: workers.length > 0, nodesOnline: nodes_.filter((x) => x.health === 'online').length, nodesTotal: nodes_.length },
  });
}

// ── Users ──
async function target(req) { const u = await users.findByUuid(req.valid.params.id); if (!u) throw notFound('Pengguna tidak ditemukan.'); return u; }
const userTarget = (u) => ({ type: 'user', id: u.uuid, label: u.email });
/** Admin biasa tidak boleh mengubah staf lain; hanya super admin. */
function guardStaff(req, u) { if (u.role !== 'customer' && req.user.role !== 'super_admin') throw forbidden('Hanya super admin yang dapat mengubah akun staf.'); }

export async function listUsers(req, res) { const r = await users.list(req.valid.query); ok(res, r.rows.map((u) => ({ ...serializeUser(u), servers: Number(u.server_count) })), r.meta); }
export async function showUser(req, res) {
  const u = await target(req);
  const [s, tx, ledger] = await Promise.all([repo.list({ page: 1, perPage: 50, userId: u.id }), billing.transactions({ page: 1, perPage: 20, userId: u.id }), billing.ledger({ page: 1, perPage: 20, userId: u.id })]);
  ok(res, { ...serializeUser(u), servers: s.rows.map((x) => svc.present(x)), transactions: tx.rows, ledger: ledger.rows });
}
export async function editUser(req, res) {
  const u = await target(req), { role, ...fields } = req.valid.body;
  guardStaff(req, u);
  const patch = { ...fields };
  if (role && role !== u.role) {
    if (!req.user.permissions.includes('settings.manage')) throw forbidden('Hanya super admin yang dapat mengubah role.');
    if (u.id === req.user.id) throw conflict('Anda tidak dapat mengubah role akun sendiri.');
    patch.role_id = (await users.roleByName(role)).id;
  }
  if (patch.email && patch.email !== u.email) patch.email_verified_at = null;
  if (Object.keys(patch).length) await users.patch(u.id, patch).catch((err) => { throw err.code === 'ER_DUP_ENTRY' ? conflict('Email sudah dipakai akun lain.') : err; });
  if (patch.role_id) await users.revokeSessions(u.id);
  await log(req, 'user.update', userTarget(u), diff(u, { ...fields, ...(role && { role }) }));
  ok(res, serializeUser(await users.findById(u.id)));
}
export async function setUserStatus(req, res) {
  const u = await target(req), { status, reason } = req.valid.body;
  guardStaff(req, u);
  if (u.id === req.user.id) throw conflict('Anda tidak dapat menangguhkan akun sendiri.');
  await users.patch(u.id, { status });
  if (status === 'suspended') await users.revokeSessions(u.id);
  await log(req, status === 'suspended' ? 'user.suspend' : 'user.activate', userTarget(u), { reason });
  ok(res, serializeUser(await users.findById(u.id)));
}
export async function adjustBalance(req, res) {
  const u = await target(req), { delta, reason, idempotencyKey } = req.valid.body;
  await transaction(async () => {
    const dedupeKey = `adjust-${idempotencyKey}`;
    if (await first('SELECT id FROM balance_ledger WHERE dedupe_key = ?', [dedupeKey])) return;
    const tx = await recordTransaction({ user_id: u.id, type: 'adjustment', direction: delta > 0 ? 'in' : 'out', amount: Math.abs(delta), description: `Penyesuaian saldo: ${reason}` });
    const r = await applyBalance({ userId: u.id, delta, reason, dedupeKey, transactionId: tx, actorId: req.user.id });
    await log(req, 'user.balance_adjust', userTarget(u), { delta, reason, balanceAfter: r.balance });
    await notify(u.id, { category: 'billing', title: delta > 0 ? 'Saldo Anda ditambahkan' : 'Saldo Anda dikurangi', body: `${rupiah(Math.abs(delta))}: ${reason}`, link: '/billing', dedupeKey });
  });
  await pushRefresh(u.uuid, ['billing', 'dashboard']);
  ok(res, serializeUser(await users.findById(u.id)));
}

// ── Servers ──
async function server(req) { const s = await repo.findByPublicId(req.valid.params.id); if (!s) throw notFound('Server tidak ditemukan.'); return s; }
const serverTarget = (s) => ({ type: 'server', id: s.uuid, label: s.name });
export async function listServers(req, res) { const r = await repo.list(req.valid.query); ok(res, r.rows.map((s) => svc.present(s, { admin: true })), r.meta); }
export async function showServer(req, res) { ok(res, svc.present(await server(req), { admin: true })); }
export async function powerServer(req, res) { const s = await server(req); await svc.power(s, req.valid.body.action); await log(req, `server.${req.valid.body.action}`, serverTarget(s)); accepted(res); }
export async function suspendServer(req, res) { const s = await server(req); await svc.suspend(s, 'admin'); await log(req, 'server.suspend', serverTarget(s)); await notify(s.user_id, { category: 'server', level: 'warning', emailPref: 'emailServer', title: `${s.name} ditangguhkan admin`, body: 'Hubungi dukungan untuk informasi lebih lanjut.', link: `/servers/${s.short_id}` }); ok(res); }
export async function unsuspendServer(req, res) { const s = await server(req); await svc.unsuspend(s); await log(req, 'server.unsuspend', serverTarget(s)); ok(res); }
export async function deleteServer(req, res) {
  const s = await server(req);
  if (req.valid.body.confirm !== s.short_id) throw unprocessable('Ketik ID server untuk mengonfirmasi penghapusan.', 'CONFIRMATION_MISMATCH');
  await svc.requestDeletion(s, req.user, req.valid.body.reason);
  await log(req, 'server.delete', serverTarget(s), { reason: req.valid.body.reason, owner: s.user_email });
  accepted(res);
}
export async function transferServer(req, res) { const s = await server(req); await svc.startTransfer(s, req.valid.body.nodeId); await log(req, 'server.transfer', serverTarget(s), { toNode: req.valid.body.nodeId }); accepted(res); }
export async function serverResources(req, res) { ok(res, await svc.resources(await server(req))); }
export async function serverLogs(req, res) { const s = await server(req); ok(res, await (await svc.agentOf(s)).logs(s.uuid)); }

// ── Nodes ──
const nid = (req) => req.valid.params.id;
const nodeTarget = (n) => ({ type: 'node', id: n.id, label: n.name });
export async function listNodes(_req, res) { ok(res, await nodes.list()); }
export async function showNode(req, res) { const n = await nodes.get(nid(req)); ok(res, { ...serializeNode(n), allocationList: await nodesRepo.allocations(n.id) }); }
export async function createNode(req, res) { const n = await nodes.create(req.valid.body); await log(req, 'node.create', nodeTarget(n)); created(res, n); }
export async function editNode(req, res) { const before = serializeNode(await nodes.get(nid(req))); const n = await nodes.edit(nid(req), req.valid.body); await log(req, 'node.update', nodeTarget(n), diff(before, req.valid.body)); ok(res, n); }
export async function removeNode(req, res) { const n = await nodes.remove(nid(req)); await log(req, 'node.delete', nodeTarget(n)); ok(res); }
export async function testNode(req, res) { await nodes.checkNode(await nodes.get(nid(req))); ok(res, serializeNode(await nodes.get(nid(req)))); }
export async function enrollNode(req, res) { const r = await nodes.createEnrollment(nid(req)); await log(req, 'node.enroll_token', { type: 'node', id: nid(req) }); created(res, r); }
export async function addAllocations(req, res) { const r = await nodes.addAllocations(nid(req), req.valid.body); await log(req, 'node.allocations_add', { type: 'node', id: nid(req) }, { ...req.valid.body, ...r }); created(res, r); }
export async function removeAllocations(req, res) { const r = await nodes.removeAllocations(nid(req), req.valid.body.ids); await log(req, 'node.allocations_remove', { type: 'node', id: nid(req) }, r); ok(res, r); }
export async function listDbHosts(_req, res) { ok(res, await databases.listHosts()); }
export async function createDbHost(req, res) { const id = await databases.createHost(req.valid.body); await log(req, 'database_host.create', { type: 'database_host', id, label: req.valid.body.name }); created(res, { id }); }
export async function removeDbHost(req, res) { await databases.removeHost(nid(req)); await log(req, 'database_host.delete', { type: 'database_host', id: nid(req) }); ok(res); }

// ── Products ──
const slugify = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'paket';
async function saveProduct(id, b) {
  return transaction(async () => {
    const row = { name: b.name, description: b.description, price: b.price, duration_days: b.durationDays, stock: b.stock, is_active: b.isActive, is_featured: b.isFeatured, sort_order: b.sortOrder };
    const limits = { memory_mb: b.memoryMb, cpu_percent: b.cpuPercent, disk_mb: b.diskMb, backup_limit: b.backupLimit, database_limit: b.databaseLimit };
    if (id) { await update('products', { id }, row); await update('product_limits', { product_id: id }, limits); }
    else { id = await insert('products', { slug: `${slugify(b.name)}-${Date.now().toString(36)}`, ...row }); await insert('product_limits', { product_id: id, ...limits }); }
    await query('DELETE FROM product_nodes WHERE product_id = ?', [id]);
    if (b.nodeIds.length) await query('INSERT INTO product_nodes (product_id, node_id) VALUES ?', [b.nodeIds.map((n) => [id, n])]).catch((err) => { throw err.code === 'ER_NO_REFERENCED_ROW_2' ? unprocessable('Node yang dipilih tidak ada.') : err; });
    return catalog.product(id);
  });
}
export async function listProducts(_req, res) { ok(res, (await catalog.products()).map(serializeProduct)); }
export async function createProduct(req, res) { const p = await saveProduct(null, req.valid.body); await log(req, 'product.create', { type: 'product', id: p.id, label: p.name }); created(res, serializeProduct(p)); }
export async function editProduct(req, res) {
  const before = await catalog.product(nid(req));
  if (!before) throw notFound('Produk tidak ditemukan.');
  const p = await saveProduct(before.id, req.valid.body);
  await log(req, 'product.update', { type: 'product', id: p.id, label: p.name }, diff(serializeProduct(before), serializeProduct(p)));
  ok(res, serializeProduct(p));
}
/** Produk diarsipkan agar riwayat order dan server lama tetap utuh. */
export async function deleteProduct(req, res) {
  const p = await catalog.product(nid(req));
  if (!p) throw notFound('Produk tidak ditemukan.');
  await update('products', { id: p.id }, { deleted_at: new Date(), is_active: 0 });
  await log(req, 'product.delete', { type: 'product', id: p.id, label: p.name });
  ok(res);
}
export async function listSoftware(_req, res) { ok(res, (await catalog.software()).map((s) => ({ id: s.id, slug: s.slug, name: s.name, isActive: Boolean(s.is_active), versions: Number(s.version_count), syncedAt: s.synced_at, syncError: s.sync_error }))); }
export async function toggleSoftware(req, res) { await update('software', { id: nid(req) }, { is_active: req.body.isActive === true ? 1 : 0 }); await log(req, 'software.update', { type: 'software', id: nid(req) }, { isActive: req.body.isActive === true }); ok(res); }
export async function syncSoftware(req, res) { await enqueue('maintenance', 'sync-software', {}, { jobId: `sync-software-${Math.floor(Date.now() / 30_000)}` }); await log(req, 'software.sync', { type: 'software' }); accepted(res); }

// ── Orders & payments ──
async function order(req) { const o = await billing.order(req.valid.params.id); if (!o) throw notFound('Order tidak ditemukan.'); return o; }
const orderTarget = (o) => ({ type: 'order', id: o.number, label: o.number });
export async function listOrders(req, res) { const r = await billing.orders(req.valid.query); ok(res, r.rows.map((o) => serializeOrder(o, { admin: true })), r.meta); }
export async function showOrder(req, res) {
  const o = await order(req);
  const [p, job] = await Promise.all([billing.payments({ page: 1, perPage: 20, orderId: o.id }), first("SELECT * FROM automation_jobs WHERE queue = 'provisioning' AND subject_type = 'order' AND subject_id = ? ORDER BY id DESC LIMIT 1", [o.id])]);
  ok(res, { ...serializeOrder(o, { admin: true }), config: parseJson(o.item_config, {}), payments: p.rows.map((x) => serializePayment(x, { admin: true })), job: job && presentJob(job) });
}
export async function retryOrder(req, res) { const o = await order(req); await retryProvisioning(o.id); await log(req, 'order.retry', orderTarget(o)); accepted(res); }
export async function cancelOrder(req, res) { const o = await order(req); await closeOrder(o.id, 'cancelled'); await log(req, 'order.cancel', orderTarget(o)); await pushRefresh(o.user_uuid, ['billing']); ok(res); }
export async function refundOrder(req, res) { const o = await order(req); await payments.refundOrder(req.user, o.number, req.valid.body); await log(req, 'payment.refund', orderTarget(o), req.valid.body); ok(res); }
export async function listPayments(req, res) { const r = await billing.payments(req.valid.query); ok(res, r.rows.map((p) => serializePayment(p, { admin: true })), r.meta); }
async function payment(req) { const p = await billing.payment(req.valid.params.id); if (!p) throw notFound('Pembayaran tidak ditemukan.'); return p; }
export async function showPayment(req, res) {
  const p = await payment(req);
  const logs = await query('SELECT id, signature_valid, result, payload, created_at, processed_at FROM payment_webhooks WHERE payment_id = ? ORDER BY id DESC LIMIT 50', [p.id]);
  ok(res, { ...serializePayment(p, { admin: true }), webhooks: logs.map((l) => { const { signature_key: _, ...body } = parseJson(l.payload, {}); return { id: l.id, result: l.result, payload: body, createdAt: l.created_at, processedAt: l.processed_at }; }) });
}
export async function paymentProof(req, res) { const { data, type } = await payments.readProof(await payment(req)); res.set({ 'Content-Type': type, 'Cache-Control': 'private, no-store', 'Content-Security-Policy': "default-src 'none'" }).send(data); }
export async function verifyPayment(req, res) { const p = await payments.verifyManual(req.user, req.valid.params.id, req.valid.body); await log(req, req.valid.body.approve ? 'payment.approve' : 'payment.reject', { type: 'payment', id: p.reference, label: p.user_email }, { amount: p.amount, note: req.valid.body.note }); ok(res, serializePayment(p, { admin: true })); }
export async function syncPayment(req, res) { const p = await payment(req); if (!p.checkout_url) throw conflict('Pembayaran ini tidak memakai gateway.'); const result = await payments.syncFromProvider(p); await log(req, 'payment.sync', { type: 'payment', id: p.reference }, { result }); ok(res, { result }); }

// ── Vouchers ──
const presentVoucher = (v) => ({ id: v.id, code: v.code, discountType: v.discount_type, discountValue: v.discount_value, minPurchase: v.min_purchase, maxDiscount: v.max_discount, usageLimit: v.usage_limit, perUserLimit: v.per_user_limit, expiresAt: v.expires_at, isActive: Boolean(v.is_active), used: Number(v.used ?? 0), createdAt: v.created_at });
const voucherRow = (b) => ({ code: b.code, discount_type: b.discountType, discount_value: b.discountValue, min_purchase: b.minPurchase, max_discount: b.maxDiscount, usage_limit: b.usageLimit, per_user_limit: b.perUserLimit, expires_at: b.expiresAt, is_active: b.isActive });
const dupVoucher = (err) => { throw err.code === 'ER_DUP_ENTRY' ? conflict('Kode voucher sudah dipakai.') : err; };
export async function listVouchers(_req, res) { ok(res, (await query('SELECT v.*, (SELECT COUNT(*) FROM voucher_usages u WHERE u.voucher_id = v.id) AS used FROM vouchers v ORDER BY v.id DESC')).map(presentVoucher)); }
export async function createVoucher(req, res) { const id = await insert('vouchers', voucherRow(req.valid.body)).catch(dupVoucher); await log(req, 'voucher.create', { type: 'voucher', id, label: req.valid.body.code }); created(res, { id }); }
export async function editVoucher(req, res) { if (!(await update('vouchers', { id: nid(req) }, voucherRow(req.valid.body)).catch(dupVoucher))) throw notFound('Voucher tidak ditemukan.'); await log(req, 'voucher.update', { type: 'voucher', id: nid(req), label: req.valid.body.code }); ok(res); }
export async function deleteVoucher(req, res) {
  if (Number(await scalar('SELECT COUNT(*) FROM voucher_usages WHERE voucher_id = ?', [nid(req)]))) throw conflict('Voucher sudah pernah dipakai. Nonaktifkan saja agar riwayatnya tetap ada.');
  await query('DELETE FROM vouchers WHERE id = ?', [nid(req)]);
  await log(req, 'voucher.delete', { type: 'voucher', id: nid(req) });
  ok(res);
}

// ── Backups ──
export async function listBackups(req, res) { const r = await backupsRepo.list(req.valid.query); const size = await scalar("SELECT COALESCE(SUM(size_bytes),0) FROM backups WHERE status = 'completed'"); ok(res, r.rows.map(serializeBackup), { ...r.meta, totalBytes: Number(size) }); }
async function backup(req) { const b = await backupsRepo.findByUuid(req.valid.params.id); if (!b) throw notFound('Backup tidak ditemukan.'); return { b, s: await repo.findById(b.server_id) }; }
export async function removeBackup(req, res) { const { b, s } = await backup(req); await deleteBackup(s, b); await log(req, 'backup.delete', serverTarget(s), { name: b.name }); ok(res); }
export async function restoreBackup(req, res) { const { b, s } = await backup(req); await requestRestore(s, b); await log(req, 'backup.restore', serverTarget(s), { name: b.name }); accepted(res); }

// ── Automation ──
const presentJob = (j) => ({ id: j.id, queue: j.queue, jobId: j.job_id, name: j.name, subject: j.subject_type ? `${j.subject_type} #${j.subject_id}` : null, status: j.status, attempts: j.attempts, maxAttempts: j.max_attempts, error: j.error, logs: parseJson(j.logs, []), createdAt: j.created_at, startedAt: j.started_at, completedAt: j.completed_at });
export async function automation(_req, res) {
  const [stats, workers, schedulers] = await Promise.all([monitoring.queueStats(), monitoring.workers(), Promise.all(SCHEDULES.map(async (s) => { const j = await queues[s.queue].getJobScheduler(s.id); return { id: s.id, label: s.label, queue: s.queue, every: s.every ?? null, pattern: s.pattern ?? null, nextRunAt: j?.next ? new Date(j.next) : null, registered: Boolean(j) }; }))]);
  ok(res, { queues: stats, workers, schedulers });
}
export async function listJobs(req, res) {
  const { page, perPage, queue, status } = req.valid.query, where = [], params = [];
  if (queue) { where.push('queue = ?'); params.push(queue); }
  if (status) { where.push('status = ?'); params.push(status); }
  const { paginate } = await import('../config/database.js');
  const r = await paginate({ select: '*', from: 'automation_jobs', where, params, orderBy: 'id DESC', page, perPage });
  ok(res, r.rows.map(presentJob), r.meta);
}
export async function pauseQueue(req, res) {
  const { name } = req.params;
  if (!Object.hasOwn(QUEUES, name)) throw notFound('Queue tidak ditemukan.');
  await (req.valid.body.paused ? queues[name].pause() : queues[name].resume());
  await log(req, req.valid.body.paused ? 'queue.pause' : 'queue.resume', { type: 'queue', id: name });
  ok(res);
}
export async function retryJob(req, res) {
  const j = await first('SELECT * FROM automation_jobs WHERE id = ?', [nid(req)]);
  if (!j) throw notFound('Job tidak ditemukan.');
  if (j.status !== 'failed') throw conflict('Hanya job gagal yang dapat dicoba ulang.');
  if (j.queue === 'provisioning') await retryProvisioning(j.subject_id);
  else if (j.queue === 'restore' || j.name === 'create') throw conflict('Mulai ulang proses ini dari halaman backup server agar datanya tetap konsisten.');
  else {
    // Isi job diambil dari BullMQ karena payload di database tidak menyimpan data email.
    const original = await queues[j.queue].getJob(j.job_id);
    if (!original) throw conflict('Data job ini sudah dibersihkan dari Redis dan tidak dapat diulang.');
    const jobId = j.job_id.startsWith('repeat:') ? `manual-${j.id}` : j.job_id;
    await requeue(j.queue, j.name, original.data, { jobId, subject: [j.subject_type, j.subject_id] });
  }
  await log(req, 'job.retry', { type: 'job', id: j.job_id, label: `${j.queue}/${j.name}` });
  accepted(res);
}
export async function runSchedule(req, res) {
  const s = SCHEDULES.find((x) => x.id === req.params.name);
  if (!s) throw notFound('Scheduler tidak ditemukan.');
  await enqueue(s.queue, s.name, {}, { jobId: `manual-${s.id}-${Math.floor(Date.now() / 5000)}` });
  await log(req, 'schedule.run', { type: 'schedule', id: s.id, label: s.label });
  accepted(res);
}

// ── Sistem ──
export async function system(_req, res) { ok(res, await monitoring.systemStatus()); }
export async function auditLogs(req, res) { const { scope, ...q } = req.valid.query; const r = await listAudit({ ...q, adminOnly: scope === 'admin' }); ok(res, r.rows, r.meta); }
export async function settings(_req, res) { ok(res, await getSettings()); }
export async function saveSettings(req, res) {
  const before = await getSettings();
  for (const [k, val] of Object.entries(req.valid.body)) await saveSetting(k, val, req.user.id);
  await log(req, 'settings.update', { type: 'settings' }, Object.fromEntries(Object.entries(req.valid.body).map(([k, val]) => [k, { before: before[k], after: val }])));
  ok(res, await getSettings());
}
