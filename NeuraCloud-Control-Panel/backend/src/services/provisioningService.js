import { afterCommit, insert, parseJson, query, transaction, update } from '../config/database.js';
import { agentFor } from '../integrations/agent.js';
import { enqueue } from '../jobs/queues.js';
import * as billing from '../repositories/billing.js';
import * as catalog from '../repositories/catalog.js';
import * as nodes from '../repositories/nodes.js';
import * as servers from '../repositories/servers.js';
import { uuid } from '../utils/crypto.js';
import { addDays } from '../utils/format.js';
import { watchPower } from './powerWatcher.js';
import { fits, rankNodes } from './capacityService.js';
import { notify, pushRefresh } from './notificationService.js';

/** Kesalahan yang tidak akan membaik bila dicoba ulang otomatis. */
export class PermanentError extends Error {}

/**
 * Membuat server untuk order berbayar. Idempoten: servers.origin_order_id bersifat unik dan
 * uuid server dipakai sebagai kunci di Wings, sehingga job yang diulang selalu melanjutkan
 * server yang sama, tidak pernah membuat server kedua.
 */
export async function provisionOrder(orderId, log) {
  const order = await billing.orderById(orderId);
  if (!order || order.type !== 'new') throw new PermanentError('Order tidak ditemukan');
  if (order.status !== 'paid') { await log(`Order ${order.number} berstatus ${order.status}, tidak ada yang dikerjakan.`); return; }
  await query('UPDATE orders SET provisioning_status = "provisioning", provisioning_attempts = provisioning_attempts + 1, provisioning_error = NULL WHERE id = ?', [orderId]);

  let server = await servers.findByOrder(orderId);
  if (server) await log(`Melanjutkan server ${server.short_id} dari percobaan sebelumnya.`);
  else server = await reserveServer(order, log);

  if (server.status === 'active') return markInstalled(server.uuid, true);
  const node = await nodes.findRaw(server.node_id);
  await servers.setStatus(server.id, 'installing');
  const { existed } = await agentFor(node).createServer(server.uuid);
  if (existed) {
    await log('Server sudah ada di node; menjalankan ulang instalasi.');
    await agentFor(node).reinstall(server.uuid);
  }
  await query("UPDATE orders SET provisioning_status = 'installing' WHERE id = ? AND provisioning_status = 'provisioning'", [orderId]);
  await log(`Node ${node.name} menerima server ${server.short_id}. Instalasi software berjalan.`);
  await pushRefresh(server.user_uuid, ['servers', 'billing', 'dashboard']);
}

async function reserveServer(order, log) {
  const cfg = parseJson(order.item_config, {});
  const need = cfg.limits;
  const version = await catalog.version(cfg.software, cfg.version);
  if (!version) throw new PermanentError(`Versi ${cfg.software} ${cfg.version} tidak lagi tersedia`);
  const { ranked, rejected } = await rankNodes(need, { productId: order.product_id, requireOnline: true });
  if (!ranked.length) throw new Error(`Tidak ada node yang memenuhi: ${rejected.join('; ') || 'belum ada node aktif'}`);

  for (const candidate of ranked) {
    const id = await transaction(async () => {
      const again = await servers.findByOrder(order.id);
      if (again) return again.id;
      await nodes.lock(candidate.id); // kapasitas dihitung ulang setelah node dikunci
      if (!fits(await nodes.findById(candidate.id), need).ok) return null;
      const alloc = await nodes.claimFreeAllocation(candidate.id);
      if (!alloc) return null;
      const sid = uuid();
      const serverId = await insert('servers', {
        uuid: sid, short_id: sid.slice(0, 8), user_id: order.user_id, node_id: candidate.id, product_id: order.product_id, origin_order_id: order.id,
        software_id: version.software_id, mc_version: version.version, java_version: version.java_version, name: cfg.serverName, ...need,
        status: 'installing', expires_at: addDays(new Date(), order.duration_days),
      });
      await update('node_allocations', { id: alloc.id }, { server_id: serverId });
      await update('orders', { id: order.id }, { server_id: serverId });
      return serverId;
    });
    if (id) {
      const s = await servers.findById(id);
      await log(`Node ${s.node_name} dipilih, port ${s.alloc_port} dialokasikan.`);
      return s;
    }
  }
  throw new Error('Kapasitas node habis saat alokasi');
}

/** Dipanggil Wings setelah skrip instalasi selesai. */
export async function markInstalled(serverUuid, successful) {
  const s = await servers.findByUuid(serverUuid);
  if (!s) return;
  await transaction(async () => {
    const row = await servers.lock(s.id);
    if (row.status !== 'installing') return;
    const firstInstall = !row.installed_at;
    await servers.setStatus(s.id, successful ? 'active' : 'install_failed', successful ? { installed_at: row.installed_at ?? new Date(), power_state: 'offline' } : {});
    const order = row.origin_order_id ? await billing.lockOrder(row.origin_order_id) : null;
    const forOrder = order && order.status === 'paid';
    if (successful && forOrder) {
      await update('orders', { id: order.id }, { status: 'completed', provisioning_status: 'completed', provisioning_error: null, completed_at: new Date() });
      // Masa aktif dihitung sejak server siap, bukan sejak pembayaran.
      const item = await billing.orderById(order.id);
      await servers.patch(s.id, { expires_at: addDays(new Date(), item.duration_days) });
    }
    if (!successful && forOrder) await update('orders', { id: order.id }, { provisioning_status: 'failed', provisioning_error: 'Skrip instalasi software gagal di node' });
    await notify(s.user_id, successful
      ? { category: 'server', level: 'success', emailPref: 'emailServer', dedupeKey: firstInstall ? `installed-${s.id}` : null, title: `${s.name} siap digunakan`, body: firstInstall ? `Server Minecraft Anda sudah aktif di ${s.alloc_alias || s.alloc_ip}:${s.alloc_port}.` : `${s.software_name} ${s.mc_version} selesai dipasang.`, link: `/servers/${s.short_id}` }
      : { category: 'server', level: 'error', emailPref: 'emailServer', title: `Instalasi ${s.name} gagal`, body: 'Software tidak berhasil dipasang. Coba pasang ulang dari halaman server, atau hubungi dukungan.', link: `/servers/${s.short_id}` });
    await afterCommit(() => {
      if (successful && firstInstall) watchPower(s, 'running'); // server baru dinyalakan otomatis
      return pushRefresh(s.user_uuid, ['servers', `server:${s.short_id}`, 'billing', 'dashboard']);
    });
  });
}

export async function markProvisionFailed(orderId, message) {
  const order = await billing.orderById(orderId);
  if (!order || order.status !== 'paid') return;
  await query("UPDATE orders SET provisioning_status = 'failed', provisioning_error = ? WHERE id = ?", [message.slice(0, 500), orderId]);
  await query("UPDATE servers SET status = 'install_failed', status_changed_at = UTC_TIMESTAMP() WHERE origin_order_id = ? AND status = 'installing'", [orderId]);
  await notify(order.user_id, { category: 'server', level: 'error', emailPref: 'emailServer', dedupeKey: `prov-failed-${orderId}-${order.provisioning_attempts}`, title: `Server untuk ${order.number} tertunda`, body: 'Pembayaran Anda aman. Penyiapan server mengalami kendala dan tim kami sudah menerima laporannya.', link: `/billing/orders/${order.number}` });
}

export const deleteServerJob = (serverId, { actorId = null, reason }) => enqueue('maintenance', 'delete-server', { serverId, actorId, reason }, { jobId: `delete-server-${serverId}`, subject: ['server', serverId] });
