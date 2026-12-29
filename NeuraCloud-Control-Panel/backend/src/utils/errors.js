export class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
export const badRequest = (m, code = 'BAD_REQUEST', d) => new AppError(400, code, m, d);
export const unauthorized = (m = 'Sesi Anda sudah berakhir. Silakan masuk kembali.', code = 'UNAUTHENTICATED') => new AppError(401, code, m);
export const forbidden = (m = 'Anda tidak memiliki akses untuk tindakan ini.', code = 'FORBIDDEN') => new AppError(403, code, m);
export const notFound = (m = 'Data tidak ditemukan.') => new AppError(404, 'NOT_FOUND', m);
export const conflict = (m, code = 'CONFLICT') => new AppError(409, code, m);
export const unprocessable = (m, code = 'UNPROCESSABLE', d) => new AppError(422, code, m, d);
export const unavailable = (m, code = 'SERVICE_UNAVAILABLE') => new AppError(503, code, m);
