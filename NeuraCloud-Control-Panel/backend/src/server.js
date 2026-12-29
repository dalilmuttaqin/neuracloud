import http from 'node:http';
import { createApp } from './app.js';
import { pool, scalar } from './config/database.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { redis } from './config/redis.js';
import { closeQueues } from './jobs/queues.js';
import { attachWebsocket } from './websocket/index.js';

await scalar('SELECT 1').catch((err) => { logger.fatal({ err: err.message }, 'Database tidak dapat dihubungi'); process.exit(1); });

const server = http.createServer(createApp());
server.requestTimeout = 0; // upload besar; body kecil tetap dibatasi ukuran
server.headersTimeout = 30_000;
server.keepAliveTimeout = 75_000;
const closeWs = attachWebsocket(server);
server.listen(env.PORT, env.HOST, () => logger.info(`Backend NeuraCloud berjalan di ${env.HOST}:${env.PORT}`));

let closing = false;
async function shutdown(signal) {
  if (closing) return;
  closing = true;
  logger.info({ signal }, 'Backend berhenti');
  setTimeout(() => process.exit(1), 15_000).unref();
  closeWs();
  await new Promise((r) => { server.close(r); server.closeIdleConnections(); });
  await closeQueues();
  redis.disconnect();
  await pool.end();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
process.on('unhandledRejection', (err) => logger.error({ err }, 'Unhandled rejection'));
