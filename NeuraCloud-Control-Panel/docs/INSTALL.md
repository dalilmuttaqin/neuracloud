# Pemasangan

## Installer satu baris

Seperti pterodactyl-installer.se: `bash <(curl -fsSL ALAMAT/get.sh)`. Perlu tempat unduhan publik yang bukan VPS yang sedang dipasang, misalnya GitHub Releases.

1. Buat repository **publik** di GitHub, misalnya `USERNAME/neuracloud-installer`. Isinya boleh hanya README; source tidak perlu di-commit. ZIP rilis tetap dapat diunduh siapa saja.
2. Di komputer Linux/WSL atau VPS mana pun, dari folder project:

```bash
sudo apt install -y zip unzip
bash scripts/package.sh --release https://github.com/USERNAME/neuracloud-installer/releases/latest/download
```

3. Di GitHub: Releases > Draft a new release > unggah ketiga file di folder `release/` > Publish.
4. Di VPS, sebagai root (`sudo -i`):

```bash
bash <(curl -fsSL https://github.com/USERNAME/neuracloud-installer/releases/latest/download/get.sh)
```

Tambahkan perintah di belakangnya untuk melewati menu: `panel`, `node`, `all`, `update`, `repair`, `backup`, `uninstall`. Untuk versi baru, ulangi langkah 2-3 lalu jalankan dengan `update`. Source tersimpan di `/opt/neuracloud-installer`.

Agar perintah instalasi node di dashboard ikut satu baris, isi `INSTALLER_URL` di `/etc/neuracloud/panel.env` dengan alamat `get.sh` tersebut, lalu restart `neuracloud-api`.

## 1. Panel

`sudo bash installer/install.sh panel` memasang Node.js 24, MySQL, Redis (6.2+), Nginx, backend, worker, dan frontend. SSL diterbitkan otomatis bila semua domain sudah mengarah ke VPS. Bila belum, panel berjalan lewat HTTP dulu; setelah DNS aktif jalankan `sudo bash installer/install.sh repair`.

| Lokasi | Isi |
|---|---|
| `/etc/neuracloud/panel.env` | Konfigurasi dan rahasia. Simpan salinannya; tanpa `APP_KEY`, token node dan password database customer tidak dapat dibuka |
| `/opt/neuracloud/current` | Rilis yang aktif |
| `/var/log/neuracloud-installer.log` | Log installer |

Setelah mengubah `panel.env`: `sudo systemctl restart neuracloud-api neuracloud-worker`.

Mode tanpa pertanyaan, misalnya untuk otomatisasi:

```bash
sudo NC_NONINTERACTIVE=1 SITE_DOMAIN=neuracloud.web.id ADMIN_EMAIL=anda@domain.id ADMIN_PASSWORD='...' bash installer/install.sh panel
```

## 2. Node

1. Di panel buka **Admin > Node > Tambah node**. Isi domain node, RAM, storage, dan CPU yang boleh dijual. Sisakan 1-2 GB RAM untuk sistem operasi.
2. Klik **Tambah port**, misalnya `25565-25600`.
3. Klik **Buat perintah instalasi**. Token hanya berlaku sekali selama 60 menit.
4. Di VPS node, unggah dan ekstrak ZIP yang sama, lalu tempel perintah tersebut. Tambahkan `--panel-ip IP_PANEL` agar port daemon hanya terbuka untuk panel.
5. Status node berubah menjadi Online.

VPS node harus memakai virtualisasi KVM. OpenVZ dan sebagian LXC tidak mendukung Docker dengan baik.

## 3. Sebelum menerima customer

- **Admin > Paket & software**: harga bawaan (Rp25.000 sampai Rp180.000) hanyalah contoh. Sesuaikan harga dan spesifikasinya, lalu klik *Perbarui sekarang* untuk mengambil daftar versi terbaru.
- **Admin > Pengaturan**: rekening transfer manual, masa tenggang, retensi, dan kontak dukungan.
- **Email**: isi `SMTP_*` di `panel.env`. Tanpa SMTP, reset password dan pengingat email tidak terkirim.
- **Pembayaran**: lihat [PAYMENTS](PAYMENTS.md).
- **Database customer**: buat akun MySQL khusus, lalu tambahkan di **Admin > Node > Host database**.

```sql
CREATE USER 'neuracloud_host'@'127.0.0.1' IDENTIFIED BY 'password-kuat';
GRANT ALL PRIVILEGES ON *.* TO 'neuracloud_host'@'127.0.0.1' WITH GRANT OPTION;
```

Disarankan memakai server MySQL terpisah dari database panel. Agar plugin di container dapat terhubung, MySQL tersebut perlu mendengarkan di alamat yang dapat dijangkau node, dan port 3306 hanya dibuka untuk IP node. Host selain `127.0.0.1` wajib TLS; untuk sertifikat bawaan MySQL yang self-signed di jaringan privat, isi `DB_TLS_VERIFY=false`.

## phpMyAdmin

Pilihan bawaan hanya mendengarkan di `127.0.0.1:8081`:

```bash
ssh -L 8081:127.0.0.1:8081 user@server   # lalu buka http://localhost:8081
```

Password lapisan pertama ada di `/etc/neuracloud/phpmyadmin.txt`. Login MySQL memakai user `neuracloud`. Akun `root` selalu ditolak. Pilihan subdomain mewajibkan SSL dan daftar IP yang diizinkan.

## Cloudflare

Domain `neuracloud`, `panel`, dan `api` boleh diproxy; ubah `TRUST_PROXY=2` di `panel.env` dan atur `real_ip_header CF-Connecting-IP` beserta rentang IP Cloudflare di Nginx agar IP customer benar. Domain node **tidak boleh** diproxy karena memakai port 8080, 2022, dan port Minecraft. Cloudflare paket gratis membatasi unggahan 100 MB; gunakan SFTP untuk file lebih besar.
