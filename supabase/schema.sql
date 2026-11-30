-- Skema Database Sistem Inventaris & Kasir "Serba Baking Mitarasa"
-- Kompatibel dengan PostgreSQL / Supabase

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Pengguna
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'staff')),
  pin TEXT NOT NULL DEFAULT '1234',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Master Kategori & Satuan
CREATE TABLE IF NOT EXISTS categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT UNIQUE NOT NULL
);

CREATE TABLE IF NOT EXISTS units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT UNIQUE NOT NULL
);

-- Produk
CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sku TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  category_id UUID REFERENCES categories(id),
  brand TEXT DEFAULT '',
  base_unit_id UUID NOT NULL REFERENCES units(id),
  buy_price_last NUMERIC(14, 2) NOT NULL DEFAULT 0,
  sell_price NUMERIC(14, 2) NOT NULL DEFAULT 0,
  wholesale_price NUMERIC(14, 2) NOT NULL DEFAULT 0,
  min_stock NUMERIC(14, 3) NOT NULL DEFAULT 5,
  track_expiry BOOLEAN NOT NULL DEFAULT TRUE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  photo_url TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Multi-barcode per produk
CREATE TABLE IF NOT EXISTS product_barcodes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  barcode TEXT UNIQUE NOT NULL,
  unit_id UUID NOT NULL REFERENCES units(id),
  qty_per_scan NUMERIC(14, 3) NOT NULL DEFAULT 1
);

-- Konversi satuan bertingkat (mis. 1 karung = 25 kg)
CREATE TABLE IF NOT EXISTS product_units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  unit_id UUID NOT NULL REFERENCES units(id),
  factor_to_base NUMERIC(14, 4) NOT NULL DEFAULT 1
);

-- Supplier & Pelanggan
CREATE TABLE IF NOT EXISTS suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  phone TEXT DEFAULT '',
  address TEXT DEFAULT '',
  note TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  phone TEXT DEFAULT '',
  address TEXT DEFAULT '',
  type TEXT NOT NULL DEFAULT 'umum' CHECK (type IN ('umum', 'langganan', 'reseller')),
  note TEXT DEFAULT ''
);

-- Penerimaan Barang Masuk
CREATE TABLE IF NOT EXISTS receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id UUID REFERENCES suppliers(id),
  invoice_no TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  total NUMERIC(14, 2) NOT NULL DEFAULT 0,
  paid NUMERIC(14, 2) NOT NULL DEFAULT 0,
  note TEXT DEFAULT '',
  created_by UUID REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS receipt_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_id UUID NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id),
  unit_id UUID NOT NULL REFERENCES units(id),
  qty NUMERIC(14, 3) NOT NULL,
  qty_base NUMERIC(14, 3) NOT NULL,
  buy_price NUMERIC(14, 2) NOT NULL,
  batch_no TEXT DEFAULT '',
  expiry_date DATE
);

-- Batch Stok (untuk FEFO)
CREATE TABLE IF NOT EXISTS stock_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id),
  batch_no TEXT DEFAULT '',
  expiry_date DATE,
  qty_remaining_base NUMERIC(14, 3) NOT NULL DEFAULT 0,
  buy_price NUMERIC(14, 2) NOT NULL DEFAULT 0,
  receipt_item_id UUID REFERENCES receipt_items(id)
);

-- Penjualan
CREATE TABLE IF NOT EXISTS sales (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_no TEXT UNIQUE NOT NULL,
  customer_id UUID REFERENCES customers(id),
  sold_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  subtotal NUMERIC(14, 2) NOT NULL DEFAULT 0,
  discount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total NUMERIC(14, 2) NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL DEFAULT 'tunai',
  paid_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  change_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'paid' CHECK (status IN ('paid', 'debt', 'void')),
  note TEXT DEFAULT '',
  created_by UUID REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS sale_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id UUID NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id),
  unit_id UUID NOT NULL REFERENCES units(id),
  qty NUMERIC(14, 3) NOT NULL,
  qty_base NUMERIC(14, 3) NOT NULL,
  sell_price NUMERIC(14, 2) NOT NULL,
  cogs NUMERIC(14, 2) NOT NULL DEFAULT 0,
  batch_id UUID REFERENCES stock_batches(id)
);

-- Buku Besar Stok (Sumber Kebenaran Stok)
CREATE TABLE IF NOT EXISTS stock_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id),
  batch_id UUID REFERENCES stock_batches(id),
  type TEXT NOT NULL CHECK (type IN ('in', 'out', 'adjust', 'return_in', 'return_out', 'opname')),
  qty_base NUMERIC(14, 3) NOT NULL,
  ref_type TEXT NOT NULL,
  ref_id UUID NOT NULL,
  reason TEXT DEFAULT '',
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  synced BOOLEAN NOT NULL DEFAULT TRUE
);

-- Stok Opname
CREATE TABLE IF NOT EXISTS stock_opnames (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  date DATE NOT NULL DEFAULT CURRENT_DATE,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved')),
  approved_by UUID REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS stock_opname_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  opname_id UUID NOT NULL REFERENCES stock_opnames(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id),
  system_qty NUMERIC(14, 3) NOT NULL,
  counted_qty NUMERIC(14, 3) NOT NULL,
  diff NUMERIC(14, 3) NOT NULL
);

-- Utang / Piutang
CREATE TABLE IF NOT EXISTS debts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  party_type TEXT NOT NULL CHECK (party_type IN ('supplier', 'customer')),
  party_id UUID NOT NULL,
  ref_type TEXT NOT NULL,
  ref_id UUID NOT NULL,
  amount NUMERIC(14, 2) NOT NULL,
  paid NUMERIC(14, 2) NOT NULL DEFAULT 0,
  due_date DATE
);

CREATE TABLE IF NOT EXISTS debt_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  debt_id UUID NOT NULL REFERENCES debts(id) ON DELETE CASCADE,
  amount NUMERIC(14, 2) NOT NULL,
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  method TEXT NOT NULL DEFAULT 'tunai',
  note TEXT DEFAULT ''
);

-- Pengaturan & Audit Log
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id),
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id UUID,
  detail TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indeks untuk performa query
CREATE INDEX IF NOT EXISTS idx_stock_movements_product ON stock_movements(product_id);
CREATE INDEX IF NOT EXISTS idx_stock_batches_product_expiry ON stock_batches(product_id, expiry_date);
CREATE INDEX IF NOT EXISTS idx_product_barcodes_barcode ON product_barcodes(barcode);
CREATE INDEX IF NOT EXISTS idx_sales_sold_at ON sales(sold_at);

-- Seed Data Awal
INSERT INTO categories (id, name) VALUES
  ('10000000-0000-0000-0000-000000000001', 'Tepung & Gula'),
  ('10000000-0000-0000-0000-000000000002', 'Mentega & Margarin'),
  ('10000000-0000-0000-0000-000000000003', 'Cokelat & Susu'),
  ('10000000-0000-0000-0000-000000000004', 'Pengembang & Pewarna'),
  ('10000000-0000-0000-0000-000000000005', 'Alat & Kemasan')
ON CONFLICT DO NOTHING;

INSERT INTO units (id, name) VALUES
  ('20000000-0000-0000-0000-000000000001', 'kg'),
  ('20000000-0000-0000-0000-000000000002', 'gram'),
  ('20000000-0000-0000-0000-000000000003', 'pcs'),
  ('20000000-0000-0000-0000-000000000004', 'karung'),
  ('20000000-0000-0000-0000-000000000005', 'dus'),
  ('20000000-0000-0000-0000-000000000006', 'liter')
ON CONFLICT DO NOTHING;

INSERT INTO users (id, name, email, role, pin, active) VALUES
  ('30000000-0000-0000-0000-000000000001', 'Pemilik Toko', 'pemilik@mitarasa.id', 'owner', '1234', TRUE),
  ('30000000-0000-0000-0000-000000000002', 'Kasir Staf', 'kasir@mitarasa.id', 'staff', '1234', TRUE)
ON CONFLICT DO NOTHING;

INSERT INTO settings (key, value) VALUES
  ('store_name', 'Serba Baking Mitarasa'),
  ('store_address', 'Jl. Raya Kue No. 18'),
  ('store_phone', '0812-3456-7890'),
  ('receipt_footer', 'Terima kasih telah berbelanja di Serba Baking Mitarasa'),
  ('expiry_warning_days', '30')
ON CONFLICT (key) DO NOTHING;
