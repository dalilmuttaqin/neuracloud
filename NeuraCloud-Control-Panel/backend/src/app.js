import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { scalar } from './config/database.js';
import { allowedOrigins, env } from './config/env.js';
import { logger } from './config/logger.js';
import { redis } from './config/redis.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { globalLimiter } from './middleware/rateLimit.js';
import { api } from './routes/index.js';
import { uuid } from './utils/crypto.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY);

  app.get('/health', (_req, res) => res.json({ status: 'ok' }));
  app.get('/health/ready', async (_req, res) => {
    const [db, cache] = await Promise.allSettled([scalar('SELECT 1'), redis.ping()]);
    const checks = { database: db.status === 'fulfilled', redis: cache.status === 'fulfilled' };
    res.status(checks.database && checks.redis ? 200 : 503).json({ status: checks.database && checks.redis ? 'ok' : 'error', checks });
  });

  app.use(pinoHttp({
    logger,
    genReqId: () => uuid(),
    autoLogging: { ignore: (req) => req.url.startsWith('/api/remote') },
    customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
    serializers: { req: (r) => ({ id: r.id, method: r.method, url: r.url.replace(/(ticket=|downloads\/|token=)[^&/?]+/g, '$1***'), ip: r.remoteAddress }), res: (r) => ({ statusCode: r.statusCode }) },
  }));
  app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }, crossOriginResourcePolicy: { policy: 'same-site' } }));
  app.use(cors({ origin: allowedOrigins, credentials: true, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], allowedHeaders: ['Authorization', 'Content-Type', 'X-Requested-With'], maxAge: 7200 }));

  // Upload dialirkan langsung ke node, jadi tidak boleh diparse sebagai JSON.
  const parse = express.json({ limit: '6mb' });
  // Wings mengirim body `null` untuk beberapa endpoint, yang ditolak parser mode strict.
  app.use('/api/remote', express.json({ limit: '6mb', strict: false }));
  app.use((req, res, next) => (/^\/api\/servers\/[^/]+\/files\/upload$/.test(req.path) ? next() : parse(req, res, next)));
  app.use(cookieParser());
  app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); return req.path.startsWith('/remote') || req.path.startsWith('/payments/webhook') ? next() : globalLimiter(req, res, next); }, api);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
