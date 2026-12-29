# Aturan Keamanan & Perlindungan Data Website BPS PPU

Repositori ini melayani antarmuka portal informasi publik BPS Kabupaten Penajam Paser Utara (bpsppu.com). Seluruh agen AI Antigravity yang bekerja pada proyek ini wajib mematuhi panduan berikut:

## 1. Perlindungan Kredensial & Secrets
- Dilarang menaruh kunci API, token portal webapi BPS, atau password database di dalam kode frontend statis (`index.html`, JavaScript publik).
- Seluruh rahasia wajib dimuat via backend environment variables dan diabaikan oleh `.gitignore`.

## 2. Kepatuhan Data Pribadi (UU PDP)
- Halaman portal hanya menampilkan data agregat publik (BRS, publikasi statistik, tabel dinamis agregat tingkat desa/kecamatan/kabupaten).
- Dilarang mempublikasikan tabel atau data mikro yang memuat identitas responden individu (nama, NIK, kontak, alamat rumah).
- Gunakan skill `personal-data-guard` untuk memindai berkas sebelum deploy.

## 3. Layanan Portal & Integrasi Lintas Subdomain (`*.bpsppu.com`)
- Layanan utama yang ditonjolkan pada `bpsppu.com` adalah **Halo BPSPPU** (`https://halo.bpsppu.com`) dan **Allstats Desk** (`https://searchengine.bpsppu.com`).
- Pertahankan sinkronisasi tema terang/gelap lewat cookie `bpsppu_theme` (`Domain=.bpsppu.com; SameSite=Lax`, plus `; Secure` di HTTPS) serta parameter `?source=bpsppu&theme=light|dark` dan header `Referrer-Policy: strict-origin-when-cross-origin`.
- Web API BPS hanya boleh diakses via backend `server.js` / `lib/bps-client.js`; `public/` dilarang memuat `webapi.bps.go.id`, `"Web API BPS"`, `BPS_API_KEY`, maupun karakter em dash.
- `server.js` boleh membaca fallback **khusus** `BPS_API_KEY` dari `../website-bps/.env.local` via `allowedKeys` tanpa mengimpor kunci lain (`GEMINI_API_KEY`, dll.).
- Untuk Domain `6409`, `/list/model/indicators` mengembalikan `list-not-available` sehingga fallback variabel terkurasi (`347, 35, 163, 182, 160`; hindari `329`) dan pemecahan parameter `th` maksimal `2` ID per request `/list/model/data` wajib dipertahankan.

## 4. Kaidah Antarmuka Hero & Liquid Glass CSS
- Pertahankan keseimbangan desain Allstats Desk (*Aurora Prompt Card*, palet `#f6f7f9`/`#0b0f17`, akordeon/kartu *Quiet Matte* `16px`) yang dipadukan dengan wallpaper foto PPU full-bleed dan navbar transparan `56px` di `y = 0` (`logo-bps-white.png` / `logo-bps-black.png`).
- Jangan menaruh `text-shadow` pada judul hero; jaga keterbacaan lewat `.hero-scrim`.
- Transisi pudar bagian bawah hero ke kanvas harus berada di luar `100svh` awal (buffer ekstra di bawah `.hero-viewport`) dengan kurva gradien multi-stop agar tampilan pertama bebas blur bawah dan bebas pita garis.
- Saat memasang rim/glow aurora di balik panel kaca transparan Liquid Glass, wajib isolasi area dalam dengan `mask-composite: exclude` (`-webkit-mask-composite: xor`) supaya pendar aurora tetap berada di tepi luar dan tidak bocor ke dalam form.
