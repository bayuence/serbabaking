/**
 * seed.ts
 * Hanya mengisi master data minimal saat pertama kali app dibuka:
 * - Kategori produk
 * - Satuan
 * - Pengaturan toko
 *
 * TIDAK ada produk dummy, stok dummy, atau transaksi dummy.
 * Semua data nyata diinput dari aplikasi.
 */

import { db } from './db';
import type { Category, SettingItem, Unit } from '../types/models';
import { fullSync } from './sync';

const DEFAULT_CATEGORIES: Omit<Category, 'id'>[] = [
  { name: 'Tepung & Gula' },
  { name: 'Mentega & Margarin' },
  { name: 'Cokelat & Susu' },
  { name: 'Pengembang & Pewarna' },
  { name: 'Alat & Kemasan' },
];

const DEFAULT_UNITS: Omit<Unit, 'id'>[] = [
  { name: 'kg' },
  { name: 'gram' },
  { name: 'ons' },
  { name: 'pcs' },
  { name: 'karung' },
  { name: 'dus' },
  { name: 'liter' },
  { name: 'ml' },
  { name: 'lusin' },
  { name: 'pack' },
  { name: 'botol' },
  { name: 'sachet' },
];

const DEFAULT_SETTINGS: SettingItem[] = [
  { key: 'store_name',          value: 'Serba Baking Mitarasa' },
  { key: 'store_address',       value: '' },
  { key: 'store_phone',         value: '' },
  { key: 'receipt_footer',      value: 'Terima kasih telah berbelanja di Serba Baking Mitarasa' },
  { key: 'expiry_warning_days', value: '30' },
  { key: 'currency',            value: 'IDR' },
  { key: 'tax_percent',         value: '0' },
];

function newId(): string {
  return crypto.randomUUID();
}

export async function ensureSeedData(): Promise<void> {
  // Bersihkan data dummy lama sekali saja jika belum pernah clean slate
  const cleanFlag = await db.settings.get('clean_slate_v1');
  if (!cleanFlag) {
    await db.transaction(
      'rw',
      [
        db.products,
        db.product_barcodes,
        db.product_units,
        db.stock_batches,
        db.stock_movements,
        db.receipts,
        db.receipt_items,
        db.sales,
        db.sale_items,
        db.suppliers,
        db.customers,
        db.audit_logs,
        db.settings,
      ],
      async () => {
        await db.products.clear();
        await db.product_barcodes.clear();
        await db.product_units.clear();
        await db.stock_batches.clear();
        await db.stock_movements.clear();
        await db.receipts.clear();
        await db.receipt_items.clear();
        await db.sales.clear();
        await db.sale_items.clear();
        await db.suppliers.clear();
        await db.customers.clear();
        await db.audit_logs.clear();
        await db.settings.put({ key: 'clean_slate_v1', value: 'true' });
      }
    );
  }

  // Cek apakah master data sudah ada
  const [catCount, unitCount] = await Promise.all([
    db.categories.count(),
    db.units.count(),
  ]);

  // Jika belum ada sama sekali, isi dari default lokal
  if (catCount === 0) {
    const cats: Category[] = DEFAULT_CATEGORIES.map((c) => ({ id: newId(), ...c }));
    await db.categories.bulkPut(cats);
  }

  if (unitCount === 0) {
    const units: Unit[] = DEFAULT_UNITS.map((u) => ({ id: newId(), ...u }));
    await db.units.bulkPut(units);
  }

  // Pastikan semua settings ada
  for (const s of DEFAULT_SETTINGS) {
    const existing = await db.settings.get(s.key);
    if (!existing) {
      await db.settings.put(s);
    }
  }

  // Coba sync dari Supabase jika online
  // (akan pull produk, supplier, customers, stok, dll dari cloud)
  if (navigator.onLine) {
    try {
      await fullSync();
    } catch {
      // Offline atau belum dikonfigurasi — tidak masalah, app tetap jalan dengan data lokal
    }
  }
}
