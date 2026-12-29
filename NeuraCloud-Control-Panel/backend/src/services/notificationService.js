import { afterCommit, first, insert, paginate, parseJson, query, scalar } from '../config/database.js';
import { publish } from '../config/redis.js';
import { enqueue } from '../jobs/queues.js';
import { DEFAULT_PREFS, serializeNotification } from '../models/serializers.js';
import * as users from '../repositories/users.js';
import { env } from '../config/env.js';

/**
 * Menyimpan notifikasi, mendorongnya ke browser, dan mengantrekan email sesuai preferensi.
 * dedupeKey menjamin satu kejadian hanya diberitahukan sekali walau job diulang.
 */
export async function notify(userId, { category, level = 'info', title, body, link = null, dedupeKey = null, emailPref = null, mail = null }) {
  let id;
  try {
    id = await insert('notifications', { user_id: userId, category, level, title, body: body.slice(0, 500), link, dedupe_key: dedupeKey });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return null;
    throw err;
  }
  await afterCommit(async () => {
    const row = await first('SELECT * FROM notifications WHERE id = ?', [id]);
    const user = await users.findById(userId);
    await publish(`user:${user.uuid}`, { type: 'notification', data: serializeNotification(row) });
    const prefs = { ...DEFAULT_PREFS, ...parseJson(user.notification_prefs, {}) };
    if (emailPref && prefs[emailPref] !== false) {
      await enqueue('notifications', 'send-email', {
        to: user.email, subject: title, title, greeting: `Halo ${user.name},`, lines: mail?.lines ?? [body],
        action: link ? { label: mail?.label ?? 'Buka panel', url: `${env.FRONTEND_URL}${link}` } : undefined,
      }, { jobId: `mail-${id}`, subject: ['notification', id] });
    }
  });
  return id;
}

/** Memberi tahu browser agar memuat ulang data tertentu. */
export const pushRefresh = (userUuid, topics) => publish(`user:${userUuid}`, { type: 'refresh', topics });

export async function listNotifications(userId, { page, perPage, unread }) {
  const { rows, meta } = await paginate({ select: '*', from: 'notifications', where: ['user_id = ?', ...(unread ? ['read_at IS NULL'] : [])], params: [userId], orderBy: 'id DESC', page, perPage });
  meta.unread = Number(await scalar('SELECT COUNT(*) FROM notifications WHERE user_id = ? AND read_at IS NULL', [userId]));
  return { rows: rows.map(serializeNotification), meta };
}
export const markRead = (userId, ids) => query(`UPDATE notifications SET read_at = UTC_TIMESTAMP() WHERE user_id = ? AND read_at IS NULL${ids?.length ? ' AND id IN (?)' : ''}`, ids?.length ? [userId, ids] : [userId]);
