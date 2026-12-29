/** Pemeriksaan kesehatan untuk installer & monitoring. Exit code 0 bila semua komponen wajib sehat. */
import { pool, query, scalar } from '../config/database.js';
import { env } from '../config/env.js';
import { redis } from '../config/redis.js';
import { closeQueues } from '../jobs/queues.js';
import { workers } from '../services/monitoringService.js';
import { migrate } from './migrate.js';

let bad = 0;
const check = async (label, fn, required = true) => {
  try { console.log(`  OK     ${label}${((d) => (d ? `: ${d}` : ''))(await fn())}`); } catch (err) { if (required) bad++; console.log(`  ${required ? 'GAGAL ' : 'CATAT '} ${label}: ${err.message}`); }
};
await check('MySQL', async () => scalar('SELECT VERSION()'));
await check('Migration', async () => { const p = await migrate('status', 0, () => {}); if (p.length) throw new Error(`${p.length} migration belum diterapkan`); });
await check('Redis', () => redis.ping());
await check('Backend API', async () => { const r = await fetch(`http://127.0.0.1:${env.PORT}/health/ready`, { signal: AbortSignal.timeout(5000) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); });
await check('Worker', async () => { const w = await workers(); if (!w.length) throw new Error('tidak ada worker aktif'); return `${w.length} aktif`; });
await check('Node Wings', async () => { const n = await query('SELECT name, health FROM nodes WHERE is_active = 1'); if (!n.length) throw new Error('belum ada node'); const off = n.filter((x) => x.health !== 'online'); if (off.length) throw new Error(`offline: ${off.map((x) => x.name).join(', ')}`); return `${n.length} online`; }, false);
await closeQueues(); redis.disconnect(); await pool.end();
process.exit(bad ? 1 : 0);
