# GAUL — gangguan ulang CUSTOMER

DOWNLOAD_AREA3 menyimpan job GAUL_CHECK bersama tiket baru dalam transaksi
MongoDB. Worker memeriksa incident lain dengan service_no yang sama, sumber
CUSTOMER dan status CLOSED. Riwayat dipilih dari reported_date yang paling dekat
sebelum tiket baru. Tiket GAUL dibuka sebelum tanggal riwayat + 3 bulan kalender
WIB; tanggal akhir bulan disesuaikan bila bulan tujuan lebih pendek. Tepat di
batas tiga bulan tidak termasuk. status_date tidak dipakai untuk pencocokan.

Job berada di ticket_jobs dan dipulihkan melalui lease setelah restart. Tiket
serta job disimpan atomik. Jalur antrean SQLite sudah dihapus setelah antrean
diperiksa kosong; file database lama tetap disimpan sebagai arsip. Tiket lama
tidak otomatis di-backfill.

- Pada Python dan Node, gunakan database sumber piloting_tickets yang sama.
  Python memakai MONGO_URI/MONGO_DATABASE; Node memakai MONGO_URI.
- Aktifkan GAUL_ENABLED=1 setelah migrasi dan pengujian. Lihat panduan migrasi.
- Binding: /gaul_SURABAYA@NamaBot di grup/topik tujuan. Tes: /tesgaul lewat japri
  mengirim ke binding aktif. Jadwal otomatis aktif dengan GAUL_ENABLED=1 di .env
  bot; setiap jam WIB melalui test.js, sebelum pembersihan segment_tickets.
- gaul_tickets menyimpan pasangan incident unik. Status selalu diverifikasi dari
  MongoDB; CLOSED menghentikan pengingat dan tidak menghapus riwayat. Jika status
  tidak tersedia, tiket tidak dikirim pada siklus itu. Segmentasi dan pemetaan
  workzone dipakai untuk menentukan service area dan branch. Jika tidak ada
  pemetaan yang dapat dipakai, tiket tidak dapat diarahkan ke grup.
- Pengingat mencantumkan kedua incident dan tanggal laporan, nomor service,
  workzone serta SLA existing. PIC KORLAP, OSA, HSA, dan Officer 3 ditag melalui ID Telegram
  sesuai service area dan branch jika terisi. Telegram menentukan apakah tag
  berbasis ID dapat memberi notifikasi kepada pengguna.
- Pengiriman per tujuan dan periode disimpan di gaul_deliveries. Kiriman tidak
  pasti tidak diulang pada periode yang sama. Jadwal berikutnya tetap mencoba.

Tes lokal:
node --test tests/gaul.test.js


## Filter tiket aktif

Worker hanya mencocokkan tiket dengan classification_flag TECHNICAL,
classification_path bukan Z_PERMINTAAN_044 atau C_REQ_001_002, dan owner_group
bukan ERM-RETENSI. Nilai dinormalisasi dengan trim dan kapitalisasi.
Flag kosong tidak lolos. Worker mengecek ulang filter dari MongoDB sebelum matching,
termasuk untuk pekerjaan antrean lama. Riwayat tiket CLOSED pembanding tidak
mendapat filter tambahan ini.

Pengingat mengambil ketiga kolom tersebut dari MongoDB dan memeriksa aturan yang
sama sebelum menyusun pesan. Tiket GAUL tersimpan yang tidak memenuhi filter
cukup dilewati; tidak dihapus atau ditandai CLOSED. Jika diperbarui sehingga
memenuhi syarat lagi, tiket masih dapat masuk pengingat selama belum CLOSED.

Deploy Node dan seluruh proyek Python beserta shared/ secara terkoordinasi
sesuai panduan cutover.
