import axios from 'axios';

export const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:4009/api';
export const PANEL_URL = import.meta.env.VITE_PANEL_URL ?? '';
export const SITE_URL = import.meta.env.VITE_SITE_URL ?? '';

export class ApiError extends Error {
  constructor(message, { code, status, details } = {}) { super(message); this.code = code; this.status = status; this.details = details; }
}

/** Token akses hanya disimpan di memori; sesi dipulihkan lewat cookie httpOnly. */
let accessToken = null;
let onSessionLost = () => {};
export const setAccessToken = (t) => { accessToken = t; };
export const setSessionLostHandler = (fn) => { onSessionLost = fn; };

const http = axios.create({ baseURL: API_URL, timeout: 60_000, headers: { 'X-Requested-With': 'NeuraCloud' } });
http.interceptors.request.use((c) => { if (accessToken) c.headers.Authorization = `Bearer ${accessToken}`; return c; });

function toApiError(err) {
  const e = err.response?.data?.error;
  if (e) return new ApiError(e.message, { code: e.code, status: err.response.status, details: e.details });
  if (err.code === 'ECONNABORTED') return new ApiError('Server terlalu lama merespons. Coba lagi.', { code: 'TIMEOUT' });
  if (err.response) return new ApiError(`Server membalas kesalahan ${err.response.status}.`, { status: err.response.status });
  return new ApiError('Tidak dapat terhubung ke NeuraCloud. Periksa koneksi internet Anda.', { code: 'NETWORK' });
}

let refreshing = null;
/** Satu refresh untuk semua request yang gagal bersamaan. */
export function refreshSession() {
  refreshing ??= axios.post(`${API_URL}/auth/refresh`, null, { withCredentials: true, timeout: 20_000, headers: { 'X-Requested-With': 'NeuraCloud' } })
    .then((r) => { accessToken = r.data.data.accessToken; return r.data.data; })
    .catch((e) => { throw toApiError(e); })
    .finally(() => { refreshing = null; });
  return refreshing;
}

http.interceptors.response.use((r) => r, async (err) => {
  const { config, response } = err;
  if (response?.status === 401 && config && !config._retried && !config.url.startsWith('/auth/login')) {
    config._retried = true;
    try { await refreshSession(); } catch (e) {
      if (e.status === 401 || e.status === 403) { accessToken = null; onSessionLost(); }
      throw e;
    }
    return http(config);
  }
  throw toApiError(err);
});

const unwrap = (p) => p.then((r) => r.data.data);
export const api = {
  get: (url, params) => unwrap(http.get(url, { params })),
  /** { rows, meta } untuk endpoint berhalaman */
  page: (url, params) => http.get(url, { params }).then((r) => ({ rows: r.data.data, meta: r.data.meta })),
  post: (url, body, config) => unwrap(http.post(url, body, config)),
  put: (url, body) => unwrap(http.put(url, body)),
  patch: (url, body) => unwrap(http.patch(url, body)),
  del: (url, body) => unwrap(http.delete(url, { data: body })),
  blob: (url) => http.get(url, { responseType: 'blob' }).then((r) => r.data),
  auth: (url, body) => unwrap(http.post(url, body, { withCredentials: true })),
};
