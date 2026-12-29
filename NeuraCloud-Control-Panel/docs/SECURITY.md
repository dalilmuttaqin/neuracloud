# Keamanan

| Area | Penerapan |
|---|---|
| Password | Argon2id |
| Sesi | Access token 15 menit di memori browser; refresh token acak di cookie `HttpOnly; Secure; SameSite=Strict`, disimpan sebagai HMAC, diputar tiap pemakaian. Token lama yang dipakai ulang mencabut sesi |
| Brute force | Batas per IP di Redis dan penguncian akun 15 menit setelah 8 kegagalan, juga berlaku untuk SFTP |
| CSRF | Endpoint cookie memerlukan header kustom dan Origin yang dikenal. Endpoint lain memakai header Authorization |
| RBAC | Permission per route admin. Test otomatis gagal bila ada route admin tanpa permission |
| Kepemilikan | Filter `user_id` ada di SQL. Server milik orang lain dibalas 404 |
| Uang | Baris saldo dikunci, `CHECK (balance >= 0)` di MySQL, ledger dengan kunci deduplikasi unik |
| Webhook | Tanda tangan, cek nominal, deduplikasi, lalu konfirmasi ke API provider |
| Rahasia | Token node dan password database dienkripsi AES-256-GCM dengan `APP_KEY`. Tidak pernah dikirim ke frontend atau log |
| Node | Token Wings dibuat saat enrolment dengan token sekali pakai 60 menit. Setiap node hanya dapat membaca server miliknya |
| File | Path dinormalkan dan `..` ditolak di backend, lalu dikurung lagi oleh Wings. Fitur unduh dari URL dimatikan di Wings, sehingga tidak ada celah SSRF dari customer |
| WebSocket | Tiket sekali pakai 60 detik, Origin diperiksa, akses dicek ulang tiap 30 detik |
| Service | systemd dengan user tanpa login, filesystem hanya-baca, backend hanya mendengarkan di 127.0.0.1 |
| Header | CSP, HSTS, nosniff, larangan frame |

## Yang perlu Anda jaga

- `/etc/neuracloud/panel.env` dan arsip backup berisi rahasia. Jangan diunggah ke repository.
- Role Admin dapat membuka console, file, dan data database customer. Berikan hanya kepada staf yang dipercaya. Penghapusan server, penyesuaian saldo, pengelolaan node, dan pengaturan khusus Super Admin.
- Login dua faktor (2FA) belum ada. Pakai password panjang dan unik untuk akun staf.
- Docker menerbitkan port container melewati ufw. Hanya port yang Anda daftarkan sebagai alokasi yang dipakai server.
- Jalankan `npm audit` dan perbarui Wings secara berkala. Lihat rilis keamanan di repository Pterodactyl Wings.
