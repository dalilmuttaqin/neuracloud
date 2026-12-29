import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { agentFor } from '../integrations/agent.js';
import { serializeBackup } from '../models/serializers.js';
import * as backupsRepo from '../repositories/backups.js';
import * as nodes from '../repositories/nodes.js';
import * as repo from '../repositories/servers.js';
import { audit, listAudit } from '../services/auditService.js';
import { issueTicket, redeemTicket } from '../services/authService.js';
import * as backups from '../services/backupService.js';
import * as databases from '../services/databaseService.js';
import * as svc from '../services/serverService.js';
import { resolveAccess } from '../websocket/index.js';
import { env } from '../config/env.js';
import { AppError, badRequest, notFound, unauthorized } from '../utils/errors.js';
import { accepted, clientIp, created, ok } from '../utils/http.js';
import { safeName, safePath } from '../utils/paths.js';

/**
 * Memuat server ke req.server. Customer hanya mendapat server miliknya; staf mendapat server lain
 * bila memiliki permission servers.manage. Server orang lain dibalas 404, bukan 403.
 */
export async function loadServer(req, _res, next) {
  const { id } = req.valid.params;
  let s = await repo.findOwned(id, req.user.id);
  if (!s && req.user.permissions.includes('servers.manage')) s = await repo.findByPublicId(id);
  if (!s) throw notFound('Server tidak ditemukan.');
  req.server = s;
  next();
}
const log = (req, action, metadata) => audit({ actor: req.user, action, target: { type: 'server', id: req.server.uuid, label: req.server.name }, metadata, ip: clientIp(req) });

export async function list(req, res) { const r = await repo.list({ ...req.valid.query, userId: req.user.id }); ok(res, r.rows.map((s) => svc.present(s)), r.meta); }
export async function show(req, res) {
  const node = await nodes.findRaw(req.server.node_id);
  ok(res, { ...svc.present(req.server), sftp: { host: node.fqdn, port: node.sftp_port, username: `${req.user.email}.${req.server.short_id}` } });
}
export const power = (action) => async (req, res) => { await svc.power(req.server, action); await log(req, `server.${action}`); accepted(res); };
export async function command(req, res) { await svc.sendCommand(req.server, req.valid.body.command); await log(req, 'server.command', { command: req.valid.body.command.slice(0, 200) }); accepted(res); }
export async function resources(req, res) { ok(res, await svc.resources(req.server)); }
export async function history(req, res) { ok(res, await svc.history(req.server, req.valid.query.range)); }
export async function consoleTicket(req, res) {
  const ticket = await issueTicket('ws', { userId: req.user.id, sessionId: req.sessionId, serverId: req.server.uuid });
  ok(res, { url: `${env.API_URL.replace(/^http/, 'ws')}/ws/servers/${req.server.uuid}?ticket=${ticket}`, expiresIn: 60 });
}
export async function rename(req, res) { const s = await svc.rename(req.server, req.valid.body.name); await log(req, 'server.rename', { from: req.server.name, to: s.name }); ok(res, svc.present(s)); }
export const startup = (req, res) => ok(res, svc.startupInfo(req.server));
export async function updateStartup(req, res) { const r = await svc.updateStartup(req.server, req.valid.body); await log(req, 'server.startup', req.valid.body); ok(res, r); }
export async function reinstall(req, res) { await svc.reinstall(req.server, req.valid.body); await log(req, 'server.reinstall', req.valid.body); accepted(res); }
export async function activity(req, res) { const r = await listAudit({ ...req.valid.query, serverUuid: req.server.uuid }); ok(res, r.rows, r.meta); }

// ── File manager ──
async function files(req, allow = []) { svc.assertUsable(req.server, allow); return svc.agentOf(req.server); }
export async function listFiles(req, res) {
  const directory = safePath(req.valid.query.directory);
  const rows = (await (await files(req)).listFiles(req.server.uuid, directory)) ?? [];
  ok(res, {
    directory,
    entries: rows.map((f) => ({ name: f.name, isDirectory: f.directory, isSymlink: f.symlink, size: f.size, mime: f.mime, mode: f.mode_bits, modifiedAt: f.modified }))
      .sort((a, b) => b.isDirectory - a.isDirectory || a.name.localeCompare(b.name)),
  });
}
const EDIT_LIMIT = 4 * 1024 * 1024;
export async function readFile(req, res) {
  const file = safePath(req.valid.query.file);
  const r = await (await files(req)).readFile(req.server.uuid, file);
  if (Number(r.headers.get('content-length')) > EDIT_LIMIT) { await r.body.cancel(); throw badRequest('File lebih besar dari 4 MB. Unduh untuk mengeditnya.', 'FILE_TOO_LARGE'); }
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.includes(0)) throw badRequest('File ini bukan file teks sehingga tidak dapat diedit di sini.', 'BINARY_FILE');
  ok(res, { file, content: buf.toString('utf8') });
}
export async function writeFile(req, res) {
  const file = safePath(req.valid.body.file);
  if (file === '/') throw badRequest('Nama file tidak valid.');
  const buf = Buffer.from(req.valid.body.content, 'utf8');
  await (await files(req)).writeFile(req.server.uuid, file, buf, buf.length);
  await log(req, 'file.write', { file });
  ok(res);
}
export async function fileAction(req, res) {
  const b = req.valid.body, id = req.server.uuid, agent = await files(req);
  if (b.action === 'mkdir') await agent.createDirectory(id, safePath(b.root), safeName(b.name));
  if (b.action === 'copy') await agent.copyFile(id, safePath(b.file));
  if (b.action === 'compress') await agent.compress(id, safePath(b.root), b.files.map(safeName));
  if (b.action === 'extract') await agent.decompress(id, safePath(b.root), safeName(b.file));
  // `to` boleh berupa path absolut untuk memindah ke folder lain.
  if (b.action === 'move') {
    const root = safePath(b.root);
    await agent.renameFiles(id, '/', b.files.map((f) => ({ from: path.posix.join(root, safeName(f.from)), to: f.to.startsWith('/') ? safePath(f.to) : path.posix.join(root, safeName(f.to)) })));
  }
  await log(req, `file.${b.action}`, { ...b, action: undefined });
  ok(res);
}
export async function deleteFiles(req, res) {
  const root = safePath(req.valid.body.root), names = req.valid.body.files.map(safeName);
  await (await files(req)).deleteFiles(req.server.uuid, root, names);
  await log(req, 'file.delete', { root, files: names });
  ok(res);
}
/** Body mentah dialirkan langsung ke node tanpa disimpan di panel, sehingga file besar tidak memakan RAM. */
export async function upload(req, res) {
  const length = Number(req.headers['content-length']);
  if (!Number.isSafeInteger(length) || length < 0) throw new AppError(411, 'LENGTH_REQUIRED', 'Ukuran file tidak diketahui.');
  if (length > 1024 ** 3) throw new AppError(413, 'PAYLOAD_TOO_LARGE', 'Ukuran file maksimal 1 GB. Gunakan SFTP untuk file yang lebih besar.');
  const file = path.posix.join(safePath(req.valid.query.directory), safeName(req.valid.query.name));
  await (await files(req)).writeFile(req.server.uuid, file, length ? req : Buffer.alloc(0), length);
  await log(req, 'file.upload', { file, size: length });
  created(res, { file });
}
export async function fileDownloadTicket(req, res) {
  await files(req);
  const ticket = await issueTicket('download', { userId: req.user.id, sessionId: req.sessionId, serverId: req.server.uuid, file: safePath(req.valid.body.file) });
  ok(res, { url: `${env.API_URL}/api/downloads/${ticket}` });
}
export async function backupDownloadTicket(req, res) {
  const b = await findBackup(req);
  if (b.status !== 'completed') throw badRequest('Backup belum selesai.');
  const ticket = await issueTicket('download', { userId: req.user.id, sessionId: req.sessionId, serverId: req.server.uuid, backup: b.uuid });
  ok(res, { url: `${env.API_URL}/api/downloads/${ticket}` });
}
export async function download(req, res) {
  const t = await redeemTicket('download', req.params.ticket);
  const access = t && (await resolveAccess(t, t.serverId));
  if (!access) throw unauthorized('Tautan unduhan sudah tidak berlaku. Ulangi dari panel.', 'INVALID_TICKET');
  const { server, user } = access;
  let upstream, name;
  if (t.backup) {
    const b = await backupsRepo.findForServer(t.backup, server.id);
    upstream = await agentFor(await nodes.findRaw(b.node_id)).downloadBackup(server.uuid, b.uuid, user.uuid);
    name = `${server.name}-${b.name}.tar.gz`;
  } else {
    upstream = await (await svc.agentOf(server)).readFile(server.uuid, t.file);
    name = path.posix.basename(t.file);
  }
  res.attachment(name.replace(/[/\\]/g, '-'));
  res.type('application/octet-stream');
  if (upstream.headers.get('content-length')) res.set('Content-Length', upstream.headers.get('content-length'));
  await pipeline(Readable.fromWeb(upstream.body), res).catch(() => res.destroy()); // customer membatalkan unduhan
}

// ── Backup ──
async function findBackup(req) {
  const b = await backupsRepo.findForServer(req.params.backupId, req.server.id);
  if (!b) throw notFound('Backup tidak ditemukan.');
  return b;
}
const presentSchedule = (s) => (s ? { frequency: s.frequency, hour: s.hour, weekday: s.weekday, retention: s.retention, isActive: Boolean(s.is_active), lastRunAt: s.last_run_at, nextRunAt: s.next_run_at } : null);
export async function listBackups(req, res) {
  const rows = await backupsRepo.forServer(req.server.id);
  ok(res, { backups: rows.map(serializeBackup), quota: { used: rows.filter((b) => b.status !== 'failed').length, limit: req.server.backup_limit }, schedule: presentSchedule(await backupsRepo.schedule(req.server.id)) });
}
export async function createBackup(req, res) { const b = await backups.createBackup(req.server, { name: req.valid.body.name, userId: req.user.id }); await log(req, 'backup.create', { name: b.name }); created(res, serializeBackup(b)); }
export async function restoreBackup(req, res) { const b = await findBackup(req); await backups.requestRestore(req.server, b); await log(req, 'backup.restore', { name: b.name }); accepted(res); }
export async function deleteBackup(req, res) { const b = await findBackup(req); await backups.deleteBackup(req.server, b); await log(req, 'backup.delete', { name: b.name }); ok(res); }
export async function lockBackup(req, res) { const b = await findBackup(req); await backupsRepo.patch(b.id, { is_locked: req.valid.body.locked ? 1 : 0 }); ok(res); }
export async function saveSchedule(req, res) { const s = await backups.saveSchedule(req.server, req.valid.body); await log(req, 'backup.schedule', req.valid.body); ok(res, presentSchedule(s)); }

// ── Database ──
const dbId = (req) => { const n = Number(req.params.databaseId); if (!Number.isInteger(n)) throw notFound(); return n; };
export async function listDatabases(req, res) { const rows = await databases.listDatabases(req.server.id); ok(res, { databases: rows, quota: { used: rows.length, limit: req.server.database_limit } }); }
export async function createDatabase(req, res) { svc.assertUsable(req.server); const d = await databases.createDatabase(req.server, req.valid.body.name); await log(req, 'database.create', { name: d.name }); created(res, d); }
export async function databaseCredentials(req, res) { ok(res, await databases.credentials(req.server.id, dbId(req))); }
export async function rotateDatabase(req, res) { const d = await databases.rotatePassword(req.server.id, dbId(req)); await log(req, 'database.rotate', { name: d.name }); ok(res, d); }
export async function deleteDatabase(req, res) { const d = await databases.deleteDatabase(req.server.id, dbId(req)); await log(req, 'database.delete', { name: d.name }); ok(res); }
