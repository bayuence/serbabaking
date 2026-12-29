import fs from 'node:fs';
import path from 'node:path';

function loadEnv() {
  const env = {};
  for (const fname of ['.env', '.env.production']) {
    const p = path.resolve(process.cwd(), fname);
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      let val = m[2].trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!(m[1] in env)) env[m[1]] = val;
    }
  }
  return env;
}

const TABLES = [
  'categories',
  'units',
  'suppliers',
  'customers',
  'products',
  'product_barcodes',
  'product_units',
  'receipts',
  'receipt_items',
  'stock_batches',
  'sales',
  'sale_items',
  'stock_movements',
  'audit_logs',
  'settings',
];

async function main() {
  const env = loadEnv();
  const supaUrl = env.VITE_SUPABASE_URL;
  const supaKey = env.VITE_SUPABASE_ANON_KEY;
  const targetApi = process.env.MYSQL_API_URL || 'https://serbabaking.donattour.com/api/index.php';

  if (!supaUrl || !supaKey) {
    throw new Error('VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY tidak ditemukan di .env');
  }

  console.log('1. Inisialisasi tabel MySQL di:', targetApi);
  const initRes = await fetch(`${targetApi}?action=init`);
  const initJson = await initRes.json();
  if (!initRes.ok || initJson.error) {
    throw new Error('Gagal init schema MySQL: ' + (initJson?.error?.message || initRes.status));
  }
  console.log('   OK:', initJson.data?.message || 'Schema siap');

  console.log('2. Menyalin data dari Supabase ke MySQL...');
  for (const table of TABLES) {
    let allRows = [];
    let offset = 0;
    const pageSize = 1000;
    while (true) {
      const r = await fetch(`${supaUrl}/rest/v1/${table}?select=*&limit=${pageSize}&offset=${offset}`, {
        headers: {
          apikey: supaKey,
          Authorization: `Bearer ${supaKey}`,
        },
      });
      if (!r.ok) {
        throw new Error(`Gagal baca ${table} dari Supabase: HTTP ${r.status}`);
      }
      const chunk = await r.json();
      allRows = allRows.concat(chunk);
      if (chunk.length < pageSize) break;
      offset += pageSize;
    }

    if (allRows.length === 0) {
      console.log(`   - ${table}: 0 baris (dilewati)`);
      continue;
    }

    // Upload dalam batch 200 baris
    for (let i = 0; i < allRows.length; i += 200) {
      const batch = allRows.slice(i, i + 200);
      const upRes = await fetch(targetApi, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'upsert',
          table,
          rows: batch,
        }),
      });
      const upJson = await upRes.json();
      if (!upRes.ok || upJson.error) {
        throw new Error(`Gagal upsert ${table}: ${upJson?.error?.message || upRes.status}`);
      }
    }
    console.log(`   - ${table}: ${allRows.length} baris berhasil disalin`);
  }

  console.log('SELESAI! Semua data Supabase sudah tersalin ke MySQL hosting.');
}

main().catch((err) => {
  console.error('ERROR:', err.message);
  process.exit(1);
});
