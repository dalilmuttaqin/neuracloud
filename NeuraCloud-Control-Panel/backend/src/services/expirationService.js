import { query } from '../config/database.js';
import * as servers from '../repositories/servers.js';
import { addDays, formatDate } from '../utils/format.js';
import { notify } from './notificationService.js';
import { requestDeletion, suspend } from './serverService.js';
import { getSettings } from './settingsService.js';
import { audit } from './auditService.js';

/** Tahap: peringatan → expired → suspend setelah grace period → (opsional) hapus setelah retensi. */
export async function scanExpirations(log, now = new Date()) {
  const cfg = (await getSettings()).expiration;
  const warn = [...cfg.warnDays].sort((a, b) => b - a);
  const horizon = addDays(now, Math.max(0, ...warn));
  const rows = await query("SELECT id FROM servers WHERE status = 'active' AND expires_at IS NOT NULL AND expires_at <= ?", [horizon]);
  let warned = 0, suspended = 0, deleted = 0;
  for (const { id } of rows) {
    const s = await servers.findById(id);
    const cycle = s.expires_at.toISOString().slice(0, 10);
    const link = `/servers/${s.short_id}`;
    if (s.expires_at > now) {
      // Hanya tahap terdekat yang dikirim, jadi worker yang sempat mati tidak mengirim beruntun.
      const stage = warn.filter((d) => s.expires_at <= addDays(now, d)).at(-1);
      const sent = await notify(s.user_id, { category: 'server', level: 'warning', emailPref: 'emailExpiry', dedupeKey: `exp-${id}-${cycle}-${stage}`, title: `${s.name} berakhir dalam ${stage} hari`, body: `Masa aktif server berakhir ${formatDate(s.expires_at)}. Perpanjang sekarang agar server tetap menyala.`, link });
      if (sent) warned++;
      continue;
    }
    const suspendAt = addDays(s.expires_at, cfg.graceDays);
    if (suspendAt > now || !cfg.autoSuspend) {
      await notify(s.user_id, { category: 'server', level: 'warning', emailPref: 'emailExpiry', dedupeKey: `exp-${id}-${cycle}-0`, title: `Masa aktif ${s.name} sudah berakhir`, body: cfg.autoSuspend ? `Server akan dibekukan pada ${formatDate(suspendAt)} bila belum diperpanjang.` : 'Segera perpanjang masa aktif server Anda.', link });
      continue;
    }
    const deleteAfter = addDays(now, cfg.retentionDays);
    await suspend(s, 'expired');
    await servers.patch(id, { delete_after: cfg.autoDelete ? deleteAfter : null });
    await audit({ action: 'server.suspend', target: { type: 'server', id: s.uuid, label: s.name }, metadata: { reason: 'expired' } });
    await notify(s.user_id, { category: 'server', level: 'error', emailPref: 'emailExpiry', dedupeKey: `exp-${id}-${cycle}-suspended`, title: `${s.name} dibekukan`, body: `File Anda masih tersimpan. Perpanjang untuk menyalakannya kembali${cfg.autoDelete ? ` sebelum ${formatDate(deleteAfter)}` : ''}.`, link });
    suspended++;
  }

  if (cfg.autoDelete) {
    for (const { id } of await query("SELECT id FROM servers WHERE status = 'suspended' AND suspend_reason = 'expired' AND delete_after IS NOT NULL AND delete_after <= ?", [addDays(now, 3)])) {
      const s = await servers.findById(id);
      if (s.delete_after > now) {
        await notify(s.user_id, { category: 'server', level: 'error', emailPref: 'emailExpiry', dedupeKey: `del-warn-${id}-${s.delete_after.toISOString().slice(0, 10)}`, title: `${s.name} akan dihapus permanen`, body: `Seluruh file server dihapus pada ${formatDate(s.delete_after)}. Perpanjang sebelum tanggal itu untuk menyelamatkannya.`, link: `/servers/${s.short_id}` });
        continue;
      }
      await audit({ action: 'server.delete', target: { type: 'server', id: s.uuid, label: s.name }, metadata: { reason: 'retention', deleteAfter: s.delete_after } });
      await requestDeletion(s, null, 'Masa retensi berakhir');
      deleted++;
    }
  }
  await log(`${warned} peringatan dikirim, ${suspended} server dibekukan, ${deleted} dijadwalkan hapus.`);
}
