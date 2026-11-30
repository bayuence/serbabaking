# Serba Baking Mitarasa - Sistem Inventaris & Kasir (PWA)

Aplikasi web ringan (PWA) offline-first untuk pencatatan stok masuk, kasir penjualan dengan aturan FEFO (First Expired, First Out), kartu stok berbasis buku besar (stock ledger), serta cetak label barcode untuk toko bahan kue **Serba Baking Mitarasa**.

## Tech Stack

- **Frontend**: Preact + Vite + TypeScript
- **Styling**: Tailwind CSS v4
- **Penyimpanan Lokal**: IndexedDB via Dexie (offline-first)
- **Scan Barcode**: `BarcodeDetector` API dengan fallback `@zxing/browser`, serta dukungan scanner USB/Bluetooth (keyboard wedge)
- **Cetak Label**: `JsBarcode` + browser print
- **Skema Backend**: PostgreSQL / Supabase (`supabase/schema.sql`)

## Cara Install & Menjalankan

1. Pastikan Node.js (versi 18+) sudah terpasang.
2. Install dependensi:
   ```bash
   npm install
   ```
3. Jalankan mode pengembangan:
   ```bash
   npm run dev
   ```
4. Build untuk produksi (sekaligus cek TypeScript):
   ```bash
   npm run build
   ```
5. Jalankan unit test:
   ```bash
   npm test
   ```

## Akun Demo Bawaan

Saat aplikasi pertama kali dibuka, data contoh (15 produk bahan kue, kategori, satuan, barcode, dan batch stok awal) otomatis dibuat di IndexedDB.

- **Pemilik** (`pemilik@mitarasa.id`) — PIN: `1234` (akses penuh: harga beli, laba kotor, koreksi stok, void transaksi)
- **Kasir/Staf** (`kasir@mitarasa.id`) — PIN: `1234` (kasir, barang masuk, cek stok, cetak label; tidak dapat melihat harga beli/laba atau mengoreksi stok)

## Cara Deploy

Aplikasi frontend bersifat statis setelah di-build (`dist/`). Anda dapat men-deploy folder `dist/` ke:
- Vercel (`vercel --prod`)
- Netlify (`netlify deploy --prod --dir=dist`)
- Cloudflare Pages

Untuk sinkronisasi multi-perangkat ke Supabase, jalankan isi file `supabase/schema.sql` pada SQL Editor proyek Supabase Anda.

## Asumsi yang Diambil (Fase 1 MVP)

1. **Offline-first lokal terlebih dahulu**: Seluruh transaksi berjalan langsung pada IndexedDB (`Dexie`) agar kasir dan scan tetap bekerja tanpa internet maupun konfigurasi backend awal. Kolom `synced` pada `stock_movements` disiapkan untuk antrean sinkronisasi ke Supabase pada fase berikutnya.
2. **Autentikasi PIN sederhana**: Login menggunakan pilihan akun + PIN lokal agar cepat digunakan di HP kasir saat offline.
3. **Tanpa emotikon**: Seluruh antarmuka menggunakan ikon SVG bersih dan teks Bahasa Indonesia sesuai instruksi.
4. **Cakupan Fase 1**: Mencakup Login & peran, Dashboard ringkasan, Kasir (scan beruntun, FEFO, struk), Barang Masuk (scan beruntun, tambah barang cepat, batch & expired), Data Barang & Cetak Label Barcode, Stok & Kartu Stok (termasuk koreksi stok Pemilik), dan Laporan Penjualan harian (termasuk Void Pemilik).
