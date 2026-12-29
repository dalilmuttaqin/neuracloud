import * as nodes from '../repositories/nodes.js';
import { serializeNode } from '../models/serializers.js';

export function fits(node, need) {
  const n = serializeNode(node);
  if (n.allocations.free < 1) return { ok: false, reason: 'tidak ada port bebas' };
  if (n.used.memoryMb + need.memory_mb > n.capacity.memoryMb) return { ok: false, reason: 'RAM penuh' };
  if (n.used.diskMb + need.disk_mb > n.capacity.diskMb) return { ok: false, reason: 'storage penuh' };
  if (n.used.cpuPercent + need.cpu_percent > n.capacity.cpuPercent) return { ok: false, reason: 'CPU penuh' };
  return { ok: true, score: (n.used.memoryMb + need.memory_mb) / n.capacity.memoryMb };
}

/** Node yang muat, diurutkan dari yang paling longgar agar beban tersebar. */
export async function rankNodes(need, { productId, requireOnline = false } = {}) {
  const rejected = [];
  const ok = [];
  for (const node of await nodes.candidates(productId)) {
    if (requireOnline && node.health !== 'online') { rejected.push(`${node.name}: offline`); continue; }
    const f = fits(node, need);
    if (f.ok) ok.push({ node, score: f.score }); else rejected.push(`${node.name}: ${f.reason}`);
  }
  return { ranked: ok.sort((a, b) => a.score - b.score).map((x) => x.node), rejected };
}
export const findCapacity = async (product) => (await rankNodes(product, { productId: product.id })).ranked[0] ?? null;
