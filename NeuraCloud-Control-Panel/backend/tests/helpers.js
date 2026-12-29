import http from 'node:http';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { first, insert, query } from '../src/config/database.js';
import * as users from '../src/repositories/users.js';
import * as nodes from '../src/services/nodeService.js';
import { processJob } from '../src/workers/index.js';
import { queues } from '../src/jobs/queues.js';
import { hashPassword, uuid } from '../src/utils/crypto.js';

export const app = createApp();
export const PASSWORD = 'Rahasia12345';
let n = 0;

export async function makeUser(role = 'customer', balance = 0) {
  const email = `u${++n}-${Date.now()}@test.local`;
  const id = await users.create({ uuid: uuid(), role_id: (await users.roleByName(role)).id, name: 'Pengguna Uji', email, password_hash: await hashPassword(PASSWORD), balance });
  const res = await request(app).post('/api/auth/login').set('X-Requested-With', 'NeuraCloud').send({ email, password: PASSWORD });
  const auth = (r) => r.set('Authorization', `Bearer ${res.body.data.accessToken}`);
  return {
    ...(await users.findById(id)), token: res.body.data.accessToken, cookie: res.headers['set-cookie'],
    get: (p) => auth(request(app).get(`/api${p}`)), post: (p, b) => auth(request(app).post(`/api${p}`)).send(b),
    put: (p, b) => auth(request(app).put(`/api${p}`)).send(b), patch: (p, b) => auth(request(app).patch(`/api${p}`)).send(b), del: (p, b) => auth(request(app).delete(`/api${p}`)).send(b),
  };
}

/** Wings tiruan: cukup untuk menguji alur provisioning tanpa Docker. */
export async function fakeWings() {
  const state = { servers: new Set(), calls: [], fail: 0 };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const url = new URL(req.url, 'http://x');
      state.calls.push(`${req.method} ${url.pathname}`);
      const reply = (code, data) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(data === undefined ? '' : JSON.stringify(data)); };
      if (state.fail > 0) { state.fail--; return reply(500, { error: 'gangguan buatan' }); }
      if (url.pathname === '/api/system') return reply(200, { version: 'test' });
      if (req.method === 'POST' && url.pathname === '/api/servers') {
        const { uuid: id } = JSON.parse(body);
        if (state.servers.has(id)) return reply(409, { error: 'exists' });
        state.servers.add(id);
        return reply(202);
      }
      if (req.method === 'GET' && url.pathname === '/api/servers') return reply(200, []);
      return reply(204);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const created = await nodes.create({ name: `n${++n}`, location: 'Uji', fqdn: '127.0.0.1', scheme: 'http', daemonPort: server.address().port, sftpPort: 2022, memoryMb: 8192, diskMb: 50000, cpuPercent: 800 });
  await nodes.checkNode(await nodes.get(created.id));
  await nodes.addAllocations(created.id, { ip: '127.0.0.1', ports: '26000-26009' });
  return { ...state, state, node: created, close: async () => { await query('UPDATE nodes SET is_active = 0 WHERE id = ?', [created.id]); server.closeAllConnections(); server.close(); } };
}

/** Menjalankan job nyata dari BullMQ secara sinkron, dengan nomor percobaan yang ditentukan. */
export async function runJob(queue, jobId, attemptsMade = 0) {
  const job = await queues[queue].getJob(jobId);
  if (!job) throw new Error(`Job ${queue}/${jobId} tidak ada`);
  job.attemptsMade = attemptsMade;
  return processJob(queue, job);
}
export const plan = (slug = 'iron') => first('SELECT id, price FROM products WHERE slug = ?', [slug]);
export const orderBody = async (extra = {}) => ({ productId: (await plan()).id, software: 'paper', version: '1.21.8', serverName: 'Server Uji', acceptEula: true, ...extra });
export const orderRow = (number) => first('SELECT * FROM orders WHERE number = ?', [number]);
export { insert, query, first };
