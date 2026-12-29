/** Dipakai installer "Panel + Node". Input lewat environment, output JSON berisi id node dan token enrolment. */
import { first, pool, query } from '../config/database.js';
import { redis } from '../config/redis.js';
import { closeQueues } from '../jobs/queues.js';
import * as nodes from '../services/nodeService.js';
import { v } from '../validators/index.js';

try {
  const e = process.env;
  const input = v.admin.node.safeParse({ name: e.NODE_NAME, location: e.NODE_LOCATION, fqdn: e.NODE_FQDN, scheme: e.NODE_SCHEME, memoryMb: e.NODE_MEMORY_MB, diskMb: e.NODE_DISK_MB, cpuPercent: e.NODE_CPU_PERCENT });
  if (!input.success) throw new Error(input.error.issues[0].message);
  const existing = await first('SELECT id FROM nodes WHERE fqdn = ? AND daemon_port = ?', [input.data.fqdn, input.data.daemonPort]);
  const id = existing?.id ?? (await nodes.create(input.data)).id;
  if (e.NODE_IP && e.NODE_PORTS) await nodes.addAllocations(id, { ip: e.NODE_IP, alias: e.NODE_FQDN, ports: e.NODE_PORTS });
  await query("INSERT INTO audit_logs (action, target_type, target_id, target_label) VALUES ('node.create', 'node', ?, ?)", [id, input.data.name]);
  const { token } = await nodes.createEnrollment(id);
  console.log(JSON.stringify({ id, token }));
} catch (err) { console.error(`Gagal membuat node: ${err.message}`); process.exitCode = 1; }
await closeQueues(); redis.disconnect(); await pool.end();
