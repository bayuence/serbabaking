# Serba Baking Mitarasa

Sistem inventaris, kasir (FEFO), dan manajemen stok berbasis PWA (offline-first) untuk toko bahan kue **Serba Baking Mitarasa**.

## Fitur Utama
- **Login Karyawan (Presensi SSO)**: Autentikasi terpusat menggunakan nama karyawan dan tanggal lahir dari database Presensi.
- **Kasir & Barcode**: Scan kamera (`BarcodeDetector` / `@zxing/browser`) atau scanner USB/Bluetooth, pengurangan stok otomatis FEFO (First Expired, First Out), dan cetak struk.
- **Barang Masuk & Batch**: Pencatatan penerimaan barang beserta nomor batch dan tanggal kedaluwarsa.
- **Data Barang & Label**: Manajemen produk, multi-satuan, multi-barcode, dan cetak label barcode (`JsBarcode`).
- **Stok & Kartu Stok**: Perhitungan stok berbasis buku besar (`stock_movements`) dengan riwayat pergerakan dan koreksi stok (khusus Admin/Pemilik).
- **Laporan**: Ringkasan omzet, laba kotor, nilai persediaan, dan void transaksi.

## Tech Stack
- **Frontend**: Preact, TypeScript, Vite, Tailwind CSS v4
- **Offline Storage**: IndexedDB (Dexie)
- **Backend & Sync**: Supabase (PostgreSQL)

## Menjalankan Proyek
```bash
npm install
npm run dev      # development
npm run build    # production build
npm test         # unit test
```

## Sinkronisasi Database
Skema database berada di `supabase/schema_clean.sql`. Untuk push skema ke Supabase:
```bash
node scripts/db-push.mjs
```
