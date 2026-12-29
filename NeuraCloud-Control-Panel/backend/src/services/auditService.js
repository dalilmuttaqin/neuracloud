import { insert, json, like, paginate, parseJson } from '../config/database.js';
import { logger } from '../config/logger.js';

/**
 * actor: baris user atau null (sistem). Kegagalan menulis log tidak membatalkan aksi yang sudah terjadi,
 * kecuali dipanggil di dalam transaksi.
 */
export async function audit({ actor = null, action, target = {}, metadata = null, ip = null }) {
  const row = {
    actor_id: actor?.id ?? null,
    actor_label: actor ? actor.email : 'system',
    is_admin: actor ? actor.role !== 'customer' : 0,
    action,
    target_type: target.type ?? null,
    target_id: target.id == null ? null : String(target.id),
    target_label: target.label?.slice(0, 191) ?? null,
    metadata: json(metadata),
    ip,
  };
  await insert('audit_logs', row).catch((err) => logger.error({ err, action }, 'Gagal menulis audit log'));
}

/** Membentuk { field: [lama, baru] } hanya untuk nilai yang berubah. */
export const diff = (before, after) => Object.fromEntries(
  Object.entries(after).filter(([k, v]) => String(before?.[k] ?? '') !== String(v ?? '')).map(([k, v]) => [k, [before?.[k] ?? null, v]]),
);

export async function listAudit({ page, perPage, search, action, adminOnly, actorId, serverUuid, targetType }) {
  const where = [], params = [];
  if (adminOnly) where.push('is_admin = 1');
  if (actorId) { where.push('actor_id = ?'); params.push(actorId); }
  if (serverUuid) { where.push("target_type = 'server' AND target_id = ?"); params.push(serverUuid); }
  if (targetType) { where.push('target_type = ?'); params.push(targetType); }
  if (action) { where.push('action LIKE ?'); params.push(`${action.replace(/[\\%_]/g, '\\$&')}%`); }
  if (search) { where.push('(actor_label LIKE ? OR target_label LIKE ? OR target_id = ?)'); params.push(like(search), like(search), search); }
  const { rows, meta } = await paginate({ select: '*', from: 'audit_logs', where, params, orderBy: 'id DESC', page, perPage });
  return {
    meta,
    rows: rows.map((r) => ({
      id: r.id, actor: r.actor_label, action: r.action, targetType: r.target_type, targetId: r.target_id, targetLabel: r.target_label,
      metadata: parseJson(r.metadata), ip: r.ip, createdAt: r.created_at,
    })),
  };
}
