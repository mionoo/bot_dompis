# Produksi MongoDB

Sumber tiket adalah piloting_tickets, dengan piloting_ticket_history dan
antrean ticket_jobs. Data MySQL lama tidak perlu diimpor. Koleksi master grup,
naker, binding, serta data MongoDB existing tetap dipertahankan.

MongoDB wajib replica set (satu node cukup), dengan URI dan database yang sama
untuk bot, worker FFG, downloader, dan empat validator. Pertahankan credential
server. Contoh URI tanpa credential: mongodb://HOST:27017/bot_TA?replicaSet=rs0.
Untuk autentikasi, gunakan credential server dan authSource yang sesuai.
Hostname anggota replica set harus dapat di-resolve oleh semua proses/container.

Lima repository Python menyertakan shared/ sendiri. Tidak perlu mengambil modul
dari repository induk. Jangan aktifkan kembali pengirim/sinkronisasi MySQL lama.
Node minimal 20.19; jalankan npm ci dan npm test sebelum restart bot.
Worker npm run ffg:worker merupakan proses terpisah jika FFG_ENABLED=1.

Scheduler tidak menghapus sumber tiket. Rebuild segmentasi dilakukan dengan
transaksi, dan hanya koleksi segment_tickets yang boleh dibersihkan setelah
laporan. SQLite, hook DOMPIS, serta Google Sheets legacy tidak dipakai lagi.
Tanggal MongoDB berupa BSON UTC, sementara laporan dan Excel ditampilkan WIB.

Tiket awal berasal dari scraping OSS (rentang download saat ini lima jam).
Deteksi GAUL belum memiliki history CLOSED lama bila koleksi piloting baru masih
kosong. Revalidasi CLOSE berlangsung tujuh hari; reopen lebih lama memerlukan
rekonsiliasi tersendiri. Login/OTP OSS mungkin dibutuhkan kembali saat restart.

Tes integrasi hanya boleh memakai PILOTING_TEST_URI yang menunjuk replica set
uji khusus. Tes membuat dan menghapus database acak codex_* pada server uji.
