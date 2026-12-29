import { allowedOrigins } from '../config/env.js';
import { authenticate } from '../services/authService.js';
import { forbidden, unauthorized } from '../utils/errors.js';

export async function requireAuth(req, _res, next) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? '');
  if (!m) throw unauthorized();
  const { user, sessionId } = await authenticate(m[1]);
  req.user = user;
  req.sessionId = sessionId;
  next();
}

export const requireAdmin = (req, _res, next) => next(req.user.role === 'customer' ? forbidden() : undefined);

export const can = (permission) => {
  const mw = (req, _res, next) => next(req.user.permissions.includes(permission) ? undefined : forbidden());
  mw.permission = permission;
  return mw;
};

/**
 * Endpoint yang memakai cookie refresh dilindungi dari CSRF: header kustom memaksa preflight CORS
 * dan Origin harus termasuk daftar yang diizinkan. Endpoint lain memakai header Authorization
 * sehingga tidak dapat dipalsukan lintas situs.
 */
export function csrfGuard(req, _res, next) {
  const origin = req.headers.origin;
  if (req.headers['x-requested-with'] !== 'NeuraCloud' || (origin && !allowedOrigins.includes(origin))) return next(forbidden('Permintaan ditolak.', 'CSRF_REJECTED'));
  next();
}
