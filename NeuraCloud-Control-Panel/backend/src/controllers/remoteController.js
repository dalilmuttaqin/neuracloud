import * as backupsRepo from '../repositories/backups.js';
import { insert, json } from '../config/database.js';
import * as repo from '../repositories/servers.js';
import * as users from '../repositories/users.js';
import { wingsInstallPayload, wingsServerPayload } from '../integrations/wings/serverConfig.js';
import { checkCredentials } from '../services/authService.js';
import { finishRestore, reportBackup, reportRestore } from '../services/backupService.js';
import { authenticateNode, enroll } from '../services/nodeService.js';
import { markInstalled } from '../services/provisioningService.js';
import { finishTransfer } from '../services/serverService.js';
import { badRequest, forbidden, notFound } from '../utils/errors.js';
import { query } from '../config/database.js';

/** API yang dipanggil Wings (kontrak /api/remote Pterodactyl Wings 1.13). */
export async function requireNode(req, _res, next) {
  req.node = await authenticateNode(req.headers.authorization);
  if (!req.node) throw forbidden('Token node tidak valid.');
  next();
}
/** Node hanya boleh mengakses server yang ditempatkan (atau sedang dipindahkan) di node tersebut. */
export async function loadNodeServer(req, _res, next) {
  const s = await repo.findByUuid(req.params.uuid);
  if (!s || (s.node_id !== req.node.id && s.transfer_node_id !== req.node.id)) throw notFound('Server tidak ditemukan.');
  req.server = s;
  next();
}
async function payload(server, node) {
  const alloc = await repo.allocationFor(server.id, node.id);
  if (!alloc) throw notFound('Server tidak memiliki alokasi di node ini.');
  return wingsServerPayload(server, alloc);
}
export async function servers(req, res) {
  const perPage = Math.min(100, Math.max(1, Number(req.query.per_page) || 50));
  const page = Math.max(1, Number(req.query.page) || 1);
  const { rows, meta } = await repo.forNode(req.node.id, page, perPage);
  const data = [];
  for (const s of rows) if (await repo.allocationFor(s.id, req.node.id)) data.push({ uuid: s.uuid, ...(await payload(s, req.node)) });
  res.json({ data, meta: { current_page: page, from: (page - 1) * perPage + 1, last_page: meta.totalPages, per_page: perPage, to: (page - 1) * perPage + rows.length, total: meta.total } });
}
export async function server(req, res) { res.json(await payload(req.server, req.node)); }
export const installScript = (req, res) => res.json(wingsInstallPayload(req.server));
export async function installed(req, res) { await markInstalled(req.server.uuid, req.body.successful === true); res.status(204).end(); }
/** Wings baru menyala: proses yang terputus tidak boleh menggantung selamanya. */
export async function reset(req, res) {
  for (const s of await query("SELECT uuid FROM servers WHERE node_id = ? AND status = 'installing'", [req.node.id])) await markInstalled(s.uuid, false);
  for (const s of await query("SELECT id FROM servers WHERE node_id = ? AND status = 'restoring'", [req.node.id])) await finishRestore({ server_id: s.id, name: 'terakhir' }, false);
  for (const b of await query("SELECT uuid FROM backups WHERE node_id = ? AND status = 'processing'", [req.node.id])) await reportBackup(req.node.id, b.uuid, { successful: false });
  res.status(204).end();
}
export async function transferResult(req, res) { await finishTransfer(req.server.uuid, req.params.result === 'success'); res.status(204).end(); }
export const backupUpload = () => { throw badRequest('Penyimpanan S3 tidak diaktifkan.'); };
export async function backupStatus(req, res) {
  await reportBackup(req.node.id, req.params.uuid, { successful: req.body.successful === true, size: Number(req.body.size) || 0, checksum: req.body.checksum, checksum_type: req.body.checksum_type });
  res.status(204).end();
}
export async function backupRestored(req, res) { await reportRestore(req.node.id, req.params.uuid, req.body.successful === true); res.status(204).end(); }

const FULL = ['file.read', 'file.read-content', 'file.create', 'file.update', 'file.delete'];
/** Username SFTP: email.idserver. Password sama dengan password akun. */
export async function sftpAuth(req, res) {
  const { type, username = '', password = '' } = req.body ?? {};
  const m = /^(.+)\.([0-9a-f]{8})$/.exec(String(username));
  if (type !== 'password' || !m) throw forbidden('Kredensial SFTP tidak valid.');
  const user = await checkCredentials(m[1], String(password));
  const s = user && (await repo.findByPublicId(m[2]));
  if (!s || s.node_id !== req.node.id || s.status !== 'active') throw forbidden('Kredensial SFTP tidak valid.');
  if (s.user_id !== user.id && !(user.role !== 'customer' && (await users.permissionsOf(user.role_id)).includes('servers.manage'))) throw forbidden('Kredensial SFTP tidak valid.');
  res.json({ server: s.uuid, user: user.uuid, permissions: FULL });
}
export async function activity(req, res) {
  for (const a of (Array.isArray(req.body?.data) ? req.body.data : []).slice(0, 500)) {
    // Aksi dari API panel sudah dicatat backend; di sini hanya console & SFTP.
    if (!/^server:(sftp|console|power)/.test(a.event ?? '')) continue;
    const [s, u] = await Promise.all([repo.findByUuid(String(a.server)), a.user ? users.findByUuid(String(a.user)) : null]);
    if (!s || s.node_id !== req.node.id) continue;
    await insert('audit_logs', {
      actor_id: u?.id ?? null, actor_label: u?.email ?? 'system', is_admin: u && u.role !== 'customer' ? 1 : 0, action: a.event.replace(/^server:/, '').replace('console.command', 'server.command').replace(/^power\./, 'server.').slice(0, 64),
      target_type: 'server', target_id: s.uuid, target_label: s.name, metadata: json(a.metadata), ip: String(a.ip ?? '').slice(0, 45), created_at: new Date(a.timestamp) > new Date(0) ? new Date(a.timestamp) : new Date(),
    });
  }
  res.status(204).end();
}
export async function enrollNode(req, res) {
  const { token } = req.body ?? {};
  if (typeof token !== 'string') throw badRequest('Token enrolment wajib diisi.');
  res.json(await enroll(Number(req.params.id), token)); // JSON adalah YAML yang valid, langsung dapat dibaca Wings
}
export { backupsRepo };
