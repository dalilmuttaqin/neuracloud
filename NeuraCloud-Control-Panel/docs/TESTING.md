# Pengujian

Diuji 29 Desember 2026 di Ubuntu 24.04, Node.js 22.24, MySQL 8.0.46, Redis 7, Nginx 1.24, Docker 29.10, dan **binary resmi Pterodactyl Wings 1.13.6**.

## Sudah diuji

| Bagian | Cara |
|---|---|
| Backend | 65 test otomatis: sesi, CSRF, penguncian akun, RBAC, saldo dan webhook bersamaan, voucher, provisioning berulang, kapasitas, masa aktif, refund, rollback migration |
| Alur lengkap | `scripts/e2e.mjs` terhadap Wings dan Docker nyata: order → bayar → instalasi → console → file → backup → restore → database → perpanjang → suspend → hapus. Dijalankan langsung dan lewat Nginx HTTPS hasil installer |
| SFTP | Login benar dan salah lewat SFTP Wings |
| Email | Verifikasi dan reset password lewat server SMTP lokal |
| Frontend | 7 test unit, lint, build, 12 alur klik di Chromium, dan seluruh halaman di 1440 px serta 390 px |
| Installer | Pasang, ulang di atas instalasi lama, repair HTTP ke HTTPS, pasang node, update, update rusak yang kembali ke rilis lama, backup beserta pemulihan dump, uninstall. `systemctl` dan `ufw` memakai tiruan karena lingkungan uji tidak memiliki systemd |

## Belum diuji

| Bagian | Alasan | Yang perlu Anda lakukan |
|---|---|---|
| Unduhan software Minecraft asli | Lingkungan uji tidak dapat menjangkau server Mojang, Paper, dan lainnya. Skrip Paper diuji dengan respons dan jar tiruan; Vanilla, Purpur, Fabric, Forge, dan Spigot belum pernah dijalankan | Buat satu server untuk setiap software sebelum menjualnya. Nonaktifkan yang gagal di Admin > Paket & software |
| Sinkronisasi versi | Sama seperti di atas. Format Mojang, Purpur, Fabric, dan Forge dicocokkan dengan respons aslinya; Paper hanya dengan dokumentasi, Spigot belum dapat dicek | Klik *Perbarui sekarang* dan lihat hasilnya |
| Midtrans | Tidak ada key. Diuji dengan API tiruan | Transaksi Sandbox lengkap, lihat PAYMENTS.md |
| Service systemd asli, ufw, Let's Encrypt | Tidak tersedia di lingkungan uji | Jalankan installer di VPS baru sebelum server produksi |
| Ubuntu 22.04, arsitektur arm64, Node.js 24 dari NodeSource, repository Docker dan Redis | Tidak tersedia di lingkungan uji | Sama seperti di atas |
| Menu 3 (panel + node) sekaligus | Memerlukan DNS dan SSL asli. Panel dan node masing-masing sudah diuji | Bila gagal di tahap node, panel tetap terpasang dan node dapat dipasang lewat menu 2 |
| Pindah node | Memerlukan dua mesin Wings | Coba dengan server kosong lebih dulu |
| Beban tinggi | Tidak ada uji beban | Pantau halaman Monitoring |

## Menjalankan sendiri

```bash
# Backend. Memerlukan MySQL + Redis dan database khusus yang namanya memuat "test"; isinya DIHAPUS setiap kali.
cd backend && cp .env.test.example .env.test   # isi DB_PASSWORD
npm run lint && npm test

cd ../frontend && npm run lint && npm test && npm run build
shellcheck -x -S warning installer/*.sh        # dari root project

# Ujung ke ujung terhadap instalasi yang berjalan dan memiliki node online
API=https://api.neuracloud.web.id ORIGIN=https://panel.neuracloud.web.id ADMIN_EMAIL=... ADMIN_PASSWORD=... SOFTWARE=paper VERSION=1.21.8 node scripts/e2e.mjs
```

Uji ujung ke ujung membuat dua akun `e2e-*@example.com` beserta saldo dan transaksinya. Jalankan di instalasi uji, bukan di produksi.
