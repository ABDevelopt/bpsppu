# Portal BPS Kabupaten Penajam Paser Utara (bpsppu.com)

Aplikasi web portal resmi Ekosistem Digital Statistik BPS Kabupaten Penajam Paser Utara yang dibangun dengan **Node.js** dan **Express.js**, terintegrasi dengan Google Looker Studio Dashboard serta layanan AI BPS.

## Fitur Utama

- **Dashboard Statistik Interaktif**: Sematan (*embed*) Looker Studio dengan teknik *smart deferred lazy loading*, *skeleton loader*, dan tombol *reload*.
- **Insight Statistik Lintas Sektor**: Menampilkan indikator strategis (IPM, TPT, PDRB, Kemiskinan, Ketahanan Pangan, dsb).
- **Integrasi Ekosistem AI**: Tautan ke Chatbot AI BPS dan Layanan Halo BPS (WhatsApp).
- **Modern SVG Icons**: Menggantikan emoji standar dengan icon vektor berkualitas tinggi.
- **Server Express.js**: Menyajikan aset statis berkinerja tinggi dengan endpoint monitoring `/health`.

## Persyaratan Sistem

- Node.js versi 18 ke atas (disarankan v20+)
- npm (Node Package Manager)

## Panduan Instalasi & Menjalankan

1. **Instal dependensi**:
   ```bash
   npm install
   ```

2. **Jalankan aplikasi (Mode Produksi)**:
   ```bash
   npm start
   ```

3. **Jalankan aplikasi (Mode Pengembangan)**:
   ```bash
   npm run dev
   ```

4. Akses aplikasi melalui browser di [http://localhost:3000](http://localhost:3000).

## Struktur Direktori

```text
bpsppu.com/
├── public/              # Aset statis & halaman frontend
│   └── index.html       # Halaman utama portal BPS PPU
├── server.js            # Server aplikasi Express.js
├── package.json         # Konfigurasi dependensi & script Node.js
├── .gitignore           # File dan folder yang diabaikan oleh Git
└── README.md            # Dokumentasi proyek
```
