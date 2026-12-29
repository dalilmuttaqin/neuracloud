import { WebSocket, WebSocketServer } from 'ws';
import { allowedOrigins, env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { channel, createSubscriber } from '../config/redis.js';
import { agentFor } from '../integrations/agent.js';
import * as nodes from '../repositories/nodes.js';
import * as servers from '../repositories/servers.js';
import * as users from '../repositories/users.js';
import { recordState } from '../services/powerWatcher.js';
import { redeemTicket } from '../services/authService.js';

const PERMISSIONS = ['websocket.connect', 'control.console', 'control.start', 'control.stop', 'control.restart', 'backup.read', 'admin.websocket.install', 'admin.websocket.transfer'];
/** Hanya event ini yang diteruskan dari browser ke node. */
const INBOUND = { 'send command': (a) => typeof a[0] === 'string' && a[0].length <= 2000, 'set state': (a) => ['start', 'stop', 'restart', 'kill'].includes(a[0]), 'send logs': () => true, 'send stats': () => true };
const OUTBOUND = new Set(['console output', 'install output', 'install started', 'install completed', 'daemon message', 'daemon error', 'status', 'stats', 'backup completed', 'backup restore completed', 'transfer logs', 'transfer status', 'throttled']);

/** Memastikan sesi, akun, dan kepemilikan masih berlaku. Dipanggil saat koneksi dan berkala setelahnya. */
export async function resolveAccess(ticket, serverPublicId) {
  const [user, session] = await Promise.all([users.findById(ticket.userId), users.findSession(ticket.sessionId)]);
  if (!user || user.status !== 'active' || !session || session.revoked_at || session.expires_at < new Date()) return null;
  if (!serverPublicId) return { user };
  let server = await servers.findOwned(serverPublicId, user.id);
  if (!server && user.role !== 'customer' && (await users.permissionsOf(user.role_id)).includes('servers.manage')) server = await servers.findByPublicId(serverPublicId);
  return server ? { user, server } : null;
}

const send = (ws, event, args = []) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ event, args }));

/**
 * Proxy console: browser ⇄ backend ⇄ Wings. Browser tidak pernah menerima alamat maupun token node.
 */
async function handleConsole(client, ticket, serverId) {
  const access = await resolveAccess(ticket, serverId);
  if (!access) return client.close(4403, 'forbidden');
  const { user } = access;
  let upstream = null, timer = null, retry = 0, closed = false;

  const connect = async () => {
    const now = await resolveAccess(ticket, serverId);
    if (!now) return client.close(4403, 'forbidden');
    if (closed) return;
    if (['suspended', 'deleting'].includes(now.server.status)) return client.close(4409, now.server.status);
    const agent = agentFor(await nodes.findRaw(now.server.node_id));
    const token = () => agent.websocketToken(now.server.uuid, user.uuid, PERMISSIONS);
    upstream = new WebSocket(agent.websocketUrl(now.server.uuid), { origin: new URL(env.API_URL).origin, handshakeTimeout: 10_000, maxPayload: 1 << 20 });
    upstream.on('open', () => upstream.send(JSON.stringify({ event: 'auth', args: [token()] })));
    upstream.on('message', (raw) => {
      let m;
      try { m = JSON.parse(raw); } catch { return; }
      if (m.event === 'auth success') { retry = 0; send(client, 'connected'); upstream.send(JSON.stringify({ event: 'send logs', args: [null] })); return; }
      if (m.event === 'token expiring' || m.event === 'token expired') { upstream.send(JSON.stringify({ event: 'auth', args: [token()] })); return; }
      if (m.event === 'jwt error') { upstream.close(); return; }
      if (m.event === 'status') recordState(now.server, m.args?.[0]).catch(() => {});
      if (OUTBOUND.has(m.event)) send(client, m.event, m.args);
    });
    upstream.on('error', (err) => logger.debug({ err: err.message }, 'Koneksi console ke node bermasalah'));
    upstream.on('close', () => {
      upstream = null;
      if (closed) return;
      send(client, 'node disconnected');
      timer = setTimeout(() => connect().catch(() => client.close(1011)), Math.min(15_000, 1000 * 2 ** retry++));
    });
  };

  const guard = setInterval(async () => {
    try { if (!(await resolveAccess(ticket, serverId))) client.close(4403, 'forbidden'); } catch { /* dicoba lagi pada interval berikutnya */ }
  }, 30_000);
  client.on('close', () => { closed = true; clearTimeout(timer); clearInterval(guard); upstream?.close(); });
  client.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!Array.isArray(m?.args) || !Object.hasOwn(INBOUND, m.event) || !INBOUND[m.event](m.args)) return;
    if (upstream?.readyState === WebSocket.OPEN) upstream.send(JSON.stringify({ event: m.event, args: [m.args[0] ?? null] }));
    else send(client, 'daemon error', ['Node belum terhubung. Perintah tidak dikirim.']);
  });
  await connect();
}

const listeners = new Map();
function handleEvents(client, user) {
  if (!listeners.has(user.uuid)) listeners.set(user.uuid, new Set());
  listeners.get(user.uuid).add(client);
  client.on('close', () => { const set = listeners.get(user.uuid); set?.delete(client); if (!set?.size) listeners.delete(user.uuid); });
  send(client, 'ready');
}

export function attachWebsocket(httpServer) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  const sub = createSubscriber();
  sub.psubscribe(channel('user:*')).catch((err) => logger.error({ err }, 'Gagal berlangganan event'));
  sub.on('pmessage', (_p, ch, message) => {
    const set = listeners.get(ch.slice(channel('user:').length));
    set?.forEach((c) => c.readyState === WebSocket.OPEN && c.send(message));
  });

  httpServer.on('upgrade', async (req, socket, head) => {
    const reject = (code, text) => { socket.write(`HTTP/1.1 ${code} ${text}\r\nConnection: close\r\n\r\n`); socket.destroy(); };
    socket.on('error', () => {});
    try {
      const url = new URL(req.url, 'http://localhost');
      const m = /^\/ws\/(events|servers\/([0-9a-f-]{8,36}))$/.exec(url.pathname);
      if (!m) return reject(404, 'Not Found');
      if (!allowedOrigins.includes(req.headers.origin)) return reject(403, 'Forbidden');
      const ticket = await redeemTicket('ws', url.searchParams.get('ticket'));
      const access = ticket && ticket.serverId === (m[2] ?? null) && (await resolveAccess(ticket));
      if (!access) return reject(401, 'Unauthorized');
      wss.handleUpgrade(req, socket, head, (ws) => {
        ws.isAlive = true;
        ws.on('pong', () => { ws.isAlive = true; });
        ws.on('error', () => {});
        if (m[2]) handleConsole(ws, ticket, m[2]).catch((err) => { logger.error({ err }, 'Console gagal dibuka'); ws.close(1011); });
        else handleEvents(ws, access.user);
      });
    } catch (err) {
      logger.error({ err }, 'WebSocket upgrade gagal');
      reject(500, 'Internal Server Error');
    }
  });

  const ping = setInterval(() => wss.clients.forEach((c) => { if (!c.isAlive) return c.terminate(); c.isAlive = false; c.ping(); }), 30_000);
  return () => { clearInterval(ping); wss.clients.forEach((c) => c.close(1001)); sub.disconnect(); };
}
