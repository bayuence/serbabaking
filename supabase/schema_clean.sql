-- =============================================================
-- SCHEMA DATABASE SERBA BAKING MITARASA
-- Jalankan di: Supabase Dashboard > SQL Editor > New Query
-- CATATAN: Tidak ada data produk/transaksi dummy.
-- Data nyata diinput dari aplikasi oleh karyawan/pemilik.
-- =============================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ─────────────────────────────────────────────────────────────
-- 1. MASTER DATA
-- ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS categories (
  id   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT UNIQUE NOT NULL
);

CREATE TABLE IF NOT EXISTS units (
  id   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT UNIQUE NOT NULL
);

-- ─────────────────────────────────────────────────────────────
-- 2. PRODUK
-- ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS products (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sku              TEXT UNIQUE NOT NULL,
  name             TEXT NOT NULL,
  category_id      UUID REFERENCES categories(id) ON DELETE SET NULL,
  brand            TEXT NOT NULL DEFAULT '',
  base_unit_id     UUID NOT NULL REFERENCES units(id),
  buy_price_last   NUMERIC(14, 2) NOT NULL DEFAULT 0,
  sell_price       NUMERIC(14, 2) NOT NULL DEFAULT 0,
  wholesale_price  NUMERIC(14, 2) NOT NULL DEFAULT 0,
  min_stock        NUMERIC(14, 3) NOT NULL DEFAULT 5,
  track_expiry     BOOLEAN NOT NULL DEFAULT TRUE,
  active           BOOLEAN NOT NULL DEFAULT TRUE,
  photo_url        TEXT NOT NULL DEFAULT '',
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Multi-barcode per produk (satu produk bisa punya beberapa barcode satuan)
CREATE TABLE IF NOT EXISTS product_barcodes (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id   UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  barcode      TEXT UNIQUE NOT NULL,
  unit_id      UUID NOT NULL REFERENCES units(id),
  qty_per_scan NUMERIC(14, 3) NOT NULL DEFAULT 1
);

-- Konversi satuan bertingkat (mis. 1 karung = 25 kg)
CREATE TABLE IF NOT EXISTS product_units (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id     UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  unit_id        UUID NOT NULL REFERENCES units(id),
  factor_to_base NUMERIC(14, 4) NOT NULL DEFAULT 1,
  UNIQUE (product_id, unit_id)
);

-- ─────────────────────────────────────────────────────────────
-- 3. SUPPLIER & PELANGGAN
-- ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS suppliers (
  id      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name    TEXT NOT NULL,
  phone   TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  note    TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS customers (
  id      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name    TEXT NOT NULL,
  phone   TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  type    TEXT NOT NULL DEFAULT 'umum' CHECK (type IN ('umum', 'langganan', 'reseller')),
  note    TEXT NOT NULL DEFAULT ''
);

-- ─────────────────────────────────────────────────────────────
-- 4. BARANG MASUK (PENERIMAAN)
-- ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS receipts (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id  UUID REFERENCES suppliers(id) ON DELETE SET NULL,
  invoice_no   TEXT NOT NULL,
  received_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  total        NUMERIC(14, 2) NOT NULL DEFAULT 0,
  paid         NUMERIC(14, 2) NOT NULL DEFAULT 0,
  note         TEXT NOT NULL DEFAULT '',
  created_by   TEXT NOT NULL DEFAULT ''   -- presensi user id (UUID as text)
);

CREATE TABLE IF NOT EXISTS receipt_items (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_id   UUID NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
  product_id   UUID NOT NULL REFERENCES products(id),
  unit_id      UUID NOT NULL REFERENCES units(id),
  qty          NUMERIC(14, 3) NOT NULL,
  qty_base     NUMERIC(14, 3) NOT NULL,
  buy_price    NUMERIC(14, 2) NOT NULL,
  batch_no     TEXT NOT NULL DEFAULT '',
  expiry_date  DATE
);

-- ─────────────────────────────────────────────────────────────
-- 5. STOK (BATCH FEFO)
-- ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS stock_batches (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id         UUID NOT NULL REFERENCES products(id),
  batch_no           TEXT NOT NULL DEFAULT '',
  expiry_date        DATE,
  qty_remaining_base NUMERIC(14, 3) NOT NULL DEFAULT 0,
  buy_price          NUMERIC(14, 2) NOT NULL DEFAULT 0,
  receipt_item_id    UUID REFERENCES receipt_items(id) ON DELETE SET NULL
);

-- Buku besar pergerakan stok (sumber kebenaran stok = SUM qty_base per product)
CREATE TABLE IF NOT EXISTS stock_movements (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id  UUID NOT NULL REFERENCES products(id),
  batch_id    UUID REFERENCES stock_batches(id) ON DELETE SET NULL,
  type        TEXT NOT NULL CHECK (type IN ('in', 'out', 'adjust', 'return_in', 'return_out', 'opname')),
  qty_base    NUMERIC(14, 3) NOT NULL,
  ref_type    TEXT NOT NULL,  -- 'receipt' | 'sale' | 'adjust' | 'opname'
  ref_id      TEXT NOT NULL,  -- ID dokumen terkait
  reason      TEXT NOT NULL DEFAULT '',
  created_by  TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  synced      BOOLEAN NOT NULL DEFAULT TRUE
);

-- ─────────────────────────────────────────────────────────────
-- 6. PENJUALAN (KASIR)
-- ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS sales (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_no      TEXT UNIQUE NOT NULL,
  customer_id     UUID REFERENCES customers(id) ON DELETE SET NULL,
  sold_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  subtotal        NUMERIC(14, 2) NOT NULL DEFAULT 0,
  discount        NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total           NUMERIC(14, 2) NOT NULL DEFAULT 0,
  payment_method  TEXT NOT NULL DEFAULT 'tunai' CHECK (payment_method IN ('tunai', 'qris', 'transfer', 'kasbon')),
  paid_amount     NUMERIC(14, 2) NOT NULL DEFAULT 0,
  change_amount   NUMERIC(14, 2) NOT NULL DEFAULT 0,
  status          TEXT NOT NULL DEFAULT 'paid' CHECK (status IN ('paid', 'debt', 'void')),
  note            TEXT NOT NULL DEFAULT '',
  created_by      TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS sale_items (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id     UUID NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  product_id  UUID NOT NULL REFERENCES products(id),
  unit_id     UUID NOT NULL REFERENCES units(id),
  qty         NUMERIC(14, 3) NOT NULL,
  qty_base    NUMERIC(14, 3) NOT NULL,
  sell_price  NUMERIC(14, 2) NOT NULL,
  cogs        NUMERIC(14, 2) NOT NULL DEFAULT 0,
  batch_id    UUID REFERENCES stock_batches(id) ON DELETE SET NULL
);

-- ─────────────────────────────────────────────────────────────
-- 7. STOK OPNAME
-- ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS stock_opnames (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  date        DATE NOT NULL DEFAULT CURRENT_DATE,
  status      TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved')),
  approved_by TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS stock_opname_items (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  opname_id   UUID NOT NULL REFERENCES stock_opnames(id) ON DELETE CASCADE,
  product_id  UUID NOT NULL REFERENCES products(id),
  system_qty  NUMERIC(14, 3) NOT NULL,
  counted_qty NUMERIC(14, 3) NOT NULL,
  diff        NUMERIC(14, 3) NOT NULL
);

-- ─────────────────────────────────────────────────────────────
-- 8. UTANG & PIUTANG
-- ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS debts (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  party_type  TEXT NOT NULL CHECK (party_type IN ('supplier', 'customer')),
  party_id    UUID NOT NULL,
  ref_type    TEXT NOT NULL,
  ref_id      UUID NOT NULL,
  amount      NUMERIC(14, 2) NOT NULL,
  paid        NUMERIC(14, 2) NOT NULL DEFAULT 0,
  due_date    DATE
);

CREATE TABLE IF NOT EXISTS debt_payments (
  id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  debt_id  UUID NOT NULL REFERENCES debts(id) ON DELETE CASCADE,
  amount   NUMERIC(14, 2) NOT NULL,
  paid_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  method   TEXT NOT NULL DEFAULT 'tunai',
  note     TEXT NOT NULL DEFAULT ''
);

-- ─────────────────────────────────────────────────────────────
-- 9. PENGATURAN & AUDIT LOG
-- ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    TEXT NOT NULL DEFAULT '',
  action     TEXT NOT NULL,
  entity     TEXT NOT NULL,
  entity_id  TEXT NOT NULL DEFAULT '',
  detail     TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ─────────────────────────────────────────────────────────────
-- 10. INDEKS PERFORMA
-- ─────────────────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_products_active        ON products(active);
CREATE INDEX IF NOT EXISTS idx_products_category      ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_product_barcodes_code  ON product_barcodes(barcode);
CREATE INDEX IF NOT EXISTS idx_stock_movements_prod   ON stock_movements(product_id, created_at);
CREATE INDEX IF NOT EXISTS idx_stock_batches_prod_exp ON stock_batches(product_id, expiry_date);
CREATE INDEX IF NOT EXISTS idx_sales_sold_at          ON sales(sold_at);
CREATE INDEX IF NOT EXISTS idx_sales_status           ON sales(status);
CREATE INDEX IF NOT EXISTS idx_sale_items_sale        ON sale_items(sale_id);
CREATE INDEX IF NOT EXISTS idx_receipt_items_receipt  ON receipt_items(receipt_id);

-- ─────────────────────────────────────────────────────────────
-- 11. MASTER DATA AWAL (REAL — bukan dummy)
-- Hanya kategori, satuan, dan pengaturan toko
-- Produk & transaksi diinput dari aplikasi
-- ─────────────────────────────────────────────────────────────

INSERT INTO categories (name) VALUES
  ('Tepung & Gula'),
  ('Mentega & Margarin'),
  ('Cokelat & Susu'),
  ('Pengembang & Pewarna'),
  ('Alat & Kemasan')
ON CONFLICT (name) DO NOTHING;

INSERT INTO units (name) VALUES
  ('kg'),
  ('gram'),
  ('ons'),
  ('pcs'),
  ('karung'),
  ('dus'),
  ('liter'),
  ('ml'),
  ('lusin'),
  ('pack'),
  ('botol'),
  ('sachet')
ON CONFLICT (name) DO NOTHING;

INSERT INTO settings (key, value) VALUES
  ('store_name',         'Serba Baking Mitarasa'),
  ('store_address',      ''),
  ('store_phone',        ''),
  ('receipt_footer',     'Terima kasih telah berbelanja di Serba Baking Mitarasa'),
  ('expiry_warning_days','30'),
  ('currency',           'IDR'),
  ('tax_percent',        '0')
ON CONFLICT (key) DO NOTHING;
