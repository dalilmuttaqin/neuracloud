import { Queue } from 'bullmq';
import { json, query } from '../config/database.js';
import { env } from '../config/env.js';
import { createQueueConnection } from '../config/redis.js';

/** Definisi antrean: attempts & backoff per jenis pekerjaan. */
export const QUEUES = {
  provisioning: { label: 'Provisioning', attempts: 5, backoff: 15_000 },
  backup: { label: 'Backup', attempts: 3, backoff: 30_000 },
  restore: { label: 'Restore', attempts: 2, backoff: 20_000 },
  expiration: { label: 'Masa aktif server', attempts: 3, backoff: 30_000 },
  notifications: { label: 'Notifikasi', attempts: 5, backoff: 20_000 },
  payments: { label: 'Pembayaran', attempts: 5, backoff: 20_000 },
  maintenance: { label: 'Pemeliharaan', attempts: 3, backoff: 30_000 },
};

/** Tugas berkala yang dijalankan BullMQ Job Scheduler. */
export const SCHEDULES = [
  { id: 'node-poll', queue: 'maintenance', name: 'poll-nodes', every: 30_000, label: 'Sinkronisasi status node & server' },
  { id: 'backup-due', queue: 'backup', name: 'dispatch-due', every: 60_000, label: 'Menjalankan backup terjadwal' },
  { id: 'expiration', queue: 'expiration', name: 'scan', every: 600_000, label: 'Pemeriksaan masa aktif server' },
  { id: 'payments', queue: 'payments', name: 'reconcile', every: 300_000, label: 'Rekonsiliasi pembayaran & order' },
  { id: 'cleanup', queue: 'maintenance', name: 'cleanup', pattern: '17 4 * * *', label: 'Pembersihan data lama' },
  { id: 'software', queue: 'maintenance', name: 'sync-software', pattern: '41 */6 * * *', label: 'Pembaruan daftar versi Minecraft' },
];

const connection = createQueueConnection();
export const queues = Object.fromEntries(Object.entries(QUEUES).map(([name, q]) => [name, new Queue(name, {
  connection,
  prefix: `${env.REDIS_PREFIX}:bull`,
  defaultJobOptions: { attempts: q.attempts, backoff: { type: 'exponential', delay: q.backoff }, removeOnComplete: { age: 86_400, count: 500 }, removeOnFail: { age: 7 * 86_400, count: 1000 } },
})]));

/**
 * Memasukkan job sekaligus mencatatnya di automation_jobs. jobId yang sama tidak akan
 * dijalankan ganda selama job sebelumnya masih ada di antrean.
 */
export async function enqueue(queue, name, data, { jobId, subject = [], delay } = {}) {
  const job = await queues[queue].add(name, data, { jobId, delay });
  await recordJob(queue, job, subject);
  return job;
}

const hidden = (data) => (data?.to ? { to: data.to, subject: data.subject } : data);
export const recordJob = (queue, job, [type = null, id = null] = []) => query(
  `INSERT INTO automation_jobs (queue, job_id, name, subject_type, subject_id, max_attempts, payload) VALUES (?, ?, ?, ?, ?, ?, ?)
   ON DUPLICATE KEY UPDATE max_attempts = VALUES(max_attempts)`,
  [queue, String(job.id), job.name, type, id, job.opts.attempts ?? 1, json(hidden(job.data))],
);

/** Menjalankan ulang job gagal dengan ID yang sama (aman karena semua handler idempoten). */
export async function requeue(queue, name, data, { jobId, subject = [] }) {
  const old = await queues[queue].getJob(jobId);
  if (old) {
    const state = await old.getState();
    if (['active', 'waiting', 'delayed', 'prioritized'].includes(state)) {
      if (state === 'delayed') await old.promote();
      return old;
    }
    await old.remove();
  }
  await query("UPDATE automation_jobs SET status = 'queued', error = NULL, completed_at = NULL, attempts = 0 WHERE queue = ? AND job_id = ?", [queue, jobId]);
  return enqueue(queue, name, data, { jobId, subject });
}

export async function registerSchedules() {
  for (const s of SCHEDULES) {
    await queues[s.queue].upsertJobScheduler(s.id, s.every ? { every: s.every } : { pattern: s.pattern, tz: env.APP_TIMEZONE }, { name: s.name, data: {}, opts: { attempts: 1, removeOnComplete: { count: 20 }, removeOnFail: { count: 50 } } });
  }
}
export const closeQueues = async () => { await Promise.all(Object.values(queues).map((q) => q.close())); connection.disconnect(); };
