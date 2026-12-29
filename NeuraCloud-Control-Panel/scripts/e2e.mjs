#!/usr/bin/env node
/**
 * Uji ujung-ke-ujung terhadap instalasi yang sedang berjalan (backend + worker + MySQL + Redis + Wings nyata).
 * Membuat akun, membeli server memakai saldo, lalu menguji console, file, backup, database, SFTP-ticket, dan penghapusan.
 *
 *   API=http://127.0.0.1:4009 ORIGIN=https://panel.neuracloud.web.id \
 *   ADMIN_EMAIL=... ADMIN_PASSWORD=... SOFTWARE=paper VERSION=1.21.8 node scripts/e2e.mjs
 */
import assert from 'node:assert/strict';

const API = process.env.API ?? 'http://127.0.0.1:4009';
const ORIGIN = process.env.ORIGIN ?? 'http://localhost:5173';
const SOFTWARE = process.env.SOFTWARE ?? 'paper';
const VERSION = process.env.VERSION ?? '1.21.8';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const id = Date.now().toString(36);
let passed = 0, failed = 0;

function client(token) {
  const call = async (method, path, body, { raw, headers } = {}) => {
    const res = await fetch(`${API}/api${path}`, { method, headers: { Origin: ORIGIN, 'X-Requested-With': 'NeuraCloud', ...(token && { Authorization: `Bearer ${token}` }), ...(body !== undefined && !raw && { 'Content-Type': 'application/json' }), ...headers }, body: raw ? body : body === undefined ? undefined : JSON.stringify(body) });
    const data = (res.headers.get('content-type') ?? '').includes('json') ? await res.json() : await res.arrayBuffer();
    return { status: res.status, ...(data.success === undefined ? { data } : data) };
  };
  return { get: (p) => call('GET', p), post: (p, b, o) => call('POST', p, b, o), put: (p, b) => call('PUT', p, b), patch: (p, b) => call('PATCH', p, b), del: (p, b) => call('DELETE', p, b) };
}
const step = async (name, fn) => { const t = Date.now(); try { const v = await fn(); passed++; console.log(`  OK     ${name} (${Date.now() - t} ms)`); return v; } catch (e) { failed++; console.log(`  GAGAL  ${name}: ${e.message}`); } };
const good = (r, status) => { assert.ok(r.success, `${r.status} ${r.error?.code}: ${r.error?.message}`); if (status) assert.equal(r.status, status); return r.data; };
const until = async (label, fn, seconds = 90) => { for (let i = 0; i < seconds * 2; i++) { const v = await fn(); if (v) return v; await sleep(500); } throw new Error(`batas waktu menunggu ${label}`); };

const anon = client();
const admin = client(good(await anon.post('/auth/login', { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD })).accessToken);
const mk = async (n) => { const r = good(await anon.post('/auth/register', { name: `Uji ${n}`, email: `e2e-${id}-${n}@example.com`, password: 'UjiCoba12345' })); return { ...client(r.accessToken), user: r.user }; };
const [me, stranger] = [await mk('a'), await mk('b')];
const plan = good(await me.get('/plans')).find((p) => p.backupLimit >= 3 && p.databaseLimit >= 1);

console.log('Order & provisioning');
good(await admin.post(`/admin/users/${me.user.uuid}/balance`, { delta: plan.price * 3, reason: 'Uji ujung ke ujung', idempotencyKey: `e2e-${id}` }));
const order = await step('membuat order', async () => good(await me.post('/orders', { productId: plan.id, software: SOFTWARE, version: VERSION, serverName: `E2E ${id}`, acceptEula: true }), 201));
await step('bayar bersamaan 5x hanya terpotong sekali', async () => {
  const rs = await Promise.all(Array.from({ length: 5 }, () => me.post('/payments/create', { orderNumber: order.number, method: 'balance' })));
  assert.equal(rs.filter((r) => r.success).length, 1);
  assert.equal(good(await me.get('/billing/balance')).balance, plan.price * 2);
});
const sid = await step('server terpasang oleh Wings', () => until('instalasi', async () => { const o = good(await me.get(`/orders/${order.number}`)); if (o.provisioningStatus === 'failed') throw new Error(o.provisioningError); return o.status === 'completed' && o.serverId; }, 600));
const S = `/servers/${sid}`;
const state = async () => good(await me.get(S)).status;
await step('server menyala', () => until('running', async () => (await state()) === 'running'));
await step('customer lain mendapat 404', async () => { for (const p of ['', '/files', '/backups', '/databases', '/console', '/resources']) assert.equal((await stranger.get(S + p)).status, 404); assert.equal((await stranger.post(`${S}/stop`)).status, 404); });

console.log('Console');
await step('WebSocket menerima log dan menjalankan perintah', async () => {
  const { url } = good(await me.get(`${S}/console`));
  const { default: WS } = await import(new URL('../backend/node_modules/ws/wrapper.mjs', import.meta.url));
  const ws = new WS(url, { origin: ORIGIN });
  const seen = [];
  ws.on('message', (m) => seen.push(JSON.parse(m)));
  await until('auth console', () => seen.some((m) => m.event === 'connected'), 15);
  ws.send(JSON.stringify({ event: 'send command', args: [`say halo-${id}`] }));
  await until('balasan perintah', () => seen.some((m) => m.event === 'console output' && m.args[0].includes(`halo-${id}`)), 15);
  await until('statistik', () => seen.some((m) => m.event === 'stats'), 15);
  ws.close();
  const again = new WS(url, { origin: ORIGIN });
  await assert.rejects(new Promise((ok, no) => { again.on('open', ok); again.on('error', no); }), 'tiket dapat dipakai ulang');
});
await step('resource live', async () => { const r = good(await me.get(`${S}/resources`)); assert.equal(r.state, 'running'); assert.ok(r.memoryBytes > 0); });

console.log('File manager');
await step('tulis, baca, folder, salin, ganti nama', async () => {
  good(await me.put(`${S}/files`, { file: '/uji.txt', content: 'halo dunia ✓' }));
  assert.equal(good(await me.get(`${S}/files/contents?file=/uji.txt`)).content, 'halo dunia ✓');
  good(await me.post(`${S}/files`, { action: 'mkdir', root: '/', name: 'folder uji' }));
  good(await me.post(`${S}/files`, { action: 'copy', file: '/uji.txt' }));
  good(await me.post(`${S}/files`, { action: 'move', root: '/', files: [{ from: 'uji copy.txt', to: '/folder uji/pindah.txt' }] }));
  assert.deepEqual(good(await me.get(`${S}/files?directory=/folder uji`)).entries.map((e) => e.name), ['pindah.txt']);
});
await step('unggah & unduh 5 MB utuh', async () => {
  const buf = Buffer.alloc(5 * 1024 * 1024, 'abc123');
  good(await me.post(`${S}/files/upload?directory=/&name=besar.bin`, buf, { raw: true, headers: { 'Content-Type': 'application/octet-stream' } }), 201);
  const { url } = good(await me.post(`${S}/files/download`, { file: '/besar.bin' }));
  assert.ok(buf.equals(Buffer.from(await (await fetch(url)).arrayBuffer())));
  assert.equal((await fetch(url)).status, 401);
});
await step('kompres & ekstrak', async () => {
  good(await me.post(`${S}/files`, { action: 'compress', root: '/', files: ['folder uji'] }));
  const zip = good(await me.get(`${S}/files`)).entries.find((e) => /\.tar\.gz$/.test(e.name));
  good(await me.del(`${S}/files`, { root: '/', files: ['folder uji', 'besar.bin'] }));
  good(await me.post(`${S}/files`, { action: 'extract', root: '/', file: zip.name }));
  assert.ok(good(await me.get(`${S}/files`)).entries.some((e) => e.name === 'folder uji'));
});
await step('path traversal ditolak', async () => { for (const f of ['../../etc/passwd', '/../x', 'a/../../b', '..\\x']) assert.equal((await me.get(`${S}/files/contents?file=${encodeURIComponent(f)}`)).status, 400); });

console.log('Backup & restore');
await step('backup selesai hanya setelah laporan node, lalu restore', async () => {
  const b = good(await me.post(`${S}/backups`, { name: 'Sebelum ubah' }), 201);
  assert.equal(b.status, 'pending');
  const done = await until('backup', async () => { const x = good(await me.get(`${S}/backups`)).backups.find((y) => y.id === b.id); if (x.status === 'failed') throw new Error(x.error); return x.status === 'completed' && x; });
  assert.ok(done.sizeBytes > 0);
  good(await me.put(`${S}/files`, { file: '/uji.txt', content: 'sudah berubah' }));
  assert.equal((await me.post(`${S}/backups/${b.id}/restore`)).error.code, 'SERVER_RUNNING');
  good(await me.post(`${S}/stop`));
  await until('offline', async () => (await state()) === 'offline', 60);
  good(await me.post(`${S}/backups/${b.id}/restore`));
  await until('restore', async () => (await state()) === 'offline');
  assert.equal(good(await me.get(`${S}/files/contents?file=/uji.txt`)).content, 'halo dunia ✓');
  const { url } = good(await me.post(`${S}/backups/${b.id}/download`));
  assert.equal(Number((await (await fetch(url)).arrayBuffer()).byteLength), done.sizeBytes);
});

console.log('Pengaturan');
await step('startup Aikar & ganti nama', async () => { assert.match(good(await me.put(`${S}/startup`, { jvmPreset: 'aikar' })).command, /UseG1GC/); assert.equal(good(await me.patch(S, { name: 'Nama Baru' })).name, 'Nama Baru'); });
await step('pasang ulang menjaga file', async () => { good(await me.post(`${S}/reinstall`, { software: SOFTWARE, version: VERSION })); await until('reinstall', async () => (await state()) === 'offline', 600); assert.equal(good(await me.get(`${S}/files/contents?file=/uji.txt`)).content, 'halo dunia ✓'); });
await step('start → running → kill', async () => { good(await me.post(`${S}/start`)); await until('running', async () => (await state()) === 'running', 60); good(await me.post(`${S}/kill`)); await until('offline', async () => (await state()) === 'offline', 60); });
if (good(await admin.get('/admin/database-hosts')).length) {
  await step('database: buat, lihat, ganti password, hapus', async () => {
    const d = good(await me.post(`${S}/databases`, { name: 'plugin' }), 201);
    assert.ok(d.password);
    assert.equal(good(await me.get(`${S}/databases`)).databases[0].password, undefined);
    assert.notEqual(good(await me.post(`${S}/databases/${d.id}/rotate`)).password, d.password);
    good(await me.del(`${S}/databases/${d.id}`));
  });
} else console.log('  LEWAT  database: belum ada host database');

console.log('Masa aktif & admin');
await step('perpanjangan menambah masa aktif', async () => { const a = new Date(good(await me.get(S)).expiresAt); const o = good(await me.post('/billing/renew', { serverId: sid }), 201); good(await me.post('/payments/create', { orderNumber: o.number, method: 'balance' })); const b = new Date(good(await me.get(S)).expiresAt); assert.equal(Math.round((b - a) / 86400000), plan.durationDays); });
await step('suspend menolak start, unsuspend memulihkan', async () => { good(await admin.post(`/admin/servers/${sid}/suspend`)); assert.equal((await me.post(`${S}/start`)).error.code, 'SERVER_SUSPENDED'); good(await admin.post(`/admin/servers/${sid}/unsuspend`)); assert.equal(await state(), 'offline'); });
await step('hapus server dengan konfirmasi', async () => { assert.equal((await admin.del(`/admin/servers/${sid}`, { confirm: 'salah', reason: 'uji coba' })).status, 422); good(await admin.del(`/admin/servers/${sid}`, { confirm: sid, reason: 'uji coba' })); await until('penghapusan', async () => (await me.get(S)).status === 404, 120); });

console.log(`\n${passed} lulus, ${failed} gagal`);
process.exit(failed ? 1 : 0);
