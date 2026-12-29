# Arsitektur

```
Browser ── HTTPS ──> Nginx ──> frontend (statis)
   │                   └─────> backend API :4009 ──> MySQL
   └── WSS /ws ───────────────> │     │  └─ Redis ──> worker BullMQ
                                │     └── HTTPS + token ──> Wings (node 1..n) ──> Docker
Midtrans ── webhook ───────────>│<── /api/remote/* ─────────┘
```

Browser tidak pernah terhubung langsung ke node. Console, unggahan, dan unduhan dialirkan lewat backend, sehingga alamat daemon dan tokennya tidak terekspos.

## Lapisan backend

| Folder | Tugas |
|---|---|
| `routes`, `middleware`, `validators` | Route, autentikasi, permission, rate limit, validasi Zod |
| `controllers` | Menerjemahkan HTTP ke service |
| `services` | Aturan bisnis |
| `repositories` | SQL |
| `integrations` | Wings dan payment provider |
| `jobs`, `workers` | Definisi antrean, jadwal, dan handler |
| `websocket` | Proxy console dan event akun |

`config/database.js` menyimpan transaksi aktif di `AsyncLocalStorage`: semua repository di dalam `transaction()` otomatis memakai koneksi yang sama. `afterCommit()` menunda pengiriman job sampai data benar-benar tersimpan.

## Order sampai server menyala

1. Order dibuat dengan harga dan spesifikasi yang disalin dari database, bukan dari request.
2. Pembayaran selesai → order `paid` → job `order-<id>`.
3. Worker memilih node yang online dengan RAM paling longgar, mengunci barisnya, menghitung ulang kapasitas, mengambil satu port, lalu membuat baris `servers`.
4. Worker meminta Wings membuat server. Wings mengambil konfigurasi dan skrip instalasi dari `/api/remote`.
5. Wings melapor selesai → server aktif, masa aktif mulai dihitung, customer diberi tahu.

Idempotensi: `servers.origin_order_id` unik dan UUID server dipakai sebagai kunci di Wings. Job yang diulang selalu melanjutkan server yang sama. Bila Redis kehilangan job, rekonsiliasi membuatnya lagi dari database.

## Status

- `servers.status`: siklus hidup (installing, active, suspended, dan seterusnya).
- `servers.power_state`: keadaan proses. Diperbarui oleh console, pemantau setelah aksi power, dan polling tiap 30 detik.

## Mengganti Wings

Semua service memakai `agentFor(node)` dari `integrations/agent.js`. Buat kelas dengan method publik yang sama seperti `integrations/wings/client.js`, daftarkan sebagai driver, lalu sediakan callback setara `/api/remote` untuk hasil instalasi dan backup. Order, billing, dashboard, dan database tidak berubah.

## Tabel di luar spesifikasi awal

`product_nodes` (node per paket), `database_hosts` (server MySQL untuk database customer), dan `schema_migrations`.
