# NeuraCloud Control Panel

Panel hosting Minecraft mandiri: landing page, dashboard customer, dashboard admin, billing, dan provisioning otomatis ke node Pterodactyl Wings.

Backend ini menggantikan Pterodactyl Panel. Ia mengimplementasikan sendiri API yang dipanggil Wings (`/api/remote/*`), jadi Pterodactyl Panel **tidak** perlu dipasang.

## Memasang di VPS

Kebutuhan: Ubuntu 22.04 atau 24.04, akses root, RAM 2 GB untuk panel saja (4 GB bila sekaligus node), disk kosong 4 GB.

1. Arahkan DNS record A ke IP VPS: `neuracloud.web.id`, `www`, `panel`, `api`, dan `node1` (untuk node, tanpa proxy Cloudflare).
2. Unggah ZIP, lalu:

```bash
sudo apt install -y unzip
unzip NeuraCloud-Control-Panel.zip && cd NeuraCloud-Control-Panel
sudo bash installer/install.sh
```

3. Pilih menu 1 (panel), 2 (node), atau 3 (keduanya).
4. Masuk ke `https://panel.neuracloud.web.id` dengan email dan password super admin yang Anda isi.

Langkah berikutnya (node, port, harga, pembayaran) ada di [docs/INSTALL.md](docs/INSTALL.md).

## Menjalankan untuk pengembangan

```bash
export DB_PASSWORD=dev12345
docker compose -f docker/docker-compose.dev.yml up -d
cd backend && npm ci && cp .env.example .env   # APP_ENV=development, isi DB_PASSWORD, APP_KEY, JWT_*, dan URL http://localhost
npm run migrate && npm run seed && npm run create-admin
npm run dev            # terminal 1
npm run dev:worker     # terminal 2
cd ../frontend && npm ci && npm run dev   # terminal 3, http://localhost:5173
```

Untuk lokal: `APP_URL` dan `FRONTEND_URL` = `http://localhost:5173`, `API_URL` = `http://localhost:4009`, `TRUST_PROXY=0`, `STORAGE_PATH=./storage`.

## Isi folder

| Folder | Isi |
|---|---|
| `frontend/` | React, Vite, Tailwind. `pages/public`, `pages/customer`, `pages/admin` |
| `backend/` | Express. API di `src/server.js`, worker BullMQ di `src/worker.js` |
| `database/` | Migration naik/turun, data awal, skema referensi |
| `installer/` | Installer, template Nginx, systemd, dan phpMyAdmin |
| `docs/` | Dokumentasi |

## Dokumentasi

- [INSTALL](docs/INSTALL.md): pemasangan, node, dan pengaturan awal
- [PAYMENTS](docs/PAYMENTS.md): Midtrans, transfer manual, saldo
- [OPERATIONS](docs/OPERATIONS.md): update, backup, pemulihan, pemecahan masalah
- [ARCHITECTURE](docs/ARCHITECTURE.md): alur sistem dan cara mengganti Wings
- [SECURITY](docs/SECURITY.md): kontrol keamanan dan batasannya
- [TESTING](docs/TESTING.md): apa yang sudah dan belum diuji
- [API](docs/API.md): daftar endpoint
