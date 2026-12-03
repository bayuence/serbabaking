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

// ─────────────────────────────────────────────────────────────
// PUSH: kirim data lokal yang belum synced ke Supabase
// ─────────────────────────────────────────────────────────────

export async function pushStockMovements(): Promise<number> {
  const unsynced = await db.stock_movements
    .filter((m) => !m.synced)
    .toArray();

  if (unsynced.length === 0) return 0;

  const supabase = getSupabase();
  const rows = unsynced.map((m) => ({
    id: m.id,
    product_id: m.product_id,
    batch_id: m.batch_id ?? null,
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
    console.error('[sync] pushStockMovements error:', error.message);
    return 0;
  }

  // Tandai sebagai synced di lokal
  await db.stock_movements.bulkPut(
    unsynced.map((m) => ({ ...m, synced: true }))
  );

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
    console.error('[sync] pushSales error:', saleErr.message);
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
      console.error('[sync] pushSaleItems error:', itemErr.message);
    }
  }

  return sales.length;
}

export async function pushReceipts(): Promise<number> {
  const receipts = await db.receipts.toArray();
  if (receipts.length === 0) return 0;

  const supabase = getSupabase();

  const { error: rErr } = await supabase
    .from('receipts')
    .upsert(receipts, { onConflict: 'id' });
  if (rErr) {
    console.error('[sync] pushReceipts error:', rErr.message);
    return 0;
  }

  const rIds = receipts.map((r) => r.id);
  const items = await db.receipt_items
    .where('receipt_id')
    .anyOf(rIds)
    .toArray();

  if (items.length > 0) {
    const { error: riErr } = await supabase
      .from('receipt_items')
      .upsert(items, { onConflict: 'id' });
    if (riErr) {
      console.error('[sync] pushReceiptItems error:', riErr.message);
    }
  }

  return receipts.length;
}

// ─────────────────────────────────────────────────────────────
// PULL: tarik master data dari Supabase ke IndexedDB
// ─────────────────────────────────────────────────────────────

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

// ─────────────────────────────────────────────────────────────
// PUSH: produk baru/edit dari lokal ke Supabase
// ─────────────────────────────────────────────────────────────

export async function pushProduct(productId: string): Promise<boolean> {
  const supabase = getSupabase();
  const product = await db.products.get(productId);
  if (!product) return false;

  const { error } = await supabase
    .from('products')
    .upsert(product, { onConflict: 'id' });
  if (error) {
    console.error('[sync] pushProduct error:', error.message);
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
    await db.stock_movements.clear();
    if (data.length > 0) {
      await db.stock_movements.bulkPut(
        data.map((m: any) => ({ ...m, synced: true }))
      );
    }
  });
}

export async function pushSuppliers(): Promise<void> {
  const sups = await db.suppliers.toArray();
  if (sups.length === 0) return;
  const supabase = getSupabase();
  const { error } = await supabase.from('suppliers').upsert(sups, { onConflict: 'id' });
  if (error) console.error('[sync] pushSuppliers error:', error.message);
}

export async function pushCategoriesAndUnits(): Promise<void> {
  const supabase = getSupabase();
  const [cats, uns] = await Promise.all([db.categories.toArray(), db.units.toArray()]);
  if (cats.length > 0) {
    const { error } = await supabase.from('categories').upsert(cats, { onConflict: 'name', ignoreDuplicates: true });
    if (error) console.error('[sync] pushCategories error:', error.message);
  }
  if (uns.length > 0) {
    const { error } = await supabase.from('units').upsert(uns, { onConflict: 'name', ignoreDuplicates: true });
    if (error) console.error('[sync] pushUnits error:', error.message);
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
    console.error('[sync] pushAllProducts error:', pErr.message);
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
    if (bErr) console.error('[sync] pushProductBarcodes error:', bErr.message);
  }
  if (pus.length > 0) {
    const cleanPus = pus.map((u) => ({
      id: u.id,
      product_id: u.product_id,
      unit_id: u.unit_id,
      factor_to_base: u.factor_to_base,
    }));
    const { error: uErr } = await supabase.from('product_units').upsert(cleanPus, { onConflict: 'id' });
    if (uErr) console.error('[sync] pushProductUnits error:', uErr.message);
  }
  return prods.length;
}

export async function pushStockBatches(): Promise<number> {
  const batches = await db.stock_batches.toArray();
  if (batches.length === 0) return 0;
  const supabase = getSupabase();
  const { error } = await supabase.from('stock_batches').upsert(batches, { onConflict: 'id' });
  if (error) {
    console.error('[sync] pushStockBatches error:', error.message);
    return 0;
  }
  return batches.length;
}

// ─────────────────────────────────────────────────────────────
// FULL SYNC: pull semua master + push semua pending
// Dipanggil saat app pertama buka (online) atau saat koneksi pulih
// ─────────────────────────────────────────────────────────────

export async function pushAllNow(): Promise<number> {
  let pushed = 0;
  try {
    await pushCategoriesAndUnits();
    await pushSuppliers();
    const pr = await pushAllProducts();
    const sb = await pushStockBatches();
    const mv = await pushStockMovements();
    const sl = await pushSales();
    const rc = await pushReceipts();
    pushed = pr + sb + mv + sl + rc;

    if (pushed > 0) {
      fetch('https://script.google.com/macros/s/AKfycbxjwyIUNzGZ7larexwguh9mUpFqsLdSVa5CDs_Rihz9frPyulCT3uTjFRIkOiGNva9h/exec', {
        mode: 'no-cors',
      }).catch(() => {});
    }
  } catch (err) {
    console.warn('[sync] pushAllNow error:', err);
  }
  return pushed;
}

export async function fullSync(options?: { push?: boolean }): Promise<{ pulled: string[]; pushed: number }> {
  const pulled: string[] = [];
  let pushed = 0;

  try {
    if (options?.push) {
      pushed = await pushAllNow();
    }

    await pullCategories(); pulled.push('categories');
    await pullUnits();      pulled.push('units');
    await pullProducts();   pulled.push('products');
    await pullSuppliers();  pulled.push('suppliers');
    await pullCustomers();  pulled.push('customers');
    await pullStockBatches(); pulled.push('stock_batches');
    await pullStockMovements(); pulled.push('stock_movements');
    await pullSales();      pulled.push('sales');
    await pullReceipts();   pulled.push('receipts');

    window.dispatchEvent(new CustomEvent('serbabaking:synced'));
  } catch (err) {
    console.warn('[sync] fullSync error:', err);
  }

  return { pulled, pushed };
}

// ─────────────────────────────────────────────────────────────
// REALTIME WEBSOCKET: Tangkap perubahan dari perangkat lain instan (< 0.5 detik)
// ─────────────────────────────────────────────────────────────

export function subscribeRealtime(onUpdate?: () => void): () => void {
  const supabase = getSupabase();
  const channel = supabase
    .channel('db-realtime-sync')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'categories' },
      async (payload) => {
        if (payload.eventType === 'DELETE') {
          await db.categories.delete(payload.old.id);
        } else {
          await db.categories.put(payload.new as any);
        }
        onUpdate?.();
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'units' },
      async (payload) => {
        if (payload.eventType === 'DELETE') {
          await db.units.delete(payload.old.id);
        } else {
          await db.units.put(payload.new as any);
        }
        onUpdate?.();
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'products' },
      async (payload) => {
        if (payload.eventType === 'DELETE') {
          await db.products.delete(payload.old.id);
        } else {
          await db.products.put(payload.new as any);
        }
        onUpdate?.();
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'product_barcodes' },
      async (payload) => {
        if (payload.eventType === 'DELETE') {
          await db.product_barcodes.delete(payload.old.id);
        } else {
          await db.product_barcodes.put(payload.new as any);
        }
        onUpdate?.();
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'stock_movements' },
      async (payload) => {
        if (payload.eventType !== 'DELETE') {
          await db.stock_movements.put({ ...(payload.new as any), synced: true });
        }
        onUpdate?.();
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'stock_batches' },
      async (payload) => {
        if (payload.eventType === 'DELETE') {
          await db.stock_batches.delete(payload.old.id);
        } else {
          await db.stock_batches.put(payload.new as any);
        }
        onUpdate?.();
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'sales' },
      async (payload) => {
        if (payload.eventType !== 'DELETE') {
          await db.sales.put(payload.new as any);
        }
        onUpdate?.();
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'receipts' },
      async (payload) => {
        if (payload.eventType !== 'DELETE') {
          await db.receipts.put(payload.new as any);
        }
        onUpdate?.();
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}
