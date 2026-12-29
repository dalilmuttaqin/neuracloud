import fs from 'node:fs/promises';
import os from 'node:os';
import { parseJson, query, scalar } from '../config/database.js';
import { redis } from '../config/redis.js';
import { QUEUES, queues } from '../jobs/queues.js';
import { mailEnabled } from './mailService.js';

const cpuTimes = () => os.cpus().reduce((a, c) => { const t = Object.values(c.times).reduce((x, y) => x + y, 0); return { idle: a.idle + c.times.idle, total: a.total + t }; }, { idle: 0, total: 0 });
async function cpuPercent() {
  const a = cpuTimes();
  await new Promise((r) => setTimeout(r, 250));
  const b = cpuTimes();
  return b.total === a.total ? 0 : Math.round((1 - (b.idle - a.idle) / (b.total - a.total)) * 1000) / 10;
}
async function memory() {
  const text = await fs.readFile('/proc/meminfo', 'utf8').catch(() => null);
  const kb = text && Number(/MemAvailable:\s+(\d+)/.exec(text)?.[1]);
  return { total: os.totalmem(), used: os.totalmem() - (kb ? kb * 1024 : os.freemem()) };
}
const timed = async (fn) => { const t = performance.now(); try { await fn(); return { status: 'ok', latencyMs: Math.round((performance.now() - t) * 10) / 10 }; } catch (e) { return { status: 'error', error: e.message }; } };

export const heartbeat = (id, info) => redis.set(`worker:${id}`, JSON.stringify({ ...info, at: Date.now() }), 'EX', 45);
export const clearHeartbeat = (id) => redis.del(`worker:${id}`);
export async function workers() {
  const out = [];
  let cursor = '0';
  do { // SCAN tidak memakai keyPrefix ioredis
    const [next, keys] = await redis.scan(cursor, 'MATCH', `${redis.options.keyPrefix}worker:*`, 'COUNT', 200);
    cursor = next;
    for (const k of keys) { const v = await redis.get(k.slice(redis.options.keyPrefix.length)); if (v) out.push(JSON.parse(v)); }
  } while (cursor !== '0');
  return out;
}

export async function queueStats() {
  return Promise.all(Object.entries(QUEUES).map(async ([name, q]) => ({ name, label: q.label, paused: await queues[name].isPaused(), ...(await queues[name].getJobCounts('waiting', 'active', 'delayed', 'completed', 'failed')) })));
}

export async function systemStatus() {
  const [cpu, mem, disk, database, redisState, workerList, stats, nodes] = await Promise.all([
    cpuPercent(), memory(), fs.statfs('/'), timed(() => scalar('SELECT 1')), timed(() => redis.ping()), workers(), queueStats(),
    query('SELECT id, name, health, health_error, last_seen_at, is_maintenance, system_info FROM nodes WHERE is_active = 1 ORDER BY name'),
  ]);
  return {
    host: { hostname: os.hostname(), uptimeSeconds: Math.round(os.uptime()), cores: os.cpus().length, load: os.loadavg(), cpuPercent: cpu, memory: mem, disk: { total: disk.blocks * disk.bsize, used: (disk.blocks - disk.bfree) * disk.bsize } },
    services: {
      backend: { status: 'ok', uptimeSeconds: Math.round(process.uptime()), node: process.version, rssBytes: process.memoryUsage().rss },
      database, redis: redisState,
      worker: { status: workerList.length ? 'ok' : 'error', error: workerList.length ? undefined : 'Tidak ada worker yang aktif', instances: workerList },
      queue: { status: stats.some((s) => s.paused) ? 'warning' : 'ok', queues: stats },
      mail: { status: mailEnabled() ? 'ok' : 'disabled' },
    },
    nodes: nodes.map((n) => ({ id: n.id, name: n.name, health: n.health, error: n.health_error, lastSeenAt: n.last_seen_at, maintenance: Boolean(n.is_maintenance), version: parseJson(n.system_info)?.version ?? null })),
  };
}

export async function cleanup(log) {
  const del = async (label, sql) => { let n = 0, r; do { r = await query(`${sql} LIMIT 5000`); n += r.affectedRows; } while (r.affectedRows === 5000); if (n) await log(`${label}: ${n} baris`); };
  await del('Sampel resource > 14 hari', 'DELETE FROM server_resources WHERE recorded_at < UTC_TIMESTAMP() - INTERVAL 14 DAY');
  await del('Sesi lama', 'DELETE FROM user_sessions WHERE expires_at < UTC_TIMESTAMP() - INTERVAL 7 DAY OR revoked_at < UTC_TIMESTAMP() - INTERVAL 30 DAY');
  await del('Token lama', 'DELETE FROM password_resets WHERE expires_at < UTC_TIMESTAMP() - INTERVAL 7 DAY');
  await del('Notifikasi > 180 hari', 'DELETE FROM notifications WHERE created_at < UTC_TIMESTAMP() - INTERVAL 180 DAY');
  await del('Riwayat job > 30 hari', "DELETE FROM automation_jobs WHERE created_at < UTC_TIMESTAMP() - INTERVAL 30 DAY AND status IN ('completed','failed')");
  await log('Pembersihan selesai.');
}
