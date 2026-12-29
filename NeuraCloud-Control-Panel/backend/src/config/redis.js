import { Redis } from 'ioredis';
import { env } from './env.js';
import { logger } from './logger.js';

const base = {
  host: env.REDIS_HOST,
  port: env.REDIS_PORT,
  password: env.REDIS_PASSWORD || undefined,
};

function connect(options) {
  const client = new Redis({ ...base, ...options });
  client.on('error', (err) => logger.error({ err: err.message }, 'Redis error'));
  return client;
}

/** Koneksi umum: rate limit, ticket, cache. */
export const redis = connect({ keyPrefix: `${env.REDIS_PREFIX}:`, maxRetriesPerRequest: 3 });
/** BullMQ mensyaratkan maxRetriesPerRequest=null dan tanpa keyPrefix. */
export const createQueueConnection = () => connect({ maxRetriesPerRequest: null });
export const createSubscriber = () => connect({ maxRetriesPerRequest: null });

export const channel = (name) => `${env.REDIS_PREFIX}:events:${name}`;
export const publish = (name, message) => redis.publish(channel(name), JSON.stringify(message));
