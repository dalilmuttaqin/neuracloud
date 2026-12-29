import { afterCommit, json, parseJson, query, transaction } from '../config/database.js';
import { logger } from '../config/logger.js';
import { agentFor } from '../integrations/agent.js';
import { startupCommand, startupOf } from '../integrations/wings/serverConfig.js';
import { requeue } from '../jobs/queues.js';
import { JAVA_IMAGES, serializeServer } from '../models/server.js';
import * as backupsRepo from '../repositories/backups.js';
import * as catalog from '../repositories/catalog.js';
import * as nodes from '../repositories/nodes.js';
import * as servers from '../repositories/servers.js';
import { conflict, notFound, unprocessable } from '../utils/errors.js';
import { fits } from './capacityService.js';
import { dropAllForServer } from './databaseService.js';
import { notify, pushRefresh } from './notificationService.js';
import { watchPower } from './powerWatcher.js';
import { deleteServerJob } from './provisioningService.js';

export const agentOf = async (server) => agentFor(await nodes.findRaw(server.node_id));

const BLOCKED = {
  installing: 'Server masih dalam proses instalasi.',
  install_failed: 'Instalasi server belum berhasil. Pasang ulang software terlebih dahulu.',
  suspended: 'Server ditangguhkan. Perpanjang masa aktif untuk memakainya kembali.',
  restoring: 'Server sedang dipulihkan dari backup.',
  transferring: 'Server sedang dipindahkan ke node lain.',
  deleting: 'Server sedang dihapus.',
};
export function assertUsable(server, allow = []) {
  if (server.status !== 'active' && !allow.includes(server.status)) throw conflict(BLOCKED[server.status], `SERVER_${server.status.toUpperCase()}`);
}

export async function power(server, action) {
  assertUsable(server);
  await (await agentOf(server)).power(server.uuid, action);
  const optimistic = { start: 'starting', restart: 'stopping', stop: 'stopping' }[action];
  if (optimistic && !(action === 'stop' && server.power_state === 'offline')) await servers.patch(server.id, { power_state: optimistic });
  watchPower(server, action === 'start' || action === 'restart' ? 'running' : 'offline');
  await pushRefresh(server.user_uuid, ['servers', `server:${server.short_id}`]);
}

export async function sendCommand(server, command) {
  assertUsable(server);
  if (server.power_state === 'offline') throw conflict('Server sedang offline. Nyalakan server untuk mengirim perintah.', 'SERVER_OFFLINE');
  await (await agentOf(server)).command(server.uuid, [command]);
}

export async function resources(server) {
  const live = server.status === 'active' ? await (await agentOf(server)).getServer(server.uuid) : null;
  const u = live?.utilization;
  return {
    state: live?.state ?? 'offline',
    cpuPercent: u?.cpu_absolute ?? 0, memoryBytes: u?.memory_bytes ?? 0, diskBytes: u?.disk_bytes ?? 0,
    rxBytes: u?.network?.rx_bytes ?? 0, txBytes: u?.network?.tx_bytes ?? 0, uptimeMs: u?.uptime ?? 0,
    limits: { cpuPercent: server.cpu_percent, memoryBytes: server.memory_mb * 1048576, diskBytes: server.disk_mb * 1048576 },
  };
}

export async function history(server, range) {
  const [hours, bucket] = { '1h': [1, 60], '6h': [6, 300], '24h': [24, 900], '7d': [168, 7200] }[range];
  return (await servers.usageHistory(server.id, hours, bucket)).map((r) => ({ at: r.at, cpu: Number(r.cpu), memory: Number(r.memory), disk: Number(r.disk), rx: Number(r.rx), tx: Number(r.tx) }));
}

/** Menyimpan perubahan lalu meminta Wings membaca ulang konfigurasi dari panel. */
async function saveAndSync(server, patch) {
  await servers.patch(server.id, patch);
  if (!['installing', 'install_failed', 'deleting'].includes(server.status)) {
    // Wings juga selalu mengambil konfigurasi terbaru saat server dinyalakan.
    await (await agentOf(server)).sync(server.uuid).catch((err) => logger.warn({ err: err.message, server: server.uuid }, 'Sinkronisasi ditunda sampai server dinyalakan'));
  }
  return servers.findById(server.id);
}

export const rename = (server, name) => saveAndSync(server, { name });

export function startupInfo(server) {
  return { settings: startupOf(server), command: startupCommand(server), recommendedJava: server.java_version, javaOptions: JAVA_IMAGES };
}
export async function updateStartup(server, changes) {
  assertUsable(server);
  if (changes.javaVersion && !JAVA_IMAGES.includes(changes.javaVersion)) throw unprocessable('Versi Java tidak tersedia.');
  const next = { ...startupOf(server), ...changes };
  return startupInfo(await saveAndSync(server, { startup: json(next) }));
}

/** Pasang ulang / ganti software. File world tidak dihapus. */
export async function reinstall(server, { software, version } = {}) {
  assertUsable(server, ['install_failed']);
  if (server.status === 'active' && server.power_state !== 'offline') throw conflict('Matikan server sebelum mengganti software.', 'SERVER_RUNNING');
  const patch = {};
  if (software) {
    const v = await catalog.version(software, version);
    if (!v) throw unprocessable('Versi software ini tidak tersedia.', 'VERSION_UNAVAILABLE');
    Object.assign(patch, { software_id: v.software_id, mc_version: v.version, java_version: v.java_version, startup: json({ ...startupOf(server), javaVersion: null }) });
  }
  const agent = await agentOf(server);
  await transaction(async () => {
    const row = await servers.lock(server.id);
    if (!['active', 'install_failed'].includes(row.status)) throw conflict(BLOCKED[row.status]);
    await servers.setStatus(server.id, 'installing', patch);
  });
  try {
    const { existed } = await agent.createServer(server.uuid, { startOnCompletion: false });
    if (existed) await agent.reinstall(server.uuid);
  } catch (err) {
    await servers.setStatus(server.id, server.status);
    throw err;
  }
  await pushRefresh(server.user_uuid, ['servers', `server:${server.short_id}`]);
}

export async function suspend(server, reason) {
  if (!['active', 'install_failed'].includes(server.status) && server.status !== 'suspended') throw conflict(BLOCKED[server.status]);
  await servers.setStatus(server.id, 'suspended', { suspend_reason: reason, power_state: 'offline' });
  await applySuspension(server.id);
  await pushRefresh(server.user_uuid, ['servers', `server:${server.short_id}`, 'dashboard']);
}
export async function unsuspend(server) {
  if (server.status !== 'suspended') throw conflict('Server ini tidak sedang ditangguhkan.');
  await servers.setStatus(server.id, server.installed_at ? 'active' : 'install_failed', { suspend_reason: null, delete_after: null });
  await applySuspension(server.id);
  await pushRefresh(server.user_uuid, ['servers', `server:${server.short_id}`, 'dashboard']);
}
/** Menerapkan status suspend di node. Dapat diulang; bila node offline, job akan mencoba lagi. */
export async function applySuspension(serverId) {
  const s = await servers.findById(serverId);
  if (!s) return;
  const agent = await agentOf(s);
  try {
    await agent.sync(s.uuid);
    if (s.status === 'suspended') await agent.power(s.uuid, 'stop').then(() => agent.disconnectUser(s.uuid, s.user_uuid));
  } catch (err) {
    if (err.httpStatus === 404) return;
    logger.warn({ err: err.message, server: s.uuid }, 'Status suspend akan diterapkan ulang');
    await requeue('expiration', 'sync-server', { serverId }, { jobId: `sync-${serverId}`, subject: ['server', serverId] });
  }
}

export async function requestDeletion(server, actor, reason) {
  if (server.status === 'transferring' || server.status === 'restoring') throw conflict(BLOCKED[server.status]);
  await servers.setStatus(server.id, 'deleting');
  await deleteServerJob(server.id, { actorId: actor?.id, reason });
  await pushRefresh(server.user_uuid, ['servers', 'dashboard']);
}

/** Dijalankan worker. Baris database baru dihapus setelah node memastikan server hilang. */
export async function performDeletion(serverId, log) {
  const s = await servers.findById(serverId);
  if (!s) return log('Server sudah tidak ada.');
  if (s.status !== 'deleting') return log('Penghapusan dibatalkan: status server berubah.');
  const agent = await agentOf(s);
  for (const b of await backupsRepo.forServer(serverId)) await agentFor(await nodes.findRaw(b.node_id)).deleteBackup(s.uuid, b.uuid);
  await log('Arsip backup dihapus.');
  await dropAllForServer(serverId);
  await log('Database server dihapus.');
  await agent.deleteServer(s.uuid);
  await log(`Container dan file dihapus dari node ${s.node_name}.`);
  await query('DELETE FROM servers WHERE id = ?', [serverId]);
  await notify(s.user_id, { category: 'server', dedupeKey: `deleted-${serverId}`, emailPref: 'emailServer', title: `Server ${s.name} telah dihapus`, body: 'Seluruh file, backup, dan database server ini sudah dihapus.' });
  await pushRefresh(s.user_uuid, ['servers', 'dashboard']);
}

export async function startTransfer(server, targetNodeId) {
  assertUsable(server);
  if (server.power_state !== 'offline') throw conflict('Matikan server sebelum memindahkannya.', 'SERVER_RUNNING');
  if (server.node_id === targetNodeId) throw unprocessable('Server sudah berada di node tersebut.');
  const target = await nodes.findById(targetNodeId);
  if (!target || target.health !== 'online' || !target.is_active) throw unprocessable('Node tujuan tidak aktif atau offline.');
  await transaction(async () => {
    await nodes.lock(targetNodeId);
    const f = fits(await nodes.findById(targetNodeId), server);
    if (!f.ok) throw conflict(`Node tujuan tidak cukup: ${f.reason}.`, 'NO_CAPACITY');
    const alloc = await nodes.claimFreeAllocation(targetNodeId);
    if (!alloc) throw conflict('Node tujuan tidak memiliki port bebas.');
    await query('UPDATE node_allocations SET server_id = ? WHERE id = ?', [server.id, alloc.id]);
    await servers.setStatus(server.id, 'transferring', { transfer_node_id: targetNodeId, transfer_allocation_id: alloc.id });
  });
  try {
    await (await agentOf(server)).startTransfer(server.uuid, agentFor(target));
  } catch (err) {
    await finishTransfer(server.uuid, false);
    throw err;
  }
}

export async function finishTransfer(uuid, successful) {
  const s = await servers.findByUuid(uuid);
  if (!s || s.status !== 'transferring') return;
  const oldNode = await nodes.findRaw(s.node_id);
  await transaction(async () => {
    const dropNode = successful ? s.node_id : s.transfer_node_id;
    await query('UPDATE node_allocations SET server_id = NULL WHERE server_id = ? AND node_id = ?', [s.id, dropNode]);
    await servers.setStatus(s.id, 'active', { power_state: 'offline', transfer_node_id: null, transfer_allocation_id: null, ...(successful && { node_id: s.transfer_node_id }) });
    if (successful) {
      // Arsip lokal tetap di node lama dan tidak dapat dipulihkan dari node baru.
      await query('DELETE FROM backups WHERE server_id = ? AND node_id = ?', [s.id, oldNode.id]);
      await afterCommit(() => agentFor(oldNode).deleteServer(s.uuid).catch((err) => logger.error({ err: err.message, server: s.uuid }, 'Data lama di node asal perlu dihapus manual')));
    }
  });
  const fresh = await servers.findById(s.id);
  await notify(s.user_id, successful
    ? { category: 'server', emailPref: 'emailServer', title: `${s.name} pindah ke node ${fresh.node_name}`, body: `Alamat baru server Anda: ${fresh.alloc_alias || fresh.alloc_ip}:${fresh.alloc_port}.`, link: `/servers/${s.short_id}` }
    : { category: 'server', level: 'warning', title: `Pemindahan ${s.name} dibatalkan`, body: 'Server tetap di node semula dan dapat dipakai seperti biasa.', link: `/servers/${s.short_id}` });
  await pushRefresh(s.user_uuid, ['servers', `server:${s.short_id}`]);
}

export async function getOwned(id, user) {
  const s = await servers.findOwned(id, user.id);
  if (!s) throw notFound('Server tidak ditemukan.');
  return s;
}
export const present = (s, opts) => serializeServer(s, opts);
export { parseJson };
