import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { decrypt } from '../src/utils/crypto.js';
import { app, fakeWings, first, makeUser, orderBody, orderRow, query, runJob } from './helpers.js';
import { applyBalance } from '../src/services/balanceService.js';
import { scanExpirations } from '../src/services/expirationService.js';
import { provisionOrder } from '../src/services/provisioningService.js';

let wings, u;
const quiet = async () => {};
const buy = async (user, extra) => {
  const { number } = (await user.post('/orders', await orderBody(extra))).body.data;
  const r = await user.post('/payments/create', { orderNumber: number, method: 'balance' });
  expect(r.status).toBe(201);
  return orderRow(number);
};
const node = async () => first('SELECT * FROM nodes WHERE id = ?', [wings.node.id]);
const remote = async (method, path, body) => { const n = await node(); return request(app)[method](`/api/remote${path}`).set('Authorization', `Bearer ${n.token_id}.${decrypt(n.token_encrypted)}`).send(body); };
const serversOf = (o) => query('SELECT * FROM servers WHERE origin_order_id = ?', [o.id]);

beforeAll(async () => { wings = await fakeWings(); u = await makeUser(); await applyBalance({ userId: u.id, delta: 2_000_000, reason: 'uji', dedupeKey: `p-${u.id}` }); });
afterAll(() => wings.close());

describe('provisioning', () => {
  it('job yang dijalankan ulang dan bersamaan tidak membuat server ganda', async () => {
    const o = await buy(u);
    await Promise.allSettled([1, 2, 3, 4].map(() => provisionOrder(o.id, quiet)));
    await runJob('provisioning', `order-${o.id}`);
    expect(await serversOf(o)).toHaveLength(1);
    expect((await query('SELECT id FROM node_allocations WHERE server_id = ?', [(await serversOf(o))[0].id]))).toHaveLength(1);
    const [s] = await serversOf(o);
    expect((await remote('post', `/servers/${s.uuid}/install`, { successful: true, reinstall: false })).status).toBe(204);
    expect(await orderRow(o.number)).toMatchObject({ status: 'completed', provisioning_status: 'completed' });
  });
  it('node bermasalah: dicoba ulang, akhirnya ditandai gagal, lalu retry admin memakai server yang sama', async () => {
    const o = await buy(u);
    wings.state.fail = 99;
    await expect(runJob('provisioning', `order-${o.id}`, 0)).rejects.toThrow();
    expect((await orderRow(o.number)).provisioning_status).toBe('provisioning');
    await expect(runJob('provisioning', `order-${o.id}`, 4)).rejects.toThrow();
    expect(await orderRow(o.number)).toMatchObject({ status: 'paid', provisioning_status: 'failed' });
    const [before] = await serversOf(o);
    wings.state.fail = 0;
    const admin = await makeUser('admin');
    expect((await admin.post(`/admin/orders/${o.number}/retry`)).status).toBe(202);
    await runJob('provisioning', `order-${o.id}`);
    const after = await serversOf(o);
    expect(after).toHaveLength(1);
    expect(after[0].uuid).toBe(before.uuid);
    await remote('post', `/servers/${before.uuid}/install`, { successful: true });
  });
  it('kapasitas node tidak pernah terlampaui', async () => {
    // Node 8 GB, sudah terisi 2 × 4 GB dari dua test di atas.
    expect((await u.post('/orders', await orderBody())).body.error.code).toBe('NO_CAPACITY');
    const used = await first('SELECT SUM(memory_mb) AS m FROM servers WHERE node_id = ?', [wings.node.id]);
    expect(Number(used.m)).toBeLessThanOrEqual(8192);
  });
});

describe('API Wings', () => {
  it('menolak token salah dan server milik node lain', async () => {
    expect((await request(app).get('/api/remote/servers').set('Authorization', 'Bearer aaaaaaaaaaaaaaaa.' + 'b'.repeat(64))).status).toBe(403);
    const other = await fakeWings();
    const [s] = await query('SELECT uuid FROM servers WHERE node_id = ? LIMIT 1', [wings.node.id]);
    const n = await first('SELECT * FROM nodes WHERE id = ?', [other.node.id]);
    expect((await request(app).get(`/api/remote/servers/${s.uuid}`).set('Authorization', `Bearer ${n.token_id}.${decrypt(n.token_encrypted)}`)).status).toBe(404);
    await other.close();
  });
  it('daftar server memuat konfigurasi lengkap; body null diterima', async () => {
    const r = await remote('get', '/servers?page=0&per_page=50');
    expect(r.body.data.length).toBeGreaterThan(0);
    expect(r.body.data[0]).toHaveProperty('settings.build.memory_limit', 4096);
    const n = await node();
    expect((await request(app).post('/api/remote/servers/reset').set('Content-Type', 'application/json').set('Authorization', `Bearer ${n.token_id}.${decrypt(n.token_encrypted)}`).send('null')).status).toBe(204);
  });
  it('token Wings tidak pernah muncul di API admin', async () => {
    const s = await makeUser('super_admin');
    const n = await node();
    const text = JSON.stringify([(await s.get('/admin/nodes')).body, (await s.get(`/admin/nodes/${n.id}`)).body, (await s.post(`/admin/nodes/${n.id}/enroll`)).body, (await s.get('/admin/audit-logs')).body]);
    expect(text).not.toContain(decrypt(n.token_encrypted));
    expect(text).not.toContain(n.token_encrypted);
    expect(text).not.toContain(n.token_id);
  });
  it('SFTP: hanya pemilik dengan password benar', async () => {
    const [s] = await query("SELECT * FROM servers WHERE user_id = ? AND status = 'active' LIMIT 1", [u.id]);
    const auth = (username, password) => remote('post', '/sftp/auth', { type: 'password', username, password });
    expect((await auth(`${u.email}.${s.short_id}`, 'Rahasia12345')).body.server).toBe(s.uuid);
    expect((await auth(`${u.email}.${s.short_id}`, 'salah')).status).toBe(403);
    expect((await auth(`${(await makeUser()).email}.${s.short_id}`, 'Rahasia12345')).status).toBe(403);
  });
});

describe('masa aktif', () => {
  const at = (d) => new Date(Date.now() + d * 86400_000);
  const stat = async (id) => first('SELECT * FROM servers WHERE id = ?', [id]);
  const notes = async (id) => (await query('SELECT dedupe_key FROM notifications WHERE dedupe_key LIKE ?', [`exp-${id}-%`])).length;
  it('peringatan → grace → suspend → perpanjang, tanpa pernah menghapus', async () => {
    const [s] = await query("SELECT * FROM servers WHERE user_id = ? AND status = 'active' LIMIT 1", [u.id]);
    await query('UPDATE servers SET expires_at = ? WHERE id = ?', [at(2.5), s.id]);
    await scanExpirations(quiet); await scanExpirations(quiet);
    expect(await notes(s.id)).toBe(1); // tidak terkirim dua kali
    await scanExpirations(quiet, at(3)); // sudah lewat, masih grace period 2 hari
    expect((await stat(s.id)).status).toBe('active');
    await scanExpirations(quiet, at(5));
    expect(await stat(s.id)).toMatchObject({ status: 'suspended', suspend_reason: 'expired', delete_after: null });
    await scanExpirations(quiet, at(400));
    expect((await stat(s.id)).status).toBe('suspended');
    const o = (await u.post('/billing/renew', { serverId: s.short_id })).body.data;
    expect((await u.post('/billing/renew', { serverId: s.short_id })).body.data.number).toBe(o.number);
    expect((await u.post('/payments/create', { orderNumber: o.number, method: 'balance' })).status).toBe(201);
    const after = await stat(s.id);
    expect(after.status).toBe('active');
    expect(Math.round((after.expires_at - Date.now()) / 86400_000)).toBe(30);
  });
});

describe('refund', () => {
  it('order gagal direfund penuh ke saldo, hanya sekali', async () => {
    await query("UPDATE servers SET memory_mb = 512, disk_mb = 1024 WHERE node_id = ?", [wings.node.id]);
    const o = await buy(u);
    await query("UPDATE orders SET provisioning_status = 'failed' WHERE id = ?", [o.id]);
    const admin = await makeUser('admin');
    const before = (await first('SELECT balance FROM users WHERE id = ?', [u.id])).balance;
    const rs = await Promise.all([1, 2, 3].map(() => admin.post(`/admin/orders/${o.number}/refund`, { destination: 'balance', reason: 'Gagal dipasang' })));
    expect(rs.filter((r) => r.status === 200)).toHaveLength(1);
    expect((await first('SELECT balance FROM users WHERE id = ?', [u.id])).balance).toBe(before + 50_000);
  });
});
