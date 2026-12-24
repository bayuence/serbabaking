import { useEffect, useState } from 'preact/hooks';
import { db } from '../lib/db';
import { getAllProductStocks, logAudit, recordQuickAudit, sortBatchesFEFO } from '../lib/ledger';
import { fullSync } from '../lib/sync';
import { daysUntil, formatDate, formatDateTimeFull, formatQty, formatRibuan, formatRupiah, newId, parseRibuan } from '../lib/format';
import type { Category, Product, ProductBarcode, ProductUnit, StockBatch, StockMovement, Supplier, Unit, User } from '../types/models';
import { isOwner } from '../stores/auth';
import { Icon } from '../components/Icon';
import { BarcodeLabelModal } from '../components/BarcodeLabelModal';
import { Scanner } from '../components/Scanner';
import { findByBarcode } from '../lib/barcode';

interface BarangPageProps {
  user: User;
  adminMode?: boolean;
}

type FilterMode = 'all' | 'low' | 'expiry' | 'zero' | 'unpriced';

export function BarangPage({ user, adminMode = false }: BarangPageProps) {
  const owner = isOwner(user);
  const canCrud = adminMode && owner;
  const [products, setProducts] = useState<Product[]>([]);
  const [barcodes, setBarcodes] = useState<ProductBarcode[]>([]);
  const [productUnits, setProductUnits] = useState<ProductUnit[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [batches, setBatches] = useState<StockBatch[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [lastMoveMap, setLastMoveMap] = useState<Record<string, StockMovement>>({});
  const [unresolvedLossIds, setUnresolvedLossIds] = useState<Set<string>>(new Set());
  const [stockMap, setStockMap] = useState<Record<string, number>>({});
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');

  const [stockCardProduct, setStockCardProduct] = useState<Product | null>(null);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [auditStatus, setAuditStatus] = useState<'sesuai' | 'hilang'>('sesuai');
  const [auditLostQty, setAuditLostQty] = useState('');
  const [auditNote, setAuditNote] = useState('');
  const [auditError, setAuditError] = useState('');
  const [auditSaving, setAuditSaving] = useState(false);
  const [displayQtyInput, setDisplayQtyInput] = useState('');
  const [displaySaving, setDisplaySaving] = useState(false);
  const [displaySavedMsg, setDisplaySavedMsg] = useState(false);

  const [editing, setEditing] = useState<Product | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [formName, setFormName] = useState('');
  const [formSku, setFormSku] = useState('');
  const [formBrand, setFormBrand] = useState('');
  const [formCatId, setFormCatId] = useState('');
  const [formUnitId, setFormUnitId] = useState('');
  const [formBuyPrice, setFormBuyPrice] = useState('0');
  const [formSellPrice, setFormSellPrice] = useState('0');
  const [formBulkUnitId, setFormBulkUnitId] = useState('');
  const [formHasBulk, setFormHasBulk] = useState(false);
  const [formBulkTargetUnitId, setFormBulkTargetUnitId] = useState('');
  const [formBulkFactor, setFormBulkFactor] = useState('12');
  const [formBulkBuyPrice, setFormBulkBuyPrice] = useState('');
  const [formBulkSellPrice, setFormBulkSellPrice] = useState('');
  const [formBulkBarcode, setFormBulkBarcode] = useState('');
  const [scanFieldTarget, setScanFieldTarget] = useState<'unit' | 'bulk' | null>(null);
  const [formStockQty, setFormStockQty] = useState('');
  const [formInitialStock, setFormInitialStock] = useState(0);
  const [formDisplayQty, setFormDisplayQty] = useState('0');
  const [formMinStock, setFormMinStock] = useState('5');
  const [formNewBarcode, setFormNewBarcode] = useState('');
  const [formSupplierId, setFormSupplierId] = useState('');
  const [formSalesName, setFormSalesName] = useState('');
  const [formSupplierLinks, setFormSupplierLinks] = useState<Array<{ supplier_id: string; sales_name?: string }>>([]);

  const [labelTarget, setLabelTarget] = useState<{
    name: string; barcode: string; sellPrice: number; unitName: string;
  } | null>(null);
  const [scanningBarang, setScanningBarang] = useState(false);
  const [scanResult, setScanResult] = useState<{ product: Product; stock: number } | null>(null);

  const loadData = async () => {
    const [p, b, c, u, s, sb, us, pu, allMovs, supList] = await Promise.all([
      db.products.filter((x) => x.active).toArray(),
      db.product_barcodes.toArray(),
      db.categories.toArray(),
      db.units.toArray(),
      getAllProductStocks(),
      db.stock_batches.filter((x) => x.qty_remaining_base > 0).toArray(),
      db.users.toArray(),
      db.product_units.toArray(),
      db.stock_movements.toArray(),
      db.suppliers.orderBy('name').toArray(),
    ]);
    const latestMoves: Record<string, StockMovement> = {};
    const unresolvedLosses = new Set<string>();
    for (const m of allMovs) {
      const cur = latestMoves[m.product_id];
      if (!cur || m.created_at > cur.created_at) {
        latestMoves[m.product_id] = m;
      }
      if (m.ref_type === 'kehilangan' && m.resolved === false) {
        unresolvedLosses.add(m.product_id);
      }
    }
    p.sort((a, b) =>
      a.name.trim().localeCompare(b.name.trim(), 'id', { sensitivity: 'base', numeric: true })
    );
    setProducts(p); setBarcodes(b); setCategories(c); setUnits(u); setStockMap(s); setBatches(sb); setUsers(us); setProductUnits(pu); setLastMoveMap(latestMoves); setUnresolvedLossIds(unresolvedLosses); setSuppliers(supList);
  };

  useEffect(() => {
    loadData();
    const onSynced = () => { loadData(); };
    window.addEventListener('serbabaking:synced', onSynced);
    return () => window.removeEventListener('serbabaking:synced', onSynced);
  }, []);

  const unitMap = new Map(units.map((u) => [u.id, u]));
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const userMap = new Map(users.map((u) => [u.id, u]));
  userMap.set(user.id, user);

  const openStockCard = async (p: Product) => {
    setStockCardProduct(p);
    setAuditStatus('sesuai');
    setAuditLostQty('');
    setAuditNote('');
    setAuditError('');
    setDisplayQtyInput(String(p.display_qty ?? 0));
    setDisplaySavedMsg(false);
    const movs = await db.stock_movements
      .where('product_id').equals(p.id).reverse().sortBy('created_at');
    setMovements(movs.reverse());
  };

  const handleSaveDisplayQty = async (e: Event) => {
    e.preventDefault();
    if (!stockCardProduct) return;
    const total = stockMap[stockCardProduct.id] ?? 0;
    const parsed = Math.max(0, Math.min(total, parseFloat(displayQtyInput) || 0));
    setDisplaySaving(true);
    try {
      await db.products.update(stockCardProduct.id, {
        display_qty: parsed,
        updated_at: new Date().toISOString(),
        updated_by: user.id,
      });
      await logAudit({
        userId: user.id,
        action: 'edit',
        entity: 'display_qty',
        entityId: stockCardProduct.id,
        detail: `Atur stok display ${stockCardProduct.name}: ${formatQty(parsed)} (Gudang: ${formatQty(Math.max(0, total - parsed))})`,
      });
      setStockCardProduct({ ...stockCardProduct, display_qty: parsed });
      setDisplayQtyInput(String(parsed));
      setDisplaySavedMsg(true);
      setTimeout(() => setDisplaySavedMsg(false), 2000);
      await loadData();
      if (navigator.onLine) fullSync({ push: true }).catch(() => {});
    } finally {
      setDisplaySaving(false);
    }
  };

  const handleQuickAudit = async (e: Event) => {
    e.preventDefault();
    if (!stockCardProduct) return;
    const lostNum = auditStatus === 'hilang' ? parseFloat(auditLostQty) : 0;
    if (auditStatus === 'hilang' && (isNaN(lostNum) || lostNum <= 0)) {
      setAuditError('Masukkan jumlah barang yang hilang (> 0)');
      return;
    }
    setAuditSaving(true);
    setAuditError('');
    try {
      await recordQuickAudit({
        productId: stockCardProduct.id,
        status: auditStatus,
        lostQty: lostNum,
        note: auditNote,
        userId: user.id,
      });
      await loadData();
      const updated = await db.products.get(stockCardProduct.id);
      if (updated) await openStockCard(updated);
    } catch (err) {
      setAuditError((err as Error).message);
    } finally {
      setAuditSaving(false);
    }
  };

  const openCreate = () => {
    const dusUnit = units.find((u) => u.name.toLowerCase() === 'dus') ?? units[0];
    setEditing(null);
    setFormName(''); setFormSku('SBM-' + Date.now().toString().slice(-4));
    setFormBrand(''); setFormCatId(categories[0]?.id ?? '');
    setFormUnitId(units[0]?.id ?? ''); setFormBuyPrice('');
    setFormSellPrice('');
    setFormBulkUnitId('');
    setFormHasBulk(false);
    setFormBulkTargetUnitId(dusUnit?.id ?? '');
    setFormBulkFactor('12');
    setFormBulkBuyPrice(''); setFormBulkSellPrice(''); setFormBulkBarcode('');
    setScanFieldTarget(null);
    setFormStockQty('0');
    setFormInitialStock(0);
    setFormDisplayQty('0');
    setFormMinStock('5'); setFormNewBarcode('2000' + Date.now().toString().slice(-9));
    setFormSupplierId('');
    setFormSalesName('');
    setFormSupplierLinks([]);
    setShowForm(true);
  };

  const openEdit = (p: Product) => {
    const bulk = productUnits.find((pu) => pu.product_id === p.id && pu.factor_to_base > 1);
    const dusUnit = units.find((u) => u.name.toLowerCase() === 'dus') ?? units.find((u) => u.id !== p.base_unit_id) ?? units[0];
    setEditing(p); setFormName(p.name); setFormSku(p.sku);
    setFormBrand(p.brand); setFormCatId(p.category_id);
    setFormUnitId(p.base_unit_id);
    setFormSupplierId(p.supplier_id ?? '');
    setFormSalesName(p.sales_name ?? '');
    setFormSupplierLinks(
      p.supplier_links && p.supplier_links.length > 0
        ? p.supplier_links
        : p.supplier_id
        ? [{ supplier_id: p.supplier_id, sales_name: p.sales_name }]
        : []
    );
    setFormDisplayQty(String(p.display_qty ?? 0));
    setFormBuyPrice(p.buy_price_last > 0 ? formatRibuan(p.buy_price_last) : '');
    setFormSellPrice(p.sell_price > 0 ? formatRibuan(p.sell_price) : '');
    setFormBulkUnitId(bulk?.id ?? '');
    setFormHasBulk(!!bulk);
    setFormBulkTargetUnitId(bulk?.unit_id ?? dusUnit?.id ?? '');
    setFormBulkFactor(bulk ? String(bulk.factor_to_base) : '12');
    setFormBulkBuyPrice(bulk?.buy_price && bulk.buy_price > 0 ? formatRibuan(bulk.buy_price) : '');
    setFormBulkSellPrice(bulk?.sell_price && bulk.sell_price > 0 ? formatRibuan(bulk.sell_price) : '');
    setFormBulkBarcode('');
    setScanFieldTarget(null);
    const initStk = stockMap[p.id] ?? 0;
    setFormStockQty(String(initStk));
    setFormInitialStock(initStk);
    setFormMinStock(String(p.min_stock)); setFormNewBarcode('');
    setShowForm(true);
  };

  const effectiveBuyPrice = owner
    ? parseRibuan(formBuyPrice)
    : (editing?.buy_price_last ?? 0);
  const currentSellPrice = parseRibuan(formSellPrice);
  const isSellBelowBuy = effectiveBuyPrice > 0 && currentSellPrice > 0 && currentSellPrice < effectiveBuyPrice;

  const bulkBuyNum = parseRibuan(formBulkBuyPrice);
  const bulkSellNum = parseRibuan(formBulkSellPrice);
  const isBulkSellBelowBuy = bulkBuyNum > 0 && bulkSellNum > 0 && bulkSellNum < bulkBuyNum;

  const handleSave = async (e: Event) => {
    e.preventDefault();
    if (!formName.trim() || isSellBelowBuy || isBulkSellBelowBuy) return;
    const nowIso = new Date().toISOString();
    let targetProductId = editing?.id ?? newId();
    const buyNum = owner ? parseRibuan(formBuyPrice) : (editing?.buy_price_last ?? 0);
    const sellNum = parseRibuan(formSellPrice);
    const bulkFactorNum = Math.max(2, parseFloat(formBulkFactor) || 12);

    if (editing) {
      await db.products.update(editing.id, {
        name: formName.trim(), sku: formSku.trim(), brand: formBrand.trim(),
        category_id: formCatId, base_unit_id: formUnitId,
        buy_price_last: buyNum,
        sell_price: sellNum,
        min_stock: Number(formMinStock) || 0,
        supplier_id: (formSupplierLinks[0]?.supplier_id || formSupplierId) || undefined,
        sales_name: (formSupplierLinks[0]?.sales_name || formSalesName) || undefined,
        supplier_links:
          formSupplierLinks.length > 0
            ? formSupplierLinks
            : formSupplierId
            ? [{ supplier_id: formSupplierId, sales_name: formSalesName || undefined }]
            : [],
        display_qty: Math.max(0, parseFloat(formDisplayQty) || 0),
        updated_at: nowIso,
        updated_by: user.id,
      });
      if (formNewBarcode.trim()) {
        const cleanBc = formNewBarcode.trim();
        const dup = await db.product_barcodes.where('barcode').equals(cleanBc).toArray();
        for (const d of dup) await db.product_barcodes.delete(d.id);
        await db.product_barcodes.add({
          id: newId(), product_id: editing.id, barcode: cleanBc,
          unit_id: formUnitId, qty_per_scan: 1,
        });
      }
      await logAudit({
        userId: user.id,
        action: 'edit',
        entity: 'product',
        entityId: editing.id,
        detail: `Edit produk ${formName.trim()} (jual Rp ${formatRibuan(sellNum)})`,
      });
    } else {
      await db.products.add({
        id: targetProductId, sku: formSku.trim() || 'SBM-' + Date.now().toString().slice(-5),
        name: formName.trim(), brand: formBrand.trim(), category_id: formCatId,
        base_unit_id: formUnitId, buy_price_last: buyNum,
        sell_price: sellNum, wholesale_price: 0,
        min_stock: Number(formMinStock) || 5, track_expiry: true, active: true,
        supplier_id: (formSupplierLinks[0]?.supplier_id || formSupplierId) || undefined,
        sales_name: (formSupplierLinks[0]?.sales_name || formSalesName) || undefined,
        supplier_links:
          formSupplierLinks.length > 0
            ? formSupplierLinks
            : formSupplierId
            ? [{ supplier_id: formSupplierId, sales_name: formSalesName || undefined }]
            : [],
        display_qty: Math.max(0, parseFloat(formDisplayQty) || 0),
        created_at: nowIso,
        updated_at: nowIso,
        updated_by: user.id,
      });
      if (formNewBarcode.trim()) {
        await db.product_barcodes.add({
          id: newId(), product_id: targetProductId, barcode: formNewBarcode.trim(),
          unit_id: formUnitId, qty_per_scan: 1,
        });
      }
      await logAudit({
        userId: user.id,
        action: 'tambah',
        entity: 'product',
        entityId: targetProductId,
        detail: `Tambah produk baru ${formName.trim()}`,
      });
    }

    // Kelola kemasan besar (bisa ubah Eceran <-> Kemasan Besar & Eceran kapan saja)
    if (owner) {
      if (formHasBulk && formBulkTargetUnitId && formBulkTargetUnitId !== formUnitId) {
        if (formBulkUnitId) {
          await db.product_units.update(formBulkUnitId, {
            unit_id: formBulkTargetUnitId,
            factor_to_base: bulkFactorNum,
            buy_price: bulkBuyNum,
            sell_price: bulkSellNum,
          });
        } else {
          await db.product_units.put({
            id: newId(),
            product_id: targetProductId,
            unit_id: formBulkTargetUnitId,
            factor_to_base: bulkFactorNum,
            buy_price: bulkBuyNum,
            sell_price: bulkSellNum,
          });
        }
        if (formBulkBarcode.trim()) {
          const cleanBulkBc = formBulkBarcode.trim();
          const dup = await db.product_barcodes.where('barcode').equals(cleanBulkBc).toArray();
          for (const d of dup) await db.product_barcodes.delete(d.id);
          await db.product_barcodes.add({
            id: newId(),
            product_id: targetProductId,
            barcode: cleanBulkBc,
            unit_id: formBulkTargetUnitId,
            qty_per_scan: bulkFactorNum,
          });
        }
        // Sinkronkan semua barcode kemasan besar yang sudah ada ke unit & isi terbaru
        const existingBulkBcs = await db.product_barcodes
          .where('product_id').equals(targetProductId)
          .filter((b) => b.unit_id !== formUnitId)
          .toArray();
        for (const b of existingBulkBcs) {
          await db.product_barcodes.update(b.id, {
            unit_id: formBulkTargetUnitId,
            qty_per_scan: bulkFactorNum,
          });
        }
      } else if (!formHasBulk) {
        if (formBulkUnitId) {
          await db.product_units.delete(formBulkUnitId);
        }
        // Bersihkan barcode kemasan besar lama agar tidak membingungkan saat di-scan
        const staleBulkBcs = await db.product_barcodes
          .where('product_id').equals(targetProductId)
          .filter((b) => b.unit_id !== formUnitId)
          .toArray();
        for (const b of staleBulkBcs) {
          await db.product_barcodes.delete(b.id);
        }
      }

      // Penyesuaian stok langsung dari Master Barang (hanya jika angka stok memang diubah oleh user)
      const desiredStock = parseFloat(formStockQty);
      if (!isNaN(desiredStock) && desiredStock >= 0 && Math.abs(desiredStock - formInitialStock) > 0.0001) {
        const currentStock = editing ? (stockMap[editing.id] ?? 0) : 0;
        const diff = desiredStock - formInitialStock;
        if (Math.abs(diff) > 0.0001) {
          if (diff > 0) {
            const batchId = newId();
            await db.stock_batches.add({
              id: batchId,
              product_id: targetProductId,
              batch_no: `ADJ-${Date.now().toString().slice(-5)}`,
              qty_remaining_base: diff,
              buy_price: buyNum,
            });
            await db.stock_movements.add({
              id: newId(),
              product_id: targetProductId,
              batch_id: batchId,
              type: 'adjust',
              qty_base: diff,
              ref_type: 'master_edit',
              ref_id: targetProductId,
              reason: `Penyesuaian stok Master Barang (${formatQty(currentStock)} -> ${formatQty(desiredStock)})`,
              created_by: user.id,
              created_at: nowIso,
              synced: false,
            });
          } else {
            let rem = Math.abs(diff);
            const prodBatches = sortBatchesFEFO(
              await db.stock_batches.where('product_id').equals(targetProductId).filter((b) => b.qty_remaining_base > 0).toArray()
            );
            for (const b of prodBatches) {
              if (rem <= 0) break;
              const take = Math.min(b.qty_remaining_base, rem);
              await db.stock_batches.update(b.id, { qty_remaining_base: b.qty_remaining_base - take });
              rem -= take;
            }
            await db.stock_movements.add({
              id: newId(),
              product_id: targetProductId,
              type: 'adjust',
              qty_base: diff,
              ref_type: 'master_edit',
              ref_id: targetProductId,
              reason: `Penyesuaian stok Master Barang (${formatQty(currentStock)} -> ${formatQty(desiredStock)})`,
              created_by: user.id,
              created_at: nowIso,
              synced: false,
            });
          }
          await logAudit({
            userId: user.id,
            action: 'adjust',
            entity: 'stock',
            entityId: targetProductId,
            detail: `Ubah stok ${formName.trim()} dari ${formatQty(currentStock)} menjadi ${formatQty(desiredStock)}`,
          });
        }
      }
    }

    setShowForm(false);
    await loadData();
    if (navigator.onLine) {
      fullSync({ push: true }).catch(() => {});
    }
  };

  const handleDeleteProduct = async (p: Product) => {
    if (!canCrud) return;
    if (!confirm(`Hapus produk "${p.name}" dari daftar barang aktif?`)) return;
    await db.products.update(p.id, { active: false, updated_at: new Date().toISOString(), updated_by: user.id });
    const oldBarcodes = await db.product_barcodes.where('product_id').equals(p.id).toArray();
    for (const bc of oldBarcodes) {
      await db.product_barcodes.delete(bc.id);
    }
    await logAudit({
      userId: user.id,
      action: 'hapus',
      entity: 'product',
      entityId: p.id,
      detail: `Hapus produk ${p.name}`,
    });
    await loadData();
    if (navigator.onLine) {
      fullSync({ push: true }).catch(() => {});
    }
  };

  const q = search.trim().toLowerCase();
  const filtered = products.filter((p) => {
    const qty = stockMap[p.id] ?? 0;
    if (filter === 'low' && qty > p.min_stock) return false;
    if (filter === 'zero' && qty > 0) return false;
    if (filter === 'unpriced' && p.sell_price > 0) return false;
    if (filter === 'expiry') {
      const hasExp = batches.some((b) => {
        if (b.product_id !== p.id || !b.expiry_date) return false;
        const d = daysUntil(b.expiry_date);
        return d !== null && d <= 30;
      });
      if (!hasExp) return false;
    }
    if (!q) return true;
    const pBarcodes = barcodes.filter((b) => b.product_id === p.id).map((b) => b.barcode);
    return (
      p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) ||
      p.brand.toLowerCase().includes(q) || pBarcodes.some((bc) => bc.toLowerCase().includes(q))
    );
  });

  const FILTERS: Array<[FilterMode, string]> = [
    ['all', 'Semua'], ['unpriced', 'Belum Ada Harga'], ['low', 'Menipis'], ['expiry', 'Kadaluarsa'], ['zero', 'Kosong'],
  ];

  const handleScanBarang = async (code: string) => {
    const match = await findByBarcode(code);
    const prod = match
      ? products.find((p) => p.id === match.product.id) ?? match.product
      : products.find((p) => p.sku === code);
    setScanningBarang(false);
    if (prod) setScanResult({ product: prod, stock: stockMap[prod.id] ?? 0 });
    else alert(`Barcode "${code}" belum terdaftar di Data Barang.`);
  };

  return (
    <div className="space-y-4">
      {/* Toolbar: Kiri Cari, Kanan Logo Scan Barcode (+ Tambah jika Admin) */}
      <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-20 bg-[#F4F5F7]/95 backdrop-blur-sm -mx-4 px-4 py-2 space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400">
              <Icon name="search" className="w-4 h-4" />
            </span>
            <input
              type="search" value={search}
              onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
              placeholder="Cari nama, SKU, barcode..."
              className="w-full min-h-[50px] pl-10 pr-3 rounded-2xl bg-white border border-stone-200 text-sm font-medium text-stone-900 shadow-sm focus:outline-none focus:border-amber-600 focus:ring-2 focus:ring-amber-100"
            />
          </div>
          <button
            type="button"
            onClick={() => setScanningBarang((v) => !v)}
            aria-label="Scan Barcode"
            title="Scan Barcode"
            className={`w-[54px] h-[50px] rounded-2xl flex items-center justify-center shrink-0 cursor-pointer transition active:scale-95 shadow-sm ${
              scanningBarang ? 'bg-rose-600 text-white' : 'text-white'
            }`}
            style={scanningBarang ? undefined : { background: 'linear-gradient(135deg,#92400e,#b45309)' }}
          >
            <Icon name={scanningBarang ? 'close' : 'barcode'} className="w-6 h-6" />
          </button>
          {canCrud && (
            <button
              type="button" onClick={openCreate}
              className="h-[50px] px-3.5 rounded-2xl bg-amber-700 text-white font-bold text-sm flex items-center gap-1.5 shadow-sm active:scale-95 cursor-pointer transition shrink-0"
            >
              <Icon name="plus" className="w-4 h-4" />
              <span>Tambah</span>
            </button>
          )}
        </div>

        {/* Scanner Barcode (tampil saat logo scan di kanan ditekan) */}
        {scanningBarang && (
          <div className="bg-white rounded-2xl border border-stone-200 shadow-sm p-3">
            <Scanner autoStartCamera onScan={handleScanBarang} placeholder="Ketik atau scan barcode / SKU..." />
          </div>
        )}
      </div>

      {/* Filter Chips */}
      <div className="flex gap-2 no-scrollbar overflow-x-auto pb-1">
        {FILTERS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`shrink-0 min-h-[34px] px-3.5 rounded-full text-xs font-bold cursor-pointer transition ${
              filter === key ? 'bg-amber-700 text-white shadow-sm' : 'bg-white border border-stone-200 text-stone-600'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex items-center justify-between gap-2 px-1">
        <p className="text-xs text-stone-500">{filtered.length} barang ditemukan</p>
        <p className="text-[11px] text-stone-400">Scan / ketuk Stok untuk audit &amp; atur Display</p>
      </div>

      {/* Product Cards */}
      <div className="space-y-2.5">
        {filtered.map((p) => {
          const pBarcodes = barcodes.filter((b) => b.product_id === p.id);
          const primaryBarcode = pBarcodes[0]?.barcode ?? p.sku;
          const unitName = unitMap.get(p.base_unit_id)?.name ?? '';
          const stock = stockMap[p.id] ?? 0;
          const prodBatches = sortBatchesFEFO(batches.filter((b) => b.product_id === p.id));
          const nearestExp = prodBatches.find((b) => b.expiry_date)?.expiry_date;
          const dLeft = daysUntil(nearestExp);
          const lowStock = stock <= p.min_stock;
          const bulkUnit = productUnits.find((pu) => pu.product_id === p.id && pu.factor_to_base > 1);
          const bulkName = bulkUnit ? (unitMap.get(bulkUnit.unit_id)?.name ?? 'dus') : '';
          const lastMove = lastMoveMap[p.id];
          const prodUpdatedAt = p.updated_at ?? p.created_at;
          const useMoveAudit = lastMove && lastMove.created_at > prodUpdatedAt;
          const lastAuditAt = useMoveAudit ? lastMove.created_at : prodUpdatedAt;
          const lastAuditUserId = useMoveAudit ? lastMove.created_by : (p.updated_by ?? lastMove?.created_by);
          const lastAuditUser = lastAuditUserId ? userMap.get(lastAuditUserId) : undefined;
          const lastAuditActor = lastAuditUser
            ? `${lastAuditUser.name} (${lastAuditUser.role === 'owner' ? 'Admin' : lastAuditUser.role})`
            : 'Sistem';

          return (
            <div key={p.id} className="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.05)] border border-stone-100 p-4">
              <div className="flex items-start gap-3">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  lowStock ? 'bg-amber-100 text-amber-700' : 'bg-stone-100 text-stone-500'
                }`}>
                  <Icon name="package" className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-sm text-stone-900 leading-snug break-words">{p.name}</div>
                      <div className="text-[11px] text-stone-500 mt-0.5">
                        {p.sku}{p.brand ? ` | ${p.brand}` : ''} | {catMap.get(p.category_id)?.name ?? '-'}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <span className={`px-2.5 py-1 rounded-full text-xs font-bold inline-block ${
                          stock <= 0 ? 'bg-rose-100 text-rose-700' : lowStock ? 'bg-amber-100 text-amber-800' : 'bg-emerald-50 text-emerald-700'
                        }`}>
                          {formatQty(stock)} {unitName}
                        </span>
                        <button
                          type="button"
                          onClick={() => setScanResult({ product: p, stock })}
                          title="Audit / Atur Display & Detail Barang"
                          className="w-7 h-7 rounded-full bg-teal-50 border border-teal-200 text-teal-700 hover:bg-teal-100 flex items-center justify-center cursor-pointer"
                        >
                          <Icon name="layers" className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-bold text-teal-800 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded-full">
                      Display: {formatQty(Math.min(stock, p.display_qty ?? 0))} &bull; Gudang: {formatQty(Math.max(0, stock - (p.display_qty ?? 0)))}
                    </span>
                    {bulkUnit && bulkUnit.factor_to_base > 1 && (() => {
                      const fullPacks = Math.floor(stock / bulkUnit.factor_to_base);
                      const remEcer = Number((stock % bulkUnit.factor_to_base).toFixed(2));
                      return (
                        <span className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                          {fullPacks} {bulkName}{remEcer > 0 ? ` + ${remEcer} ${unitName}` : ''} (isi {bulkUnit.factor_to_base})
                        </span>
                      );
                    })()}
                    {p.sell_price <= 0 && (
                      <span className="text-[10px] font-bold bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full">
                        Harga Belum Diatur
                      </span>
                    )}
                    {(p.supplier_links && p.supplier_links.length > 0
                      ? p.supplier_links
                      : p.supplier_id
                      ? [{ supplier_id: p.supplier_id, sales_name: p.sales_name }]
                      : []
                    ).map((lnk, idx) => {
                      const sup = suppliers.find((s) => s.id === lnk.supplier_id);
                      if (!sup) return null;
                      return (
                        <span
                          key={`${lnk.supplier_id}-${idx}`}
                          className="text-[10px] font-bold bg-stone-100 text-stone-700 border border-stone-200 px-2 py-0.5 rounded-full"
                        >
                          {sup.type === 'sales_brand' ? `Sales: ${sup.name}` : `Distributor: ${sup.name}`}
                          {lnk.sales_name ? ` (${lnk.sales_name})` : ''}
                        </span>
                      );
                    })}
                  </div>

                  {/* Barcode chips berlabel kemasan */}
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {pBarcodes.map((bc) => {
                      const bcUnitName = unitMap.get(bc.unit_id)?.name ?? unitName;
                      return (
                        <span key={bc.id} className="px-2 py-0.5 rounded-lg bg-stone-100 text-stone-700 font-mono text-[11px]">
                          <span className="font-sans font-semibold text-stone-500">{bcUnitName}: </span>
                          {bc.barcode}
                        </span>
                      );
                    })}
                  </div>

                  {/* Rincian harga lengkap: HPP & Jual per kemasan */}
                  <div className="mt-2.5 rounded-xl bg-stone-50 border border-stone-100 px-3 py-2 text-[11px] text-stone-600 space-y-1">
                    {bulkUnit && bulkUnit.factor_to_base > 1 && (
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        {owner && (
                          <span>
                            HPP {bulkName}:{' '}
                            <strong className="text-stone-800">
                              {formatRupiah(bulkUnit.buy_price && bulkUnit.buy_price > 0 ? bulkUnit.buy_price : p.buy_price_last * bulkUnit.factor_to_base)}
                            </strong>
                          </span>
                        )}
                        <span>
                          Jual {bulkName}:{' '}
                          <strong className="text-amber-800">
                            {formatRupiah(bulkUnit.sell_price && bulkUnit.sell_price > 0 ? bulkUnit.sell_price : p.sell_price * bulkUnit.factor_to_base)}
                          </strong>
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      {owner && (
                        <span>
                          HPP {unitName}: <strong className="text-stone-800">{formatRupiah(p.buy_price_last)}</strong>
                        </span>
                      )}
                      <span>
                        Jual {unitName}: <strong className="text-amber-800">{formatRupiah(p.sell_price)}</strong>
                      </span>
                    </div>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <div className="text-[10px] text-stone-500">
                      {prodBatches.length} batch{nearestExp ? ` | Exp: ${formatDate(nearestExp)}${dLeft !== null && dLeft <= 30 ? ` (${dLeft}h)` : ''}` : ''}
                    </div>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => openStockCard(p)}
                        className="px-2.5 h-9 rounded-xl bg-teal-50 text-teal-800 text-xs font-bold flex items-center gap-1 active:scale-95 cursor-pointer"
                        title="Kartu Stok"
                      >
                        <Icon name="layers" className="w-3.5 h-3.5" />
                        <span>Stok</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setLabelTarget({ name: p.name, barcode: primaryBarcode, sellPrice: p.sell_price, unitName })}
                        className="w-9 h-9 rounded-xl bg-stone-100 flex items-center justify-center text-stone-600 active:scale-95 cursor-pointer"
                        aria-label="Cetak label"
                      >
                        <Icon name="printer" className="w-4 h-4" />
                      </button>
                      {canCrud && (
                        <>
                          <button
                            type="button" onClick={() => openEdit(p)}
                            className="w-9 h-9 rounded-xl bg-stone-100 flex items-center justify-center text-stone-600 active:scale-95 cursor-pointer"
                            aria-label="Edit"
                          >
                            <Icon name="edit" className="w-4 h-4" />
                          </button>
                          <button
                            type="button" onClick={() => handleDeleteProduct(p)}
                            className="w-9 h-9 rounded-xl bg-rose-50 flex items-center justify-center text-rose-600 active:scale-95 cursor-pointer"
                            aria-label="Hapus"
                          >
                            <Icon name="trash" className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="mt-2 pt-2 border-t border-stone-100 flex items-center justify-between flex-wrap gap-1.5 text-[10px] text-stone-400">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {p.last_audit_status && (
                        <span
                          className={`px-2 py-0.5 rounded-full font-bold ${
                            p.last_audit_status === 'sesuai'
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-rose-100 text-rose-700'
                          }`}
                        >
                          {p.last_audit_status === 'sesuai'
                            ? 'Stok Sesuai'
                            : `Hilang ${formatQty(p.last_audit_lost_qty ?? 0)} ${unitName}${unresolvedLossIds.has(p.id) ? ' (Belum dipotong)' : ''}`}
                        </span>
                      )}
                      <span>Update: <strong className="text-stone-600">{formatDateTimeFull(lastAuditAt)}</strong></span>
                    </div>
                    <span>Oleh: <strong className="text-stone-600">{lastAuditActor}</strong></span>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Bottom Sheet Form */}
      {showForm && (
        <div className="fixed inset-0 z-50 bg-stone-900/60 flex items-end sm:items-center justify-center">
          <div className="bg-white rounded-t-3xl sm:rounded-2xl w-full max-w-[440px] shadow-2xl max-h-[90dvh] overflow-y-auto">
            <div className="sticky top-0 bg-white px-5 pt-4 pb-3 border-b border-stone-100">
              <div className="w-10 h-1 bg-stone-300 rounded-full mx-auto mb-3 sm:hidden" />
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-stone-900">
                  {editing ? 'Ubah Data Barang' : 'Tambah Barang Baru'}
                </h3>
                <button type="button" onClick={() => setShowForm(false)}
                  className="w-9 h-9 rounded-full bg-stone-100 flex items-center justify-center text-stone-500 cursor-pointer">
                  <Icon name="close" className="w-5 h-5" />
                </button>
              </div>
            </div>

            <form onSubmit={handleSave} className="p-5 space-y-3 pb-8">
              <div>
                <label className="block text-xs font-bold text-stone-600 mb-1">Nama Barang</label>
                <input type="text" required value={formName}
                  onInput={(e) => setFormName((e.target as HTMLInputElement).value)}
                  className="w-full min-h-[48px] px-4 rounded-2xl bg-stone-50 border border-stone-200 text-base font-semibold focus:outline-none focus:border-amber-600" />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-bold text-stone-600 mb-1">SKU</label>
                  <input type="text" value={formSku}
                    onInput={(e) => setFormSku((e.target as HTMLInputElement).value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-stone-50 border border-stone-200 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-stone-600 mb-1">Merek</label>
                  <input type="text" value={formBrand}
                    onInput={(e) => setFormBrand((e.target as HTMLInputElement).value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-stone-50 border border-stone-200 text-sm" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-bold text-stone-600 mb-1">Kategori</label>
                  <select value={formCatId} onChange={(e) => setFormCatId((e.target as HTMLSelectElement).value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-stone-50 border border-stone-200 text-sm">
                    {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-stone-600 mb-1">Satuan Dasar</label>
                  <select value={formUnitId} onChange={(e) => setFormUnitId((e.target as HTMLSelectElement).value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-stone-50 border border-stone-200 text-sm">
                    {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {owner && (
                  <div>
                    <label className="block text-[11px] font-bold text-stone-600 mb-1">Harga Beli Eceran (Rp)</label>
                    <input type="text" inputMode="numeric" value={formBuyPrice} placeholder="0"
                      onInput={(e) => {
                        const num = parseRibuan((e.target as HTMLInputElement).value);
                        setFormBuyPrice(num ? formatRibuan(num) : '');
                      }}
                      className="w-full min-h-[44px] px-2.5 rounded-xl bg-stone-50 border border-stone-200 text-sm font-semibold" />
                  </div>
                )}
                <div>
                  <label className="block text-[11px] font-bold text-stone-600 mb-1">Harga Jual Eceran (Rp)</label>
                  <input type="text" inputMode="numeric" value={formSellPrice} placeholder="0"
                    onInput={(e) => {
                      const num = parseRibuan((e.target as HTMLInputElement).value);
                      setFormSellPrice(num ? formatRibuan(num) : '');
                    }}
                    className="w-full min-h-[44px] px-2.5 rounded-xl bg-stone-50 border border-stone-200 text-sm font-semibold" />
                </div>
              </div>
              {isSellBelowBuy && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700">
                  Harga jual eceran tidak boleh lebih rendah dari harga beli (Rp {formatRibuan(effectiveBuyPrice)}).
                </div>
              )}
              <div>
                <label className="block text-xs font-bold text-stone-600 mb-1">
                  {editing ? 'Tambah Barcode Eceran' : 'Barcode Eceran'} ({unitMap.get(formUnitId)?.name ?? 'eceran'})
                </label>
                <div className="flex gap-1.5">
                  <input type="text" value={formNewBarcode}
                    onInput={(e) => setFormNewBarcode((e.target as HTMLInputElement).value)}
                    placeholder="Scan / ketik barcode eceran..." className="flex-1 min-w-0 min-h-[44px] px-3 rounded-xl bg-stone-50 border border-stone-200 font-mono text-sm" />
                  <button
                    type="button"
                    onClick={() => setScanFieldTarget((t) => (t === 'unit' ? null : 'unit'))}
                    className={`px-3 min-h-[44px] rounded-xl font-bold text-xs flex items-center gap-1 shrink-0 cursor-pointer ${
                      scanFieldTarget === 'unit' ? 'bg-rose-600 text-white' : 'bg-stone-800 text-white'
                    }`}
                    aria-label="Scan barcode eceran"
                  >
                    <Icon name={scanFieldTarget === 'unit' ? 'close' : 'barcode'} className="w-4 h-4" />
                    <span>{scanFieldTarget === 'unit' ? 'Tutup' : 'Scan'}</span>
                  </button>
                </div>
                {scanFieldTarget === 'unit' && (
                  <div className="mt-2 bg-stone-50 rounded-xl border border-stone-200 p-2">
                    <Scanner
                      autoStartCamera
                      onScan={(code) => {
                        setFormNewBarcode(code);
                        setScanFieldTarget(null);
                      }}
                      placeholder="Arahkan ke barcode eceran..."
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-600 mb-1">Distributor / Supplier & Sales (Bisa Lebih Dari 1)</label>
                {formSupplierLinks.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {formSupplierLinks.map((lnk, idx) => {
                      const sup = suppliers.find((s) => s.id === lnk.supplier_id);
                      return (
                        <span
                          key={`${lnk.supplier_id}-${idx}`}
                          className="inline-flex items-center gap-1.5 text-[11px] font-bold bg-amber-50 text-amber-900 border border-amber-200 px-2.5 py-1 rounded-xl"
                        >
                          <span>
                            {sup?.type === 'sales_brand' ? `Sales: ${sup.name}` : `Distributor: ${sup?.name ?? '?'}`}
                            {lnk.sales_name ? ` (${lnk.sales_name})` : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() => setFormSupplierLinks((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-rose-600 font-extrabold cursor-pointer"
                          >
                            &times;
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}
                <div className="flex gap-1.5">
                  <select
                    value={formSupplierId}
                    onChange={(e) => {
                      setFormSupplierId((e.target as HTMLSelectElement).value);
                      setFormSalesName('');
                    }}
                    className="flex-1 min-h-[42px] px-3 rounded-xl bg-stone-50 border border-stone-200 text-sm"
                  >
                    <option value="">— Pilih Distributor / Sales —</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.type === 'sales_brand' ? `[Sales] ${s.name}` : `[Distributor] ${s.name}`}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!formSupplierId}
                    onClick={() => {
                      if (!formSupplierId) return;
                      const exists = formSupplierLinks.some(
                        (x) => x.supplier_id === formSupplierId && (x.sales_name ?? '') === formSalesName
                      );
                      if (!exists) {
                        setFormSupplierLinks((prev) => [
                          ...prev,
                          { supplier_id: formSupplierId, sales_name: formSalesName || undefined },
                        ]);
                      }
                      setFormSupplierId('');
                      setFormSalesName('');
                    }}
                    class="px-3 min-h-[42px] rounded-xl bg-amber-700 disabled:bg-stone-300 text-white text-xs font-bold shrink-0 cursor-pointer"
                  >
                    + Tambah
                  </button>
                </div>
                {(() => {
                  const sel = suppliers.find((x) => x.id === formSupplierId);
                  if (!sel || sel.type === 'sales_brand') return null;
                  const directSales = sel.sales_list ?? [];
                  const linkedSales = suppliers.filter(
                    (x) => x.type === 'sales_brand' && (x.distributor_ids ?? []).includes(sel.id)
                  );
                  const allSales = Array.from(new Set([
                    ...directSales.map((r) => `${r.name}${r.phone ? ` (${r.phone})` : ''}`),
                    ...linkedSales.map((r) => `${r.name}${r.phone ? ` (${r.phone})` : ''}`),
                  ]));
                  if (allSales.length === 0) return null;
                  return (
                    <div className="mt-2">
                      <label className="block text-xs font-semibold text-stone-600 mb-1">Pilih Sales (Opsional)</label>
                      <select
                        value={formSalesName}
                        onChange={(e) => setFormSalesName((e.target as HTMLSelectElement).value)}
                        className="w-full min-h-[44px] px-3 rounded-xl bg-stone-50 border border-stone-200 text-sm"
                      >
                        <option value="">— Langsung Distributor (Tanpa Sales) —</option>
                        {allSales.map((lbl) => (
                          <option key={lbl} value={lbl}>{lbl}</option>
                        ))}
                      </select>
                    </div>
                  );
                })()}
              </div>
              {owner && (
                <div className="rounded-xl bg-amber-50/70 border border-amber-200 p-3 space-y-2.5">
                  <div className="text-[11px] font-bold text-amber-900 uppercase">Mode Kemasan Barang</div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setFormHasBulk(false)}
                      className={`min-h-[38px] rounded-xl text-xs font-bold border cursor-pointer transition ${
                        !formHasBulk ? 'bg-amber-700 border-amber-700 text-white' : 'bg-white border-amber-200 text-amber-900'
                      }`}
                    >
                      Satuan / Eceran Saja
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFormHasBulk(true);
                        const f = Math.max(2, parseFloat(formBulkFactor) || 12);
                        const b = parseRibuan(formBuyPrice);
                        const s = parseRibuan(formSellPrice);
                        if (!parseRibuan(formBulkBuyPrice) && b > 0) setFormBulkBuyPrice(formatRibuan(b * f));
                        if (!parseRibuan(formBulkSellPrice) && s > 0) setFormBulkSellPrice(formatRibuan(s * f));
                      }}
                      className={`min-h-[38px] rounded-xl text-xs font-bold border cursor-pointer transition ${
                        formHasBulk ? 'bg-amber-700 border-amber-700 text-white' : 'bg-white border-amber-200 text-amber-900'
                      }`}
                    >
                      Kemasan Besar &amp; Eceran
                    </button>
                  </div>
                  {formHasBulk && (
                    <div className="space-y-2.5 pt-1">
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-bold text-amber-900 mb-1">Kemasan Besar</label>
                          <select
                            value={formBulkTargetUnitId}
                            onChange={(e) => setFormBulkTargetUnitId((e.target as HTMLSelectElement).value)}
                            className="w-full min-h-[42px] px-2.5 rounded-xl bg-white border border-amber-200 text-sm font-semibold"
                          >
                            {units.filter((u) => u.id !== formUnitId).map((u) => (
                              <option key={u.id} value={u.id}>{u.name}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-amber-900 mb-1">
                            Isi per Kemasan ({unitMap.get(formUnitId)?.name ?? 'pcs'})
                          </label>
                          <input
                            type="number"
                            step="any"
                            min={2}
                            value={formBulkFactor}
                            onInput={(e) => {
                              const val = (e.target as HTMLInputElement).value;
                              setFormBulkFactor(val);
                              const f = parseFloat(val);
                              const bb = parseRibuan(formBulkBuyPrice);
                              if (f >= 2 && bb > 0) {
                                setFormBuyPrice(formatRibuan(Math.round(bb / f)));
                              }
                            }}
                            className="w-full min-h-[42px] px-2.5 rounded-xl bg-white border border-amber-200 text-sm font-semibold"
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-bold text-amber-900 mb-1">Harga Beli Kemasan (Rp)</label>
                          <input type="text" inputMode="numeric" value={formBulkBuyPrice} placeholder="0"
                            onInput={(e) => {
                              const num = parseRibuan((e.target as HTMLInputElement).value);
                              setFormBulkBuyPrice(num ? formatRibuan(num) : '');
                              const f = Math.max(2, parseFloat(formBulkFactor) || 12);
                              if (num > 0) setFormBuyPrice(formatRibuan(Math.round(num / f)));
                            }}
                            className="w-full min-h-[42px] px-2.5 rounded-xl bg-white border border-amber-200 text-sm font-semibold" />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-amber-900 mb-1">Harga Jual Kemasan (Rp)</label>
                          <input type="text" inputMode="numeric" value={formBulkSellPrice} placeholder="0"
                            onInput={(e) => {
                              const num = parseRibuan((e.target as HTMLInputElement).value);
                              setFormBulkSellPrice(num ? formatRibuan(num) : '');
                            }}
                            className="w-full min-h-[42px] px-2.5 rounded-xl bg-white border border-amber-200 text-sm font-semibold" />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-amber-900 mb-1">Tambah Barcode Kemasan Besar (Opsional)</label>
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            value={formBulkBarcode}
                            onInput={(e) => setFormBulkBarcode((e.target as HTMLInputElement).value)}
                            placeholder="Scan / ketik barcode dus/karung..."
                            className="flex-1 min-w-0 min-h-[42px] px-2.5 rounded-xl bg-white border border-amber-200 font-mono text-sm"
                          />
                          <button
                            type="button"
                            onClick={() => setScanFieldTarget((t) => (t === 'bulk' ? null : 'bulk'))}
                            className={`px-3 min-h-[42px] rounded-xl font-bold text-xs flex items-center gap-1 shrink-0 cursor-pointer ${
                              scanFieldTarget === 'bulk' ? 'bg-rose-600 text-white' : 'bg-amber-700 text-white'
                            }`}
                          >
                            <Icon name={scanFieldTarget === 'bulk' ? 'close' : 'barcode'} className="w-4 h-4" />
                            <span>{scanFieldTarget === 'bulk' ? 'Tutup' : 'Scan'}</span>
                          </button>
                        </div>
                        {scanFieldTarget === 'bulk' && (
                          <div className="mt-2 bg-white rounded-xl border border-amber-300 p-2">
                            <Scanner
                              autoStartCamera
                              onScan={(code) => {
                                setFormBulkBarcode(code);
                                setScanFieldTarget(null);
                              }}
                              placeholder="Arahkan ke barcode kemasan besar..."
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
              {isBulkSellBelowBuy && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700">
                  Harga jual kemasan besar tidak boleh lebih rendah dari harga beli (Rp {formatRibuan(bulkBuyNum)}).
                </div>
              )}
              {owner && (() => {
                const baseName = unitMap.get(formUnitId)?.name ?? 'eceran';
                const bulkName = unitMap.get(formBulkTargetUnitId)?.name ?? 'dus';
                const f = Math.max(2, parseFloat(formBulkFactor) || 12);
                const cur = Math.max(0, parseFloat(formStockQty) || 0);
                const wholeBulk = formHasBulk ? Math.floor(cur / f) : 0;
                const remBase = formHasBulk ? Number((cur % f).toFixed(3)) : cur;
                return (
                  <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="block text-xs font-bold text-emerald-950">
                        Stok Saat Ini
                      </label>
                      <span className="text-[11px] font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-full">
                        Total: {formatQty(cur)} {baseName}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5 pt-1 border-t border-emerald-200/70">
                      <div>
                        <label className="block text-[11px] font-bold text-teal-900 mb-1">
                          Di Display ({baseName})
                        </label>
                        <input
                          type="number"
                          step="any"
                          min={0}
                          max={cur}
                          value={formDisplayQty}
                          onInput={(e) => setFormDisplayQty((e.target as HTMLInputElement).value)}
                          className="w-full min-h-[40px] px-3 rounded-xl bg-white border border-teal-200 text-sm font-extrabold text-teal-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-stone-600 mb-1">
                          Di Gudang ({baseName})
                        </label>
                        <div className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-white/70 border border-emerald-200 flex flex-col justify-center text-sm font-extrabold text-stone-800">
                          {(() => {
                            const gQty = Math.max(0, cur - Math.min(cur, parseFloat(formDisplayQty) || 0));
                            if (!formHasBulk || f <= 1) return <span>{formatQty(gQty)} {baseName}</span>;
                            const gPacks = Math.floor(gQty / f);
                            const gRem = Number((gQty % f).toFixed(2));
                            return (
                              <>
                                <span>{formatQty(gQty)} {baseName}</span>
                                <span className="text-[10px] font-bold text-amber-800">
                                  ({gPacks} {bulkName}{gRem > 0 ? ` + ${gRem} ${baseName}` : ''})
                                </span>
                              </>
                            );
                          })()}
                        </div>
                      </div>
                    </div>
                    {formHasBulk ? (
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-bold text-emerald-900 mb-1">
                            Jumlah {bulkName}
                          </label>
                          <input
                            type="number"
                            step="1"
                            min={0}
                            value={wholeBulk}
                            onInput={(e) => {
                              const bVal = Math.max(0, parseInt((e.target as HTMLInputElement).value, 10) || 0);
                              setFormStockQty(String(bVal * f + remBase));
                            }}
                            className="w-full min-h-[42px] px-3 rounded-xl bg-white border border-emerald-200 text-sm font-extrabold text-emerald-900"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-emerald-900 mb-1">
                            Sisa {baseName}
                          </label>
                          <input
                            type="number"
                            step="any"
                            min={0}
                            value={remBase}
                            onInput={(e) => {
                              const rVal = Math.max(0, parseFloat((e.target as HTMLInputElement).value) || 0);
                              setFormStockQty(String(wholeBulk * f + rVal));
                            }}
                            className="w-full min-h-[42px] px-3 rounded-xl bg-white border border-emerald-200 text-sm font-extrabold text-emerald-900"
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-bold text-emerald-900 mb-1">
                            Total Stok ({baseName})
                          </label>
                          <input
                            type="number"
                            step="any"
                            min={0}
                            value={formStockQty}
                            onInput={(e) => setFormStockQty((e.target as HTMLInputElement).value)}
                            className="w-full min-h-[42px] px-3 rounded-xl bg-white border border-emerald-200 text-sm font-extrabold text-emerald-900"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-emerald-900 mb-1">
                            Dus di Gudang (isi {f})
                          </label>
                          <input
                            type="number"
                            step="1"
                            min={0}
                            value={f > 0 ? Math.floor(Math.max(0, cur - Math.min(cur, parseFloat(formDisplayQty) || 0)) / f) : 0}
                            onInput={(e) => {
                              const dusVal = Math.max(0, parseInt((e.target as HTMLInputElement).value, 10) || 0);
                              const dispVal = Math.max(0, parseFloat(formDisplayQty) || 0);
                              setFormStockQty(String(dispVal + dusVal * f));
                            }}
                            className="w-full min-h-[42px] px-3 rounded-xl bg-white border border-emerald-200 text-sm font-extrabold text-emerald-900"
                          />
                        </div>
                      </div>
                    )}
                    {(() => {
                      const disp = Math.min(cur, Math.max(0, parseFloat(formDisplayQty) || 0));
                      const gud = Math.max(0, cur - disp);
                      const fmtPack = (qty: number) => {
                        if (!formHasBulk || f <= 1) return `${formatQty(qty)} ${baseName}`;
                        const packs = Math.floor(qty / f);
                        const rem = Number((qty % f).toFixed(2));
                        return `${formatQty(qty)} ${baseName} (${packs} ${bulkName}${rem > 0 ? ` + ${rem} ${baseName}` : ''})`;
                      };
                      return (
                        <div className="rounded-xl bg-white/80 border border-emerald-200/80 px-3 py-2 text-[11px] text-stone-700 space-y-0.5">
                          <div className="flex justify-between gap-2">
                            <span>Di Display:</span>
                            <strong className="text-teal-800">{fmtPack(disp)}</strong>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span>Di Gudang:</span>
                            <strong className="text-stone-900">{fmtPack(gud)}</strong>
                          </div>
                          <div className="flex justify-between gap-2 border-t border-emerald-200/70 pt-0.5 font-bold text-emerald-900">
                            <span>Total (Display + Gudang):</span>
                            <span>{fmtPack(cur)}</span>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                );
              })()}
              <div>
                <label className="block text-xs font-bold text-stone-600 mb-1">Stok Minimum ({unitMap.get(formUnitId)?.name ?? 'eceran'})</label>
                <input type="number" min={0} value={formMinStock}
                  onInput={(e) => setFormMinStock((e.target as HTMLInputElement).value)}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-stone-50 border border-stone-200" />
              </div>
              {editing && (() => {
                const prodBcs = barcodes.filter((b) => b.product_id === editing.id);
                if (prodBcs.length === 0) return null;
                return (
                  <div className="rounded-xl bg-stone-50 border border-stone-200 p-3 space-y-1.5">
                    <div className="text-[11px] font-bold text-stone-600">
                      Barcode Terdaftar ({prodBcs.length})
                    </div>
                    {prodBcs.map((bc) => {
                      const isBase = bc.unit_id === formUnitId;
                      const uName = unitMap.get(bc.unit_id)?.name ?? (isBase ? 'eceran' : 'kemasan');
                      return (
                        <div key={bc.id} className="flex items-center justify-between gap-2 bg-white rounded-lg border border-stone-200/80 px-2.5 py-1.5">
                          <div className="min-w-0 flex items-center gap-2">
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                              isBase ? 'bg-teal-50 text-teal-800' : 'bg-amber-100 text-amber-800'
                            }`}>
                              {uName}{!isBase && bc.qty_per_scan > 1 ? ` (×${bc.qty_per_scan})` : ''}
                            </span>
                            <span className="font-mono text-xs text-stone-800 truncate">{bc.barcode}</span>
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              if (!confirm(`Hapus barcode "${bc.barcode}"?`)) return;
                              await db.product_barcodes.delete(bc.id);
                              await loadData();
                              if (navigator.onLine) fullSync({ push: true }).catch(() => {});
                            }}
                            aria-label="Hapus barcode"
                            className="w-7 h-7 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            <Icon name="trash" className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
              <div className="pt-2 grid grid-cols-2 gap-2.5">
                <button type="button" onClick={() => setShowForm(false)}
                  className="min-h-[48px] rounded-2xl bg-stone-100 font-bold text-sm text-stone-700 cursor-pointer">
                  Batal
                </button>
                <button type="submit" disabled={isSellBelowBuy || isBulkSellBelowBuy}
                  className="min-h-[48px] rounded-2xl bg-amber-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-sm active:scale-[0.99] cursor-pointer transition">
                  Simpan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {scanResult && (
        <div className="fixed inset-0 z-50 bg-stone-900/60 flex items-end sm:items-center justify-center">
          <div className="bg-white rounded-t-3xl sm:rounded-2xl w-full max-w-[440px] shadow-2xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-amber-700 uppercase tracking-wide">Hasil Scan Barang</div>
                <h3 className="text-base font-extrabold text-stone-900 mt-0.5">{scanResult.product.name}</h3>
                <div className="text-xs text-stone-400 font-mono mt-0.5">{scanResult.product.sku}</div>
              </div>
              <button
                type="button"
                onClick={() => setScanResult(null)}
                className="w-9 h-9 rounded-full bg-stone-100 flex items-center justify-center text-stone-500 cursor-pointer"
              >
                <Icon name="close" className="w-5 h-5" />
              </button>
            </div>

            {(() => {
              const p = scanResult.product;
              const stock = scanResult.stock;
              const unitName = unitMap.get(p.base_unit_id)?.name ?? 'pcs';
              const displayQty = Math.min(stock, p.display_qty ?? 0);
              const gudangQty = Math.max(0, stock - displayQty);
              const bulkUnit = productUnits.find((pu) => pu.product_id === p.id && pu.factor_to_base > 1);
              const bulkName = bulkUnit ? (unitMap.get(bulkUnit.unit_id)?.name ?? 'dus') : null;
              const fullPacks = bulkUnit && bulkUnit.factor_to_base > 1 ? Math.floor(stock / bulkUnit.factor_to_base) : 0;
              const remEcer = bulkUnit && bulkUnit.factor_to_base > 1 ? stock % bulkUnit.factor_to_base : stock;
              return (
                <div className="space-y-2.5 bg-stone-50 rounded-2xl p-3.5">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <div className="text-[11px] text-stone-500">Total Stok</div>
                      <div className={`text-2xl font-extrabold mt-0.5 ${stock <= 0 ? 'text-red-600' : stock <= p.min_stock ? 'text-amber-600' : 'text-emerald-700'}`}>
                        {formatQty(stock)} {unitName}
                      </div>
                      {bulkUnit && bulkUnit.factor_to_base > 1 && (
                        <div className="text-xs font-semibold text-stone-600 mt-0.5">
                          {fullPacks} {bulkName} + {formatQty(remEcer)} {unitName} (isi {bulkUnit.factor_to_base})
                        </div>
                      )}
                    </div>
                    <div>
                      <div className="text-[11px] text-stone-500">Harga Jual</div>
                      <div className="text-lg font-extrabold text-amber-700 mt-0.5">
                        {formatRupiah(p.sell_price)}
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 pt-2.5 border-t border-stone-200/80">
                    <div className="bg-white rounded-xl px-3 py-2 border border-stone-200/70">
                      <div className="text-[11px] text-stone-500">Di Gudang</div>
                      <div className="text-sm font-extrabold text-stone-800 mt-0.5">
                        {formatQty(gudangQty)} {unitName}
                      </div>
                    </div>
                    <div className="bg-teal-50 rounded-xl px-3 py-2 border border-teal-200/70">
                      <div className="text-[11px] text-teal-700">Di Display</div>
                      <div className="text-sm font-extrabold text-teal-800 mt-0.5">
                        {formatQty(displayQty)} {unitName}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const p = scanResult.product;
                  setScanResult(null);
                  openStockCard(p);
                }}
                className="min-h-[46px] rounded-2xl bg-teal-700 text-white font-bold text-sm flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Icon name="layers" className="w-4 h-4" />
                <span>Atur Display / Audit</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const p = scanResult.product;
                  const unitName = unitMap.get(p.base_unit_id)?.name ?? 'pcs';
                  const bc = barcodes.find((b) => b.product_id === p.id)?.barcode ?? p.sku;
                  setScanResult(null);
                  setLabelTarget({ name: p.name, barcode: bc, sellPrice: p.sell_price, unitName });
                }}
                className="min-h-[46px] rounded-2xl bg-stone-100 text-stone-700 font-bold text-sm flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Icon name="printer" className="w-4 h-4" />
                <span>Cetak Label</span>
              </button>
            </div>
            {owner && (
              <button
                type="button"
                onClick={() => {
                  const p = scanResult.product;
                  setScanResult(null);
                  openEdit(p);
                }}
                className="w-full min-h-[44px] rounded-2xl bg-amber-700 text-white font-bold text-sm flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Icon name="edit" className="w-4 h-4" />
                <span>Edit Barang</span>
              </button>
            )}
          </div>
        </div>
      )}

      {stockCardProduct && (
        <div className="fixed inset-0 z-50 bg-stone-900/60 flex items-end sm:items-center justify-center">
          <div className="bg-white rounded-t-3xl sm:rounded-2xl w-full max-w-[440px] shadow-2xl max-h-[90dvh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-teal-700 uppercase">Kartu Stok & Riwayat</div>
                <h3 className="text-base font-extrabold text-stone-900">{stockCardProduct.name}</h3>
                <div className="text-xs text-stone-500">
                  Stok saat ini: <strong>{formatQty(stockMap[stockCardProduct.id] ?? 0)} {unitMap.get(stockCardProduct.base_unit_id)?.name ?? ''}</strong>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setStockCardProduct(null)}
                className="w-9 h-9 rounded-full bg-stone-100 flex items-center justify-center text-stone-500 cursor-pointer"
              >
                <Icon name="close" className="w-5 h-5" />
              </button>
            </div>

            {/* Atur Jumlah di Display / Rak (tanpa mengubah Total Stok) */}
            {(() => {
              const total = stockMap[stockCardProduct.id] ?? 0;
              const baseName = unitMap.get(stockCardProduct.base_unit_id)?.name ?? 'eceran';
              const dispVal = Math.max(0, Math.min(total, parseFloat(displayQtyInput) || 0));
              const gudangVal = Math.max(0, total - dispVal);
              return (
                <form onSubmit={handleSaveDisplayQty} className="bg-amber-50/70 rounded-2xl p-3.5 space-y-2.5 border border-amber-200/80">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-amber-950">Atur Jumlah di Display / Rak</div>
                    {displaySavedMsg && (
                      <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full">
                        Tersimpan
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      step="any"
                      min={0}
                      max={total}
                      value={displayQtyInput}
                      onInput={(e) => setDisplayQtyInput((e.target as HTMLInputElement).value)}
                      className="flex-1 min-h-[42px] px-3 rounded-xl bg-white border border-amber-200 text-sm font-extrabold text-stone-900"
                    />
                    <button
                      type="submit"
                      disabled={displaySaving}
                      className="min-h-[42px] px-4 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      {displaySaving ? 'Menyimpan...' : 'Simpan'}
                    </button>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-amber-900">
                    <span>Display: <strong>{formatQty(dispVal)} {baseName}</strong></span>
                    <span>Di Gudang: <strong>{formatQty(gudangVal)} {baseName}</strong></span>
                  </div>
                </form>
              );
            })()}

            {/* Cek Audit Stok Real — bisa dikerjakan oleh siapa pun */}
            <form onSubmit={handleQuickAudit} className="bg-stone-50 rounded-2xl p-3.5 space-y-3 border border-stone-200/70">
              <div className="text-xs font-bold text-stone-800">
                Cek Audit Stok Real (Sesuai Sistem?)
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => { setAuditStatus('sesuai'); setAuditError(''); }}
                  className={`min-h-[42px] rounded-xl font-bold text-xs border transition cursor-pointer ${
                    auditStatus === 'sesuai'
                      ? 'bg-emerald-600 border-emerald-600 text-white shadow-sm'
                      : 'bg-white border-stone-200 text-stone-700'
                  }`}
                >
                  Sesuai
                </button>
                <button
                  type="button"
                  onClick={() => { setAuditStatus('hilang'); setAuditError(''); }}
                  className={`min-h-[42px] rounded-xl font-bold text-xs border transition cursor-pointer ${
                    auditStatus === 'hilang'
                      ? 'bg-rose-600 border-rose-600 text-white shadow-sm'
                      : 'bg-white border-stone-200 text-stone-700'
                  }`}
                >
                  Tidak / Hilang
                </button>
              </div>

              {auditStatus === 'hilang' && (
                <div className="space-y-2">
                  <div>
                    <label className="block text-[11px] font-bold text-rose-700 mb-1">
                      Hilang Berapa ({unitMap.get(stockCardProduct.base_unit_id)?.name ?? 'pcs'})?
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0.01"
                      value={auditLostQty}
                      onInput={(e) => setAuditLostQty((e.target as HTMLInputElement).value)}
                      placeholder="Masukkan jumlah hilang..."
                      className="w-full min-h-[42px] px-3 rounded-xl bg-white border border-rose-300 text-sm font-bold text-rose-800"
                    />
                  </div>
                  <input
                    type="text"
                    value={auditNote}
                    onInput={(e) => setAuditNote((e.target as HTMLInputElement).value)}
                    placeholder="Keterangan kehilangan (opsional)..."
                    className="w-full min-h-[40px] px-3 rounded-xl bg-white border border-stone-200 text-xs"
                  />
                  <div className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                    Laporan hilang dicatat terlebih dahulu tanpa langsung mengurangi stok. Pengurangan stok diproses di menu <strong>Catatan Kehilangan</strong>.
                  </div>
                </div>
              )}

              {auditError && <div className="text-xs text-rose-600 font-semibold">{auditError}</div>}

              <button
                type="submit"
                disabled={auditSaving}
                className={`w-full min-h-[44px] rounded-xl text-white text-xs font-bold cursor-pointer disabled:opacity-50 transition ${
                  auditStatus === 'hilang' ? 'bg-rose-600 hover:bg-rose-700' : 'bg-teal-700 hover:bg-teal-800'
                }`}
              >
                {auditSaving ? 'Menyimpan...' : 'Simpan Hasil Cek'}
              </button>
            </form>

            <div className="space-y-2">
              <div className="text-xs font-bold text-stone-600">Riwayat Pergerakan ({movements.length})</div>
              {movements.length === 0 ? (
                <div className="text-xs text-stone-400 py-4 text-center">Belum ada pergerakan stok.</div>
              ) : (
                movements.map((m) => (
                  <div key={m.id} className="border border-stone-100 rounded-xl p-3 space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-stone-800">{m.type.toUpperCase()}</span>
                      {m.ref_type === 'kehilangan' && m.resolved === false ? (
                        <span className="font-extrabold text-amber-700">
                          -{formatQty(m.reported_qty ?? 0)} (Menunggu)
                        </span>
                      ) : m.ref_type === 'quick_audit' ? (
                        <span className="font-extrabold text-emerald-700">Sesuai</span>
                      ) : (
                        <span className={`font-extrabold ${m.qty_base >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                          {m.qty_base > 0 ? '+' : ''}{formatQty(m.qty_base)}
                        </span>
                      )}
                    </div>
                    {m.reason && <div className="text-[11px] text-stone-600">{m.reason}</div>}
                    <div className="flex items-center justify-between text-[10px] text-stone-400 pt-1">
                      <span>Pelaku: <strong className="text-stone-600">{userMap.get(m.created_by)?.name ?? m.created_by}</strong></span>
                      <span className="font-mono">{formatDateTimeFull(m.created_at)}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      <BarcodeLabelModal
        open={labelTarget !== null} onClose={() => setLabelTarget(null)}
        productName={labelTarget?.name ?? ''} barcode={labelTarget?.barcode ?? ''}
        sellPrice={labelTarget?.sellPrice ?? 0} unitName={labelTarget?.unitName ?? ''}
      />
    </div>
  );
}
