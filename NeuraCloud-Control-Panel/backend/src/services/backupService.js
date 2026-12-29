import { afterCommit, first, insert, query, transaction, update } from '../config/database.js';
import { env } from '../config/env.js';
import { agentFor } from '../integrations/agent.js';
import { enqueue } from '../jobs/queues.js';
import * as backups from '../repositories/backups.js';
import * as nodes from '../repositories/nodes.js';
import * as servers from '../repositories/servers.js';
import { uuid } from '../utils/crypto.js';
import { conflict, notFound, unprocessable } from '../utils/errors.js';
import { tzOffsetMinutes } from '../utils/format.js';
import { notify, pushRefresh } from './notificationService.js';
import { getSettings } from './settingsService.js';
import { assertUsable } from './serverService.js';

const refresh = (s) => pushRefresh(s.user_uuid, [`server:${s.short_id}`, 'backups']);

export async function createBackup(server, { name, source = 'manual', userId = null }) {
  assertUsable(server);
  if (server.backup_limit < 1) throw unprocessable('Paket Anda tidak menyertakan backup.', 'BACKUP_DISABLED');
  return transaction(async () => {
    await servers.lock(server.id);
    if (await first("SELECT id FROM backups WHERE server_id = ? AND status IN ('pending','processing')", [server.id])) throw conflict('Masih ada backup yang sedang berjalan.', 'BACKUP_IN_PROGRESS');
    if ((await backups.countActive(server.id)) >= server.backup_limit) throw conflict(`Kuota ${server.backup_limit} backup sudah terpakai. Hapus backup lama terlebih dahulu.`, 'BACKUP_QUOTA');
    const id = uuid();
    const backupId = await backups.create({ uuid: id, server_id: server.id, node_id: server.node_id, name, source, created_by: userId });
    await afterCommit(async () => {
      await enqueue('backup', 'create', { backupId }, { jobId: `backup-${backupId}`, subject: ['backup', backupId] });
      await refresh(server);
    });
    return backups.findByUuid(id);
  });
}

/** Worker: meminta Wings membuat arsip. Status completed hanya diberikan setelah Wings melaporkan selesai. */
export async function runBackup(backupId, log) {
  const b = await first('SELECT * FROM backups WHERE id = ?', [backupId]);
  if (!b || b.status === 'completed') return log('Tidak ada yang perlu dikerjakan.');
  const s = await servers.findById(b.server_id);
  if (b.status === 'processing') await log('Mengulang permintaan backup ke node.');
  await backups.patch(b.id, { status: 'processing', error: null });
  await agentFor(await nodes.findRaw(b.node_id)).createBackup(s.uuid, b.uuid);
  await log(`Node ${s.node_name} mulai mengarsipkan server ${s.short_id}.`);
  await refresh(s);
}

export async function failBackup(backupId, message) {
  const b = await first('SELECT * FROM backups WHERE id = ?', [backupId]);
  if (!b || b.status === 'completed') return;
  await backups.patch(b.id, { status: 'failed', error: message.slice(0, 500), completed_at: new Date() });
  const s = await servers.findById(b.server_id);
  await notify(s.user_id, { category: 'server', level: 'error', emailPref: 'emailServer', dedupeKey: `backup-failed-${b.id}`, title: `Backup ${s.name} gagal`, body: `"${b.name}" tidak berhasil dibuat. ${message}`, link: `/servers/${s.short_id}/backups` });
  await refresh(s);
}

/** Callback Wings. */
export async function reportBackup(nodeId, backupUuid, { successful, size, checksum, checksum_type: type }) {
  const b = await backups.findByUuid(backupUuid);
  if (!b || b.node_id !== nodeId) throw notFound('Backup tidak ditemukan.');
  if (b.status === 'completed') throw conflict('Backup sudah selesai.');
  if (!successful) return failBackup(b.id, 'Node melaporkan arsip gagal dibuat.');
  await backups.patch(b.id, { status: 'completed', size_bytes: size, checksum: checksum ? `${type}:${checksum}` : null, error: null, completed_at: new Date() });
  const s = await servers.findById(b.server_id);
  if (b.source === 'scheduled') await applyRetention(s);
  await refresh(s);
}

async function applyRetention(server) {
  const sched = await backups.schedule(server.id);
  if (!sched) return;
  const old = await query("SELECT * FROM backups WHERE server_id = ? AND source = 'scheduled' AND status = 'completed' AND is_locked = 0 ORDER BY id DESC LIMIT 1000 OFFSET ?", [server.id, sched.retention]);
  for (const b of old) await enqueue('backup', 'delete', { backupId: b.id }, { jobId: `backup-delete-${b.id}`, subject: ['backup', b.id] });
}

export async function deleteBackup(server, backup) {
  if (backup.is_locked) throw conflict('Backup terkunci. Buka kunci sebelum menghapus.', 'BACKUP_LOCKED');
  if (['pending', 'processing'].includes(backup.status)) throw conflict('Backup masih diproses.', 'BACKUP_IN_PROGRESS');
  await agentFor(await nodes.findRaw(backup.node_id)).deleteBackup(server.uuid, backup.uuid);
  await backups.remove(backup.id);
  await refresh(server);
}

export async function requestRestore(server, backup) {
  assertUsable(server);
  if (backup.status !== 'completed') throw conflict('Hanya backup yang sudah selesai yang dapat dipulihkan.');
  if (backup.node_id !== server.node_id) throw conflict('Backup ini berada di node lama dan tidak dapat dipulihkan.');
  if (server.power_state !== 'offline') throw conflict('Matikan server sebelum memulihkan backup.', 'SERVER_RUNNING');
  await transaction(async () => {
    const row = await servers.lock(server.id);
    if (row.status !== 'active') throw conflict('Server sedang mengerjakan proses lain.');
    await servers.setStatus(server.id, 'restoring');
    await afterCommit(() => enqueue('restore', 'restore', { backupId: backup.id }, { jobId: `restore-${backup.id}-${Date.now()}`, subject: ['backup', backup.id] }));
  });
  await refresh(server);
}

export async function runRestore(backupId, log) {
  const b = await first('SELECT * FROM backups WHERE id = ?', [backupId]);
  if (!b) return;
  const s = await servers.findById(b.server_id);
  if (s.status !== 'restoring') return log('Server tidak sedang dalam proses restore.');
  await agentFor(await nodes.findRaw(b.node_id)).restoreBackup(s.uuid, b.uuid);
  await log(`Node ${s.node_name} sedang mengekstrak "${b.name}".`);
}

export async function reportRestore(nodeId, backupUuid, successful) {
  const b = await backups.findByUuid(backupUuid);
  if (!b || b.node_id !== nodeId) throw notFound('Backup tidak ditemukan.');
  await finishRestore(b, successful);
}
export async function finishRestore(b, successful) {
  const s = await servers.findById(b.server_id);
  if (s.status !== 'restoring') return;
  await servers.setStatus(s.id, 'active');
  await notify(s.user_id, successful
    ? { category: 'server', level: 'success', title: `${s.name} dipulihkan`, body: `Server kembali ke kondisi backup "${b.name}".`, link: `/servers/${s.short_id}` }
    : { category: 'server', level: 'error', emailPref: 'emailServer', title: `Pemulihan ${s.name} gagal`, body: `Backup "${b.name}" tidak berhasil dipulihkan. Periksa file server atau hubungi dukungan.`, link: `/servers/${s.short_id}/backups` });
  await refresh(s);
}

// ── Jadwal ──
export function nextRun({ frequency, hour, weekday }, from = new Date()) {
  const offset = tzOffsetMinutes(from, env.APP_TIMEZONE) * 60_000;
  const local = new Date(from.getTime() + offset); // field UTC = jam lokal
  const at = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), hour));
  const step = { every_6h: 6, every_12h: 12, daily: 24, weekly: 168 }[frequency] * 3600_000;
  if (frequency === 'weekly') at.setUTCDate(at.getUTCDate() + ((weekday - at.getUTCDay() + 7) % 7));
  let t = at.getTime();
  while (t > local.getTime() + step) t -= step;
  while (t <= local.getTime()) t += step;
  return new Date(t - offset);
}

export async function saveSchedule(server, data) {
  if (server.backup_limit < 1) throw unprocessable('Paket Anda tidak menyertakan backup.', 'BACKUP_DISABLED');
  const max = Math.min(server.backup_limit, (await getSettings()).backups.maxRetention);
  if (data.retention > max) throw unprocessable(`Retensi maksimal untuk paket ini ${max} backup.`, 'RETENTION_LIMIT');
  const row = { frequency: data.frequency, hour: data.hour, weekday: data.weekday, retention: data.retention, is_active: data.isActive ? 1 : 0, next_run_at: data.isActive ? nextRun(data) : null };
  const existing = await backups.schedule(server.id);
  if (existing) await update('backup_schedules', { id: existing.id }, row); else await insert('backup_schedules', { server_id: server.id, ...row });
  return backups.schedule(server.id);
}

export async function dispatchDue(log) {
  const due = await query("SELECT bs.* FROM backup_schedules bs JOIN servers s ON s.id = bs.server_id WHERE bs.is_active = 1 AND bs.next_run_at <= UTC_TIMESTAMP() AND s.status = 'active' LIMIT 100");
  for (const d of due) {
    await update('backup_schedules', { id: d.id }, { last_run_at: new Date(), next_run_at: nextRun(d) });
    const s = await servers.findById(d.server_id);
    try {
      // Bila kuota penuh, backup terjadwal tertua yang tidak dikunci memberi tempat untuk yang baru.
      if ((await backups.countActive(s.id)) >= s.backup_limit) {
        const oldest = await first("SELECT * FROM backups WHERE server_id = ? AND source = 'scheduled' AND status = 'completed' AND is_locked = 0 ORDER BY id LIMIT 1", [s.id]);
        if (oldest) await deleteBackup(s, oldest);
      }
      await createBackup(s, { name: `Otomatis ${new Date().toLocaleString('id-ID', { timeZone: env.APP_TIMEZONE, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`, source: 'scheduled' });
      await log(`Backup terjadwal dibuat untuk ${s.short_id}.`);
    } catch (err) {
      await log(`${s.short_id}: ${err.message}`);
      await notify(s.user_id, { category: 'server', level: 'warning', emailPref: 'emailServer', dedupeKey: `sched-skip-${d.id}-${new Date().toISOString().slice(0, 10)}`, title: `Backup otomatis ${s.name} dilewati`, body: err.message, link: `/servers/${s.short_id}/backups` });
    }
  }
  const { stuckMinutes } = await getSettings().then((x) => x.backups);
  for (const b of await query("SELECT id FROM backups WHERE status = 'processing' AND created_at < UTC_TIMESTAMP() - INTERVAL ? MINUTE", [stuckMinutes])) await failBackup(b.id, 'Tidak ada kabar dari node hingga batas waktu.');
}
