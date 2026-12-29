import jwt from 'jsonwebtoken';
import { durationSeconds, env } from '../config/env.js';
import { afterCommit, transaction } from '../config/database.js';
import { redis } from '../config/redis.js';
import { enqueue } from '../jobs/queues.js';
import * as users from '../repositories/users.js';
import { burnPasswordCheck, hashPassword, hmac, randomToken, safeEqual, uuid, verifyPassword } from '../utils/crypto.js';
import { AppError, badRequest, conflict, forbidden, unauthorized } from '../utils/errors.js';
import { audit } from './auditService.js';
import { mailEnabled } from './mailService.js';
import { getSettings } from './settingsService.js';

const ACCESS_TTL = durationSeconds(env.JWT_ACCESS_EXPIRES);
export const REFRESH_TTL = durationSeconds(env.JWT_REFRESH_EXPIRES);
const ROTATION_GRACE_MS = 20_000;
const hashToken = (t) => hmac(t, env.JWT_REFRESH_SECRET);

// ── Proteksi brute force per akun (melengkapi rate limit per IP) ──
const LOCK_AFTER = 8;
const LOCK_SECONDS = 900;
const failKey = (email) => `login-fail:${email}`;
async function assertNotLocked(email) {
  if (Number(await redis.get(failKey(email))) >= LOCK_AFTER) {
    const minutes = Math.max(1, Math.ceil((await redis.ttl(failKey(email))) / 60));
    throw new AppError(429, 'ACCOUNT_LOCKED', `Terlalu banyak percobaan gagal. Coba lagi dalam ${minutes} menit atau reset password Anda.`);
  }
}
async function recordFailure(email) {
  await redis.multi().incr(failKey(email)).expire(failKey(email), LOCK_SECONDS).exec();
}

const signAccess = (user, sessionId) => jwt.sign({ sid: sessionId, role: user.role }, env.JWT_SECRET, { subject: user.uuid, expiresIn: ACCESS_TTL, issuer: 'neuracloud', audience: 'panel', algorithm: 'HS256' });

async function openSession(user, { ip, userAgent }) {
  const id = uuid();
  const secret = randomToken(32);
  await users.createSession({ id, user_id: user.id, token_hash: hashToken(secret), ip, user_agent: userAgent?.slice(0, 255) ?? null, expires_at: new Date(Date.now() + REFRESH_TTL * 1000) });
  return { accessToken: signAccess(user, id), expiresIn: ACCESS_TTL, refreshToken: `${id}.${secret}` };
}

async function sendVerification(user) {
  if (!mailEnabled()) return false;
  const token = randomToken();
  await users.replaceToken(user.id, 'verify_email', hashToken(token), new Date(Date.now() + 48 * 3600_000));
  await afterCommit(() => enqueue('notifications', 'send-email', {
    to: user.email, subject: 'Verifikasi email NeuraCloud Anda', title: 'Verifikasi email Anda', greeting: `Halo ${user.name},`,
    lines: ['Klik tombol di bawah untuk mengaktifkan email akun NeuraCloud Anda. Tautan berlaku 48 jam.'],
    action: { label: 'Verifikasi email', url: `${env.FRONTEND_URL}/verify-email?token=${token}` },
  }));
  return true;
}

export async function register({ name, email, password }, ctx) {
  if (!(await getSettings()).registration.enabled) throw forbidden('Pendaftaran akun baru sedang ditutup.', 'REGISTRATION_CLOSED');
  const role = await users.roleByName('customer');
  const passwordHash = await hashPassword(password);
  const user = await transaction(async () => {
    let id;
    try {
      id = await users.create({ uuid: uuid(), role_id: role.id, name, email: email.toLowerCase(), password_hash: passwordHash });
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') throw conflict('Email ini sudah terdaftar. Silakan masuk atau reset password.', 'EMAIL_TAKEN');
      throw err;
    }
    const u = await users.findById(id);
    await sendVerification(u);
    await audit({ actor: u, action: 'auth.register', target: { type: 'user', id: u.uuid, label: u.email }, ip: ctx.ip });
    return u;
  });
  return { user, ...(await openSession(user, ctx)) };
}

export async function login({ email, password }, ctx) {
  email = email.toLowerCase();
  await assertNotLocked(email);
  const user = await users.findByEmail(email);
  const valid = user ? await verifyPassword(user.password_hash, password) : (await burnPasswordCheck(password), false);
  if (!valid) {
    await recordFailure(email);
    if (user) await audit({ actor: user, action: 'auth.login_failed', target: { type: 'user', id: user.uuid, label: user.email }, ip: ctx.ip });
    throw unauthorized('Email atau password salah.', 'INVALID_CREDENTIALS');
  }
  if (user.status !== 'active') throw forbidden('Akun Anda ditangguhkan. Hubungi dukungan NeuraCloud.', 'ACCOUNT_SUSPENDED');
  await redis.del(failKey(email));
  await users.patch(user.id, { last_login_at: new Date(), last_login_ip: ctx.ip });
  await audit({ actor: user, action: 'auth.login', target: { type: 'user', id: user.uuid, label: user.email }, ip: ctx.ip });
  return { user, ...(await openSession(user, ctx)) };
}

/** Validasi email+password tanpa membuka sesi, dipakai login SFTP. */
export async function checkCredentials(email, password) {
  email = email.toLowerCase();
  await assertNotLocked(email);
  const user = await users.findByEmail(email);
  if (!user) { await burnPasswordCheck(password); await recordFailure(email); return null; }
  if (!(await verifyPassword(user.password_hash, password))) { await recordFailure(email); return null; }
  return user.status === 'active' ? user : null;
}

/**
 * Rotasi refresh token. Token lama yang dipakai lagi di luar masa toleransi dianggap dicuri
 * dan seluruh sesi tersebut dicabut.
 */
export async function refresh(raw, ctx) {
  const [id, secret] = String(raw ?? '').split('.');
  if (!id || !secret) throw unauthorized();
  const result = await transaction(async () => {
    const s = await users.findSession(id, true);
    if (!s || s.revoked_at || s.expires_at < new Date()) return null;
    const hash = hashToken(secret);
    const user = await users.findById(s.user_id);
    if (user.status !== 'active') return null;
    if (safeEqual(hash, s.token_hash)) {
      const next = randomToken(32);
      await users.patchSession(id, { token_hash: hashToken(next), previous_token_hash: s.token_hash, rotated_at: new Date(), last_used_at: new Date(), ip: ctx.ip, user_agent: ctx.userAgent?.slice(0, 255) ?? null });
      return { user, refreshToken: `${id}.${next}` };
    }
    // Dua tab yang refresh bersamaan: token sebelumnya masih diterima sebentar tanpa rotasi baru.
    if (s.previous_token_hash && safeEqual(hash, s.previous_token_hash) && Date.now() - s.rotated_at.getTime() < ROTATION_GRACE_MS) return { user, refreshToken: null };
    await users.patchSession(id, { revoked_at: new Date() });
    await audit({ actor: user, action: 'auth.refresh_reuse', target: { type: 'user', id: user.uuid, label: user.email }, ip: ctx.ip });
    return null;
  });
  if (!result) throw unauthorized();
  return { ...result, accessToken: signAccess(result.user, id), expiresIn: ACCESS_TTL };
}

export async function authenticate(token) {
  let claims;
  try {
    claims = jwt.verify(token, env.JWT_SECRET, { issuer: 'neuracloud', audience: 'panel', algorithms: ['HS256'] });
  } catch (err) {
    throw unauthorized(undefined, err.name === 'TokenExpiredError' ? 'TOKEN_EXPIRED' : 'UNAUTHENTICATED');
  }
  const [user, session] = await Promise.all([users.findByUuid(claims.sub), users.findSession(claims.sid)]);
  if (!user || !session || session.user_id !== user.id || session.revoked_at || session.expires_at < new Date()) throw unauthorized();
  if (user.status !== 'active') throw forbidden('Akun Anda ditangguhkan. Hubungi dukungan NeuraCloud.', 'ACCOUNT_SUSPENDED');
  user.permissions = user.role === 'customer' ? [] : await users.permissionsOf(user.role_id);
  return { user, sessionId: session.id };
}

export async function logout(raw) {
  const [id, secret] = String(raw ?? '').split('.');
  if (!id || !secret) return;
  const s = await users.findSession(id);
  if (s && (safeEqual(hashToken(secret), s.token_hash) || (s.previous_token_hash && safeEqual(hashToken(secret), s.previous_token_hash)))) await users.patchSession(id, { revoked_at: new Date() });
}

export async function forgotPassword(email) {
  const user = await users.findByEmail(email);
  if (!user || user.status !== 'active') return; // respons selalu sama agar email terdaftar tidak bocor
  const token = randomToken();
  await users.replaceToken(user.id, 'reset', hashToken(token), new Date(Date.now() + 3600_000));
  await enqueue('notifications', 'send-email', {
    to: user.email, subject: 'Reset password NeuraCloud', title: 'Reset password Anda', greeting: `Halo ${user.name},`,
    lines: ['Kami menerima permintaan reset password. Tautan ini berlaku 1 jam dan hanya bisa dipakai sekali.', 'Abaikan email ini bila Anda tidak memintanya.'],
    action: { label: 'Buat password baru', url: `${env.FRONTEND_URL}/reset-password?token=${token}` },
  });
}

export async function resetPassword(token, password, ctx) {
  const passwordHash = await hashPassword(password);
  await transaction(async () => {
    const row = await users.consumeToken('reset', hashToken(token));
    if (!row) throw badRequest('Tautan reset tidak valid atau sudah kedaluwarsa.', 'INVALID_TOKEN');
    const user = await users.findById(row.user_id);
    await users.patch(user.id, { password_hash: passwordHash, email_verified_at: user.email_verified_at ?? new Date() });
    await users.revokeSessions(user.id);
    await audit({ actor: user, action: 'auth.password_reset', target: { type: 'user', id: user.uuid, label: user.email }, ip: ctx.ip });
    await afterCommit(() => redis.del(failKey(user.email)));
  });
}

export async function changePassword(user, { currentPassword, newPassword }, { sessionId, ip }) {
  if (!(await verifyPassword(user.password_hash, currentPassword))) throw badRequest('Password saat ini salah.', 'INVALID_PASSWORD');
  await users.patch(user.id, { password_hash: await hashPassword(newPassword) });
  await users.revokeSessions(user.id, sessionId);
  await audit({ actor: user, action: 'auth.password_changed', target: { type: 'user', id: user.uuid, label: user.email }, ip });
}

export async function verifyEmail(token) {
  await transaction(async () => {
    const row = await users.consumeToken('verify_email', hashToken(token));
    if (!row) throw badRequest('Tautan verifikasi tidak valid atau sudah kedaluwarsa.', 'INVALID_TOKEN');
    await users.patch(row.user_id, { email_verified_at: new Date() });
  });
}
export async function resendVerification(user) {
  if (user.email_verified_at) throw badRequest('Email Anda sudah terverifikasi.', 'ALREADY_VERIFIED');
  if (!(await transaction(() => sendVerification(user)))) throw badRequest('Layanan email belum dikonfigurasi.', 'MAIL_DISABLED');
}

// ── Tiket sekali pakai untuk WebSocket & unduhan (token akses tidak pernah masuk URL) ──
export async function issueTicket(kind, payload, ttl = 60) {
  const ticket = randomToken(24);
  await redis.set(`ticket:${kind}:${ticket}`, JSON.stringify(payload), 'EX', ttl);
  return ticket;
}
export async function redeemTicket(kind, ticket) {
  if (!/^[\w-]{20,64}$/.test(ticket ?? '')) return null;
  const raw = await redis.getdel(`ticket:${kind}:${ticket}`);
  return raw ? JSON.parse(raw) : null;
}
