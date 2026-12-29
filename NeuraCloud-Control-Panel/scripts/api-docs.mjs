#!/usr/bin/env node
/** Membuat docs/API.md dari definisi route agar dokumentasi tidak tertinggal. Jalankan dari backend: node ../scripts/api-docs.mjs */
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const file = path.resolve(import.meta.dirname, '../backend/src/routes/index.js');
const src = fs.readFileSync(file, 'utf8');
const base = { api: '/api', a: '/api/auth', r: '/api/remote', c: '/api', s: '/api/servers/:id', d: '/api/admin' };
const title = { api: 'Publik & webhook', a: 'Autentikasi', c: 'Customer', s: 'Server', d: 'Admin', r: 'Wings (server ke server)' };
const rows = {};
for (const m of src.matchAll(/^(api|a|r|c|s|d)\.(get|post|put|patch|delete)\('([^']+)'(.*)$/gm)) (rows[m[1]] ??= []).push([m[2].toUpperCase(), (base[m[1]] + (m[3] === '/' ? '' : m[3])), /can\('([^']+)'\)/.exec(m[4])?.[1] ?? '']);
rows.s.splice(2, 0, ...['start', 'stop', 'restart', 'kill'].map((x) => ['POST', `/api/servers/:id/${x}`, '']));
let out = `# REST API

Base URL: \`https://api.neuracloud.web.id/api\`. Dihasilkan otomatis oleh \`scripts/api-docs.mjs\`.

## Aturan umum

- Autentikasi: \`Authorization: Bearer <access token>\`, berlaku 15 menit. Refresh token berada di cookie httpOnly dan diputar setiap \`POST /auth/refresh\`.
- Endpoint yang memakai cookie (\`login\`, \`register\`, \`refresh\`, \`logout\`) mewajibkan header \`X-Requested-With: NeuraCloud\`.
- Berhasil: \`{ "success": true, "data": ..., "meta": { "page", "perPage", "total", "totalPages" } }\`. \`meta\` hanya ada pada daftar.
- Gagal: \`{ "success": false, "error": { "code", "message", "details" } }\`.
- Status: 200, 201 dibuat, 202 diproses di latar, 400 input salah, 401 belum masuk, 403 tidak berhak, 404 tidak ada atau bukan milik Anda, 409 konflik keadaan, 422 ditolak aturan bisnis, 429 terlalu sering, 502/503 node atau gateway bermasalah.
- Daftar menerima \`page\`, \`perPage\` (maks. 100), dan pada sebagian endpoint \`search\` serta \`status\`.
- Skema input lengkap: \`backend/src/validators/index.js\`.

## WebSocket

1. \`GET /api/servers/:id/console\` mengembalikan \`url\` dengan tiket sekali pakai (60 detik).
2. Pesan berbentuk \`{ "event": "...", "args": [...] }\`. Kirim: \`send command\`, \`set state\`, \`send logs\`, \`send stats\`. Terima: \`console output\`, \`install output\`, \`status\`, \`stats\`, \`backup completed\`, dan lainnya.
3. \`POST /api/events/ticket\` lalu \`/ws/events?ticket=...\` untuk notifikasi akun.
`;
for (const k of ['api', 'a', 'c', 's', 'd', 'r']) out += `\n## ${title[k]}\n\n| Method | Endpoint |${k === 'd' ? ' Permission |' : ''}\n|---|---|${k === 'd' ? '---|' : ''}\n${rows[k].map((r) => `| ${r[0]} | \`${r[1]}\` |${k === 'd' ? ` ${r[2]} |` : ''}`).join('\n')}\n`;
fs.writeFileSync(path.resolve(import.meta.dirname, '../docs/API.md'), out);
if (import.meta.url === pathToFileURL(process.argv[1]).href) console.log(`${Object.values(rows).flat().length} endpoint didokumentasikan`);
