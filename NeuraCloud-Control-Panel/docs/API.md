# REST API

Base URL: `https://api.neuracloud.web.id/api`. Dihasilkan otomatis oleh `scripts/api-docs.mjs`.

## Aturan umum

- Autentikasi: `Authorization: Bearer <access token>`, berlaku 15 menit. Refresh token berada di cookie httpOnly dan diputar setiap `POST /auth/refresh`.
- Endpoint yang memakai cookie (`login`, `register`, `refresh`, `logout`) mewajibkan header `X-Requested-With: NeuraCloud`.
- Berhasil: `{ "success": true, "data": ..., "meta": { "page", "perPage", "total", "totalPages" } }`. `meta` hanya ada pada daftar.
- Gagal: `{ "success": false, "error": { "code", "message", "details" } }`.
- Status: 200, 201 dibuat, 202 diproses di latar, 400 input salah, 401 belum masuk, 403 tidak berhak, 404 tidak ada atau bukan milik Anda, 409 konflik keadaan, 422 ditolak aturan bisnis, 429 terlalu sering, 502/503 node atau gateway bermasalah.
- Daftar menerima `page`, `perPage` (maks. 100), dan pada sebagian endpoint `search` serta `status`.
- Skema input lengkap: `backend/src/validators/index.js`.

## WebSocket

1. `GET /api/servers/:id/console` mengembalikan `url` dengan tiket sekali pakai (60 detik).
2. Pesan berbentuk `{ "event": "...", "args": [...] }`. Kirim: `send command`, `set state`, `send logs`, `send stats`. Terima: `console output`, `install output`, `status`, `stats`, `backup completed`, dan lainnya.
3. `POST /api/events/ticket` lalu `/ws/events?ticket=...` untuk notifikasi akun.

## Publik & webhook

| Method | Endpoint |
|---|---|
| GET | `/api/plans` |
| GET | `/api/software` |
| GET | `/api/public-info` |
| POST | `/api/payments/webhook/:provider` |
| GET | `/api/downloads/:ticket` |
| POST | `/api/node-enroll/:id` |

## Autentikasi

| Method | Endpoint |
|---|---|
| POST | `/api/auth/register` |
| POST | `/api/auth/login` |
| POST | `/api/auth/refresh` |
| POST | `/api/auth/logout` |
| POST | `/api/auth/forgot-password` |
| POST | `/api/auth/reset-password` |
| POST | `/api/auth/verify-email` |
| POST | `/api/auth/resend-verification` |
| GET | `/api/auth/me` |
| GET | `/api/auth/sessions` |
| DELETE | `/api/auth/sessions` |
| DELETE | `/api/auth/sessions/:id` |

## Customer

| Method | Endpoint |
|---|---|
| GET | `/api/dashboard` |
| GET | `/api/activity` |
| GET | `/api/profile` |
| PUT | `/api/profile` |
| PUT | `/api/profile/preferences` |
| PUT | `/api/profile/password` |
| GET | `/api/notifications` |
| POST | `/api/notifications/read` |
| POST | `/api/events/ticket` |
| GET | `/api/servers` |
| GET | `/api/billing/balance` |
| GET | `/api/billing/transactions` |
| GET | `/api/billing/ledger` |
| GET | `/api/billing/methods` |
| POST | `/api/billing/topup` |
| GET | `/api/billing/topup/:id` |
| POST | `/api/billing/renew` |
| GET | `/api/orders` |
| POST | `/api/orders` |
| POST | `/api/orders/check-voucher` |
| GET | `/api/orders/:id` |
| POST | `/api/orders/:id/cancel` |
| GET | `/api/payments` |
| POST | `/api/payments/create` |
| GET | `/api/payments/:id` |
| POST | `/api/payments/:id/refresh` |
| POST | `/api/payments/:id/proof` |

## Server

| Method | Endpoint |
|---|---|
| GET | `/api/servers/:id` |
| PATCH | `/api/servers/:id` |
| POST | `/api/servers/:id/start` |
| POST | `/api/servers/:id/stop` |
| POST | `/api/servers/:id/restart` |
| POST | `/api/servers/:id/kill` |
| GET | `/api/servers/:id/resources` |
| GET | `/api/servers/:id/resources/history` |
| GET | `/api/servers/:id/console` |
| POST | `/api/servers/:id/command` |
| GET | `/api/servers/:id/startup` |
| PUT | `/api/servers/:id/startup` |
| POST | `/api/servers/:id/reinstall` |
| GET | `/api/servers/:id/activity` |
| GET | `/api/servers/:id/files` |
| GET | `/api/servers/:id/files/contents` |
| POST | `/api/servers/:id/files` |
| PUT | `/api/servers/:id/files` |
| DELETE | `/api/servers/:id/files` |
| POST | `/api/servers/:id/files/upload` |
| POST | `/api/servers/:id/files/download` |
| GET | `/api/servers/:id/backups` |
| POST | `/api/servers/:id/backups` |
| PUT | `/api/servers/:id/backups/schedule` |
| POST | `/api/servers/:id/backups/:backupId/restore` |
| POST | `/api/servers/:id/backups/:backupId/download` |
| PATCH | `/api/servers/:id/backups/:backupId` |
| DELETE | `/api/servers/:id/backups/:backupId` |
| GET | `/api/servers/:id/databases` |
| POST | `/api/servers/:id/databases` |
| GET | `/api/servers/:id/databases/:databaseId` |
| POST | `/api/servers/:id/databases/:databaseId/rotate` |
| DELETE | `/api/servers/:id/databases/:databaseId` |

## Admin

| Method | Endpoint | Permission |
|---|---|---|
| GET | `/api/admin/overview` | monitoring.view |
| GET | `/api/admin/users` | users.view |
| GET | `/api/admin/users/:id` | users.view |
| PATCH | `/api/admin/users/:id` | users.manage |
| POST | `/api/admin/users/:id/status` | users.manage |
| POST | `/api/admin/users/:id/balance` | users.balance |
| GET | `/api/admin/servers` | servers.view |
| GET | `/api/admin/servers/:id` | servers.view |
| GET | `/api/admin/servers/:id/resources` | servers.view |
| GET | `/api/admin/servers/:id/logs` | servers.view |
| POST | `/api/admin/servers/:id/power` | servers.manage |
| POST | `/api/admin/servers/:id/suspend` | servers.manage |
| POST | `/api/admin/servers/:id/unsuspend` | servers.manage |
| POST | `/api/admin/servers/:id/transfer` | servers.manage |
| DELETE | `/api/admin/servers/:id` | servers.delete |
| GET | `/api/admin/nodes` | nodes.view |
| POST | `/api/admin/nodes` | nodes.manage |
| GET | `/api/admin/nodes/:id` | nodes.view |
| PUT | `/api/admin/nodes/:id` | nodes.manage |
| DELETE | `/api/admin/nodes/:id` | nodes.manage |
| POST | `/api/admin/nodes/:id/test` | nodes.view |
| POST | `/api/admin/nodes/:id/enroll` | nodes.manage |
| POST | `/api/admin/nodes/:id/allocations` | nodes.manage |
| DELETE | `/api/admin/nodes/:id/allocations` | nodes.manage |
| GET | `/api/admin/database-hosts` | nodes.view |
| POST | `/api/admin/database-hosts` | nodes.manage |
| DELETE | `/api/admin/database-hosts/:id` | nodes.manage |
| GET | `/api/admin/products` | products.manage |
| POST | `/api/admin/products` | products.manage |
| PUT | `/api/admin/products/:id` | products.manage |
| DELETE | `/api/admin/products/:id` | products.manage |
| GET | `/api/admin/software` | products.manage |
| POST | `/api/admin/software/sync` | products.manage |
| PATCH | `/api/admin/software/:id` | products.manage |
| GET | `/api/admin/orders` | orders.view |
| GET | `/api/admin/orders/:id` | orders.view |
| POST | `/api/admin/orders/:id/retry` | orders.manage |
| POST | `/api/admin/orders/:id/cancel` | orders.manage |
| POST | `/api/admin/orders/:id/refund` | orders.manage |
| GET | `/api/admin/payments` | payments.view |
| GET | `/api/admin/payments/:id` | payments.view |
| GET | `/api/admin/payments/:id/proof` | payments.view |
| POST | `/api/admin/payments/:id/verify` | payments.verify |
| POST | `/api/admin/payments/:id/sync` | payments.verify |
| GET | `/api/admin/vouchers` | vouchers.manage |
| POST | `/api/admin/vouchers` | vouchers.manage |
| PUT | `/api/admin/vouchers/:id` | vouchers.manage |
| DELETE | `/api/admin/vouchers/:id` | vouchers.manage |
| GET | `/api/admin/backups` | backups.view |
| DELETE | `/api/admin/backups/:id` | backups.manage |
| POST | `/api/admin/backups/:id/restore` | backups.manage |
| GET | `/api/admin/automation` | automation.view |
| GET | `/api/admin/automation/jobs` | automation.view |
| POST | `/api/admin/automation/jobs/:id/retry` | automation.manage |
| POST | `/api/admin/automation/queues/:name` | automation.manage |
| POST | `/api/admin/automation/schedules/:name/run` | automation.manage |
| GET | `/api/admin/system` | monitoring.view |
| GET | `/api/admin/audit-logs` | audit.view |
| GET | `/api/admin/settings` | settings.manage |
| PUT | `/api/admin/settings` | settings.manage |

## Wings (server ke server)

| Method | Endpoint |
|---|---|
| GET | `/api/remote/servers` |
| POST | `/api/remote/servers/reset` |
| GET | `/api/remote/servers/:uuid` |
| GET | `/api/remote/servers/:uuid/install` |
| POST | `/api/remote/servers/:uuid/install` |
| POST | `/api/remote/servers/:uuid/transfer/:result` |
| GET | `/api/remote/backups/:uuid` |
| POST | `/api/remote/backups/:uuid` |
| POST | `/api/remote/backups/:uuid/restore` |
| POST | `/api/remote/sftp/auth` |
| POST | `/api/remote/activity` |
