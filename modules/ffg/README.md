# FFG Dompis

Tiket dan job FFG_MATCH disimpan bersama oleh downloader Python di MongoDB.
Worker feature_jobs.py melakukan matching Apps Script dan menyimpan MATCH ke
ffg_tickets. Bot Node menghitung SLA dan mengirim laporan, sementara proses
`npm run ffg:worker` memperbarui snapshot dari piloting_tickets.

## Persiapan dan aktivasi

1. Ikuti [panduan MongoDB](../../docs/MONGODB.md): sumber tiket MongoDB wajib
   replica set, incident unik, service_no string, dan tanggal BSON Date UTC.
2. Gunakan MONGO_URI yang sama pada Node serta MONGO_URI/MONGO_DATABASE pada
   downloader dan validator. Isi token Apps Script melalui konfigurasi aman.
3. Daftarkan `/ffg_SURABAYA@NamaBot` pada grup/topik. Binding berada di ffg_groups
   dan tidak mengubah binding TTR/B2B. Satu branch dapat memiliki beberapa tujuan.
4. Install dependensi, uji pada database khusus, lalu aktifkan FFG_ENABLED=1 pada
   Python dan Node. Jalankan hanya satu worker status FFG; lease MongoDB mencegah
   dua worker membaca bersamaan. Worker harus tetap diperbarui saat cutover.
5. Uji OPEN/CLOSE/reopen, batas hari WIB, timeout API, restart, dan Excel.

## Alur pemeriksaan dan sinkronisasi

- Matching Python memakai batch maksimal 100 service unik. Masing-masing batch
  mencoba API tiga kali, lalu job dilepas untuk retry persisten. Setelah sepuluh
  klaim gagal, job menjadi DEAD untuk pemeriksaan. Restart tidak menghilangkan job.
- Worker Node menyegarkan seluruh incident MATCH, termasuk CLOSE, agar reopen
  yang sudah terdeteksi validator ikut terbaca. Periksa batas revalidasi tujuh
  hari pada panduan migrasi.
- Snapshot CLOSE tetap tersedia untuk rekap dan Excel. Status tidak diketahui
  tidak otomatis dianggap OPEN. Incident hilang diberi sync_error dan dilewati.
- Tidak ada matching API pada Node atau penghapusan data sumber oleh laporan.

## Jadwal notifikasi dan SLA

Seluruh laporan otomatis dikelola oleh satu cron di `test.js`, setiap 15 menit
dalam WIB. Cron FFG terpisah tidak digunakan. Pada pukul 08:00–21:45, laporan
operasional berjalan setiap 15 menit. Pada pukul 22:00–07:00, operasional tetap
setiap jam; menit 15/30/45 hanya menjalankan FFG OPEN. GAMAS tetap setiap jam.

Urutan job: segmentasi, TTR, Officer, Ploting, B2B, HD, GAMAS jika dijadwalkan,
pembersihan data operasional, FFG OPEN, lalu rekap FFG jika jadwal menit 00.
Pekerjaan manual juga memakai antrean yang sama dan langsung memberikan balasan
masuk antrean, sehingga tidak menunggu proses panjang di handler Telegram.

Waktu acuan laporan dan filter hari tetap memakai waktu jadwal/permintaan awal,
sedangkan kesegaran sinkronisasi diperiksa saat pekerjaan benar-benar dijalankan.
Kegagalan operasional tidak membatalkan pemeriksaan FFG; kegagalan satu jenis
laporan FFG tidak menghalangi jenis berikutnya. Job berbeda tetap disimpan dalam
urutan FIFO, tidak mengganti rekap per jam dengan laporan seperempat jam berikutnya.

Antrean berlaku dalam satu proses `bot25` dan tidak persisten. Jangan menjalankan
beberapa instance scheduler. Restart dapat menghilangkan pekerjaan yang masih
mengantre. Antrean mencegah benturan antarjob laporan, tetapi tidak menjamin
koneksi Telegram bebas timeout atau mengunci penerimaan webhook dari proses lain.

- Setiap 15 menit sepanjang hari: tiket FFG aktif dengan `status_validasi=OPEN`
  dari seluruh tanggal laporan, beserta SLA, tanpa Excel.
  Format mengikuti TTR HD: kelompok HSA, lalu segmen dan tahap SLA; setiap baris
  berisi indikator warna, incident, sisa waktu jam:menit, workzone, serta booking
  date jika tersedia. Label SQM ditambahkan setelah incident jika source_ticket
  adalah PROACTIVE. Tiket paling mendesak berada di atas pada tiap kelompok.
  Pesan panjang dipecah dengan judul, HSA dan segmen diulang pada pesan lanjutan.
- Status `CLOSED`, `RESOLVED`, `MEDIACARE`, dan `SALAMSIM` menghentikan SLA.
  Status kosong, UNKNOWN, dan STATUS tidak masuk notifikasi aktif.
- Setiap 1 jam: seluruh tiket FFG yang dilaporkan pada hari tersebut dalam WIB,
  semua status, dengan lampiran XLSX yang memuat seluruh kolom sumber.
  Pada menit 00, kedua laporan dikirim.
- SLA menggunakan `classifyTicket` dan `SLA_MAPS` existing, dengan nilai default
  24 jam. Pemilihan tahap mengikuti B2B, dengan kategori SAFE, WARNING, CRITICAL,
  dan OVER SLA. Untuk tiket selesai, waktu berhenti memakai `status_date`, atau
  `resolve_date` jika tidak tersedia. Waktu berhenti yang hilang ditandai,
  bukan diganti waktu sekarang. Nomor service di Excel disimpan sebagai teks.
- Tujuan pengiriman memakai binding `ffg_groups` yang ACTIVE. Tiket dikelompokkan
  per branch berdasarkan workzone pada pemetaan MongoDB existing; bot memakai
  ZONEBOT branch tersebut. `FFG_GROUP_TYPE` tidak digunakan lagi. Tiket tanpa pemetaan dicatat
  dan tidak dikirim ke grup sembarang. Laporan dilewati jika sinkronisasi sumber
  terlalu lama, default 10 menit. Laporan kosong tidak dikirim.

## Pencegahan pengiriman ganda

### Tes manual melalui japri bot

- `/tesffgremin`: langsung mengirim laporan OPEN + SLA tanpa Excel.
- `/tesffgalltiket`: langsung mengirim rekap tiket hari ini beserta Excel.

Kedua command hanya diterima melalui japri. Hasil dikirim ke semua grup/topik
FFG ACTIVE, sesuai branch masing-masing, dan ringkasan keberhasilan dibalas
di japri. Tes tetap memakai data asli dan pemeriksaan kesegaran sinkronisasi.
Jadwal otomatis tidak berubah. Setiap command memiliki kunci pengiriman manual
berdasarkan bot, chat, dan ID pesan; record UNKNOWN pada jadwal tidak menghalangi
tes baru. Pemrosesan ulang pesan command yang sama tidak menggandakan kiriman.

Console dan `ffg_deliveries` mencatat `report_type`, `trigger`, branch, tujuan,
`failed_stage`, `error_code`, `sent_messages`, `message_ids`, dan `attachment_sent`.
Jika tersedia, `retry_after` Telegram juga disimpan, tanpa retry otomatis.
Error dan pencatatan tidak menampilkan token, URI koneksi, atau objek request.

Setiap tujuan dan periode memiliki kunci pengiriman unik. Status SENDING atau
UNKNOWN setelah proses berhenti atau pengiriman sebagian tidak dicoba ulang
secara otomatis. Periksa pesan Telegram sebelum menghapus kunci pengiriman
secara manual untuk mengizinkan percobaan ulang pada periode yang sama.
Periode berikutnya berdiri sendiri; sistem tidak menjamin pengiriman tepat satu
kali pada seluruh kemungkinan gangguan.

## Pengujian lokal

Dari folder `bot_12Agustus`, jalankan:

```bash
npm run test:ffg
```

Pengujian menggunakan data contoh dan simulasi, tanpa koneksi produksi,
pemanggilan Apps Script, atau pengiriman Telegram. Excel diperiksa dengan
membuat lalu membaca kembali isinya secara lokal.

## Batasan

Tiket sebelum aktivasi FFG Python tidak diperiksa otomatis. Pekerjaan background
yang hilang atau gagal setelah seluruh percobaan memerlukan pemulihan manual.
Hasil matching disimpan per incident; perubahan spreadsheet memerlukan aturan
pemeriksaan ulang yang belum diterapkan. Tiket CLOSE tidak disinkronkan ulang,
sehingga pembukaan kembali tidak terdeteksi. Sinkronisasi tidak memperbaiki
tanggal sumber yang keliru atau validator yang belum memperbarui status INSERA.
