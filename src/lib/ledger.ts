import { db } from './db';
import { getSupabase } from './supabase';
import { newId } from './format';
import type {
  PaymentMethod,
  ReceiptItem,
  Sale,
  SaleItem,
  StockBatch,
  StockMovement,
} from '../types/models';

/**
 * Menghitung stok aktual produk dari penjumlahan buku besar (stock_movements).
 */
export async function getProductStock(productId: string): Promise<number> {
  const movements = await db.stock_movements.where('product_id').equals(productId).toArray();
  return movements.reduce((sum, m) => sum + m.qty_base, 0);
}

/**
 * Menghitung peta stok seluruh produk dari stock_movements.
 */
export async function getAllProductStocks(): Promise<Record<string, number>> {
  const movements = await db.stock_movements.toArray();
  const map: Record<string, number> = {};
  for (const m of movements) {
    map[m.product_id] = (map[m.product_id] ?? 0) + m.qty_base;
  }
  return map;
}

/**
 * Mengambil factor konversi ke satuan dasar untuk produk & unit tertentu.
 */
export async function getUnitFactor(productId: string, unitId: string): Promise<number> {
  const product = await db.products.get(productId);
  if (!product) return 1;
  if (product.base_unit_id === unitId) return 1;
  const pu = await db.product_units
    .where('product_id')
    .equals(productId)
    .filter((u) => u.unit_id === unitId)
    .first();
  return pu?.factor_to_base ?? 1;
}

/**
 * Mencatat penerimaan barang masuk -> membuat receipt, receipt_items, stock_batches, dan stock_movements.
 */
export async function recordReceipt(params: {
  supplierId?: string;
  invoiceNo: string;
  note: string;
  userId: string;
  items: Array<{
    productId: string;
    unitId: string;
    qty: number;
    buyPrice: number;
    keepUnitBuyPrice?: boolean;
    batchNo: string;
    expiryDate?: string;
  }>;
}): Promise<string> {
  const receiptId = newId();
  const now = new Date().toISOString();

  await db.transaction(
    'rw',
    [
      db.receipts,
      db.receipt_items,
      db.stock_batches,
      db.stock_movements,
      db.products,
      db.product_units,
      db.audit_logs,
    ],
    async () => {
      let total = 0;
      const receiptItems: ReceiptItem[] = [];
      const batches: StockBatch[] = [];
      const movements: StockMovement[] = [];

      for (const item of params.items) {
        const factor = await getUnitFactor(item.productId, item.unitId);
        const qtyBase = item.qty * factor;
        const buyPricePerBase = factor > 0 ? item.buyPrice / factor : item.buyPrice;
        total += item.qty * item.buyPrice;

        const receiptItemId = newId();
        receiptItems.push({
          id: receiptItemId,
          receipt_id: receiptId,
          product_id: item.productId,
          unit_id: item.unitId,
          qty: item.qty,
          qty_base: qtyBase,
          buy_price: item.buyPrice,
          batch_no: item.batchNo,
          expiry_date: item.expiryDate || undefined,
        });

        const batchId = newId();
        batches.push({
          id: batchId,
          product_id: item.productId,
          batch_no: item.batchNo || `B-${Date.now().toString().slice(-5)}`,
          expiry_date: item.expiryDate || undefined,
          qty_remaining_base: qtyBase,
          buy_price: buyPricePerBase,
          receipt_item_id: receiptItemId,
        });

        movements.push({
          id: newId(),
          product_id: item.productId,
          batch_id: batchId,
          type: 'in',
          qty_base: qtyBase,
          ref_type: 'receipt',
          ref_id: receiptId,
          reason: `Penerimaan ${params.invoiceNo}`,
          created_by: params.userId,
          created_at: now,
          synced: false,
        });

        if (!item.keepUnitBuyPrice) {
          await db.products.update(item.productId, {
            buy_price_last: buyPricePerBase,
          });
        }
      }

      await db.receipts.add({
        id: receiptId,
        supplier_id: params.supplierId || undefined,
        invoice_no: params.invoiceNo,
        received_at: now,
        total,
        paid: total,
        note: params.note,
        created_by: params.userId,
      });

      await db.receipt_items.bulkAdd(receiptItems);
      await db.stock_batches.bulkAdd(batches);
      await db.stock_movements.bulkAdd(movements);
      await db.audit_logs.add({
        id: newId(),
        user_id: params.userId,
        action: 'create',
        entity: 'receipt',
        entity_id: receiptId,
        detail: `Penerimaan ${params.invoiceNo} (${params.items.length} baris)`,
        created_at: now,
      });
    }
  );

  return receiptId;
}

/**
 * Mengurutkan batch berdasarkan FEFO (expired terdekat lebih dulu, tanpa expired di akhir).
 */
export function sortBatchesFEFO(batches: StockBatch[]): StockBatch[] {
  return [...batches].sort((a, b) => {
    if (a.expiry_date && b.expiry_date) {
      return a.expiry_date.localeCompare(b.expiry_date);
    }
    if (a.expiry_date) return -1;
    if (b.expiry_date) return 1;
    return a.id.localeCompare(b.id);
  });
}

/**
 * Mencatat transaksi penjualan dengan pemotongan batch FEFO dan update stock_movements.
 */
export async function recordSale(params: {
  invoiceNo: string;
  customerId?: string;
  discount: number;
  paymentMethod: PaymentMethod;
  paidAmount: number;
  note: string;
  userId: string;
  items: Array<{
    productId: string;
    unitId: string;
    qty: number;
    sellPrice: number;
  }>;
}): Promise<Sale> {
  const saleId = newId();
  const now = new Date().toISOString();
  let createdSale!: Sale;

  await db.transaction(
    'rw',
    [
      db.sales,
      db.sale_items,
      db.stock_batches,
      db.stock_movements,
      db.products,
      db.product_units,
      db.audit_logs,
    ],
    async () => {
      let subtotal = 0;
      const saleItems: SaleItem[] = [];
      const movements: StockMovement[] = [];

      for (const item of params.items) {
        const factor = await getUnitFactor(item.productId, item.unitId);
        let remainingToDeduct = item.qty * factor;
        const lineSubtotal = item.qty * item.sellPrice;
        subtotal += lineSubtotal;

        const product = await db.products.get(item.productId);
        const fallbackBuyPrice = product?.buy_price_last ?? 0;

        const rawBatches = await db.stock_batches
          .where('product_id')
          .equals(item.productId)
          .filter((b) => b.qty_remaining_base > 0)
          .toArray();
        const orderedBatches = sortBatchesFEFO(rawBatches);

        let totalCogs = 0;
        let primaryBatchId: string | undefined;

        for (const batch of orderedBatches) {
          if (remainingToDeduct <= 0) break;
          const take = Math.min(batch.qty_remaining_base, remainingToDeduct);
          if (!primaryBatchId) primaryBatchId = batch.id;

          await db.stock_batches.update(batch.id, {
            qty_remaining_base: batch.qty_remaining_base - take,
          });

          totalCogs += take * batch.buy_price;
          remainingToDeduct -= take;

          movements.push({
            id: newId(),
            product_id: item.productId,
            batch_id: batch.id,
            type: 'out',
            qty_base: -take,
            ref_type: 'sale',
            ref_id: saleId,
            reason: `Penjualan ${params.invoiceNo}`,
            created_by: params.userId,
            created_at: now,
            synced: false,
          });
        }

        // Jika stok batch tidak cukup tetapi diizinkan lanjut oleh pemilik
        if (remainingToDeduct > 0) {
          totalCogs += remainingToDeduct * fallbackBuyPrice;
          movements.push({
            id: newId(),
            product_id: item.productId,
            batch_id: primaryBatchId,
            type: 'out',
            qty_base: -remainingToDeduct,
            ref_type: 'sale',
            ref_id: saleId,
            reason: `Penjualan ${params.invoiceNo} (stok minus)`,
            created_by: params.userId,
            created_at: now,
            synced: false,
          });
        }

        saleItems.push({
          id: newId(),
          sale_id: saleId,
          product_id: item.productId,
          unit_id: item.unitId,
          qty: item.qty,
          qty_base: item.qty * factor,
          sell_price: item.sellPrice,
          cogs: totalCogs,
          batch_id: primaryBatchId,
        });
      }

      const total = Math.max(0, subtotal - params.discount);
      const changeAmount =
        params.paymentMethod === 'kasbon'
          ? 0
          : Math.max(0, params.paidAmount - total);

      createdSale = {
        id: saleId,
        invoice_no: params.invoiceNo,
        customer_id: params.customerId || undefined,
        sold_at: now,
        subtotal,
        discount: params.discount,
        total,
        payment_method: params.paymentMethod,
        paid_amount: params.paidAmount,
        change_amount: changeAmount,
        status: params.paymentMethod === 'kasbon' ? 'debt' : 'paid',
        note: params.note,
        created_by: params.userId,
      };

      await db.sales.add(createdSale);
      await db.sale_items.bulkAdd(saleItems);
      await db.stock_movements.bulkAdd(movements);
      await db.audit_logs.add({
        id: newId(),
        user_id: params.userId,
        action: 'create',
        entity: 'sale',
        entity_id: saleId,
        detail: `Penjualan ${params.invoiceNo} senilai ${total}`,
        created_at: now,
      });
    }
  );

  // Pengurangan stok atomic di server Supabase agar anti-bentrok antar HP
  if (typeof navigator !== 'undefined' && navigator.onLine) {
    const supabase = getSupabase();
    Promise.all(
      params.items.map(async (it) => {
        const pu = await db.product_units
          .where('[product_id+unit_id]')
          .equals([it.productId, it.unitId])
          .first();
        const qtyBase = it.qty * (pu?.factor_to_base ?? 1);
        return supabase.rpc('deduct_stock_atomic', {
          p_product_id: it.productId,
          p_qty_base: qtyBase,
        });
      })
    ).catch(() => {});
  }

  return createdSale;
}

/**
 * Penyesuaian stok manual (hanya Pemilik) dengan alasan wajib & audit log.
 */
export async function adjustStock(params: {
  productId: string;
  diffBase: number;
  reason: string;
  userId: string;
}): Promise<void> {
  if (!params.reason.trim()) {
    throw new Error('Alasan penyesuaian stok wajib diisi');
  }
  const now = new Date().toISOString();
  const adjId = newId();

  await db.transaction('rw', [db.stock_movements, db.stock_batches, db.audit_logs], async () => {
    await db.stock_movements.add({
      id: newId(),
      product_id: params.productId,
      type: 'adjust',
      qty_base: params.diffBase,
      ref_type: 'adjustment',
      ref_id: adjId,
      reason: params.reason.trim(),
      created_by: params.userId,
      created_at: now,
      synced: false,
    });

    if (params.diffBase < 0) {
      let rem = Math.abs(params.diffBase);
      const batches = sortBatchesFEFO(
        await db.stock_batches
          .where('product_id')
          .equals(params.productId)
          .filter((b) => b.qty_remaining_base > 0)
          .toArray()
      );
      for (const b of batches) {
        if (rem <= 0) break;
        const take = Math.min(b.qty_remaining_base, rem);
        await db.stock_batches.update(b.id, {
          qty_remaining_base: b.qty_remaining_base - take,
        });
        rem -= take;
      }
    } else if (params.diffBase > 0) {
      const prod = await db.products.get(params.productId);
      await db.stock_batches.add({
        id: newId(),
        product_id: params.productId,
        batch_no: 'ADJ-' + Date.now().toString().slice(-4),
        qty_remaining_base: params.diffBase,
        buy_price: prod?.buy_price_last ?? 0,
      });
    }

    await db.audit_logs.add({
      id: newId(),
      user_id: params.userId,
      action: 'adjust',
      entity: 'product',
      entity_id: params.productId,
      detail: `Koreksi stok ${params.diffBase > 0 ? '+' : ''}${params.diffBase}: ${params.reason.trim()}`,
      created_at: now,
    });
  });
}

/**
 * Membatalkan (void) transaksi penjualan dengan alasan wajib (hanya Pemilik).
 */
export async function voidSale(params: {
  saleId: string;
  reason: string;
  userId: string;
}): Promise<void> {
  if (!params.reason.trim()) {
    throw new Error('Alasan pembatalan wajib diisi');
  }
  const now = new Date().toISOString();

  await db.transaction(
    'rw',
    [db.sales, db.sale_items, db.stock_movements, db.stock_batches, db.audit_logs],
    async () => {
      const sale = await db.sales.get(params.saleId);
      if (!sale || sale.status === 'void') return;

      const items = await db.sale_items.where('sale_id').equals(params.saleId).toArray();
      const movements: StockMovement[] = [];

      for (const item of items) {
        movements.push({
          id: newId(),
          product_id: item.product_id,
          batch_id: item.batch_id,
          type: 'return_in',
          qty_base: item.qty_base,
          ref_type: 'void_sale',
          ref_id: params.saleId,
          reason: `Void ${sale.invoice_no}: ${params.reason.trim()}`,
          created_by: params.userId,
          created_at: now,
          synced: false,
        });

        if (item.batch_id) {
          const batch = await db.stock_batches.get(item.batch_id);
          if (batch) {
            await db.stock_batches.update(batch.id, {
              qty_remaining_base: batch.qty_remaining_base + item.qty_base,
            });
          }
        }
      }

      await db.sales.update(params.saleId, {
        status: 'void',
        note: `${sale.note ? sale.note + ' | ' : ''}VOID: ${params.reason.trim()}`,
      });
      await db.stock_movements.bulkAdd(movements);
      await db.audit_logs.add({
        id: newId(),
        user_id: params.userId,
        action: 'void',
        entity: 'sale',
        entity_id: params.saleId,
        detail: `Void ${sale.invoice_no}: ${params.reason.trim()}`,
        created_at: now,
      });
    }
  );
}

/** Catat aktivitas admin ke audit_logs agar tampil di Riwayat Aktivitas */
export async function logAudit(params: {
  userId: string;
  action: string;
  entity: string;
  entityId: string;
  detail: string;
}): Promise<void> {
  await db.audit_logs.add({
    id: newId(),
    user_id: params.userId,
    action: params.action,
    entity: params.entity,
    entity_id: params.entityId,
    detail: params.detail,
    created_at: new Date().toISOString(),
  });
}

/** Admin: hapus transaksi kasir, kembalikan stok, dan catat di Riwayat Aktivitas */
export async function deleteSale(params: {
  saleId: string;
  userId: string;
  reason: string;
}): Promise<void> {
  const now = new Date().toISOString();
  await db.transaction(
    'rw',
    [db.sales, db.sale_items, db.stock_movements, db.stock_batches, db.audit_logs],
    async () => {
      const sale = await db.sales.get(params.saleId);
      if (!sale) return;

      const items = await db.sale_items.where('sale_id').equals(params.saleId).toArray();
      const movements: StockMovement[] = [];

      if (sale.status !== 'void') {
        for (const item of items) {
          movements.push({
            id: newId(),
            product_id: item.product_id,
            batch_id: item.batch_id,
            type: 'return_in',
            qty_base: item.qty_base,
            ref_type: 'delete_sale',
            ref_id: params.saleId,
            reason: `Hapus transaksi ${sale.invoice_no}: ${params.reason.trim() || 'Dihapus Admin'}`,
            created_by: params.userId,
            created_at: now,
            synced: false,
          });

          if (item.batch_id) {
            const batch = await db.stock_batches.get(item.batch_id);
            if (batch) {
              await db.stock_batches.update(batch.id, {
                qty_remaining_base: batch.qty_remaining_base + item.qty_base,
              });
            }
          }
        }
      }

      if (movements.length > 0) {
        await db.stock_movements.bulkAdd(movements);
      }
      await db.sale_items.where('sale_id').equals(params.saleId).delete();
      await db.sales.delete(params.saleId);
      await db.audit_logs.add({
        id: newId(),
        user_id: params.userId,
        action: 'hapus',
        entity: 'sale',
        entity_id: params.saleId,
        detail: `Hapus transaksi kasir ${sale.invoice_no} (${params.reason.trim() || 'Koreksi Admin'})`,
        created_at: now,
      });
    }
  );
}

/** Admin: edit item barang masuk, sesuaikan stok batch, dan catat di Riwayat Aktivitas */
export async function updateReceiptItem(params: {
  itemId: string;
  newQty: number;
  newBuyPrice: number;
  newBatchNo: string;
  newExpiryDate?: string;
  userId: string;
  productName: string;
}): Promise<void> {
  const now = new Date().toISOString();
  await db.transaction(
    'rw',
    [db.receipts, db.receipt_items, db.stock_batches, db.stock_movements, db.product_units, db.products, db.audit_logs],
    async () => {
      const item = await db.receipt_items.get(params.itemId);
      if (!item) return;

      const factor = await getUnitFactor(item.product_id, item.unit_id);
      const newQtyBase = params.newQty * factor;
      const diffBase = newQtyBase - item.qty_base;
      const buyPerBase = factor > 0 ? params.newBuyPrice / factor : params.newBuyPrice;

      await db.receipt_items.update(item.id, {
        qty: params.newQty,
        qty_base: newQtyBase,
        buy_price: params.newBuyPrice,
        batch_no: params.newBatchNo,
        expiry_date: params.newExpiryDate || undefined,
      });

      const batch = await db.stock_batches
        .where('product_id')
        .equals(item.product_id)
        .filter((b) => b.receipt_item_id === item.id)
        .first();
      if (batch) {
        await db.stock_batches.update(batch.id, {
          qty_remaining_base: Math.max(0, batch.qty_remaining_base + diffBase),
          buy_price: buyPerBase,
          batch_no: params.newBatchNo || batch.batch_no,
          expiry_date: params.newExpiryDate || undefined,
        });
      }

      // Recalculate receipt total
      const allItems = await db.receipt_items.where('receipt_id').equals(item.receipt_id).toArray();
      const newTotal = allItems.reduce((sum, x) => sum + x.qty * x.buy_price, 0);
      await db.receipts.update(item.receipt_id, { total: newTotal, paid: newTotal });

      if (diffBase !== 0) {
        await db.stock_movements.add({
          id: newId(),
          product_id: item.product_id,
          batch_id: batch?.id,
          type: 'adjust',
          qty_base: diffBase,
          ref_type: 'edit_receipt',
          ref_id: item.receipt_id,
          reason: `Edit barang masuk (${params.productName})`,
          created_by: params.userId,
          created_at: now,
          synced: false,
        });
      }

      await db.audit_logs.add({
        id: newId(),
        user_id: params.userId,
        action: 'edit',
        entity: 'receipt_item',
        entity_id: item.id,
        detail: `Edit barang masuk ${params.productName}: qty ${item.qty} -> ${params.newQty}, HPP Rp ${params.newBuyPrice.toLocaleString('id-ID')}`,
        created_at: now,
      });
    }
  );
}

/** Admin: hapus item barang masuk, kurangi stok batch, dan catat di Riwayat Aktivitas */
export async function deleteReceiptItem(params: {
  itemId: string;
  userId: string;
  productName: string;
}): Promise<void> {
  const now = new Date().toISOString();
  await db.transaction(
    'rw',
    [db.receipts, db.receipt_items, db.stock_batches, db.stock_movements, db.audit_logs],
    async () => {
      const item = await db.receipt_items.get(params.itemId);
      if (!item) return;

      const batch = await db.stock_batches
        .where('product_id')
        .equals(item.product_id)
        .filter((b) => b.receipt_item_id === item.id)
        .first();
      if (batch) {
        await db.stock_batches.update(batch.id, {
          qty_remaining_base: Math.max(0, batch.qty_remaining_base - item.qty_base),
        });
      }

      await db.stock_movements.add({
        id: newId(),
        product_id: item.product_id,
        batch_id: batch?.id,
        type: 'adjust',
        qty_base: -item.qty_base,
        ref_type: 'delete_receipt',
        ref_id: item.receipt_id,
        reason: `Hapus barang masuk (${params.productName})`,
        created_by: params.userId,
        created_at: now,
        synced: false,
      });

      await db.receipt_items.delete(item.id);
      const remaining = await db.receipt_items.where('receipt_id').equals(item.receipt_id).toArray();
      if (remaining.length === 0) {
        await db.receipts.delete(item.receipt_id);
      } else {
        const newTotal = remaining.reduce((sum, x) => sum + x.qty * x.buy_price, 0);
        await db.receipts.update(item.receipt_id, { total: newTotal, paid: newTotal });
      }

      await db.audit_logs.add({
        id: newId(),
        user_id: params.userId,
        action: 'hapus',
        entity: 'receipt_item',
        entity_id: item.id,
        detail: `Hapus barang masuk ${params.productName} (qty ${item.qty})`,
        created_at: now,
      });
    }
  );
}

/** Cek audit stok cepat dari menu Barang & Stok (bisa dikerjakan siapa saja: Sesuai atau Hilang) */
export async function recordQuickAudit(params: {
  productId: string;
  status: 'sesuai' | 'hilang';
  lostQty?: number;
  note?: string;
  userId: string;
}): Promise<void> {
  const now = new Date().toISOString();
  const lost = params.status === 'hilang' ? Math.max(0, params.lostQty ?? 0) : 0;
  if (params.status === 'hilang' && lost <= 0) {
    throw new Error('Masukkan jumlah barang yang hilang (> 0)');
  }

  await db.transaction(
    'rw',
    [db.products, db.stock_movements, db.audit_logs],
    async () => {
      const prod = await db.products.get(params.productId);
      const prodName = prod?.name ?? 'Produk';

      await db.products.update(params.productId, {
        last_audit_status: params.status,
        last_audit_lost_qty: lost,
        last_audit_at: now,
        last_audit_by: params.userId,
        updated_at: now,
        updated_by: params.userId,
      });

      const reasonText =
        params.status === 'sesuai'
          ? `Audit Stok: Sesuai${params.note?.trim() ? ` (${params.note.trim()})` : ''}`
          : `Laporan Hilang: ${lost} satuan${params.note?.trim() ? ` (${params.note.trim()})` : ''}`;

      // Catat laporan hilang tanpa memotong stok dulu (qty_base = 0, resolved = false)
      await db.stock_movements.add({
        id: newId(),
        product_id: params.productId,
        type: params.status === 'sesuai' ? 'opname' : 'adjust',
        qty_base: 0,
        ref_type: params.status === 'sesuai' ? 'quick_audit' : 'kehilangan',
        ref_id: params.productId,
        reason: reasonText,
        created_by: params.userId,
        created_at: now,
        synced: false,
        reported_qty: params.status === 'hilang' ? lost : undefined,
        resolved: params.status === 'hilang' ? false : undefined,
      });

      await db.audit_logs.add({
        id: newId(),
        user_id: params.userId,
        action: params.status === 'sesuai' ? 'audit_sesuai' : 'lapor_hilang',
        entity: 'product',
        entity_id: params.productId,
        detail: `${prodName} — ${reasonText}`,
        created_at: now,
      });
    }
  );
}

/** Admin: proses catatan kehilangan & kurangi stok sistem dari menu Catatan Kehilangan */
export async function resolveLossMovement(params: {
  movementId: string;
  userId: string;
}): Promise<void> {
  const now = new Date().toISOString();
  await db.transaction(
    'rw',
    [db.products, db.stock_batches, db.stock_movements, db.audit_logs],
    async () => {
      const m = await db.stock_movements.get(params.movementId);
      if (!m || m.resolved) return;

      const lost = m.reported_qty ?? Math.abs(m.qty_base);
      if (lost <= 0) return;

      const prod = await db.products.get(m.product_id);
      const prodName = prod?.name ?? 'Produk';

      const batches = sortBatchesFEFO(
        await db.stock_batches
          .where('product_id')
          .equals(m.product_id)
          .filter((b) => b.qty_remaining_base > 0)
          .toArray()
      );
      let remainingToDeduct = lost;
      for (const b of batches) {
        if (remainingToDeduct <= 0) break;
        const take = Math.min(b.qty_remaining_base, remainingToDeduct);
        await db.stock_batches.update(b.id, {
          qty_remaining_base: b.qty_remaining_base - take,
        });
        remainingToDeduct -= take;
      }

      await db.stock_movements.update(m.id, {
        qty_base: -lost,
        resolved: true,
        resolved_at: now,
        resolved_by: params.userId,
      });

      await db.audit_logs.add({
        id: newId(),
        user_id: params.userId,
        action: 'potong_stok_hilang',
        entity: 'product',
        entity_id: m.product_id,
        detail: `Potong stok hilang ${prodName}: -${lost} satuan`,
        created_at: now,
      });
    }
  );
}

/** Catat pengeluaran barang ke karyawan/divisi -> potong stok FEFO & catat stock_movements */
export async function recordOutgoing(params: {
  takerName: string;
  divisionName: string;
  takenAt?: string;
  note?: string;
  userId: string;
  items: Array<{
    productId: string;
    unitId: string;
    qty: number;
  }>;
}): Promise<string> {
  const outgoingId = newId();
  const timestamp = params.takenAt || new Date().toISOString();
  const taker = params.takerName.trim();
  const division = params.divisionName.trim() || 'Operasional';
  const noteSuffix = params.note?.trim() ? ` — ${params.note.trim()}` : '';

  await db.transaction(
    'rw',
    [db.products, db.product_units, db.stock_batches, db.stock_movements, db.audit_logs],
    async () => {
      const movements: StockMovement[] = [];
      const summaryParts: string[] = [];

      for (const item of params.items) {
        const prod = await db.products.get(item.productId);
        const factor = await getUnitFactor(item.productId, item.unitId);
        const qtyBase = item.qty * factor;

        const currentStock = await getProductStock(item.productId);
        if (currentStock < qtyBase) {
          throw new Error(
            `Stok "${prod?.name ?? 'Produk'}" tidak cukup (tersisa ${currentStock}, butuh ${qtyBase})`
          );
        }

        const batches = sortBatchesFEFO(
          await db.stock_batches
            .where('product_id')
            .equals(item.productId)
            .filter((b) => b.qty_remaining_base > 0)
            .toArray()
        );

        let remainingToDeduct = qtyBase;
        for (const batch of batches) {
          if (remainingToDeduct <= 0) break;
          const take = Math.min(batch.qty_remaining_base, remainingToDeduct);
          await db.stock_batches.update(batch.id, {
            qty_remaining_base: batch.qty_remaining_base - take,
          });
          movements.push({
            id: newId(),
            product_id: item.productId,
            batch_id: batch.id,
            type: 'out',
            qty_base: -take,
            ref_type: 'keluar',
            ref_id: outgoingId,
            reason: `Keluar ke ${taker} (${division})${noteSuffix}`,
            created_by: params.userId,
            created_at: timestamp,
            synced: false,
          });
          remainingToDeduct -= take;
        }

        if (remainingToDeduct > 0) {
          movements.push({
            id: newId(),
            product_id: item.productId,
            batch_id: undefined,
            type: 'out',
            qty_base: -remainingToDeduct,
            ref_type: 'keluar',
            ref_id: outgoingId,
            reason: `Keluar ke ${taker} (${division})${noteSuffix}`,
            created_by: params.userId,
            created_at: timestamp,
            synced: false,
          });
        }

        summaryParts.push(`${prod?.name ?? 'Produk'} (${qtyBase})`);
      }

      await db.stock_movements.bulkAdd(movements);
      await db.audit_logs.add({
        id: newId(),
        user_id: params.userId,
        action: 'barang_keluar',
        entity: 'stock_movement',
        entity_id: outgoingId,
        detail: `Barang keluar ke ${taker} (${division}): ${summaryParts.join(', ')}${noteSuffix}`,
        created_at: timestamp,
      });
    }
  );

  return outgoingId;
}

/** Admin: hapus catatan barang keluar, kembalikan stok batch, dan catat di Riwayat Aktivitas */
export async function deleteOutgoingMovement(params: {
  movementId: string;
  userId: string;
}): Promise<void> {
  const now = new Date().toISOString();
  await db.transaction(
    'rw',
    [db.products, db.stock_batches, db.stock_movements, db.audit_logs],
    async () => {
      const m = await db.stock_movements.get(params.movementId);
      if (!m) return;

      const restoreQty = Math.abs(m.qty_base);
      const prod = await db.products.get(m.product_id);

      if (restoreQty > 0 && m.batch_id) {
        const batch = await db.stock_batches.get(m.batch_id);
        if (batch) {
          await db.stock_batches.update(batch.id, {
            qty_remaining_base: batch.qty_remaining_base + restoreQty,
          });
        } else {
          await db.stock_batches.put({
            id: m.batch_id,
            product_id: m.product_id,
            batch_no: `RET-${Date.now().toString().slice(-5)}`,
            qty_remaining_base: restoreQty,
            buy_price: prod?.buy_price_last ?? 0,
          });
        }
      } else if (restoreQty > 0) {
        await db.stock_batches.add({
          id: newId(),
          product_id: m.product_id,
          batch_no: `RET-${Date.now().toString().slice(-5)}`,
          qty_remaining_base: restoreQty,
          buy_price: prod?.buy_price_last ?? 0,
        });
      }

      await db.stock_movements.delete(m.id);

      await db.audit_logs.add({
        id: newId(),
        user_id: params.userId,
        action: 'hapus',
        entity: 'barang_keluar',
        entity_id: m.id,
        detail: `Hapus barang keluar ${prod?.name ?? 'Produk'} (+${restoreQty} satuan dikembalikan) — ${m.reason}`,
        created_at: now,
      });
    }
  );
}
