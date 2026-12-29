import { first, query } from '../config/database.js';
import * as catalog from '../repositories/catalog.js';
import * as servers from '../repositories/servers.js';
import { availableMethods } from '../integrations/payments/index.js';
import { serializeProduct } from '../models/serializers.js';
import { listAudit } from '../services/auditService.js';
import * as notifications from '../services/notificationService.js';
import { present } from '../services/serverService.js';
import { getSettings } from '../services/settingsService.js';
import { ok } from '../utils/http.js';

export async function dashboard(req, res) {
  const uid = req.user.id;
  const [counts, tx, list, notif, activity, pending] = await Promise.all([
    first("SELECT COUNT(*) AS total, COALESCE(SUM(status = 'active'), 0) AS active, COALESCE(SUM(status = 'active' AND power_state = 'running'), 0) AS running, COALESCE(SUM(status = 'suspended'), 0) AS suspended, COALESCE(SUM(memory_mb), 0) AS memory, COALESCE(SUM(cpu_percent), 0) AS cpu, COALESCE(SUM(disk_mb), 0) AS disk FROM servers WHERE user_id = ? AND status <> 'deleting'", [uid]),
    first('SELECT COUNT(*) AS n FROM transactions WHERE user_id = ?', [uid]),
    servers.list({ page: 1, perPage: 100, userId: uid }),
    notifications.listNotifications(uid, { page: 1, perPage: 5 }),
    listAudit({ page: 1, perPage: 8, actorId: uid }),
    query("SELECT number, total, expires_at AS expiresAt FROM orders o WHERE user_id = ? AND status = 'pending' AND expires_at > UTC_TIMESTAMP() AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.status = 'review') ORDER BY id DESC LIMIT 3", [uid]),
  ]);
  const usage = new Map((await servers.latestUsage(list.rows.filter((s) => s.status === 'active').map((s) => s.id))).map((u) => [u.server_id, u]));
  const fresh = (u) => u && Date.now() - u.recorded_at.getTime() < 300_000;
  const sum = (k) => [...usage.values()].filter(fresh).reduce((a, u) => a + Number(u[k]), 0);
  const soon = Date.now() + 7 * 86400_000;
  ok(res, {
    servers: { total: Number(counts.total), active: Number(counts.active), running: Number(counts.running), suspended: Number(counts.suspended) },
    balance: req.user.balance,
    transactions: Number(tx.n),
    resources: {
      memory: { used: sum('memory_bytes'), limit: Number(counts.memory) * 1048576 },
      cpu: { used: sum('cpu_percent'), limit: Number(counts.cpu) },
      disk: { used: [...usage.values()].reduce((a, u) => a + Number(u.disk_bytes), 0), limit: Number(counts.disk) * 1048576 },
      hasData: usage.size > 0,
    },
    expiring: list.rows.filter((s) => s.expires_at && s.expires_at.getTime() < soon && s.status !== 'deleting').sort((a, b) => a.expires_at - b.expires_at).slice(0, 5).map((s) => present(s)),
    recentServers: list.rows.slice(0, 4).map((s) => present(s)),
    pendingOrders: pending,
    notifications: notif.rows,
    unread: notif.meta.unread,
    activity: activity.rows,
  });
}

export async function listNotifications(req, res) { const r = await notifications.listNotifications(req.user.id, req.valid.query); ok(res, r.rows, r.meta); }
export async function markRead(req, res) { await notifications.markRead(req.user.id, req.valid.body.ids); ok(res); }
export async function activity(req, res) { const r = await listAudit({ ...req.valid.query, actorId: req.user.id }); ok(res, r.rows, r.meta); }

// ── Publik ──
export async function plans(_req, res) {
  const rows = await catalog.products({ activeOnly: true });
  ok(res, rows.map((p) => { const { sold: _sold, stock: _stock, nodeIds: _nodes, ...pub } = serializeProduct(p); return pub; }));
}
export async function software(_req, res) {
  const list = await catalog.software({ activeOnly: true });
  ok(res, await Promise.all(list.map(async (s) => ({ slug: s.slug, name: s.name, description: s.description, versions: (await catalog.versions(s.id)).map((v) => ({ version: v.version, java: v.java_version })) }))));
}
export async function publicInfo(_req, res) {
  const s = await getSettings();
  const locations = (await query("SELECT DISTINCT location FROM nodes WHERE is_active = 1 AND location <> ''")).map((r) => r.location);
  ok(res, { support: s.support, registrationEnabled: s.registration.enabled, locations, paymentMethods: availableMethods(s).map((m) => m.label), topup: { min: s.billing.topupMin, max: s.billing.topupMax }, expiration: { graceDays: s.expiration.graceDays, retentionDays: s.expiration.retentionDays, autoDelete: s.expiration.autoDelete } });
}
