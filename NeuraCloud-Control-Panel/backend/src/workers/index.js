import os from 'node:os';
import { UnrecoverableError, Worker } from 'bullmq';
import { first, query } from '../config/database.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { createQueueConnection } from '../config/redis.js';
import { recordJob, QUEUES, requeue } from '../jobs/queues.js';
import { failBackup, deleteBackup, dispatchDue, finishRestore, runBackup, runRestore } from '../services/backupService.js';
import { scanExpirations } from '../services/expirationService.js';
import { sendMail } from '../services/mailService.js';
import { cleanup, clearHeartbeat, heartbeat } from '../services/monitoringService.js';
import { pollNodes } from '../services/nodeService.js';
import { reconcile } from '../services/paymentService.js';
import { markInstalled, markProvisionFailed, PermanentError, provisionOrder } from '../services/provisioningService.js';
import { applySuspension, performDeletion } from '../services/serverService.js';
import { getSettings } from '../services/settingsService.js';
import { syncSoftware } from '../services/softwareService.js';
import * as servers from '../repositories/servers.js';

/** handler: run(data, log) wajib idempoten; failed(data, error) dijalankan setelah semua percobaan habis. */
export const handlers = {
  provisioning: {
    provision: {
      timeout: 120_000,
      run: (d, log) => provisionOrder(d.orderId, log),
      failed: (d, err) => markProvisionFailed(d.orderId, err.message),
    },
  },
  backup: {
    create: { timeout: 60_000, run: (d, log) => runBackup(d.backupId, log), failed: (d, err) => failBackup(d.backupId, err.message) },
    delete: {
      timeout: 90_000,
      run: async (d) => {
        const b = await first('SELECT * FROM backups WHERE id = ?', [d.backupId]);
        if (b && !b.is_locked) await deleteBackup(await servers.findById(b.server_id), b);
      },
    },
    'dispatch-due': { quiet: true, run: (_d, log) => dispatchDue(log) },
  },
  restore: {
    restore: {
      timeout: 60_000,
      run: (d, log) => runRestore(d.backupId, log),
      failed: async (d) => { const b = await first('SELECT * FROM backups WHERE id = ?', [d.backupId]); if (b) await finishRestore(b, false); },
    },
  },
  expiration: {
    scan: { run: (_d, log) => scanExpirations(log) },
    'sync-server': { timeout: 60_000, run: (d) => applySuspension(d.serverId) },
  },
  notifications: { 'send-email': { timeout: 60_000, run: async (d, log) => { const r = await sendMail(d); await log(r.skipped ? 'SMTP belum dikonfigurasi, email dilewati.' : `Email terkirim ke ${d.to}.`); } } },
  payments: {
    reconcile: { run: (_d, log) => reconcile(log, { requeueProvision: (orderId) => requeue('provisioning', 'provision', { orderId }, { jobId: `order-${orderId}`, subject: ['order', orderId] }) }) },
  },
  maintenance: {
    'poll-nodes': { quiet: true, run: async (_d, log) => { await pollNodes(log); await failStuckInstalls(log); } },
    cleanup: { run: (_d, log) => cleanup(log) },
    'sync-software': { run: (d, log) => syncSoftware(log, d?.only) },
    'delete-server': { timeout: 180_000, run: (d, log) => performDeletion(d.serverId, log) },
  },
};

async function failStuckInstalls(log) {
  const { installTimeoutMinutes: m } = (await getSettings()).provisioning;
  for (const s of await query("SELECT uuid, short_id FROM servers WHERE status = 'installing' AND status_changed_at < UTC_TIMESTAMP() - INTERVAL ? MINUTE", [m])) {
    await log(`Instalasi ${s.short_id} melewati ${m} menit, ditandai gagal.`);
    await markInstalled(s.uuid, false);
  }
}

const withTimeout = (promise, ms) => {
  if (!ms) return promise;
  let t;
  return Promise.race([promise, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`Melewati batas waktu ${ms / 1000} detik`)), ms); })]).finally(() => clearTimeout(t));
};

export async function processJob(queue, job) {
  const h = handlers[queue]?.[job.name];
  if (!h) throw new UnrecoverableError(`Handler ${queue}/${job.name} tidak ditemukan`);
  const lines = [];
  const log = async (message) => { lines.push({ at: new Date().toISOString(), message }); await job.log?.(message); };
  const id = String(job.id);
  const save = async (sql, params) => query(`UPDATE automation_jobs SET ${sql}, logs = JSON_MERGE_PRESERVE(COALESCE(logs, JSON_ARRAY()), CAST(? AS JSON)) WHERE queue = ? AND job_id = ?`, [...params, JSON.stringify(lines), queue, id]);
  if (!h.quiet) {
    await recordJob(queue, job);
    await query("UPDATE automation_jobs SET status = 'processing', attempts = ?, started_at = COALESCE(started_at, UTC_TIMESTAMP()) WHERE queue = ? AND job_id = ?", [job.attemptsMade + 1, queue, id]);
  }
  try {
    await withTimeout(Promise.resolve(h.run(job.data, log)), h.timeout);
    if (!h.quiet || lines.length) { if (h.quiet) await recordJob(queue, job); await save("status = 'completed', error = NULL, completed_at = UTC_TIMESTAMP()", []); }
  } catch (err) {
    const permanent = err instanceof PermanentError || err instanceof UnrecoverableError;
    const last = permanent || job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    await log(`Percobaan ${job.attemptsMade + 1} gagal: ${err.message}`);
    if (h.quiet) await recordJob(queue, job);
    await save(last ? "status = 'failed', error = ?, completed_at = UTC_TIMESTAMP()" : "status = 'retrying', error = ?", [err.message]);
    logger.warn({ queue, job: job.name, id, err: err.message, last }, 'Job gagal');
    if (last) await h.failed?.(job.data, err);
    throw permanent ? new UnrecoverableError(err.message) : err;
  }
}

export function startWorkers() {
  const list = Object.keys(QUEUES).map((queue) => {
    const w = new Worker(queue, (job) => processJob(queue, job), {
      connection: createQueueConnection(),
      prefix: `${env.REDIS_PREFIX}:bull`,
      concurrency: queue === 'maintenance' ? 2 : env.WORKER_CONCURRENCY,
      lockDuration: 60_000,
    });
    w.on('error', (err) => logger.error({ queue, err: err.message }, 'Worker error'));
    return w;
  });
  const id = `${os.hostname()}-${process.pid}`;
  const startedAt = Date.now();
  let processed = 0, failed = 0;
  list.forEach((w) => { w.on('completed', () => processed++); w.on('failed', () => failed++); });
  const beat = () => heartbeat(id, { id, pid: process.pid, startedAt, processed, failed, rssBytes: process.memoryUsage().rss }).catch(() => {});
  beat();
  const timer = setInterval(beat, 15_000);
  return async () => { clearInterval(timer); await Promise.all(list.map((w) => w.close())); await clearHeartbeat(id).catch(() => {}); };
}
