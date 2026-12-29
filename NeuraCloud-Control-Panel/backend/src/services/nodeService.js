import { isIP } from 'node:net';
import { insert, json, query, scalar } from '../config/database.js';
import { logger } from '../config/logger.js';
import { agentFor } from '../integrations/agent.js';
import { wingsNodeConfig } from '../integrations/wings/serverConfig.js';
import { serializeNode } from '../models/serializers.js';
import * as nodes from '../repositories/nodes.js';
import { decrypt, encrypt, randomPassword, randomToken, safeEqual, sha256, uuid } from '../utils/crypto.js';
import { conflict, notFound, unauthorized, unprocessable } from '../utils/errors.js';
import { env } from '../config/env.js';
import { pushRefresh } from './notificationService.js';

const toRow = (d) => Object.fromEntries(Object.entries({
  name: d.name, location: d.location, fqdn: d.fqdn, scheme: d.scheme, daemon_port: d.daemonPort, sftp_port: d.sftpPort,
  memory_mb: d.memoryMb, disk_mb: d.diskMb, cpu_percent: d.cpuPercent,
  memory_overallocate: d.memoryOverallocate, disk_overallocate: d.diskOverallocate, cpu_overallocate: d.cpuOverallocate,
  is_active: d.isActive, is_maintenance: d.isMaintenance,
}).filter(([, v]) => v !== undefined));
const dup = (err) => { throw err.code === 'ER_DUP_ENTRY' ? conflict('Node dengan alamat dan port ini sudah ada.') : err; };

export async function get(id) {
  const n = await nodes.findById(id);
  if (!n) throw notFound('Node tidak ditemukan.');
  return n;
}
export const list = async () => (await nodes.list()).map(serializeNode);

export async function create(data, preset = {}) {
  const id = await insert('nodes', {
    uuid: preset.uuid ?? uuid(), token_id: preset.tokenId ?? randomPassword(16), token_encrypted: encrypt(preset.token ?? randomPassword(64)), ...toRow(data),
  }).catch(dup);
  return serializeNode(await get(id));
}
export async function edit(id, data) {
  await get(id);
  await nodes.patch(id, toRow(data)).catch(dup);
  return serializeNode(await get(id));
}
export async function remove(id) {
  const n = await get(id);
  if (Number(n.server_count) || Number(await scalar('SELECT COUNT(*) FROM backups WHERE node_id = ?', [id]))) throw conflict('Pindahkan atau hapus semua server di node ini terlebih dahulu.', 'NODE_NOT_EMPTY');
  await query('DELETE FROM nodes WHERE id = ?', [id]);
  return n;
}

export function parsePorts(spec) {
  const ports = new Set();
  for (const part of spec.split(',').map((s) => s.trim()).filter(Boolean)) {
    const m = /^(\d{4,5})(?:-(\d{4,5}))?$/.exec(part);
    if (!m) throw unprocessable(`Format port "${part}" tidak valid. Contoh: 25565-25600, 25700`, 'INVALID_PORTS');
    const a = Number(m[1]), b = Number(m[2] ?? m[1]);
    if (a < 1024 || b > 65535 || a > b) throw unprocessable(`Rentang port "${part}" tidak valid (1024-65535).`, 'INVALID_PORTS');
    if (b - a > 1000 || ports.size > 1000) throw unprocessable('Maksimal 1000 port sekali tambah.', 'INVALID_PORTS');
    for (let p = a; p <= b; p++) ports.add(p);
  }
  if (!ports.size) throw unprocessable('Isi minimal satu port.', 'INVALID_PORTS');
  return [...ports];
}
export async function addAllocations(id, { ip, alias, ports }) {
  const n = await get(id);
  if (!isIP(ip)) throw unprocessable('Alamat IP tidak valid.', 'INVALID_IP');
  const list = parsePorts(ports);
  if (list.some((p) => p === n.daemon_port || p === n.sftp_port)) throw unprocessable('Port daemon dan SFTP tidak boleh dijadikan alokasi.', 'INVALID_PORTS');
  const r = await query('INSERT IGNORE INTO node_allocations (node_id, ip, alias, port) VALUES ?', [list.map((p) => [id, ip, alias || null, p])]);
  return { added: r.affectedRows, skipped: list.length - r.affectedRows };
}
export async function removeAllocations(id, ids) {
  const r = await query('DELETE FROM node_allocations WHERE node_id = ? AND id IN (?) AND server_id IS NULL', [id, ids]);
  return { removed: r.affectedRows, skipped: ids.length - r.affectedRows };
}

/** Token enrolment sekali pakai (1 jam) untuk installer node. Token Wings sendiri tidak pernah tampil di browser. */
export async function createEnrollment(id) {
  const n = await get(id);
  const token = randomToken(32);
  await nodes.patch(id, { enroll_token_hash: sha256(token), enroll_expires_at: new Date(Date.now() + 3600_000) });
  return { nodeId: n.id, token, expiresInMinutes: 60, command: `${env.INSTALLER_URL ? `bash <(curl -fsSL ${env.INSTALLER_URL})` : 'sudo bash installer/install.sh'} node --panel ${env.API_URL} --node ${n.id} --enroll ${token}` };
}
/** Dipanggil installer node. Setiap enrolment membuat token Wings baru sehingga konfigurasi lama tidak berlaku. */
export async function enroll(id, token) {
  const n = await nodes.findRaw(id);
  if (!n || !n.enroll_token_hash || n.enroll_expires_at < new Date() || !safeEqual(sha256(token), n.enroll_token_hash)) throw unauthorized('Token enrolment tidak valid atau sudah kedaluwarsa.', 'INVALID_ENROLLMENT');
  const secret = randomPassword(64);
  const tokenId = randomPassword(16);
  const r = await query('UPDATE nodes SET token_id = ?, token_encrypted = ?, enroll_token_hash = NULL, enroll_expires_at = NULL, health = "unknown" WHERE id = ? AND enroll_token_hash = ?', [tokenId, encrypt(secret), id, n.enroll_token_hash]);
  if (!r.affectedRows) throw unauthorized('Token enrolment sudah dipakai.', 'INVALID_ENROLLMENT');
  return wingsNodeConfig({ ...n, token_id: tokenId }, secret);
}

export async function authenticateNode(header) {
  const m = /^Bearer ([A-Za-z0-9]{8,32})\.([A-Za-z0-9]{32,128})$/.exec(header ?? '');
  const n = m && (await nodes.findByTokenId(m[1]));
  if (!n || !safeEqual(m[2], decrypt(n.token_encrypted))) return null;
  return n;
}

export async function checkNode(node) {
  try {
    const info = await agentFor(node).systemInfo();
    await nodes.patch(node.id, { health: 'online', health_error: null, last_seen_at: new Date(), system_info: json(info) });
    return true;
  } catch (err) {
    await nodes.patch(node.id, { health: 'offline', health_error: err.message.slice(0, 255) });
    return false;
  }
}

let lastSample = 0;
/** Menarik status semua server dari setiap node; sampel resource disimpan tiap ±1 menit. */
export async function pollNodes(log) {
  const sample = Date.now() - lastSample > 55_000;
  if (sample) lastSample = Date.now();
  const all = await query('SELECT * FROM nodes WHERE is_active = 1');
  await Promise.all(all.map(async (node) => {
    const before = node.health;
    if (!(await checkNode(node))) {
      if (before === 'online') { await log(`Node ${node.name} OFFLINE`); logger.error({ node: node.name }, 'Node offline'); }
      return;
    }
    if (before !== 'online') await log(`Node ${node.name} online`);
    const live = await agentFor(node).listServers();
    const known = new Map((await query('SELECT s.id, s.uuid, s.short_id, s.status, s.power_state, u.uuid AS user_uuid FROM servers s JOIN users u ON u.id = s.user_id WHERE s.node_id = ?', [node.id])).map((s) => [s.uuid, s]));
    const samples = [];
    for (const item of live ?? []) {
      const s = known.get(item.configuration?.uuid);
      if (!s) continue;
      if (s.power_state !== item.state) {
        await query('UPDATE servers SET power_state = ? WHERE id = ?', [item.state, s.id]);
        await pushRefresh(s.user_uuid, ['servers', `server:${s.short_id}`]);
      }
      const u = item.utilization;
      if (sample && s.status === 'active') samples.push([s.id, u.cpu_absolute, u.memory_bytes, u.disk_bytes, u.network?.rx_bytes ?? 0, u.network?.tx_bytes ?? 0]);
    }
    if (samples.length) await query('INSERT INTO server_resources (server_id, cpu_percent, memory_bytes, disk_bytes, rx_bytes, tx_bytes) VALUES ?', [samples]);
  }));
}
