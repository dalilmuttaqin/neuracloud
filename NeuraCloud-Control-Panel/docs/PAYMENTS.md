# Pembayaran

## Midtrans (QRIS, e-wallet, virtual account)

1. Ambil Server Key dan Client Key di dashboard Midtrans, menu Settings > Access Keys. Mulai dari akun **Sandbox**.
2. Isi `/etc/neuracloud/panel.env`:

```
PAYMENT_PROVIDER=midtrans
MIDTRANS_SERVER_KEY=...
MIDTRANS_CLIENT_KEY=...
MIDTRANS_IS_PRODUCTION=false
```

3. Di dashboard Midtrans, isi **Payment Notification URL**: `https://api.neuracloud.web.id/api/payments/webhook/midtrans`
4. `sudo systemctl restart neuracloud-api neuracloud-worker`
5. Coba satu top up kecil. Statusnya harus menjadi Lunas dan saldo bertambah. Setelah itu baru ganti ke key Production dan `MIDTRANS_IS_PRODUCTION=true`.

Metode yang tampil di halaman Midtrans bergantung pada metode yang sudah disetujui untuk akun Anda.

## Cara pembayaran diverifikasi

Webhook → tanda tangan SHA-512 → cek duplikat → cocokkan nominal → **tanya ulang status ke API Midtrans** → selesaikan dalam satu transaksi database. Browser tidak pernah menentukan status. Bila webhook hilang, rekonsiliasi tiap 5 menit mengambil statusnya.

Pembayaran yang masuk untuk order yang sudah lunas, dibatalkan, atau kedaluwarsa otomatis menjadi saldo customer.

Chargeback atau refund yang dilakukan langsung di dashboard Midtrans **tidak** otomatis menarik saldo atau server; kejadiannya tercatat di log webhook pembayaran dan log backend untuk ditinjau admin.

## Transfer manual

Aktifkan di **Admin > Pengaturan**. Customer mengunggah bukti (JPG/PNG/WebP, maks. 3 MB), staf memeriksa di **Admin > Pembayaran**. Cocokkan dengan mutasi rekening, bukan hanya gambar bukti.

## Refund

**Admin > Order > Refund** mengembalikan penuh ke saldo atau, untuk Midtrans, ke metode semula bila metode itu mendukung. Server dari order baru harus dihapus lebih dulu.

## Menambah provider lain

Buat `backend/src/integrations/payments/<nama>.js` dengan bentuk yang sama seperti `midtrans.js` (`methods`, `enabled`, `create`, `parseWebhook`, `getStatus`, `cancel`, opsional `refund`), lalu daftarkan di `payments/index.js`. Service billing tidak perlu diubah.
