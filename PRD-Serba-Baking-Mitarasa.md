# PRD — Sistem Inventaris & Kasir "Serba Baking Mitarasa"

> Dokumen ini adalah brief lengkap untuk AI/developer. Bangun aplikasi sesuai dokumen ini. Jika ada hal yang ambigu, pilih opsi paling sederhana dan catat asumsinya di README.

---

## 1. Ringkasan

**Serba Baking Mitarasa** adalah toko bahan kue (tepung, gula, mentega, cokelat, pewarna, cetakan, loyang, kemasan, dll). Pemilik kesulitan mencatat barang masuk dan keluar secara manual.

**Solusi:** aplikasi web ringan (PWA) di mana **semua barang di-scan** saat masuk dan saat dijual, sehingga stok terupdate otomatis tanpa pencatatan manual.

### Tujuan
1. Barang masuk dan keluar tercatat otomatis lewat scan barcode.
2. Stok selalu akurat dan bisa dilacak riwayatnya.
3. Ringan, cepat di HP murah, tetap jalan walau internet mati.
4. Pemilik tahu stok menipis dan barang hampir kadaluarsa.

### Bukan tujuan (versi 1)
- Toko online / marketplace
- Akuntansi lengkap (jurnal, pajak)
- Multi-cabang

---

## 2. Pengguna

| Peran | Hak akses |
|---|---|
| **Pemilik** | Semua fitur, laporan laba, harga beli, pengaturan, hapus/koreksi data |
| **Kasir/Staf** | Scan masuk, kasir penjualan, lihat stok. Tidak bisa lihat harga beli/laba, tidak bisa koreksi stok bebas |

Jumlah pengguna kecil (1-5 orang). Perangkat utama: **HP Android** dan/atau laptop kasir.

---

## 3. Karakteristik Khusus Toko Bahan Kue (penting)

1. **Dua jenis barang:**
   - **Berbarcode pabrik** (mentega kemasan, cokelat, pewarna, dll): langsung scan.
   - **Curah/repack** (tepung, gula, bubuk per kg/gram): perlu **label barcode buatan sendiri**.
2. **Satuan bertingkat:** beli per karung/dus, jual per kg/pcs/gram. Perlu konversi satuan (mis. 1 karung = 25 kg).
3. **Kadaluarsa penting:** bahan kue punya expired. Perlu pencatatan **batch + tanggal kadaluarsa** dan prinsip **FIFO/FEFO** (yang expired lebih dulu keluar lebih dulu).
4. **Harga bisa berubah-ubah** (bahan pokok). Simpan harga beli per penerimaan, bukan satu harga tetap.
5. **Pelanggan** campuran: umum dan langganan (pembuat kue/reseller) yang mungkin dapat harga grosir atau kasbon.

---

## 4. Tech Stack (ringan)

| Lapisan | Pilihan |
|---|---|
| Frontend | **Preact + Vite + TypeScript**, Tailwind CSS (atau CSS ringan) |
| Bentuk | **PWA** (installable, offline-first, service worker) |
| Scan kamera | `BarcodeDetector` API, fallback `@zxing/browser` |
| Scan alat | Scanner USB/Bluetooth (mode keyboard) lewat input yang selalu fokus |
| Penyimpanan lokal | IndexedDB via **Dexie** |
| Backend | **Supabase** (Postgres + Auth) *atau* Hono + SQLite |
| Sinkronisasi | Antrean transaksi offline lalu kirim saat online |
| Cetak label | Generate barcode (`JsBarcode`), cetak via browser (PDF/printer label) |
| Hosting | Vercel/Netlify/Cloudflare Pages (frontend) |

**Target performa:** bundle awal < 150 KB gzip, halaman scan siap < 2 detik di HP kelas menengah-bawah.

---

## 5. Prinsip Desain

- **Stock ledger:** stok BUKAN satu angka yang diedit. Stok = total semua pergerakan (masuk +, keluar −, koreksi ±). Semua perubahan tercatat dengan siapa, kapan, alasan.
- **Mobile-first**, tombol besar, bisa dipakai satu tangan.
- **Feedback scan jelas:** bunyi "bip" + getar + warna hijau (sukses) / merah (gagal).
- **Scan beruntun:** kamera/scanner tetap aktif setelah scan, tidak perlu tekan tombol berulang.
- **Offline-first:** semua scan tetap tersimpan walau internet mati.

---

## 6. Fitur & Menu

### 6.1 Dashboard
- Omzet & laba hari ini / bulan ini (laba hanya Pemilik)
- Daftar **stok menipis** (di bawah stok minimum)
- Daftar **hampir kadaluarsa** (mis. ≤ 30 hari) dan **sudah kadaluarsa**
- Barang terlaris 7/30 hari
- Status sinkronisasi (online/offline, jumlah antrean)

### 6.2 Barang Masuk (Penerimaan)
- Pilih supplier (opsional), nomor faktur, tanggal
- **Mode scan beruntun:** scan barang → otomatis tambah baris
- Tiap baris: jumlah, satuan, harga beli, **tanggal kadaluarsa/batch**
- Jika barcode **belum terdaftar** → muncul form cepat tambah barang baru (nama, satuan, harga jual) lalu lanjut scan
- Simpan sebagai satu dokumen penerimaan → stok bertambah
- Opsi cetak label barcode untuk barang baru/curah

### 6.3 Kasir / Barang Keluar
- **Mode scan beruntun** → keranjang
- Scan berulang = qty +1; bisa ketik qty manual
- Barang timbang/curah: input berat atau jumlah
- Pilih pelanggan (umum/langganan), harga eceran/grosir otomatis
- Diskon (nominal/persen), catatan
- Pembayaran: **Tunai, QRIS (manual konfirmasi), Transfer, Kasbon/utang**
- Hitung kembalian, simpan transaksi, **cetak/bagikan struk** (PDF/WhatsApp)
- Stok berkurang otomatis dengan aturan **FEFO** (batch expired terdekat dulu)
- **Retur penjualan** (stok kembali, dengan alasan)
- Beri peringatan jika stok tidak cukup (boleh lanjut jika Pemilik mengizinkan)

### 6.4 Data Barang
- Field: nama, SKU, **barcode**, kategori, merek, satuan dasar, satuan lain + konversi, harga beli terakhir, harga jual eceran, harga grosir, stok minimum, foto (opsional), status aktif
- Satu barang bisa punya **lebih dari satu barcode**
- **Generate & cetak label barcode** (single / banyak sekaligus, ukuran label dapat dipilih)
- Import/Export **CSV/Excel**
- Pencarian cepat (nama/barcode/SKU)

### 6.5 Stok
- Daftar stok saat ini (per barang, per batch, tanggal kadaluarsa)
- **Kartu stok:** riwayat masuk/keluar/koreksi per barang
- **Stok opname:** scan hitung fisik → sistem tampilkan selisih → Pemilik menyetujui penyesuaian
- **Penyesuaian stok:** rusak, hilang, kadaluarsa, sampel — alasan **wajib**
- Filter: stok menipis, hampir expired, stok nol

### 6.6 Supplier & Pelanggan
- Data kontak, catatan
- Riwayat pembelian/penjualan
- **Hutang ke supplier** dan **piutang (kasbon) pelanggan**: catat pembayaran cicilan, sisa utang

### 6.7 Laporan
- Penjualan harian/mingguan/bulanan
- Laba kotor (penjualan − HPP)
- Barang masuk & keluar per periode
- Nilai persediaan (stok × harga beli)
- Barang terlaris dan barang tidak laku (dead stock)
- Laporan kadaluarsa/kerugian
- Export **PDF & Excel**

### 6.8 Pengaturan
- Profil toko (nama: **Serba Baking Mitarasa**, alamat, kontak, logo, footer struk)
- Pengguna & peran
- Satuan & kategori
- Ambang "hampir kadaluarsa" (default 30 hari)
- Pengaturan printer/struk, ukuran label
- **Backup & restore** (export database), backup otomatis harian jika memakai server

---

## 7. Model Data (skema awal, Postgres/SQLite)

```sql
-- Pengguna
users(id, name, email, role /* owner|staff */, active, created_at)

-- Master
categories(id, name)
units(id, name)                       -- kg, gram, pcs, karung, dus, liter
products(
  id, sku, name, category_id, brand,
  base_unit_id,                       -- satuan dasar stok
  buy_price_last, sell_price, wholesale_price,
  min_stock, track_expiry boolean, active, photo_url, created_at
)
product_barcodes(id, product_id, barcode UNIQUE, unit_id, qty_per_scan DEFAULT 1)
product_units(id, product_id, unit_id, factor_to_base)  -- 1 karung = 25 kg

suppliers(id, name, phone, address, note)
customers(id, name, phone, address, type /* umum|langganan|reseller */, note)

-- Penerimaan barang masuk
receipts(id, supplier_id, invoice_no, received_at, total, paid, note, created_by)
receipt_items(id, receipt_id, product_id, unit_id, qty, qty_base, buy_price, batch_no, expiry_date)

-- Batch stok (untuk FEFO)
stock_batches(id, product_id, batch_no, expiry_date, qty_remaining_base, buy_price, receipt_item_id)

-- Penjualan
sales(
  id, invoice_no, customer_id, sold_at, subtotal, discount, total,
  payment_method, paid_amount, change_amount, status /* paid|debt|void */,
  note, created_by
)
sale_items(id, sale_id, product_id, unit_id, qty, qty_base, sell_price, cogs, batch_id)

-- Buku besar stok (SUMBER KEBENARAN stok)
stock_movements(
  id, product_id, batch_id, type /* in|out|adjust|return_in|return_out|opname */,
  qty_base,            -- positif masuk, negatif keluar
  ref_type, ref_id,    -- receipt/sale/adjustment/opname
  reason, created_by, created_at, synced boolean
)

-- Opname
stock_opnames(id, date, status /* draft|approved */, approved_by)
stock_opname_items(id, opname_id, product_id, system_qty, counted_qty, diff)

-- Utang/piutang
debts(id, party_type /* supplier|customer */, party_id, ref_type, ref_id, amount, paid, due_date)
debt_payments(id, debt_id, amount, paid_at, method, note)

-- Pengaturan & audit
settings(key, value)
audit_logs(id, user_id, action, entity, entity_id, detail, created_at)
```

**Aturan penting:**
- Stok saat ini = `SUM(stock_movements.qty_base)` per produk (boleh di-cache di kolom turunan, tapi ledger tetap sumber kebenaran).
- Penjualan memotong batch dengan **FEFO**; `cogs` diambil dari `buy_price` batch.
- Semua tabel transaksi punya `id` unik (UUID) agar aman disinkron dari perangkat offline.

---

## 8. Alur Utama

### 8.1 Scan barang masuk
1. Buka **Barang Masuk** → pilih supplier/faktur
2. Scan barcode
   - Terdaftar → baris muncul, isi qty, harga beli, expired
   - Belum terdaftar → form cepat produk baru → lanjut
3. Ulangi sampai selesai → **Simpan** → stok bertambah, batch dibuat
4. (Opsional) cetak label untuk barang curah/baru

### 8.2 Penjualan
1. Buka **Kasir** → scan barang beruntun
2. Atur qty/diskon/pelanggan
3. Pilih pembayaran → **Bayar** → stok berkurang (FEFO), struk dibuat
4. Jika offline: transaksi masuk antrean lokal, sinkron otomatis saat online

### 8.3 Barang curah (tepung/gula)
1. Daftarkan produk dengan satuan dasar (kg/gram)
2. Cetak label barcode produk tersebut
3. Saat repack, tempel label; kasir scan label + isi berat/jumlah

### 8.4 Stok opname
1. Mulai opname → scan semua barang fisik
2. Sistem hitung selisih vs stok sistem
3. Pemilik tinjau → setujui → dibuat `stock_movements` tipe `opname`

---

## 9. Kebutuhan Non-Fungsional

- **Offline-first:** scan, kasir, dan penerimaan harus berfungsi tanpa internet; sinkron otomatis, dengan penanganan konflik (server menerima semua event karena sifatnya append-only).
- **Performa:** respon scan < 300 ms; daftar produk besar memakai pagination/virtual list.
- **Keamanan:** login wajib, peran dibatasi, harga beli dan laba hanya Pemilik, audit log untuk koreksi stok/void.
- **Integritas data:** transaksi atomik; tidak boleh menghapus transaksi (gunakan status `void` + alasan).
- **Backup:** export database kapan saja; backup otomatis jika server.
- **Aksesibilitas:** tombol ≥ 44 px, kontras baik, bahasa **Indonesia**.
- **Kompatibilitas:** Chrome Android (utama), Chrome/Edge desktop.

---

## 10. Struktur Proyek yang Diharapkan

```
serba-baking-mitarasa/
├─ src/
│  ├─ pages/          # dashboard, kasir, masuk, barang, stok, laporan, pengaturan
│  ├─ components/     # Scanner, CartItem, BarcodeLabel, dll
│  ├─ lib/            # db (Dexie), sync, fefo, format, auth
│  ├─ stores/         # state ringan
│  └─ main.tsx
├─ public/            # manifest.webmanifest, ikon PWA
├─ supabase/ (atau server/)   # schema.sql, policies/endpoint
└─ README.md
```

---

## 11. Roadmap

**Fase 1 — MVP (prioritas)**
- Login & peran, data barang + barcode, scan barang masuk, kasir scan, stok saat ini + kartu stok, laporan harian, PWA dasar

**Fase 2**
- Offline penuh + sinkronisasi, batch & kadaluarsa (FEFO), stok opname, cetak label barcode, stok menipis, retur

**Fase 3**
- Supplier/pelanggan, hutang-piutang, harga grosir, dashboard lengkap, export Excel/PDF, backup otomatis

---

## 12. Kriteria Penerimaan (Acceptance Criteria)

- [ ] Scan barang terdaftar menambah baris di Barang Masuk/Kasir dalam < 1 detik
- [ ] Barcode tidak dikenal memunculkan form tambah barang cepat
- [ ] Stok akurat: penjumlahan ledger = stok yang tampil
- [ ] Penjualan memotong batch dengan expired terdekat lebih dulu
- [ ] Semua fitur scan/kasir jalan saat internet mati dan tersinkron saat online
- [ ] Staf tidak dapat melihat harga beli/laba dan tidak dapat koreksi stok tanpa Pemilik
- [ ] Setiap koreksi/void tercatat di audit log dengan alasan
- [ ] Label barcode bisa dicetak untuk barang curah
- [ ] Notifikasi stok menipis dan hampir kadaluarsa tampil di dashboard
- [ ] Aplikasi bisa di-install di HP (PWA) dan responsif di layar kecil

---

## 13. Instruksi untuk AI Pembangun

1. Mulai dari **Fase 1**; jangan membuat fitur Fase 2-3 sebelum Fase 1 berjalan.
2. Tulis kode TypeScript yang bersih, komponen kecil, tanpa library berat.
3. Buat `schema.sql` lengkap dan seed data contoh (10-20 produk bahan kue).
4. Sediakan README: cara install, jalankan, deploy, dan asumsi yang diambil.
5. Semua teks antarmuka dalam **Bahasa Indonesia**.
6. Setelah tiap fase, sebutkan apa yang sudah selesai dan apa yang menyusul.

---

**Nama aplikasi:** Serba Baking Mitarasa
**Versi dokumen:** 1.0
