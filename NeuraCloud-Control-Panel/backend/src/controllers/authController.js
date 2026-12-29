import { env } from '../config/env.js';
import * as auth from '../services/authService.js';
import { serializeUser } from '../models/serializers.js';
import * as users from '../repositories/users.js';
import { json } from '../config/database.js';
import { created, clientIp, ok } from '../utils/http.js';

const COOKIE = 'nc_refresh';
const cookieOptions = () => ({ httpOnly: true, secure: env.isProduction, sameSite: 'strict', path: '/api/auth', ...(env.COOKIE_DOMAIN && { domain: env.COOKIE_DOMAIN }) });
const ctx = (req) => ({ ip: clientIp(req), userAgent: req.headers['user-agent'] });
const setCookie = (res, token) => token && res.cookie(COOKIE, token, { ...cookieOptions(), maxAge: auth.REFRESH_TTL * 1000 });
const clearCookie = (res) => res.clearCookie(COOKIE, cookieOptions());
const permissionsFor = (u) => (u.role === 'customer' ? [] : users.permissionsOf(u.role_id));
const session = async (r) => ({ user: { ...serializeUser(r.user), permissions: await permissionsFor(r.user) }, accessToken: r.accessToken, expiresIn: r.expiresIn });

export async function register(req, res) { const r = await auth.register(req.valid.body, ctx(req)); setCookie(res, r.refreshToken); created(res, await session(r)); }
export async function login(req, res) { const r = await auth.login(req.valid.body, ctx(req)); setCookie(res, r.refreshToken); ok(res, await session(r)); }
export async function refresh(req, res) {
  try {
    const r = await auth.refresh(req.cookies[COOKIE], ctx(req));
    setCookie(res, r.refreshToken);
    ok(res, await session(r));
  } catch (err) { if (err.status === 401) clearCookie(res); throw err; }
}
export async function logout(req, res) { await auth.logout(req.cookies[COOKIE]); clearCookie(res); ok(res); }
export async function forgot(req, res) { await auth.forgotPassword(req.valid.body.email); ok(res, { message: 'Bila email terdaftar, tautan reset sudah dikirim.' }); }
export async function reset(req, res) { await auth.resetPassword(req.valid.body.token, req.valid.body.password, ctx(req)); ok(res); }
export async function verify(req, res) { await auth.verifyEmail(req.valid.body.token); ok(res); }
export async function resend(req, res) { await auth.resendVerification(req.user); ok(res); }
export const me = (req, res) => ok(res, { ...serializeUser(req.user), permissions: req.user.permissions });

export async function updateProfile(req, res) { await users.patch(req.user.id, req.valid.body); ok(res, serializeUser(await users.findById(req.user.id))); }
export async function updatePrefs(req, res) { await users.patch(req.user.id, { notification_prefs: json(req.valid.body) }); ok(res, req.valid.body); }
export async function changePassword(req, res) { await auth.changePassword(req.user, req.valid.body, { sessionId: req.sessionId, ip: clientIp(req) }); ok(res); }
export async function sessions(req, res) {
  ok(res, (await users.activeSessions(req.user.id)).map((s) => ({ id: s.id, ip: s.ip, userAgent: s.user_agent, lastUsedAt: s.last_used_at, createdAt: s.created_at, current: s.id === req.sessionId })));
}
export async function revokeSession(req, res) { const s = await users.findSession(req.valid.params.id); if (s?.user_id === req.user.id) await users.patchSession(s.id, { revoked_at: new Date() }); ok(res); }
/** Mengeluarkan semua perangkat lain; sesi yang dipakai sekarang tetap aktif. */
export async function revokeAll(req, res) { await users.revokeSessions(req.user.id, req.sessionId); ok(res); }
export async function eventsTicket(req, res) { ok(res, { ticket: await auth.issueTicket('ws', { userId: req.user.id, sessionId: req.sessionId, serverId: null }) }); }
