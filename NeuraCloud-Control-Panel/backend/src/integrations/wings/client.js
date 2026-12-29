import jwt from 'jsonwebtoken';
import { Readable } from 'node:stream';
import { env } from '../../config/env.js';
import { decrypt, randomHex, uuid } from '../../utils/crypto.js';
import { AppError } from '../../utils/errors.js';

export class WingsError extends AppError {
  constructor(status, message, { httpStatus, unreachable = false } = {}) {
    super(status, unreachable ? 'NODE_UNREACHABLE' : 'NODE_ERROR', message);
    this.httpStatus = httpStatus;
    this.unreachable = unreachable;
  }
}

const seg = encodeURIComponent;

/**
 * Implementasi NodeAgent untuk Pterodactyl Wings.
 * Service hanya bergantung pada method publik kelas ini; untuk mengganti Wings dengan
 * agent sendiri, buat kelas dengan method yang sama lalu daftarkan di ../agent.js.
 */
export class WingsClient {
  constructor(node) {
    this.node = node;
    this.base = `${node.scheme}://${node.fqdn}:${node.daemon_port}`;
  }

  get token() {
    return (this._token ??= decrypt(this.node.token_encrypted));
  }

  async request(method, path, { body, query, raw, headers = {}, timeout = 15_000, stream = false } = {}) {
    const url = new URL(path, this.base);
    for (const [k, v] of Object.entries(query ?? {})) url.searchParams.set(k, String(v));
    const ctrl = new AbortController();
    const timer = timeout ? setTimeout(() => ctrl.abort(), timeout) : null;
    let res;
    try {
      res = await fetch(url, {
        method,
        signal: ctrl.signal,
        redirect: 'error',
        headers: {
          Authorization: `Bearer ${this.token}`,
          Accept: 'application/json',
          ...(body !== undefined && { 'Content-Type': 'application/json' }),
          ...headers,
        },
        body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
        ...(raw && typeof raw !== 'string' && !Buffer.isBuffer(raw) && { duplex: 'half' }),
      });
    } catch (err) {
      const reason = err.name === 'AbortError' ? 'waktu tunggu habis' : err.cause?.code || err.message;
      throw new WingsError(503, `Node ${this.node.name} tidak dapat dihubungi (${reason}).`, { unreachable: true });
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      let message = text.slice(0, 300);
      try { message = JSON.parse(text).error || message; } catch { /* bukan JSON */ }
      const status = res.status === 404 ? 404 : res.status === 401 || res.status === 403 || res.status >= 500 ? 502 : 422;
      throw new WingsError(status, message || `Node membalas HTTP ${res.status}.`, { httpStatus: res.status });
    }
    if (stream) return res;
    if (res.status === 204 || res.status === 202) { await res.arrayBuffer(); return null; }
    const text = await res.text();
    try { return text ? JSON.parse(text) : null; } catch { return text; }
  }

  // ── Node ──
  systemInfo() { return this.request('GET', '/api/system', { query: { v: 2 }, timeout: 8_000 }); }
  listServers() { return this.request('GET', '/api/servers', { timeout: 12_000 }); }

  // ── Siklus hidup server ──
  async createServer(id, { startOnCompletion = true } = {}) {
    try {
      await this.request('POST', '/api/servers', { body: { uuid: id, start_on_completion: startOnCompletion }, timeout: 30_000 });
      return { existed: false };
    } catch (err) {
      if (err.httpStatus === 409) return { existed: true };
      throw err;
    }
  }
  getServer(id) { return this.request('GET', `/api/servers/${seg(id)}`); }
  async deleteServer(id) {
    try { await this.request('DELETE', `/api/servers/${seg(id)}`, { timeout: 60_000 }); } catch (err) { if (err.httpStatus !== 404) throw err; }
  }
  sync(id) { return this.request('POST', `/api/servers/${seg(id)}/sync`); }
  reinstall(id) { return this.request('POST', `/api/servers/${seg(id)}/reinstall`); }
  power(id, action) { return this.request('POST', `/api/servers/${seg(id)}/power`, { body: { action, wait_seconds: 30 } }); }
  command(id, commands) { return this.request('POST', `/api/servers/${seg(id)}/commands`, { body: { commands } }); }
  async logs(id, size = 100) { return (await this.request('GET', `/api/servers/${seg(id)}/logs`, { query: { size } }))?.data ?? []; }
  disconnectUser(id, userUuid) { return this.request('POST', '/api/deauthorize-user', { body: { user: userUuid, servers: [id] } }); }

  // ── File ──
  #files(method, id, action, opts) { return this.request(method, `/api/servers/${seg(id)}/files/${action}`, { timeout: 60_000, ...opts }); }
  listFiles(id, directory) { return this.#files('GET', id, 'list-directory', { query: { directory } }); }
  readFile(id, file) { return this.#files('GET', id, 'contents', { query: { file }, stream: true }); }
  writeFile(id, file, content, length) {
    return this.#files('POST', id, 'write', {
      query: { file },
      raw: content instanceof Readable ? Readable.toWeb(content) : content,
      headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(length) },
      timeout: 0,
    });
  }
  createDirectory(id, root, name) { return this.#files('POST', id, 'create-directory', { body: { path: root, name } }); }
  renameFiles(id, root, files) { return this.#files('PUT', id, 'rename', { body: { root, files } }); }
  copyFile(id, location) { return this.#files('POST', id, 'copy', { body: { location } }); }
  deleteFiles(id, root, files) { return this.#files('POST', id, 'delete', { body: { root, files } }); }
  compress(id, root, files) { return this.#files('POST', id, 'compress', { body: { root, files }, timeout: 900_000 }); }
  decompress(id, root, file) { return this.#files('POST', id, 'decompress', { body: { root, file }, timeout: 900_000 }); }

  // ── Backup ──
  createBackup(id, backup) { return this.request('POST', `/api/servers/${seg(id)}/backup`, { body: { adapter: 'wings', uuid: backup, ignore: '' } }); }
  restoreBackup(id, backup) { return this.request('POST', `/api/servers/${seg(id)}/backup/${seg(backup)}/restore`, { body: { adapter: 'wings', truncate_directory: true } }); }
  async deleteBackup(id, backup) {
    try { await this.request('DELETE', `/api/servers/${seg(id)}/backup/${seg(backup)}`, { timeout: 60_000 }); } catch (err) { if (err.httpStatus !== 404) throw err; }
  }
  downloadBackup(id, backup, userUuid) {
    const token = this.sign({ server_uuid: id, backup_uuid: backup, user_uuid: userUuid, unique_id: randomHex(16) }, 'backup-download', 300);
    return this.request('GET', '/download/backup', { query: { token }, stream: true, timeout: 0 });
  }

  // ── Transfer antar node ──
  startTransfer(id, target) {
    const token = target.sign({}, 'transfer', 900, id);
    return this.request('POST', `/api/servers/${seg(id)}/transfer`, {
      body: { url: `${target.base}/api/transfers`, token: `Bearer ${token}`, server: { uuid: id, start_on_completion: false } },
    });
  }

  // ── WebSocket ──
  websocketUrl(id) { return `${this.base.replace(/^http/, 'ws')}/api/servers/${seg(id)}/ws`; }
  websocketToken(id, userUuid, permissions) {
    return this.sign({ server_uuid: id, user_uuid: userUuid, permissions }, 'websocket', 600);
  }

  sign(claims, scope, ttl, subject) {
    return jwt.sign({ ...claims, scope }, this.token, {
      algorithm: 'HS256', expiresIn: ttl, issuer: env.API_URL, audience: this.base, jwtid: uuid(), ...(subject && { subject }),
    });
  }
}
