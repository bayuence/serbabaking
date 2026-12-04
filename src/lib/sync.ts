/**
 * sync.ts
 * Sinkronisasi offline-first antara IndexedDB (Dexie) dan Supabase.
 *
 * Strategi:
 * - Semua transaksi ditulis ke IndexedDB dulu (sumber kebenaran lokal).
 * - sync() dipanggil saat app online: push data lokal yang belum synced ke Supabase.
 * - pull() mengambil master data terbaru (produk, kategori, satuan) dari Supabase ke IndexedDB.
 */

import { db } from './db';
import { getSupabase } from './supabase';
import type {
  Category,
  Customer,
  Product,
  ProductBarcode,
  Receipt,
  ReceiptItem,
  Sale,
  SaleItem,
  StockBatch,
  Supplier,
  Unit,
} from '../types/models';

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// PUSH: kirim data lokal yang belum synced ke Supabase
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

let pushHadError = false;
let suppressTracking = 0;

function logPushError(...args: unknown[]): void {
  pushHadError = true;
  console.error(...args);
}

export async function pushStockMovements(): Promise<number> {
  const unsynced = await db.stock_movements
    .filter((m) => !m.synced)
    .toArray();

  if (unsynced.length === 0) return 0;

  const localBatchIds = new Set((await db.stock_batches.toArray()).map((b) => b.id));
  const supabase = getSupabase();
  const rows = unsynced.map((m) => ({
    id: m.id,
    product_id: m.product_id,
    batch_id: m.batch_id && localBatchIds.has(m.batch_id) ? m.batch_id : null,
    type: m.type,
    qty_base: m.qty_base,
    ref_type: m.ref_type,
    ref_id: m.ref_id,
    reason: m.reason,
    created_by: m.created_by,
    created_at: m.created_at,
    synced: true,
  }));

  const { error } = await supabase
    .from('stock_movements')
    .upsert(rows, { onConflict: 'id' });

  if (error) {
    logPushError('[sync] pushStockMovements error:', error.message);
    return 0;
  }

  // Tandai sebagai synced di lokal (tanpa memicu pelacak perubahan)
  suppressTracking++;
  try {
    await db.stock_movements.bulkPut(
      unsynced.map((m) => ({ ...m, synced: true }))
    );
  } finally {
    suppressTracking--;
  }

  return unsynced.length;
}

export async function pushSales(): Promise<number> {
  // Ambil semua sale yang ada di lokal, upsert ke Supabase
  const sales = await db.sales.toArray();
  if (sales.length === 0) return 0;

  const supabase = getSupabase();

  const { error: saleErr } = await supabase
    .from('sales')
    .upsert(sales, { onConflict: 'id' });
  if (saleErr) {
    logPushError('[sync] pushSales error:', saleErr.message);
    return 0;
  }

  const saleIds = sales.map((s) => s.id);
  const items = await db.sale_items
    .where('sale_id')
    .anyOf(saleIds)
    .toArray();

  if (items.length > 0) {
    const { error: itemErr } = await supabase
      .from('sale_items')
      .upsert(items, { onConflict: 'id' });
    if (itemErr) {
      logPushError('[sync] pushSaleItems error:', itemErr.message);
    }
  }

  return sales.length;
}

export async function pushReceipts(): Promise<number> {
  const receipts = await db.receipts.toArray();
  if (receipts.length === 0) return 0;

  const supabase = getSupabase();

  const cleanReceipts = receipts.map((r) => ({
    id: r.id,
    supplier_id: r.supplier_id || null,
    invoice_no: r.invoice_no,
    received_at: r.received_at,
    total: r.total,
    paid: r.paid,
    note: r.note ?? '',
    created_by: r.created_by ?? '',
  }));

  const { error: rErr } = await supabase
    .from('receipts')
    .upsert(cleanReceipts, { onConflict: 'id' });
  if (rErr) {
    logPushError('[sync] pushReceipts error:', rErr.message);
    return 0;
  }

  const rIds = receipts.map((r) => r.id);
  const items = await db.receipt_items
    .where('receipt_id')
    .anyOf(rIds)
    .toArray();

  if (items.length > 0) {
    const cleanItems = items.map((i) => ({
      id: i.id,
      receipt_id: i.receipt_id,
      product_id: i.product_id,
      unit_id: i.unit_id,
      qty: i.qty,
      qty_base: i.qty_base,
      buy_price: i.buy_price,
      batch_no: i.batch_no ?? '',
      expiry_date: i.expiry_date || null,
    }));
    const { error: riErr } = await supabase
      .from('receipt_items')
      .upsert(cleanItems, { onConflict: 'id' });
    if (riErr) {
      logPushError('[sync] pushReceiptItems error:', riErr.message);
    }
  }

  return receipts.length;
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// PULL: tarik master data dari Supabase ke IndexedDB
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export async function pullCategories(): Promise<void> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('categories')
    .select('id, name')
    .order('name');
  if (error || !data) return;
  await db.transaction('rw', db.categories, async () => {
    await db.categories.clear();
    if (data.length > 0) await db.categories.bulkPut(data as Category[]);
  });
}

export async function pullUnits(): Promise<void> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('units')
    .select('id, name')
    .order('name');
  if (error || !data) return;
  await db.transaction('rw', db.units, async () => {
    await db.units.clear();
    if (data.length > 0) await db.units.bulkPut(data as Unit[]);
  });
}

export async function pullProducts(): Promise<void> {
  const supabase = getSupabase();

  const { data: products, error: pErr } = await supabase
    .from('products')
    .select('*')
    .eq('active', true)
    .order('name');
  if (pErr || !products) return;

  const { data: barcodes } = await supabase
    .from('product_barcodes')
    .select('*');

  const { data: punits } = await supabase
    .from('product_units')
    .select('*');

  await db.transaction('rw', [db.products, db.product_barcodes, db.product_units], async () => {
    await db.products.clear();
    await db.product_barcodes.clear();
    await db.product_units.clear();
    if (products.length > 0) await db.products.bulkPut(products as Product[]);
    if (barcodes && barcodes.length > 0) await db.product_barcodes.bulkPut(barcodes as ProductBarcode[]);
    if (punits && punits.length > 0) await db.product_units.bulkPut(punits);
  });
}

export async function pullSuppliers(): Promise<void> {
  const supabase = getSupabase();
  const { data, error } = await supabase.from('suppliers').select('*');
  if (error || !data) return;
  await db.suppliers.bulkPut(data as Supplier[]);
}

export async function pullCustomers(): Promise<void> {
  const supabase = getSupabase();
  const { data, error } = await supabase.from('customers').select('*');
  if (error || !data) return;
  await db.customers.bulkPut(data as Customer[]);
}

export async function pullStockBatches(): Promise<void> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('stock_batches')
    .select('*')
    .gt('qty_remaining_base', 0);
  if (error || !data) return;
  await db.transaction('rw', db.stock_batches, async () => {
    await db.stock_batches.clear();
    if (data.length > 0) await db.stock_batches.bulkPut(data as StockBatch[]);
  });
}

export async function pullSales(limitDays = 90): Promise<void> {
  const supabase = getSupabase();
  const since = new Date();
  since.setDate(since.getDate() - limitDays);

  const { data: sales, error: sErr } = await supabase
    .from('sales')
    .select('*')
    .gte('sold_at', since.toISOString())
    .order('sold_at', { ascending: false });
  if (sErr || !sales) return;

  const saleIds = sales.map((s: Sale) => s.id);
  const { data: items } = await supabase
    .from('sale_items')
    .select('*')
    .in('sale_id', saleIds);

  await db.transaction('rw', [db.sales, db.sale_items], async () => {
    await db.sales.clear();
    await db.sale_items.clear();
    if (sales.length > 0) await db.sales.bulkPut(sales as Sale[]);
    if (items && items.length > 0) await db.sale_items.bulkPut(items as SaleItem[]);
  });
}

export async function pullReceipts(limitDays = 90): Promise<void> {
  const supabase = getSupabase();
  const since = new Date();
  since.setDate(since.getDate() - limitDays);

  const { data: receipts, error: rErr } = await supabase
    .from('receipts')
    .select('*')
    .gte('received_at', since.toISOString())
    .order('received_at', { ascending: false });
  if (rErr || !receipts) return;

  const rIds = receipts.map((r: Receipt) => r.id);
  const { data: items } = await supabase
    .from('receipt_items')
    .select('*')
    .in('receipt_id', rIds);

  await db.transaction('rw', [db.receipts, db.receipt_items], async () => {
    await db.receipts.clear();
    await db.receipt_items.clear();
    if (receipts.length > 0) await db.receipts.bulkPut(receipts as Receipt[]);
    if (items && items.length > 0) await db.receipt_items.bulkPut(items as ReceiptItem[]);
  });
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// PUSH: produk baru/edit dari lokal ke Supabase
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export async function pushProduct(productId: string): Promise<boolean> {
  const supabase = getSupabase();
  const product = await db.products.get(productId);
  if (!product) return false;

  const { error } = await supabase
    .from('products')
    .upsert(product, { onConflict: 'id' });
  if (error) {
    logPushError('[sync] pushProduct error:', error.message);
    return false;
  }

  // Sync barcodes
  const barcodes = await db.product_barcodes
    .where('product_id')
    .equals(productId)
    .toArray();
  if (barcodes.length > 0) {
    await supabase
      .from('product_barcodes')
      .upsert(barcodes, { onConflict: 'id' });
  }

  return true;
}

export async function pullStockMovements(limitDays = 90): Promise<void> {
  const supabase = getSupabase();
  const since = new Date(Date.now() - limitDays * 86_400_000).toISOString();
  const { data, error } = await supabase
    .from('stock_movements')
    .select('*')
    .gte('created_at', since)
    .order('created_at', { ascending: false });

  if (error || !data) {
    if (error) console.warn('[sync] pullStockMovements:', error.message);
    return;
  }
  await db.transaction('rw', db.stock_movements, async () => {
    const unsyncedLocal = await db.stock_movements.filter((m) => !m.synced).toArray();
    await db.stock_movements.clear();
    if (data.length > 0) {
      await db.stock_movements.bulkPut(
        data.map((m: any) => ({ ...m, synced: true }))
      );
    }
    if (unsyncedLocal.length > 0) {
      await db.stock_movements.bulkPut(unsyncedLocal);
    }
  });
}

export async function pushSuppliers(): Promise<void> {
  const sups = await db.suppliers.toArray();
  if (sups.length === 0) return;
  const supabase = getSupabase();
  const { error } = await supabase.from('suppliers').upsert(sups, { onConflict: 'id' });
  if (error) logPushError('[sync] pushSuppliers error:', error.message);
}

export async function pushCategoriesAndUnits(): Promise<void> {
  const supabase = getSupabase();
  const [cats, uns] = await Promise.all([db.categories.toArray(), db.units.toArray()]);
  if (cats.length > 0) {
    const { error } = await supabase.from('categories').upsert(cats, { onConflict: 'name', ignoreDuplicates: true });
    if (error) logPushError('[sync] pushCategories error:', error.message);
  }
  if (uns.length > 0) {
    const { error } = await supabase.from('units').upsert(uns, { onConflict: 'name', ignoreDuplicates: true });
    if (error) logPushError('[sync] pushUnits error:', error.message);
  }
}

export async function pushAllProducts(): Promise<number> {
  const supabase = getSupabase();
  const [prods, bcs, pus] = await Promise.all([
    db.products.toArray(),
    db.product_barcodes.toArray(),
    db.product_units.toArray(),
  ]);
  if (prods.length === 0) return 0;

  const cleanProds = prods.map((p) => ({
    id: p.id,
    sku: p.sku,
    name: p.name,
    category_id: p.category_id,
    brand: p.brand,
    base_unit_id: p.base_unit_id,
    buy_price_last: p.buy_price_last,
    sell_price: p.sell_price,
    wholesale_price: p.wholesale_price,
    min_stock: p.min_stock,
    track_expiry: p.track_expiry,
    active: p.active,
    photo_url: p.photo_url,
    created_at: p.created_at,
  }));

  const { error: pErr } = await supabase.from('products').upsert(cleanProds, { onConflict: 'id' });
  if (pErr) {
    logPushError('[sync] pushAllProducts error:', pErr.message);
    return 0;
  }
  if (bcs.length > 0) {
    const cleanBcs = bcs.map((b) => ({
      id: b.id,
      product_id: b.product_id,
      barcode: b.barcode,
      unit_id: b.unit_id,
      qty_per_scan: b.qty_per_scan,
    }));
    const { error: bErr } = await supabase.from('product_barcodes').upsert(cleanBcs, { onConflict: 'id' });
    if (bErr) logPushError('[sync] pushProductBarcodes error:', bErr.message);
  }
  if (pus.length > 0) {
    const cleanPus = pus.map((u) => ({
      id: u.id,
      product_id: u.product_id,
      unit_id: u.unit_id,
      factor_to_base: u.factor_to_base,
    }));
    const { error: uErr } = await supabase.from('product_units').upsert(cleanPus, { onConflict: 'id' });
    if (uErr) logPushError('[sync] pushProductUnits error:', uErr.message);
  }
  return prods.length;
}

export async function pushStockBatches(): Promise<number> {
  const batches = await db.stock_batches.toArray();
  if (batches.length === 0) return 0;
  const supabase = getSupabase();
  const cleanBatches = batches.map((b) => ({
    id: b.id,
    product_id: b.product_id,
    batch_no: b.batch_no ?? '',
    expiry_date: b.expiry_date || null,
    qty_remaining_base: b.qty_remaining_base,
    buy_price: b.buy_price,
    receipt_item_id: b.receipt_item_id || null,
  }));
  const { error } = await supabase.from('stock_batches').upsert(cleanBatches, { onConflict: 'id' });
  if (error) {
    logPushError('[sync] pushStockBatches error:', error.message);
    return 0;
  }
  return batches.length;
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// FULL SYNC: pull semua master + push semua pending
// Dipanggil saat app pertama buka (online) atau saat koneksi pulih
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export async function pushAllNow(): Promise<number> {
  let pushed = 0;
  try {
    // Urutan WAJIB sesuai Foreign Key di Supabase:
    // categories/units -> suppliers -> products -> receipts/receipt_items
    // -> stock_batches (ref receipt_items) -> sales/sale_items -> stock_movements (ref stock_batches)
    await pushCategoriesAndUnits();
    await pushSuppliers();
    const pr = await pushAllProducts();
    const rc = await pushReceipts();
    const sb = await pushStockBatches();
    const sl = await pushSales();
    const mv = await pushStockMovements();
    pushed = pr + rc + sb + sl + mv;
  } catch (err) {
    console.warn('[sync] pushAllNow error:', err);
  }
  return pushed;
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// PENGGUNA: simpan nama penginput di tabel settings (key "user:<id>")
// agar nama bisa terbaca di semua perangkat (bukan "Sistem")
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export async function publishUser(user: { id: string; name: string; role: string }): Promise<void> {
  try {
    const supabase = getSupabase();
    const { error } = await supabase.from('settings').upsert(
      { key: `user:${user.id}`, value: JSON.stringify({ id: user.id, name: user.name, role: user.role }) },
      { onConflict: 'key' }
    );
    if (error) console.warn('[sync] publishUser:', error.message);
  } catch (err) {
    console.warn('[sync] publishUser error:', err);
  }
}

export async function pullUsers(): Promise<void> {
  const supabase = getSupabase();
  const { data, error } = await supabase.from('settings').select('key, value').like('key', 'user:%');
  if (error || !data) return;
  const parsed = data
    .map((row: { key: string; value: string }) => {
      try {
        const u = JSON.parse(row.value);
        return {
          id: u.id,
          name: u.name,
          email: '',
          role: u.role === 'owner' ? 'owner' : 'staff',
          pin: '',
          active: true,
          created_at: new Date().toISOString(),
        };
      } catch {
        return null;
      }
    })
    .filter((u): u is NonNullable<typeof u> => !!u && !!u.id);
  if (parsed.length > 0) await db.users.bulkPut(parsed as never);
}


// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// PEMULIHAN: receipt_items yang stoknya hilang (tanpa movement/batch)
// ID deterministik (= id receipt_item) agar aman dijalankan di banyak perangkat
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

async function repairMissingStock(): Promise<void> {
  const [items, movs, batches, receipts, prods] = await Promise.all([
    db.receipt_items.toArray(),
    db.stock_movements.toArray(),
    db.stock_batches.toArray(),
    db.receipts.toArray(),
    db.products.toArray(),
  ]);
  if (items.length === 0) return;

  const activeProducts = new Set(prods.filter((p) => p.active).map((p) => p.id));
  const receiptMap = new Map(receipts.map((r) => [r.id, r]));
  const movKeys = new Set(
    movs.filter((m) => m.type === 'in' && m.ref_type === 'receipt').map((m) => `${m.ref_id}|${m.product_id}`)
  );
  const batchItems = new Set(batches.map((b) => b.receipt_item_id).filter(Boolean));
  const batchIds = new Set(batches.map((b) => b.id));
  const minAgeMs = 2 * 60 * 1000;

  for (const item of items) {
    const rc = receiptMap.get(item.receipt_id);
    if (!rc || !activeProducts.has(item.product_id)) continue;
    if (Date.now() - new Date(rc.received_at).getTime() < minAgeMs) continue;
    if (movKeys.has(`${item.receipt_id}|${item.product_id}`)) continue;

    if (!batchItems.has(item.id) && !batchIds.has(item.id)) {
      await db.stock_batches.put({
        id: item.id,
        product_id: item.product_id,
        batch_no: item.batch_no || `B-${item.id.slice(0, 5)}`,
        expiry_date: item.expiry_date || undefined,
        qty_remaining_base: item.qty_base,
        buy_price: item.qty_base > 0 ? (item.qty * item.buy_price) / item.qty_base : item.buy_price,
        receipt_item_id: item.id,
      });
    }
    await db.stock_movements.put({
      id: item.id,
      product_id: item.product_id,
      batch_id: item.id,
      type: 'in',
      qty_base: item.qty_base,
      ref_type: 'receipt',
      ref_id: item.receipt_id,
      reason: `Penerimaan ${rc.invoice_no} (pemulihan stok)`,
      created_by: rc.created_by,
      created_at: rc.received_at,
      synced: false,
    });
  }
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// PELACAK PERUBAHAN LOKAL
// Hanya data yang BENAR-BENAR diubah di perangkat ini yang dikirim ke Supabase.
// Membuka aplikasi / menarik data TIDAK pernah mengirim ulang data lama.
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

const TRACKED_TABLES = [
  'products', 'product_barcodes', 'product_units', 'categories', 'units', 'suppliers',
  'receipts', 'receipt_items', 'stock_batches', 'stock_movements', 'sales', 'sale_items',
] as const;

const DELETE_ORDER = [
  'sale_items', 'sales', 'stock_movements', 'stock_batches', 'receipt_items', 'receipts',
  'product_units', 'product_barcodes', 'suppliers', 'categories', 'units',
];

const PENDING_DELETE_KEY = 'serbabaking_pending_deletes';

let dirty = false;
let dirtyVersion = 0;
let isPulling = false;
let flushing = false;
let failCount = 0;
let flushTimer: number | undefined;
let hooked = false;

function loadPendingDeletes(): Record<string, string[]> {
  try {
    return JSON.parse(localStorage.getItem(PENDING_DELETE_KEY) ?? '{}');
  } catch {
    return {};
  }
}

function savePendingDeletes(p: Record<string, string[]>): void {
  localStorage.setItem(PENDING_DELETE_KEY, JSON.stringify(p));
}

function markDirty(): void {
  if (isPulling || suppressTracking > 0) return;
  dirty = true;
  dirtyVersion++;
  window.clearTimeout(flushTimer);
  flushTimer = window.setTimeout(() => {
    fullSync({ push: true }).catch(() => { });
  }, 400);
}

function setupTracking(): void {
  if (hooked || typeof window === 'undefined') return;
  hooked = true;
  for (const name of TRACKED_TABLES) {
    const table = db.table(name);
    table.hook('creating', () => {
      markDirty();
    });
    table.hook('updating', () => {
      if (isPulling || suppressTracking > 0) return undefined;
      markDirty();
      return name === 'stock_movements' ? { synced: false } : undefined;
    });
    table.hook('deleting', (primKey: unknown) => {
      if (isPulling || suppressTracking > 0) return;
      const pending = loadPendingDeletes();
      (pending[name] ??= []).push(String(primKey));
      savePendingDeletes(pending);
      markDirty();
    });
  }
}
setupTracking();

async function processPendingDeletes(): Promise<boolean> {
  const pending = loadPendingDeletes();
  const supabase = getSupabase();
  let ok = true;
  for (const t of DELETE_ORDER) {
    const ids = pending[t];
    if (!ids || ids.length === 0) continue;
    const { error } = await supabase.from(t).delete().in('id', ids);
    if (error) {
      logPushError(`[sync] pushDelete ${t} error:`, error.message);
      ok = false;
    } else {
      delete pending[t];
    }
  }
  savePendingDeletes(pending);
  return ok;
}

async function flushPending(): Promise<number> {
  flushing = true;
  pushHadError = false;
  const versionAtStart = dirtyVersion;
  let pushed = 0;
  try {
    const deletesOk = await processPendingDeletes();
    pushed = await pushAllNow();
    if (!pushHadError && deletesOk) {
      if (dirtyVersion === versionAtStart) dirty = false;
      failCount = 0;
    } else {
      failCount++;
      if (failCount >= 5) {
        console.error('[sync] kirim data gagal 5x berturut-turut, berhenti mencoba.');
        savePendingDeletes({});
        dirty = false;
        failCount = 0;
      }
    }
  } finally {
    flushing = false;
  }
  return pushed;
}

export async function fullSync(options?: { push?: boolean }): Promise<{ pulled: string[]; pushed: number }> {
  const pulled: string[] = [];
  let pushed = 0;
  if (flushing || isPulling) return { pulled, pushed };

  try {
    if (options?.push || dirty) {
      pushed = await flushPending();
      // Jika kirim masih gagal, JANGAN menimpa data lokal dengan data server
      if (dirty) return { pulled, pushed };
    }

    isPulling = true;
    try {
      await pullCategories(); pulled.push('categories');
      await pullUsers(); pulled.push('users');
      await pullUnits(); pulled.push('units');
      await pullProducts(); pulled.push('products');
      await pullSuppliers(); pulled.push('suppliers');
      await pullCustomers(); pulled.push('customers');
      await pullStockBatches(); pulled.push('stock_batches');
      await pullStockMovements(); pulled.push('stock_movements');
      await pullSales(); pulled.push('sales');
      await pullReceipts(); pulled.push('receipts');
    } finally {
      isPulling = false;
    }

    await repairMissingStock();
    window.dispatchEvent(new CustomEvent('serbabaking:synced'));
  } catch (err) {
    isPulling = false;
    console.warn('[sync] fullSync error:', err);
  }

  return { pulled, pushed };
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// REALTIME WEBSOCKET: setiap perubahan di Supabase -> tarik data terbaru
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

const REALTIME_TABLES = [
  'categories', 'units', 'products', 'product_barcodes', 'product_units', 'suppliers',
  'receipts', 'receipt_items', 'stock_batches', 'stock_movements', 'sales', 'sale_items', 'settings',
];

export function subscribeRealtime(onUpdate?: () => void): () => void {
  const supabase = getSupabase();
  let timer: number | undefined;
  const refresh = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(async () => {
      await fullSync();
      onUpdate?.();
    }, 300);
  };

  const channel = supabase.channel('db-realtime-sync');
  for (const table of REALTIME_TABLES) {
    channel.on('postgres_changes', { event: '*', schema: 'public', table }, refresh);
  }
  channel.subscribe();

  return () => {
    window.clearTimeout(timer);
    supabase.removeChannel(channel);
  };
}
