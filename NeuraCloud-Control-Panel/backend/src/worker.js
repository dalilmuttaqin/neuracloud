import { pool } from './config/database.js';
import { logger } from './config/logger.js';
import { redis } from './config/redis.js';
import { closeQueues, registerSchedules } from './jobs/queues.js';
import { startWorkers } from './workers/index.js';

const stop = startWorkers();
await registerSchedules();
logger.info('Worker NeuraCloud berjalan');

let closing = false;
async function shutdown(signal) {
  if (closing) return;
  closing = true;
  logger.info({ signal }, 'Worker berhenti; menunggu job aktif selesai');
  setTimeout(() => process.exit(1), 60_000).unref();
  await stop();
  await closeQueues();
  redis.disconnect();
  await pool.end();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
process.on('unhandledRejection', (err) => logger.error({ err }, 'Unhandled rejection di worker'));
