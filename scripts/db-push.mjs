import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

// Baca .env secara manual tanpa perlu dotenv
const envPath = path.join(rootDir, '.env');
const envContent = fs.readFileSync(envPath, 'utf-8');
const envVars = {};
for (const line of envContent.split(/\r?\n/)) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) continue;
  const idx = trimmed.indexOf('=');
  if (idx > 0) {
    envVars[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim();
  }
}

const databaseUrl = envVars.DATABASE_URL;
if (!databaseUrl) {
  console.error('DATABASE_URL tidak ditemukan di .env');
  process.exit(1);
}

const schemaPath = path.join(rootDir, 'supabase', 'schema_clean.sql');
const schemaSql = fs.readFileSync(schemaPath, 'utf-8');

const rlsSql = `
-- Aktifkan RLS di semua tabel operasional
ALTER TABLE categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE units ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_barcodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE receipt_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE sale_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_opnames ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_opname_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE debts ENABLE ROW LEVEL SECURITY;
ALTER TABLE debt_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  t TEXT;
  tables TEXT[] := ARRAY[
    'categories', 'units', 'products', 'product_barcodes', 'product_units',
    'suppliers', 'customers', 'receipts', 'receipt_items', 'stock_batches',
    'stock_movements', 'sales', 'sale_items', 'stock_opnames', 'stock_opname_items',
    'debts', 'debt_payments', 'settings', 'audit_logs'
  ];
BEGIN
  FOREACH t IN ARRAY tables LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = t AND policyname = 'allow_all_anon'
    ) THEN
      EXECUTE format('CREATE POLICY "allow_all_anon" ON %I FOR ALL TO anon USING (true) WITH CHECK (true);', t);
    END IF;
  END LOOP;
END $$;
`;

const client = new pg.Client({
  connectionString: databaseUrl,
  ssl: { rejectUnauthorized: false },
});

async function main() {
  console.log('Menghubungkan ke Supabase PostgreSQL...');
  await client.connect();
  console.log('Terhubung! Menjalankan schema_clean.sql...');
  await client.query(schemaSql);
  console.log('Schema & master data berhasil dibuat.');
  console.log('Mengaktifkan RLS & policy...');
  await client.query(rlsSql);
  console.log('RLS & policy berhasil diaktifkan.');

  const res = await client.query(`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public'
    ORDER BY tablename;
  `);
  console.log(`Total tabel di public schema (${res.rowCount}):`, res.rows.map((r) => r.tablename).join(', '));
}

main()
  .catch((err) => {
    console.error('Gagal push database:', err.message);
    process.exit(1);
  })
  .finally(() => client.end());
