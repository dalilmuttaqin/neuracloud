# Operasional

| Perintah | Fungsi |
|---|---|
| `sudo bash installer/install.sh update` | Dari folder source versi baru. Backup, build, migration, lalu aktif. Kembali otomatis ke rilis lama bila tidak sehat |
| `sudo bash installer/install.sh repair` | Memeriksa service, SSL, Nginx, migration |
| `sudo bash installer/install.sh backup` | Backup konfigurasi, database, bukti transfer |
| `systemctl status neuracloud-api neuracloud-worker wings` | Status service |
| `journalctl -u neuracloud-api -f` | Log backend. Ganti dengan `-worker` atau `wings` |
| `cd /opt/neuracloud/current/backend && sudo ENV_FILE=/etc/neuracloud/panel.env node src/cli/health.js` | Pemeriksaan kesehatan |

## Backup

Backup panel berjalan harian ke `/var/backups/neuracloud` dan disimpan 14 arsip. **Salin ke mesin lain**, karena arsip di server yang sama ikut hilang bila disk rusak.

Backup server Minecraft disimpan di node yang sama (`/var/lib/pterodactyl/backups`). Itu melindungi dari kesalahan customer, bukan dari kerusakan disk node. Salin folder tersebut ke tempat lain secara berkala. Penyimpanan S3 belum didukung.

## Memulihkan panel di VPS baru

```bash
mkdir /tmp/restore && tar -xzf neuracloud-TANGGAL.tar.gz -C /tmp/restore
sudo mkdir -p /etc/neuracloud && sudo cp /tmp/restore/etc/neuracloud/{panel.env,install.conf} /etc/neuracloud/
sudo bash installer/install.sh panel              # rahasia lama dipakai kembali
sudo systemctl stop neuracloud-api neuracloud-worker
zcat /tmp/restore/database.sql.gz | sudo mysql neuracloud
sudo cp -a /tmp/restore/var/lib/neuracloud/payment-proofs /var/lib/neuracloud/ && sudo chown -R neuracloud: /var/lib/neuracloud
sudo systemctl start neuracloud-api neuracloud-worker
```

Arahkan DNS ke IP baru. Node tidak perlu dipasang ulang karena tokennya ikut di database.

## Masalah umum

- **Node offline**: di node, `journalctl -u wings -n 50`. Penyebab tersering: DNS node diproxy Cloudflare, port 8080 tertutup, atau sertifikat belum terbit.
- **Provisioning gagal**: buka **Admin > Order**, baca log job, perbaiki, lalu *Coba provisioning lagi*. Server ganda tidak akan terbuat. "Tidak ada node yang memenuhi" berarti RAM, storage, CPU, atau port habis.
- **Instalasi software gagal**: log lengkap ada di node, `/var/log/pterodactyl/install/<uuid>.log`.
- **Lupa password admin**: `cd /opt/neuracloud/current/backend && sudo ENV_FILE=/etc/neuracloud/panel.env node src/cli/create-admin.js` dengan email yang sama.
- **502 di API**: `journalctl -u neuracloud-api -n 100`. Kesalahan konfigurasi ditulis jelas di awal log.
- **Rollback migration**: `node src/cli/migrate.js down 1 --force` menghapus tabel beserta isinya. Lakukan backup dulu.
