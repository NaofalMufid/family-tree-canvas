# Family Tree Canvas

![Architecture](https://img.shields.io/badge/architecture-zero--backend%20%7C%20local--first-059669)
![Privacy](https://img.shields.io/badge/privacy-100%25%20client--side-2563eb)
![PWA](https://img.shields.io/badge/PWA-offline--ready-7c3aed)
![Hosting](https://img.shields.io/badge/hosting-static%20web-f48120)

Family Tree Canvas adalah aplikasi web berbasis *infinite canvas* untuk menyusun,
memvisualisasikan, dan mencadangkan silsilah keluarga. Aplikasi berjalan sebagai
static web: tidak memiliki backend aplikasi, database pusat, atau proses data di
server milik pengembang.

Data silsilah dan foto diproses di browser pengguna. Integrasi Google Drive
bersifat opsional dan, ketika digunakan, berkomunikasi langsung dari browser ke
Google API atas tindakan eksplisit pengguna.

## Fitur

- Kanvas interaktif dengan pan, zoom, drag kartu, dan reset viewport.
- Penambahan anggota hanya dari kartu yang sudah ada (tambah orang tua,
  pasangan, atau anak), mengikuti [aturan silsilah](#aturan-silsilah).
- Status pernikahan per pasangan: menikah, cerai, atau cerai mati.
- Penyuntingan data anggota langsung pada kartu.
- Auto-layout untuk merapikan hierarki keluarga.
- Kompresi foto profil di browser hingga maksimal `200 × 200` piksel.
- Quick Search dengan `Ctrl+K` atau `Cmd+K` dan fokus otomatis ke kartu.
- Auto-save lokal menggunakan IndexedDB dengan fallback localStorage.
- Export dan import JSON, termasuk enkripsi opsional berbasis password.
- Status hidup/wafat per anggota: klik label "Hidup"/"Wafat" pada kartu. Kartu
  anggota yang sudah wafat tampil abu-abu (juga pada export PNG).
- Export dan import CSV untuk Excel / Google Sheets (lihat format CSV di bawah).
- Validasi import: file JSON atau CSV yang melanggar aturan silsilah ditolak
  seluruhnya, daftar lengkap error ditampilkan (dapat disalin), dan silsilah
  saat ini tidak berubah.
- PBKDF2 SHA-256 dan AES-GCM 256-bit melalui Web Crypto API.
- Export keseluruhan pohon sebagai PNG HD.
- Integrasi Google Drive opsional menggunakan OAuth, Google Picker, dan Drive
  REST API v3.
- Progressive Web App yang dapat dipasang dan digunakan kembali saat offline.

## Aturan silsilah

Aturan ini menjaga garis keturunan tetap jelas. Semua aturan berada di
[`assets/js/family-rules.js`](./assets/js/family-rules.js) dan dipakai bersama
oleh tombol kartu, pengubah gender, menu status pernikahan, validasi import,
dan pemeriksaan data tersimpan. Penjelasan lengkap tersedia di
[`docs/FAMILY_RULES.md`](./docs/FAMILY_RULES.md).

| Aturan | Keterangan |
| --- | --- |
| Gender | Hanya laki-laki atau perempuan. Anggota tanpa gender (termasuk data lama bernilai `neutral`) ditandai "Pilih gender", dan relasinya tidak dapat ditambah sebelum gender dipilih. |
| Orang tua | Maksimal 2: satu ayah dan satu ibu. Tombol "Tambah orang tua" nonaktif jika sudah ada 2. |
| Pasangan | Harus berbeda gender. Perempuan maksimal **1** pasangan aktif. Laki-laki maksimal **4** pasangan aktif. |
| Status pernikahan | `married` (menikah), `divorced` (cerai), atau `widowed` (cerai mati). Hanya `married` yang dihitung dalam batas pasangan, sehingga perempuan dapat menikah lagi setelah status pasangannya cerai atau cerai mati. |
| Keturunan | Tidak boleh ada lingkaran (seseorang menjadi leluhurnya sendiri), relasi ke diri sendiri, atau relasi pasangan ganda antara dua orang yang sama. |

Perilaku pada kartu:

- **Tambah orang tua:** orang tua pertama dibuat sebagai ayah. Orang tua kedua
  otomatis berlawanan gender dengan yang pertama. Jika orang tua pertama sudah
  punya pasangan dengan gender itu, aplikasi menawarkan untuk menghubungkan
  pasangan tersebut.
- **Tambah pasangan:** gender pasangan baru otomatis berlawanan. Tombol nonaktif
  jika batas pasangan aktif sudah tercapai.
- **Tambah anak:** anak dari laki-laki yang memiliki lebih dari satu istri
  (termasuk mantan istri) meminta pilihan ibu, termasuk opsi "Ibu tidak
  diketahui".
- **Status pernikahan:** klik garis pasangan untuk mengubah status atau
  menghapus hubungan. Garis cerai tampil putus-putus, dan garis cerai mati
  tampil pudar.
- **Ganti gender** ditolak jika melanggar aturan, misalnya laki-laki dengan
  2 istri diubah menjadi perempuan.
- Pohon selalu berisi minimal satu orang, sehingga anggota terakhir tidak dapat
  dihapus.
- Tombol yang ditolak aturan tampil redup, dengan tooltip berisi alasannya.

### Format CSV

Kolom: `id, name, gender, years, role, father_id, mother_id, spouse_id, spouse_status, deceased`.
Hanya `id` dan `name` yang wajib. Pemisah `,` atau `;` dikenali otomatis.

- `gender`: `male`/`female` (juga `L`, `P`, `Laki-laki`, `Perempuan`). Kosong
  berarti belum dipilih; kartu menampilkan tanda "Pilih gender".
- `father_id`, `mother_id`, `spouse_id` merujuk ke `id` baris lain. Id yang
  tidak ada di file adalah error.
- `spouse_status` berlaku untuk pasangan `spouse_id` pada baris itu:
  `married`, `divorced`, atau `widowed`. Kosong berarti `married`; nilai lain
  adalah error. Jika `spouse_id` kosong, `spouse_status` diabaikan.
- `deceased`: `yes`/`no` (juga `ya`, `tidak`, `wafat`, `hidup`). Kosong berarti
  dilihat dari `years`: dua tahun seperti `1948 - 2021` berarti sudah wafat.
- Satu baris hanya memuat satu pasangan. Untuk laki-laki dengan beberapa istri,
  isi `spouse_id` di baris tiap istri dengan id suaminya. Export memakai cara
  yang sama. Jika suatu pasangan tetap tidak muat, export menambah baris
  dengan `id` yang sama dan `name` kosong yang hanya berisi relasi tambahan.
- Nilai yang diawali `=`, `+`, `-`, atau `@` diekspor dengan awalan `'` agar
  tidak dijalankan sebagai rumus; awalan itu dibuang lagi saat import.

Data lama di penyimpanan browser yang melanggar aturan tetap dimuat. Daftar
masalahnya ditampilkan sekali, dan penambahan relasi pada anggota terkait
diblokir sampai masalahnya diperbaiki.

## Arsitektur dan alur data

```text
Interaksi pengguna
       │
       ├── Edit silsilah / foto / relasi
       │        └── IndexedDB → fallback localStorage
       │
       ├── Export JSON
       │        ├── JSON biasa → file lokal
       │        └── PBKDF2 + AES-GCM → file terenkripsi
       │
       ├── Google Drive (opsional)
       │        ├── GIS OAuth token disimpan sementara di memori
       │        ├── Google Picker memilih file
       │        └── Browser ↔ Google Drive REST API
       │
       └── PWA
                └── Service worker → cache aset aplikasi
```

| Area | Implementasi |
| --- | --- |
| UI dan graph engine | HTML, Tailwind CSS (dikompilasi), CSS, dan JavaScript browser |
| Penyimpanan utama | IndexedDB |
| Fallback penyimpanan | localStorage |
| Enkripsi cadangan | Web Crypto API: PBKDF2 SHA-256 + AES-GCM 256-bit |
| Google Drive | Google Identity Services, Picker API, dan Drive REST API v3 |
| Izin Google Drive | `https://www.googleapis.com/auth/drive.file` |
| Offline | Web App Manifest dan vanilla service worker |
| Hosting | Static hosting, termasuk Cloudflare Pages |

Token OAuth Google hanya disimpan di memori halaman. ID dan nama file Drive yang
sedang terhubung disimpan di browser agar fitur Quick Sync dapat dilanjutkan
setelah reload. Service worker tidak menyimpan response Google API atau request
yang memakai header otorisasi.

Informasi selengkapnya tersedia di [Kebijakan Privasi](./privacy.html).

## Struktur proyek

```text
family-tree-canvas/
├── assets/
│   ├── README.md                 # Peta tanggung jawab aset dan urutan script
│   ├── css/
│   │   ├── app.css               # Style khusus kanvas, kartu, dan animasi
│   │   ├── tailwind.input.css    # Sumber build Tailwind
│   │   └── tailwind.css          # Hasil build Tailwind (di-commit)
│   ├── vendor/
│   │   └── lucide-1.88.0.min.js  # Lucide Icons (self-hosted, versi tetap)
│   └── js/
│       ├── google-config.js       # Konfigurasi browser Google API
│       ├── app-core.js            # State, storage, graph, render, foto, layout
│       ├── family-rules.js        # Aturan relasi keluarga (fungsi murni)
│       ├── data-transfer.js       # Import/export JSON & CSV, validasi, enkripsi
│       ├── google-drive.js        # OAuth, Picker, dan operasi Drive
│       ├── ui-interactions.js     # Search, pan/zoom, toolbar, inisialisasi
│       ├── pwa.js                 # Registrasi PWA dan status jaringan
│       └── privacy.js             # Pengalih bahasa halaman privasi
├── index.html                     # Struktur UI aplikasi
├── docs/
│   ├── FAMILY_RULES.md            # Aturan silsilah, perilaku UI, dan validasi import
│   └── SECURITY_AUDIT_REPORT.md   # Laporan audit keamanan
├── privacy.html                   # Kebijakan privasi dan Google API disclosure
├── manifest.json                  # Web App Manifest
├── sw.js                          # Service worker dan strategi cache
├── icon.svg                       # Ikon aplikasi
├── _headers                       # Header keamanan (CSP, dll.) untuk Cloudflare
├── tailwind.config.js             # Tema dan sumber kelas Tailwind
├── package.json                   # Script build CSS
├── .gitignore
└── README.md
```

Proyek tidak memakai bundler. Urutan script lokal di `index.html` penting karena
file JavaScript berbagi browser global yang sama. Penjelasan setiap file tersedia
di [`assets/README.md`](./assets/README.md).

## Persyaratan

Untuk menjalankan fitur utama:

- Browser modern yang mendukung IndexedDB, Web Crypto API, service worker, dan
  JavaScript modern.
- Static HTTP server lokal. Membuka `index.html` melalui `file://` tidak cukup
  untuk service worker dan OAuth Google.
- Koneksi internet pada kunjungan awal karena Google Fonts dan library Google
  dimuat dari CDN. Tailwind CSS dan Lucide di-host bersama aplikasi.

Untuk fitur Google Drive, dibutuhkan project Google Cloud dengan:

- Google Drive API aktif.
- Google Picker API aktif.
- OAuth consent screen yang telah dikonfigurasi.
- OAuth Client ID bertipe **Web application**.
- Browser API key.

Database dan server backend tidak diperlukan. Node.js dan npm hanya diperlukan
untuk membangun ulang `assets/css/tailwind.css` (lihat
[Membangun ulang Tailwind CSS](#membangun-ulang-tailwind-css)).

## Menjalankan secara lokal

Clone repository dan masuk ke direktorinya:

```bash
git clone <repository-url>
cd family-tree-canvas
```

Jalankan salah satu static server berikut.

Dengan Python:

```bash
python3 -m http.server 8000
```

Atau dengan PHP:

```bash
php -S localhost:8000
```

Buka `http://localhost:8000` di browser.

Untuk menguji PWA atau perubahan service worker:

1. Buka DevTools → Application → Service Workers.
2. Pastikan `sw.js` terdaftar dan aktif.
3. Reload sekali saat online agar cache terbaru terpasang.
4. Aktifkan mode Offline pada DevTools, lalu reload.

Jika cache lama masih digunakan setelah mengubah service worker, naikkan nilai
`CACHE_NAME` di `sw.js`.

## Membangun ulang Tailwind CSS

Kelas Tailwind dikompilasi menjadi `assets/css/tailwind.css`, dan file hasilnya
ikut di-commit sehingga hosting tidak memerlukan proses build. Jalankan ulang
build setiap kali menambah atau mengubah kelas Tailwind di `index.html` atau
`assets/js/*.js`:

```bash
npm install
npm run build:css
```

Tema (font dan shadow) diatur di `tailwind.config.js`.

## Mengaktifkan Google Drive

Fitur lain tetap dapat digunakan tanpa konfigurasi Google Drive.

1. Buat atau pilih project di Google Cloud Console.
2. Aktifkan **Google Drive API** dan **Google Picker API**.
3. Konfigurasikan OAuth consent screen dan tambahkan scope:

   ```text
   https://www.googleapis.com/auth/drive.file
   ```

4. Buat OAuth Client ID bertipe **Web application**.
5. Tambahkan authorized JavaScript origins, misalnya:

   ```text
   http://localhost:8000
   https://domain-production-anda.example
   ```

6. Buat Browser API key. Batasi key berdasarkan HTTP referrer dan API yang
   diperlukan.
7. Isi konfigurasi di [`assets/js/google-config.js`](./assets/js/google-config.js):

   ```js
   const GOOGLE_CLIENT_ID = "YOUR_CLIENT_ID.apps.googleusercontent.com";
   const GOOGLE_API_KEY = "YOUR_BROWSER_API_KEY";
   const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
   ```

Browser API key bukan secret karena dikirim ke browser dan dapat dilihat oleh
pengguna. Keamanannya harus berasal dari pembatasan HTTP referrer, pembatasan API,
dan OAuth authorized origins di Google Cloud Console. Jangan memakai service
account key atau client secret pada repository ini.

## Deploy ke Cloudflare Pages

Repository ini dapat dipublikasikan sebagai static site tanpa proses build.

| Pengaturan | Nilai |
| --- | --- |
| Framework preset | `None` |
| Build command | Kosong |
| Build output directory | `.` (root repository) |

Setelah domain production aktif:

1. Tambahkan origin HTTPS production ke OAuth Client ID.
2. Tambahkan domain tersebut ke HTTP referrer restriction pada Browser API key.
3. Pastikan `privacy.html` dapat diakses secara publik.
4. Uji login, Picker, Save, Open, PATCH/Quick Sync, dan file terenkripsi.

## Alur pengembangan

Saat menambah atau mengubah fitur:

1. Tempatkan perubahan pada file sesuai tanggung jawabnya.
2. Hindari menambahkan data keluarga asli atau file backup ke repository.
3. Jika menambah atau mengubah kelas Tailwind, jalankan `npm run build:css`
   dan commit `assets/css/tailwind.css`.
4. Jika menambah aset yang wajib tersedia offline, masukkan path-nya ke
   `CORE_ASSETS` pada `sw.js`.
5. Naikkan `CACHE_NAME` ketika isi cache aplikasi berubah.
6. Uji desktop dan mobile, khususnya toolbar, pan/zoom, modal, dan dropdown.
7. Uji aplikasi dalam keadaan online dan offline.

Checklist minimum sebelum mengirim perubahan:

- Tambah (dari kartu), edit, drag, dan hapus anggota tetap berfungsi.
- Relasi orang tua, pasangan, dan anak tetap tergambar, termasuk gaya garis
  status pernikahan.
- Aturan silsilah tetap berlaku: orang tua ketiga, pasangan aktif kedua untuk
  perempuan, dan pasangan aktif kelima untuk laki-laki ditolak.
- Auto-save lokal serta reload state berhasil.
- Pan/zoom tidak memicu indikator perubahan data.
- Export/import JSON biasa dan terenkripsi berhasil.
- Import file yang melanggar aturan ditolak dengan daftar error; export CSV lalu
  import ulang menghasilkan struktur yang sama.
- Export PNG berhasil.
- Quick Search dan shortcut keyboard berhasil.
- Google Drive Save, Open, dan Quick Sync berhasil jika konfigurasi tersedia.
- Tidak ada error baru pada console browser.
- Tidak ada elemen UI yang saling menutupi pada mobile dan laptop.

## Berkontribusi

Kontribusi berupa perbaikan bug, peningkatan aksesibilitas, optimasi performa,
penyempurnaan dokumentasi, dan fitur baru sangat diterima.

1. Fork repository.
2. Buat branch dengan nama yang jelas:

   ```bash
   git checkout -b fix/mobile-toolbar
   ```

3. Lakukan perubahan dengan scope kecil dan fokus.
4. Jalankan checklist pengujian di atas.
5. Commit dengan pesan yang menjelaskan hasil perubahan:

   ```bash
   git commit -m "fix: prevent mobile toolbar overlap"
   ```

6. Push branch dan buka Pull Request.

Dalam Pull Request, sertakan:

- Ringkasan masalah dan solusi.
- Langkah pengujian.
- Screenshot atau rekaman untuk perubahan UI.
- Catatan dampak pada storage, privasi, OAuth, atau service worker jika ada.

Jangan memasukkan data silsilah nyata, token OAuth, client secret, service account
key, atau file backup pengguna ke issue maupun Pull Request.

## Privasi dan keamanan

- Aplikasi tidak mempunyai backend aplikasi atau database pusat.
- Data lokal tidak dikirim otomatis ke pengembang.
- Google Drive hanya digunakan saat pengguna memilih Save/Open/Sync.
- Password dan kunci enkripsi tidak dikirim ke server aplikasi.
- Kehilangan password file terenkripsi tidak dapat dipulihkan oleh pengembang.
- Temuan keamanan sebaiknya dilaporkan secara privat melalui kontak yang tertera
  pada [`privacy.html`](./privacy.html), bukan bersama data pengguna pada issue
  publik.
