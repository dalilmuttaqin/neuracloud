import { agentFor } from '../integrations/agent.js';
import * as nodes from '../repositories/nodes.js';
import * as servers from '../repositories/servers.js';
import { pushRefresh } from './notificationService.js';

const active = new Map();

export async function recordState(server, state) {
  const row = await servers.findById(server.id);
  if (!row || row.power_state === state || !['offline', 'starting', 'running', 'stopping'].includes(state)) return;
  await servers.patch(server.id, { power_state: state });
  await pushRefresh(row.user_uuid, ['servers', `server:${row.short_id}`, 'dashboard']);
}

/**
 * Mengikuti perubahan status setelah aksi power supaya UI tidak menunggu polling 30 detik dari worker.
 * Berhenti saat mencapai target atau setelah 2 menit; worker tetap menjadi sumber kebenaran akhir.
 */
export function watchPower(server, target) {
  const token = Symbol(server.uuid);
  active.set(server.id, token);
  const deadline = Date.now() + 120_000;
  const tick = async () => {
    if (active.get(server.id) !== token) return; // aksi yang lebih baru mengambil alih
    try {
      const node = await nodes.findRaw(server.node_id);
      const { state } = await agentFor(node).getServer(server.uuid);
      await recordState(server, state);
      if (state === target) return active.delete(server.id);
    } catch { /* node sibuk atau server dihapus: berhenti saat batas waktu */ }
    if (Date.now() > deadline) return active.delete(server.id);
    setTimeout(tick, 1500).unref();
  };
  setTimeout(tick, 800).unref();
}
