import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import { env } from '../config/env.js';
import { redis } from '../config/redis.js';

const limiter = (name, windowMs, limit, { byUser = false, message = 'Terlalu banyak permintaan. Coba lagi sebentar lagi.' } = {}) => rateLimit({
  windowMs,
  limit: env.isTest ? 100_000 : limit,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  passOnStoreError: true,
  keyGenerator: (req) => (byUser && req.user ? `u${req.user.id}` : ipKeyGenerator(req.ip)),
  store: new RedisStore({ prefix: `${env.REDIS_PREFIX}:rl:${name}:`, sendCommand: (...args) => redis.call(...args) }),
  handler: (_req, res) => res.status(429).json({ success: false, error: { code: 'RATE_LIMITED', message } }),
});

export const globalLimiter = limiter('global', 60_000, 400);
export const loginLimiter = limiter('login', 15 * 60_000, 20, { message: 'Terlalu banyak percobaan masuk. Coba lagi dalam 15 menit.' });
export const accountLimiter = limiter('account', 60 * 60_000, 10, { message: 'Terlalu banyak permintaan. Coba lagi dalam satu jam.' });
export const refreshLimiter = limiter('refresh', 60_000, 60);
export const actionLimiter = limiter('action', 60_000, 90, { byUser: true });
export const paymentLimiter = limiter('payment', 10 * 60_000, 30, { byUser: true });
export const nodeLimiter = limiter('node', 60_000, 3000);
