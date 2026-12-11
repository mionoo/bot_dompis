# bot_12Agustus

Bot Telegram (Telegraf) untuk operasional tiket/teknisi: registrasi naker (binding NIK ↔ akun Telegram), setup grup (ORDER/REPORT/KAWAL/B2B/HD), reminder TTR terjadwal.

## Menjalankan proyek

```bash
npm install
cp .env.example .env   # lalu isi nilai sebenarnya di .env
npm run dev             # nodemon, auto-restart saat file berubah
# atau
npm start                # node biasa, untuk production
```

Lihat `.env.example` untuk daftar lengkap env var yang dibutuhkan (Mongo, 4 token bot Telegram, dst).

## Struktur proyek

```
index.js                 # entrypoint: Express app, koneksi DB, load adapter bot, jaring pengaman error
adapters/telegram.js      # setup 4 instance Telegraf (Assist1/2/3/AssistSuramadu), wiring session + error handler
core/
  dispatcher.js           # routing semua command & flow teks per chat
  groupSetupSession.js    # state sementara (in-memory) untuk wizard /set di grup
  privateFlowSession.js   # state sementara (in-memory) untuk flow /start & /register di chat pribadi
  globalSender.js         # kirim pesan lintas-bot berdasarkan zona
  botLogic.js             # fallback reply generik (halo, /help)
modules/                  # satu folder per domain (auth, naker, branch, ttr, ttrb2b, ttrHD, ttrOfficer,
                          #   ploting, segmentasiTiket, group)
models/                   # schema Mongoose
routers/webhook.js        # route Express /webhook/aplikasilain
scripts/                  # utility satu-kali yang dijalankan manual (bukan bagian dari server):
                          #   tambahnaker.js (import CSV)
_archive/                 # file lama yang sudah tidak dipakai (backup/duplikat), disimpan agar tidak hilang,
                          # tapi tidak lagi di-require oleh kode manapun. Riwayat lengkap ada di git log.
```

## Empat bot, satu kode

Ada 4 token bot Telegram (`Assist1`, `Assist2`, `Assist3`, `AssistSuramadu`) yang menjalankan **kode yang sama persis** — pemisahannya berdasarkan alokasi branch/zona (lihat `modules/branch/branch.data.js` → `BOT_ALLOCATION`). Kalau user registrasi lewat bot yang salah untuk branch-nya, bot akan mengarahkan ke bot yang benar.

## Penanganan error (penting untuk stabilitas)

Sebelumnya **tidak ada** `bot.catch()` yang didaftarkan, dan `bot.launch()` dipanggil tanpa `.catch()`. Efeknya: satu error yang tidak tertangani di salah satu handler tombol (klik pilih posisi/branch/service area, dsb) bisa jadi *unhandled promise rejection* di level proses Node, yang **mematikan keempat bot sekaligus**. Ini sudah diperbaiki:

- Setiap instance bot sekarang punya `bot.catch(...)` global (di `adapters/telegram.js`) yang menangkap error dari *semua* jenis update (teks maupun tombol), me-reset sesi yang sedang error, dan mengirim notifikasi ke admin — tanpa mematikan proses.
- `bot.launch()` dibungkus `.catch()` per bot, jadi kalau satu token bermasalah, bot lain tetap jalan.
- `index.js` punya jaring pengaman tambahan (`process.on('unhandledRejection'/'uncaughtException')`) untuk error di luar alur Telegram, supaya selalu ter-log jelas.

Karena tidak ada proses manager (pm2/systemd) yang terdeteksi di server saat ini, sangat disarankan menjalankan bot ini di belakang salah satu dari itu di production, supaya kalau suatu saat proses tetap berhenti (mis. karena kehabisan memori), ia otomatis restart.

## Keterbatasan yang perlu diketahui

- **Sesi in-memory**: state wizard (`/set` di grup, `/start`/`/register` di chat pribadi) disimpan di memory proses (Map/objek biasa), bukan Redis/DB. Restart proses = semua progres user yang sedang di tengah flow hilang. Untuk skala kecil ini biasanya tidak masalah, tapi kalau proses sering restart, pertimbangkan pindah ke session store eksternal.
- Kalau user mengetik teks biasa padahal bot sedang menunggu klik tombol (mis. saat pilih posisi/branch), bot sekarang **selalu membalas** mengarahkan untuk pakai tombol atau `/cancel` — sebelumnya bot diam total sampai sesi expired (15 menit), yang terlihat seperti bot stuck.

## Riwayat perubahan

Riwayat lengkap perubahan (termasuk kode asli sebelum dirapikan) ada di `git log`. Commit pertama (`chore: baseline snapshot...`) adalah kondisi kode sebelum sesi cleanup ini, jadi bisa dibandingkan kapan saja dengan `git diff <hash-baseline> HEAD`.

## Menghapus binding grup/topik

Admin grup dapat menjalankan `/hapusgrup` tanpa argumen di grup/topik tujuan.
Semua binding ORDER/REPORT/KAWAL untuk ID grup dan topik tersebut dihapus.
Di grup biasa hanya binding grup tersebut; di luar topik forum hanya binding
utama, tanpa menghapus topik lain. Mendukung mention bot. Untuk mendaftarkan
kembali gunakan `/set`. Binding GAMAS/B2B/HD/FFG tidak diubah.


## Command pada grup dengan beberapa bot

Pada grup/supergrup, gunakan akhiran username bot agar hanya bot tujuan yang
memproses command, termasuk ketika dikirim pada topik. Contoh:

```text
/setgrup@Assist_SuraMadu_bot
/monHD_SURABAYA@Assist_SuraMadu_bot
/ttrb2b_SURABAYA@Assist_SuraMadu_bot
/help@Assist_SuraMadu_bot
```

`/setgrup` adalah alias `/set`. Bot lain mengabaikan command yang bukan untuknya
sebelum pemeriksaan sesi atau database. Akhiran username tidak dimasukkan ke
nama branch. Command tanpa mention pada grup diabaikan untuk mencegah semua bot
ikut terpicu. Pada japri, command tanpa mention tetap berfungsi.

Aturan ini berlaku untuk command setup, binding, penghapusan binding, bantuan,
dan laporan manual. Pembatasan asli tetap berlaku: command khusus japri tidak
menjadi command grup hanya karena diberi mention. Command dikenal tidak dianggap
sebagai masukan NIK/nama ketika sesi registrasi aktif. Callback tombol tetap
memakai mekanisme existing.

### Edit profil naker

Semua level dapat memakai `/editnaker` lewat japri setelah binding Telegram.
Opsional: `/editnaker <NIK>` untuk memilih profil milik akun yang sama.
Pilih branch dan service area melalui tombol, lalu tekan **Simpan** atau **Batal**.
Pilihan branch mengikuti alokasi bot dan service area mengikuti branch terpilih.
Sesi berlaku 15 menit dan juga dapat dibatalkan dengan /cancel. Hanya BRANCH
dan SERVICE_AREA yang dapat diubah. NIK, nama, level, dan binding tetap.

## Laporan tanpa event DOMPIS

Integrasi event DOMPIS dan pengiriman evidence telah dihapus. TTR dan Ploting
tidak membaca event teknisi atau menampilkan flagging teknisi. Ploting tidak lagi
menyaring tiket berdasarkan status penugasan teknisi; filter wilayah, status,
dan perhitungan SLA tetap berlaku. Koleksi MongoDB historis dan file evidence
tidak dihapus.

## Integrasi yang dibersihkan

Laporan memakai MongoDB dan tidak lagi memerlukan integrasi Google Sheets.
Registrasi NIK dan binding Telegram tetap aktif; alur registrasi nama lama
telah dihapus. Utility manual dan file credential lokal tetap dipertahankan.

Jalankan seluruh tes lokal dengan `npm test`. Tes memakai simulasi tanpa
koneksi database produksi atau pengiriman Telegram.

## Piloting MongoDB

Sumber tiket permanen adalah `piloting_tickets` pada MONGO_URI. MongoDB harus
berjalan sebagai replica set. Downloader/validator memakai database yang sama.
`all_tickets` lama tidak lagi dibaca dan tidak dihapus. Scheduler hanya boleh
membersihkan data turunan `segment_tickets`; rebuild segmentasi memakai transaksi.
Worker `ffg:worker` tetap proses terpisah, sekarang membaca MongoDB langsung.
Baca [panduan MongoDB](docs/MONGODB.md) sebelum deployment.
