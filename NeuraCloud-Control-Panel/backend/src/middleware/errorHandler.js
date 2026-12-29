import { logger } from '../config/logger.js';
import { AppError, notFound } from '../utils/errors.js';

export const notFoundHandler = (_req, _res, next) => next(notFound('Endpoint tidak ditemukan.'));

export function errorHandler(err, req, res, _next) {
  if (err.type === 'entity.too.large') err = new AppError(413, 'PAYLOAD_TOO_LARGE', 'Data yang dikirim terlalu besar.');
  else if (err.type === 'entity.parse.failed') err = new AppError(400, 'INVALID_JSON', 'Format JSON tidak valid.');
  if (!(err instanceof AppError)) {
    (req.log ?? logger).error({ err }, 'Kesalahan tidak terduga');
    err = new AppError(500, 'INTERNAL_ERROR', 'Terjadi kesalahan di server. Tim kami dapat melacaknya dengan ID permintaan ini.', { requestId: req.id });
  }
  if (res.headersSent) return res.destroy();
  const body = { success: false, error: { code: err.code, message: err.message, ...(err.details && { details: err.details }) } };
  // Wings membaca bentuk { errors: [...] }.
  if (req.path.startsWith('/api/remote')) body.errors = [{ code: err.code, status: String(err.status), detail: err.message }];
  res.status(err.status).json(body);
}
