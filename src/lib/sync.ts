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
let lastPushAt = 0;
const AUDIT_PUSHED_KEY = 'serbabaking_audit_pushed_at';
let sheetsTimer: number | undefined;

function notifyGoogleSheets(): void {
  const url = import.meta.env.VITE_GSHEETS_WEBHOOK_URL as string | undefined;
  if (!url || typeof window === 'undefined' || !navigator.onLine) return;
  window.clearTimeout(sheetsTimer);
  sheetsTimer = window.setTimeout(() => {
    fetch(url, {
      method: 'POST',
      mode: 'no-cors',
      body: JSON.stringify({ event: 'sync', ts: Date.now() }),
    }).catch(() => {});
  }, 1500);
}
let skippedRows: string[] = [];

function emitSyncStatus(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('serbabaking:sync-status', {
    detail: { error: pushHadError, skipped: skippedRows.length, sample: skippedRows.slice(0, 3) },
  }));
}

/**
 * Kirim data per kelompok kecil. Bila satu kelompok gagal, coba satu per satu agar
 * SATU baris bermasalah tidak menggagalkan semua baris lain.
 * - Error integritas (kode 23xxx) = baris permanen bermasalah → dilewati & dilaporkan.
 * - Error lain (jaringan dsb.) = sementara → dicoba lagi pada sinkron berikutnya.
 */
async function upsertChunked(
  table: string,
  rows: Record<string, unknown>[],
  onConflict = 'id',
  size = 200
): Promise<number> {
  if (rows.length === 0) return 0;
  const supabase = getSupabase();
  let okCount = 0;
  for (let i = 0; i < rows.length; i += size) {
    const chunk = rows.slice(i, i + size);
    const { error } = await supabase.from(table).upsert(chunk, { onConflict });
    if (!error) { okCount += chunk.length; continue; }
    for (const row of chunk) {
      const { error: rowErr } = await supabase.from(table).upsert(row, { onConflict });
      if (!rowErr) { okCount++; continue; }
      const code = (rowErr as { code?: string }).code ?? '';
      if (code.startsWith('23')) {
        skippedRows.push(`${table}: ${rowErr.message}`);
        console.warn(`[sync] ${table} baris dilewati:`, rowErr.message, row);
      } else {
        logPushError(`[sync] ${table} error:`, rowErr.message);
      }
    }
  }
  return okCount;
}

/**
 * Transaksi tarik data dari server. Jika ada perubahan lokal yang belum terkirim
 * (dirty), penarikan DIBATALKAN agar data yang baru disimpan tidak tertimpa/hilang.
 */
async function pullTx(tables: any, fn: () => Promise<void>): Promise<void> {
  await db.transaction('rw', tables, async () => {
    if (dirty || flushing) return;
    suppressTracking++;
    try {
      await fn();
    } finally {
      suppressTracking--;
    }
  });
}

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

  let syncedRows = unsynced;
  if (error) {
    console.warn('[sync] pushStockMovements batch error, retrying per-row:', error.message);
    syncedRows = [];
    for (let i = 0; i < rows.length; i++) {
      const { error: rowErr } = await supabase
        .from('stock_movements')
        .upsert(rows[i], { onConflict: 'id' });
      if (rowErr) {
        if (((rowErr as { code?: string }).code ?? '').startsWith('23')) {
          skippedRows.push(`stock_movements: ${rowErr.message}`);
          syncedRows.push(unsynced[i]);
        } else {
          logPushError('[sync] pushStockMovements error:', rows[i].id, rowErr.message);
        }
      } else {
        syncedRows.push(unsynced[i]);
      }
    }
  }

  if (syncedRows.length === 0) return 0;

  // Tandai sebagai synced di lokal (tanpa memicu pelacak perubahan)
  suppressTracking++;
  try {
    await db.stock_movements.bulkPut(
      syncedRows.map((m) => ({ ...m, synced: true }))
    );
  } finally {
    suppressTracking--;
  }

  return syncedRows.length;
}

export async function pushSales(): Promise<number> {
  // Ambil semua sale yang ada di lokal, upsert ke Supabase
  const sales = await db.sales.toArray();
  if (sales.length === 0) return 0;

  const isUuid = (v?: string) => !!v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

  // Pastikan pelanggan ber-UUID tersinkron dulu sebelum sales
  const custs = (await db.customers.toArray()).filter((c) => isUuid(c.id));
  if (custs.length > 0) {
    await upsertChunked('customers', custs as unknown as Record<string, unknown>[]);
  }

  const cleanSales = sales.map((s) => ({
    id: s.id,
    invoice_no: s.invoice_no,
    customer_id: isUuid(s.customer_id) ? s.customer_id : null,
    sold_at: s.sold_at,
    subtotal: s.subtotal,
    discount: s.discount,
    total: s.total,
    payment_method: s.payment_method,
    paid_amount: s.paid_amount,
    change_amount: s.change_amount,
    status: s.status,
    note: s.note ?? '',
    created_by: s.created_by ?? '',
  }));

  await upsertChunked('sales', cleanSales);

  const saleIds = sales.map((s) => s.id);
  const items = await db.sale_items
    .where('sale_id')
    .anyOf(saleIds)
    .toArray();

  if (items.length > 0) {
    await upsertChunked('sale_items', items as unknown as Record<string, unknown>[]);
  }

  return sales.length;
}

export async function pushReceipts(): Promise<number> {
  const receipts = await db.receipts.toArray();
  if (receipts.length === 0) return 0;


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

  await upsertChunked('receipts', cleanReceipts);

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
    await upsertChunked('receipt_items', cleanItems);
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
  await pullTx(db.categories, async () => {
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
  await pullTx(db.units, async () => {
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

  const activeIds = products.map((p: Product) => p.id);
  const barcodes = activeIds.length > 0
    ? (await supabase.from('product_barcodes').select('*').in('product_id', activeIds)).data
    : [];

  const punits = activeIds.length > 0
    ? (await supabase.from('product_units').select('*').in('product_id', activeIds)).data
    : [];

  const localProducts = await db.products.toArray();
  const localProdMap = new Map(localProducts.map((lp) => [lp.id, lp]));
  const mergedProducts = (products as Product[]).map((rp) => {
    const lp = localProdMap.get(rp.id);
    if (!lp) return rp;
    return {
      ...rp,
      supplier_id: rp.supplier_id ?? lp.supplier_id,
      sales_name: rp.sales_name ?? lp.sales_name,
    };
  });

  await pullTx([db.products, db.product_barcodes, db.product_units], async () => {
    await db.products.clear();
    await db.product_barcodes.clear();
    await db.product_units.clear();
    if (mergedProducts.length > 0) await db.products.bulkPut(mergedProducts);
    if (barcodes && barcodes.length > 0) await db.product_barcodes.bulkPut(barcodes as ProductBarcode[]);
    if (punits && punits.length > 0) await db.product_units.bulkPut(punits);
  });
}

/**
 * Cari barcode langsung di server (dipakai bila tidak ditemukan di data lokal),
 * lalu simpan produk/barcode/kemasannya ke lokal agar langsung dikenali.
 */
export async function fetchBarcodeFromServer(variants: string[]): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
  if (variants.length === 0) return false;
  try {
    const supabase = getSupabase();
    const { data: bcs } = await supabase.from('product_barcodes').select('*').in('barcode', variants);
    if (!bcs || bcs.length === 0) return false;
    const pids = [...new Set(bcs.map((b: ProductBarcode) => b.product_id))];
    const { data: prods } = await supabase.from('products').select('*').in('id', pids).eq('active', true);
    if (!prods || prods.length === 0) return false;
    const activeIds = prods.map((p: Product) => p.id);
    const { data: pus } = await supabase.from('product_units').select('*').in('product_id', activeIds);

    const [haveProds, haveBcs, havePus] = await Promise.all([
      db.products.bulkGet(activeIds),
      db.product_barcodes.bulkGet(bcs.map((b: ProductBarcode) => b.id)),
      db.product_units.bulkGet((pus ?? []).map((u: { id: string }) => u.id)),
    ]);
    const newProds = prods.filter((_: Product, i: number) => !haveProds[i]);
    const newBcs = bcs.filter((b: ProductBarcode, i: number) => activeIds.includes(b.product_id) && !haveBcs[i]);
    const newPus = (pus ?? []).filter((_: unknown, i: number) => !havePus[i]);

    suppressTracking++;
    try {
      if (newProds.length) await db.products.bulkPut(newProds as Product[]);
      if (newBcs.length) await db.product_barcodes.bulkPut(newBcs as ProductBarcode[]);
      if (newPus.length) await db.product_units.bulkPut(newPus);
    } finally {
      suppressTracking--;
    }
    return true;
  } catch (err) {
    console.warn('[sync] fetchBarcodeFromServer:', err);
    return false;
  }
}

export async function pullSuppliers(): Promise<void> {
  const supabase = getSupabase();
  const { data, error } = await supabase.from('suppliers').select('*');
  if (error || !data) return;
  const existing = await db.suppliers.toArray();
  const existingMap = new Map(existing.map((s) => [s.id, s]));
  const merged = (data as Supplier[]).map((remote) => {
    const local = existingMap.get(remote.id);
    let meta: Partial<Supplier> = {};
    let cleanNote = remote.note ?? '';
    const idx = cleanNote.indexOf('__META__:');
    if (idx !== -1) {
      try {
        meta = JSON.parse(cleanNote.slice(idx + 9));
        cleanNote = cleanNote.slice(0, idx).trim();
      } catch { /* ignore */ }
    }
    return {
      ...remote,
      note: cleanNote,
      type: remote.type ?? meta.type ?? local?.type,
      sales_list: remote.sales_list ?? meta.sales_list ?? local?.sales_list,
      distributor_ids: remote.distributor_ids ?? meta.distributor_ids ?? local?.distributor_ids,
    };
  });
  await db.suppliers.bulkPut(merged);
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
  await pullTx(db.stock_batches, async () => {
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

  await pullTx([db.sales, db.sale_items], async () => {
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

  await pullTx([db.receipts, db.receipt_items], async () => {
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
  await pullTx(db.stock_movements, async () => {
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

export async function pushAuditLogs(): Promise<number> {
  const since = localStorage.getItem(AUDIT_PUSHED_KEY) ?? '';
  const rows = await db.audit_logs.filter((a) => a.created_at > since).toArray();
  if (rows.length === 0) return 0;
  const clean = rows.map((a) => ({
    id: a.id,
    user_id: a.user_id ?? '',
    action: a.action,
    entity: a.entity,
    entity_id: a.entity_id ?? '',
    detail: a.detail ?? '',
    created_at: a.created_at,
  }));
  const n = await upsertChunked('audit_logs', clean);
  if (n === rows.length) {
    localStorage.setItem(AUDIT_PUSHED_KEY, rows.reduce((m, a) => (a.created_at > m ? a.created_at : m), since));
  }
  return n;
}

export async function pullAuditLogs(limitDays = 60): Promise<void> {
  const supabase = getSupabase();
  const since = new Date(Date.now() - limitDays * 86_400_000).toISOString();
  const { data, error } = await supabase
    .from('audit_logs')
    .select('*')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(2000);
  if (error || !data || data.length === 0) return;
  suppressTracking++;
  try {
    await db.audit_logs.bulkPut(data as never[]);
  } finally {
    suppressTracking--;
  }
}

export async function pushSuppliers(): Promise<void> {
  const sups = await db.suppliers.toArray();
  if (sups.length === 0) return;
  const supabase = getSupabase();
  const core = sups.map(({ id, name, phone, address, note, type, sales_list, distributor_ids }) => {
    const baseNote = (note ?? '').split('__META__:')[0].trim();
    const metaStr = JSON.stringify({ type, sales_list, distributor_ids });
    return { id, name, phone, address, note: `${baseNote ? baseNote + ' ' : ''}__META__:${metaStr}` };
  });
  const { error } = await supabase.from('suppliers').upsert(core, { onConflict: 'id' });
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
    display_qty: p.display_qty ?? 0,
    photo_url: p.photo_url,
    created_at: p.created_at,
    updated_at: p.updated_at ?? p.created_at,
    updated_by: p.updated_by ?? null,
  }));

  await upsertChunked('products', cleanProds);
  if (bcs.length > 0) {
    const cleanBcs = bcs.map((b) => ({
      id: b.id,
      product_id: b.product_id,
      barcode: b.barcode,
      unit_id: b.unit_id,
      qty_per_scan: b.qty_per_scan,
    }));
    const barcodeValues = Array.from(new Set(cleanBcs.map((b) => b.barcode).filter(Boolean)));
    if (barcodeValues.length > 0) {
      const localBcIdSet = new Set(cleanBcs.map((b) => b.id));
      const { data: existingRemote } = await supabase
        .from('product_barcodes')
        .select('id, barcode')
        .in('barcode', barcodeValues);
      const conflictIds = (existingRemote ?? [])
        .filter((r: { id: string }) => !localBcIdSet.has(r.id))
        .map((r: { id: string }) => r.id);
      if (conflictIds.length > 0) {
        await supabase.from('product_barcodes').delete().in('id', conflictIds);
      }
    }
    await upsertChunked('product_barcodes', cleanBcs);
  }
  if (pus.length > 0) {
    const cleanPus = pus.map((u) => ({
      id: u.id,
      product_id: u.product_id,
      unit_id: u.unit_id,
      factor_to_base: u.factor_to_base,
      buy_price: u.buy_price ?? 0,
      sell_price: u.sell_price ?? 0,
    }));
    await upsertChunked('product_units', cleanPus, 'product_id,unit_id');
  }
  return prods.length;
}

export async function pushStockBatches(): Promise<number> {
  const batches = await db.stock_batches.toArray();
  if (batches.length === 0) return 0;
  const cleanBatches = batches.map((b) => ({
    id: b.id,
    product_id: b.product_id,
    batch_no: b.batch_no ?? '',
    expiry_date: b.expiry_date || null,
    qty_remaining_base: b.qty_remaining_base,
    buy_price: b.buy_price,
    receipt_item_id: b.receipt_item_id || null,
  }));
  await upsertChunked('stock_batches', cleanBatches);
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
    await pushAuditLogs();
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
  'receipts', 'receipt_items', 'stock_batches', 'stock_movements', 'sales', 'sale_items', 'audit_logs',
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
  if (suppressTracking > 0) return;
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
      if (suppressTracking > 0) return undefined;
      markDirty();
      return name === 'stock_movements' ? { synced: false } : undefined;
    });
    table.hook('deleting', (primKey: unknown) => {
      if (suppressTracking > 0) return;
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
      if (((error as { code?: string }).code ?? '').startsWith('23')) {
        // Tidak bisa dihapus permanen (masih dipakai data lain) → lewati agar tidak macet
        console.warn(`[sync] hapus ${t} dilewati:`, error.message);
        delete pending[t];
      } else {
        logPushError(`[sync] pushDelete ${t} error:`, error.message);
        ok = false;
      }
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
  skippedRows = [];
  const versionAtStart = dirtyVersion;
  let pushed = 0;
  lastPushAt = Date.now();
  try {
    const deletesOk = await processPendingDeletes();
    pushed = await pushAllNow();
    if (!pushHadError && deletesOk) {
      if (dirtyVersion === versionAtStart) dirty = false;
      failCount = 0;
      if (pushed > 0) notifyGoogleSheets();
    } else {
      // JANGAN pernah membuang data lokal yang belum terkirim: tetap 'dirty' dan coba lagi.
      failCount++;
      console.warn(`[sync] kirim data belum berhasil (percobaan ke-${failCount}), akan dicoba lagi.`);
    }
  } finally {
    flushing = false;
    lastPushAt = Date.now();
    emitSyncStatus();
  }
  return pushed;
}

export async function fullSync(options?: { push?: boolean; tables?: Set<string> }): Promise<{ pulled: string[]; pushed: number }> {
  const pulled: string[] = [];
  let pushed = 0;
  if (flushing || isPulling) return { pulled, pushed };

  try {
    if (options?.push || dirty) {
      pushed = await flushPending();
      // Jika kirim masih gagal, JANGAN menimpa data lokal dengan data server
      if (dirty) return { pulled, pushed };
    }

    const want = (name: string) => !options?.tables || options.tables.has(name);
    isPulling = true;
    try {
      if (want('categories')) { await pullCategories(); pulled.push('categories'); }
      if (want('users')) { await pullUsers(); pulled.push('users'); }
      if (want('units')) { await pullUnits(); pulled.push('units'); }
      if (want('products')) { await pullProducts(); pulled.push('products'); }
      if (want('suppliers')) { await pullSuppliers(); pulled.push('suppliers'); }
      if (want('customers')) { await pullCustomers(); pulled.push('customers'); }
      if (want('stock_batches')) { await pullStockBatches(); pulled.push('stock_batches'); }
      if (want('stock_movements')) { await pullStockMovements(); pulled.push('stock_movements'); }
      if (want('sales')) { await pullSales(); pulled.push('sales'); }
      if (want('receipts')) { await pullReceipts(); pulled.push('receipts'); }
      if (want('audit_logs')) { await pullAuditLogs(); pulled.push('audit_logs'); }
    } finally {
      isPulling = false;
    }

    if (!options?.tables) await repairMissingStock();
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
  'receipts', 'receipt_items', 'stock_batches', 'stock_movements', 'sales', 'sale_items', 'settings', 'audit_logs',
];

const TABLE_TO_PULL: Record<string, string> = {
  categories: 'categories', units: 'units', products: 'products', product_barcodes: 'products',
  product_units: 'products', suppliers: 'suppliers', receipts: 'receipts', receipt_items: 'receipts',
  stock_batches: 'stock_batches', stock_movements: 'stock_movements', sales: 'sales', sale_items: 'sales',
  settings: 'users', audit_logs: 'audit_logs',
};

export function subscribeRealtime(onUpdate?: () => void): () => void {
  const supabase = getSupabase();
  let timer: number | undefined;
  const pending = new Set<string>();
  const refresh = (table: string) => {
    // Abaikan gema dari data yang baru dikirim perangkat ini sendiri
    if (Date.now() - lastPushAt < 2500) return;
    const group = TABLE_TO_PULL[table];
    if (group) pending.add(group);
    window.clearTimeout(timer);
    timer = window.setTimeout(async () => {
      const tables = new Set(pending);
      pending.clear();
      if (tables.size === 0) return;
      await fullSync({ tables });
      onUpdate?.();
    }, 600);
  };

  const channel = supabase.channel('db-realtime-sync');
  for (const table of REALTIME_TABLES) {
    channel.on('postgres_changes', { event: '*', schema: 'public', table }, () => refresh(table));
  }
  channel.subscribe();

  const pollId = window.setInterval(async () => {
    if (!navigator.onLine || document.hidden) return;
    if (Date.now() - lastPushAt < 2500) return;
    try {
      await fullSync();
      onUpdate?.();
    } catch {
      /* abaikan error polling sementara */
    }
  }, 5000);

  return () => {
    window.clearTimeout(timer);
    window.clearInterval(pollId);
    supabase.removeChannel(channel);
  };
}
