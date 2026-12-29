/** ADMIN_EMAIL, ADMIN_NAME, ADMIN_PASSWORD dari environment atau ditanyakan. Password tidak pernah menjadi argumen perintah. */
import readline from 'node:readline/promises';
import { pool } from '../config/database.js';
import * as users from '../repositories/users.js';
import { hashPassword, uuid } from '../utils/crypto.js';
import { password as passwordRule } from '../validators/index.js';

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = async (env, label) => process.env[env] || (await rl.question(`${label}: `)).trim();
try {
  const email = (await ask('ADMIN_EMAIL', 'Email admin')).toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('Format email tidak valid');
  const role = await users.roleByName('super_admin');
  if (!role) throw new Error('Role belum ada. Jalankan `npm run seed` terlebih dahulu');
  const existing = await users.findByEmail(email);
  const name = existing?.name || (await ask('ADMIN_NAME', 'Nama')) || 'Administrator';
  const pw = passwordRule.safeParse(await ask('ADMIN_PASSWORD', 'Password (min. 10 karakter, huruf dan angka)'));
  if (!pw.success) throw new Error(pw.error.issues[0].message);
  const hash = await hashPassword(pw.data);
  if (existing) { await users.patch(existing.id, { role_id: role.id, password_hash: hash, status: 'active' }); await users.revokeSessions(existing.id); }
  else await users.create({ uuid: uuid(), role_id: role.id, name, email, password_hash: hash, email_verified_at: new Date() });
  console.log(`${existing ? 'Akun diperbarui' : 'Akun dibuat'}: ${email} (Super Admin)`);
} catch (err) { console.error(`Gagal: ${err.message}`); process.exitCode = 1; }
rl.close();
await pool.end();
