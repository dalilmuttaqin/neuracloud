import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { adminRouter } from '../src/routes/index.js';
import { app, makeUser, PASSWORD, query } from './helpers.js';

const post = (p, b) => request(app).post(`/api/auth${p}`).set('X-Requested-With', 'NeuraCloud').send(b);
const cookieOf = (r) => r.headers['set-cookie'][0].split(';')[0];

describe('autentikasi', () => {
  it('mendaftar dengan hash argon2 dan tidak membocorkan hash', async () => {
    const r = await post('/register', { name: 'Budi', email: 'Budi@Test.local', password: PASSWORD });
    expect(r.status).toBe(201);
    expect(JSON.stringify(r.body)).not.toMatch(/argon2|hash/);
    const [row] = await query("SELECT password_hash FROM users WHERE email = 'budi@test.local'");
    expect(row.password_hash).toMatch(/^\$argon2id\$/);
    expect(r.headers['set-cookie'][0]).toMatch(/HttpOnly.*SameSite=Strict/);
    expect((await post('/register', { name: 'Budi', email: 'budi@test.local', password: PASSWORD })).status).toBe(409);
  });
  it('menolak password lemah dan role dari input', async () => {
    expect((await post('/register', { name: 'Budi', email: 'x@test.local', password: 'pendek1' })).body.error.code).toBe('VALIDATION_ERROR');
    const r = await post('/register', { name: 'Eve', email: 'eve@test.local', password: PASSWORD, role: 'super_admin', balance: 999 });
    expect(r.body.data.user).toMatchObject({ role: 'customer', balance: 0 });
  });
  it('merotasi refresh token dan mencabut sesi bila token lama dipakai ulang', async () => {
    const u = await makeUser();
    const c1 = u.cookie[0].split(';')[0];
    const r1 = await post('/refresh').set('Cookie', c1);
    const c2 = cookieOf(r1);
    expect(c2).not.toBe(c1);
    expect((await post('/refresh').set('Cookie', c1)).status).toBe(200); // toleransi dua tab
    await query('UPDATE user_sessions SET rotated_at = rotated_at - INTERVAL 60 SECOND WHERE user_id = ?', [u.id]);
    expect((await post('/refresh').set('Cookie', c1)).status).toBe(401);
    expect((await post('/refresh').set('Cookie', c2)).status).toBe(401);
    expect((await u.get('/profile')).status).toBe(401);
  });
  it('menolak refresh tanpa header CSRF atau dari origin asing', async () => {
    const u = await makeUser();
    expect((await request(app).post('/api/auth/refresh').set('Cookie', u.cookie)).body.error.code).toBe('CSRF_REJECTED');
    expect((await post('/refresh').set('Cookie', u.cookie).set('Origin', 'https://jahat.example')).status).toBe(403);
  });
  it('mengunci akun setelah 8 kali gagal', async () => {
    const u = await makeUser();
    for (let i = 0; i < 8; i++) expect((await post('/login', { email: u.email, password: 'salah' })).status).toBe(401);
    expect((await post('/login', { email: u.email, password: PASSWORD })).body.error.code).toBe('ACCOUNT_LOCKED');
  });
  it('mengganti password mengeluarkan sesi lain', async () => {
    const u = await makeUser();
    const other = await post('/login', { email: u.email, password: PASSWORD });
    expect((await u.put('/profile/password', { currentPassword: PASSWORD, newPassword: 'PasswordBaru99' })).status).toBe(200);
    expect((await request(app).get('/api/profile').set('Authorization', `Bearer ${other.body.data.accessToken}`)).status).toBe(401);
    expect((await u.get('/profile')).status).toBe(200);
  });
  it('akun yang ditangguhkan langsung kehilangan akses', async () => {
    const [u, admin] = [await makeUser(), await makeUser('admin')];
    expect((await admin.post(`/admin/users/${u.uuid}/status`, { status: 'suspended', reason: 'uji' })).status).toBe(200);
    expect((await u.get('/profile')).status).toBe(401);
  });
  it('lupa password membalas sama untuk email tak terdaftar', async () => {
    const u = await makeUser();
    const [a, b] = [await post('/forgot-password', { email: u.email }), await post('/forgot-password', { email: 'tidakada@test.local' })];
    expect(a.body).toEqual(b.body);
  });
});

describe('RBAC', () => {
  it('setiap route admin memiliki permission', () => {
    const routes = adminRouter.stack.filter((l) => l.route);
    expect(routes.length).toBeGreaterThan(50);
    for (const l of routes) expect(l.route.stack.some((h) => h.handle.permission), l.route.path).toBe(true);
  });
  it('customer ditolak, admin dibatasi, super admin diizinkan', async () => {
    const [c, a, s] = [await makeUser(), await makeUser('admin'), await makeUser('super_admin')];
    expect((await c.get('/admin/overview')).status).toBe(403);
    expect((await a.get('/admin/overview')).status).toBe(200);
    expect((await a.get('/admin/settings')).status).toBe(403);
    expect((await a.post(`/admin/users/${c.uuid}/balance`, { delta: 1000, reason: 'coba-coba', idempotencyKey: 'abcdefgh' })).status).toBe(403);
    expect((await a.patch(`/admin/users/${a.uuid}`, { role: 'super_admin' })).status).toBe(403);
    expect((await a.post(`/admin/users/${s.uuid}/status`, { status: 'suspended' })).status).toBe(403);
    expect((await s.get('/admin/settings')).status).toBe(200);
  });
  it('tanpa token semua endpoint customer dan admin ditolak', async () => {
    for (const p of ['/dashboard', '/servers', '/orders', '/billing/balance', '/admin/users', '/admin/nodes']) expect((await request(app).get(`/api${p}`)).status).toBe(401);
  });
});
