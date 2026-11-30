import { useEffect, useState } from 'preact/hooks';
import { db } from '../lib/db';
import { adjustStock, getAllProductStocks, sortBatchesFEFO } from '../lib/ledger';
import { daysUntil, formatDate, formatDateTimeFull, formatQty, formatRupiah, newId } from '../lib/format';
import type { Category, Product, ProductBarcode, StockBatch, StockMovement, Unit, User } from '../types/models';
import { isOwner } from '../stores/auth';
import { Icon } from '../components/Icon';
import { BarcodeLabelModal } from '../components/BarcodeLabelModal';
import { Scanner } from '../components/Scanner';

interface BarangPageProps {
  user: User;
}

type FilterMode = 'all' | 'low' | 'expiry' | 'zero';

export function BarangPage({ user }: BarangPageProps) {
  const owner = isOwner(user);
  const [products, setProducts] = useState<Product[]>([]);
  const [barcodes, setBarcodes] = useState<ProductBarcode[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [batches, setBatches] = useState<StockBatch[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [stockMap, setStockMap] = useState<Record<string, number>>({});
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');

  const [stockCardProduct, setStockCardProduct] = useState<Product | null>(null);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [adjDiff, setAdjDiff] = useState('');
  const [adjReason, setAdjReason] = useState('');
  const [adjError, setAdjError] = useState('');

  const [editing, setEditing] = useState<Product | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [formName, setFormName] = useState('');
  const [formSku, setFormSku] = useState('');
  const [formBrand, setFormBrand] = useState('');
  const [formCatId, setFormCatId] = useState('');
  const [formUnitId, setFormUnitId] = useState('');
  const [formBuyPrice, setFormBuyPrice] = useState('0');
  const [formSellPrice, setFormSellPrice] = useState('0');
  const [formWholesalePrice, setFormWholesalePrice] = useState('0');
  const [formMinStock, setFormMinStock] = useState('5');
  const [formNewBarcode, setFormNewBarcode] = useState('');

  const [labelTarget, setLabelTarget] = useState<{
    name: string; barcode: string; sellPrice: number; unitName: string;
  } | null>(null);
  const [scanningBarang, setScanningBarang] = useState(false);
  const [scanResult, setScanResult] = useState<{ product: Product; stock: number } | null>(null);

  const loadData = async () => {
    const [p, b, c, u, s, sb, us] = await Promise.all([
      db.products.filter((x) => x.active).toArray(),
      db.product_barcodes.toArray(),
      db.categories.toArray(),
      db.units.toArray(),
      getAllProductStocks(),
      db.stock_batches.filter((x) => x.qty_remaining_base > 0).toArray(),
      db.users.toArray(),
    ]);
    setProducts(p); setBarcodes(b); setCategories(c); setUnits(u); setStockMap(s); setBatches(sb); setUsers(us);
  };

  useEffect(() => { loadData(); }, []);

  const unitMap = new Map(units.map((u) => [u.id, u]));
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const userMap = new Map(users.map((u) => [u.id, u]));

  const openStockCard = async (p: Product) => {
    setStockCardProduct(p);
    setAdjDiff(''); setAdjReason(''); setAdjError('');
    const movs = await db.stock_movements
      .where('product_id').equals(p.id).reverse().sortBy('created_at');
    setMovements(movs.reverse());
  };

  const handleAdjust = async (e: Event) => {
    e.preventDefault();
    if (!stockCardProduct || !owner) return;
    const diff = parseFloat(adjDiff);
    if (isNaN(diff) || diff === 0) { setAdjError('Masukkan selisih jumlah (bukan 0)'); return; }
    if (!adjReason.trim()) { setAdjError('Alasan koreksi wajib diisi'); return; }
    try {
      await adjustStock({ productId: stockCardProduct.id, diffBase: diff, reason: adjReason, userId: user.id });
      await loadData();
      await openStockCard(stockCardProduct);
    } catch (err) { setAdjError((err as Error).message); }
  };

  const openCreate = () => {
    setEditing(null);
    setFormName(''); setFormSku('SBM-' + Date.now().toString().slice(-4));
    setFormBrand(''); setFormCatId(categories[0]?.id ?? '');
    setFormUnitId(units[0]?.id ?? ''); setFormBuyPrice('0');
    setFormSellPrice('0'); setFormWholesalePrice('0');
    setFormMinStock('5'); setFormNewBarcode('2000' + Date.now().toString().slice(-9));
    setShowForm(true);
  };

  const openEdit = (p: Product) => {
    setEditing(p); setFormName(p.name); setFormSku(p.sku);
    setFormBrand(p.brand); setFormCatId(p.category_id);
    setFormUnitId(p.base_unit_id); setFormBuyPrice(String(p.buy_price_last));
    setFormSellPrice(String(p.sell_price)); setFormWholesalePrice(String(p.wholesale_price));
    setFormMinStock(String(p.min_stock)); setFormNewBarcode('');
    setShowForm(true);
  };

  const handleSave = async (e: Event) => {
    e.preventDefault();
    if (!formName.trim()) return;
    if (editing) {
      await db.products.update(editing.id, {
        name: formName.trim(), sku: formSku.trim(), brand: formBrand.trim(),
        category_id: formCatId, base_unit_id: formUnitId,
        buy_price_last: owner ? Number(formBuyPrice) || 0 : editing.buy_price_last,
        sell_price: Number(formSellPrice) || 0,
        wholesale_price: Number(formWholesalePrice) || 0,
        min_stock: Number(formMinStock) || 0,
      });
      if (formNewBarcode.trim()) {
        await db.product_barcodes.add({
          id: newId(), product_id: editing.id, barcode: formNewBarcode.trim(),
          unit_id: formUnitId, qty_per_scan: 1,
        });
      }
    } else {
      const id = newId();
      await db.products.add({
        id, sku: formSku.trim() || 'SBM-' + Date.now().toString().slice(-5),
        name: formName.trim(), brand: formBrand.trim(), category_id: formCatId,
        base_unit_id: formUnitId, buy_price_last: Number(formBuyPrice) || 0,
        sell_price: Number(formSellPrice) || 0, wholesale_price: Number(formWholesalePrice) || 0,
        min_stock: Number(formMinStock) || 5, track_expiry: true, active: true,
        created_at: new Date().toISOString(),
      });
      if (formNewBarcode.trim()) {
        await db.product_barcodes.add({
          id: newId(), product_id: id, barcode: formNewBarcode.trim(),
          unit_id: formUnitId, qty_per_scan: 1,
        });
      }
    }
    setShowForm(false);
    await loadData();
  };

  const q = search.trim().toLowerCase();
  const filtered = products.filter((p) => {
    const qty = stockMap[p.id] ?? 0;
    if (filter === 'low' && qty > p.min_stock) return false;
    if (filter === 'zero' && qty > 0) return false;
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
    ['all', 'Semua'], ['low', 'Menipis'], ['expiry', 'Kadaluarsa'], ['zero', 'Kosong'],
  ];

  const handleScanBarang = (code: string) => {
    const bc = barcodes.find((b) => b.barcode === code);
    const prod = bc ? products.find((p) => p.id === bc.product_id) : products.find((p) => p.sku === code);
    setScanningBarang(false);
    if (prod) setScanResult({ product: prod, stock: stockMap[prod.id] ?? 0 });
    else alert(`Barcode "${code}" belum terdaftar di Data Barang.`);
  };

  return (
    <div className="space-y-4">
      {/* Scan-to-Find */}
      {scanningBarang ? (
        <div className="bg-white rounded-2xl p-4 shadow-[0_1px_3px_rgba(0,0,0,0.06)] space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-sm font-bold text-stone-900">Scan Barcode Barang</div>
            <button
              type="button"
              onClick={() => setScanningBarang(false)}
              className="text-xs font-semibold text-stone-500 px-2.5 py-1 rounded-lg bg-stone-100 cursor-pointer"
            >
              Tutup
            </button>
          </div>
          <Scanner onScan={handleScanBarang} placeholder="Ketik atau scan barcode / SKU..." />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setScanningBarang(true)}
          className="w-full min-h-[46px] rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 font-bold text-sm flex items-center justify-center gap-2 active:scale-[0.99] cursor-pointer transition"
        >
          <Icon name="barcode" className="w-5 h-5" />
          <span>Scan Barcode untuk Cari / Edit Barang</span>
        </button>
      )}

      {/* Toolbar */}
      <div className="flex gap-2">
        <div className="relative flex-1">
          <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400">
            <Icon name="search" className="w-4 h-4" />
          </span>
          <input
            type="text" value={search}
            onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
            placeholder="Cari nama, SKU, barcode..."
            className="w-full min-h-[44px] pl-10 pr-3 rounded-2xl bg-white border border-stone-200 text-sm shadow-[0_1px_3px_rgba(0,0,0,0.05)] focus:outline-none focus:border-amber-600"
          />
        </div>
        {owner && (
          <button
            type="button" onClick={openCreate}
            className="min-h-[44px] px-4 rounded-2xl bg-amber-700 text-white font-bold text-sm flex items-center gap-1.5 shadow-sm active:scale-95 cursor-pointer transition"
          >
            <Icon name="plus" className="w-4 h-4" />
            <span>Tambah</span>
          </button>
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

      <p className="text-xs text-stone-500 px-1">{filtered.length} barang ditemukan</p>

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
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-stone-900 leading-snug truncate">{p.name}</div>
                      <div className="text-[11px] text-stone-500 mt-0.5">
                        {p.sku}{p.brand ? ` | ${p.brand}` : ''} | {catMap.get(p.category_id)?.name}
                      </div>
                    </div>
                    <span className={`px-2.5 py-1 rounded-full text-xs font-bold shrink-0 ${
                      lowStock ? 'bg-amber-100 text-amber-800' : 'bg-emerald-50 text-emerald-700'
                    }`}>
                      {formatQty(stock)} {unitName}
                    </span>
                  </div>

                  {/* Barcode chips */}
                  <div className="mt-2 flex flex-wrap gap-1">
                    {pBarcodes.map((bc) => (
                      <span key={bc.id} className="px-2 py-0.5 rounded-lg bg-stone-100 text-stone-600 font-mono text-[11px]">
                        {bc.barcode}
                      </span>
                    ))}
                  </div>

                  {/* Price row */}
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-extrabold text-amber-700">
                        {formatRupiah(p.sell_price)} / {unitName}
                      </div>
                      {owner && (
                        <div className="text-[11px] text-stone-400 mt-0.5">
                          Beli: {formatRupiah(p.buy_price_last)} | Grosir: {formatRupiah(p.wholesale_price)}
                        </div>
                      )}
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
                      {owner && (
                        <button
                          type="button" onClick={() => openEdit(p)}
                          className="w-9 h-9 rounded-xl bg-stone-100 flex items-center justify-center text-stone-600 active:scale-95 cursor-pointer"
                          aria-label="Edit"
                        >
                          <Icon name="edit" className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="mt-2 pt-2 border-t border-stone-100 flex items-center justify-between text-[10px] text-stone-400">
                    <span>
                      {prodBatches.length} batch{nearestExp ? ` | Exp: ${formatDate(nearestExp)}${dLeft !== null && dLeft <= 30 ? ` (${dLeft}h)` : ''}` : ''}
                    </span>
                    <span className="font-mono">Dibuat: {formatDateTimeFull(p.created_at)}</span>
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
              <div className="grid grid-cols-3 gap-2">
                {owner && (
                  <div>
                    <label className="block text-[11px] font-bold text-stone-600 mb-1">Harga Beli</label>
                    <input type="number" min={0} value={formBuyPrice}
                      onInput={(e) => setFormBuyPrice((e.target as HTMLInputElement).value)}
                      className="w-full min-h-[44px] px-2.5 rounded-xl bg-stone-50 border border-stone-200 text-sm" />
                  </div>
                )}
                <div>
                  <label className="block text-[11px] font-bold text-stone-600 mb-1">Harga Jual</label>
                  <input type="number" min={0} value={formSellPrice}
                    onInput={(e) => setFormSellPrice((e.target as HTMLInputElement).value)}
                    className="w-full min-h-[44px] px-2.5 rounded-xl bg-stone-50 border border-stone-200 text-sm" />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-stone-600 mb-1">Harga Grosir</label>
                  <input type="number" min={0} value={formWholesalePrice}
                    onInput={(e) => setFormWholesalePrice((e.target as HTMLInputElement).value)}
                    className="w-full min-h-[44px] px-2.5 rounded-xl bg-stone-50 border border-stone-200 text-sm" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-bold text-stone-600 mb-1">Stok Minimum</label>
                  <input type="number" min={0} value={formMinStock}
                    onInput={(e) => setFormMinStock((e.target as HTMLInputElement).value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-stone-50 border border-stone-200" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-stone-600 mb-1">
                    {editing ? 'Tambah Barcode' : 'Barcode'}
                  </label>
                  <input type="text" value={formNewBarcode}
                    onInput={(e) => setFormNewBarcode((e.target as HTMLInputElement).value)}
                    placeholder="Opsional..." className="w-full min-h-[44px] px-3 rounded-xl bg-stone-50 border border-stone-200 font-mono text-sm" />
                </div>
              </div>
              <div className="pt-2 grid grid-cols-2 gap-2.5">
                <button type="button" onClick={() => setShowForm(false)}
                  className="min-h-[48px] rounded-2xl bg-stone-100 font-bold text-sm text-stone-700 cursor-pointer">
                  Batal
                </button>
                <button type="submit"
                  className="min-h-[48px] rounded-2xl bg-amber-700 text-white font-bold text-sm active:scale-[0.99] cursor-pointer transition">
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

            <div className="grid grid-cols-2 gap-3 bg-stone-50 rounded-2xl p-3.5">
              <div>
                <div className="text-[11px] text-stone-500">Stok Saat Ini</div>
                <div className={`text-2xl font-extrabold mt-0.5 ${scanResult.stock <= 0 ? 'text-red-600' : scanResult.stock <= scanResult.product.min_stock ? 'text-amber-600' : 'text-emerald-700'}`}>
                  {formatQty(scanResult.stock)} {unitMap.get(scanResult.product.base_unit_id)?.name ?? 'pcs'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-stone-500">Harga Jual</div>
                <div className="text-lg font-extrabold text-amber-700 mt-0.5">
                  {formatRupiah(scanResult.product.sell_price)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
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
              {owner && (
                <button
                  type="button"
                  onClick={() => {
                    const p = scanResult.product;
                    setScanResult(null);
                    openEdit(p);
                  }}
                  className="min-h-[46px] rounded-2xl bg-amber-700 text-white font-bold text-sm flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Icon name="edit" className="w-4 h-4" />
                  <span>Edit Barang</span>
                </button>
              )}
            </div>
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

            {owner && (
              <form onSubmit={handleAdjust} className="bg-stone-50 rounded-2xl p-3.5 space-y-2.5">
                <div className="text-xs font-bold text-stone-700">Koreksi Stok Cepat (Admin)</div>
                {adjError && <div className="text-xs text-rose-600 font-semibold">{adjError}</div>}
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="number"
                    step="any"
                    value={adjDiff}
                    onInput={(e) => setAdjDiff((e.target as HTMLInputElement).value)}
                    placeholder="+/- Qty"
                    className="col-span-1 min-h-[40px] px-3 rounded-xl bg-white border border-stone-200 text-xs font-bold"
                  />
                  <input
                    type="text"
                    value={adjReason}
                    onInput={(e) => setAdjReason((e.target as HTMLInputElement).value)}
                    placeholder="Alasan koreksi..."
                    className="col-span-2 min-h-[40px] px-3 rounded-xl bg-white border border-stone-200 text-xs"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full min-h-[40px] rounded-xl bg-teal-700 text-white text-xs font-bold cursor-pointer"
                >
                  Simpan Koreksi
                </button>
              </form>
            )}

            <div className="space-y-2">
              <div className="text-xs font-bold text-stone-600">Riwayat Pergerakan ({movements.length})</div>
              {movements.length === 0 ? (
                <div className="text-xs text-stone-400 py-4 text-center">Belum ada pergerakan stok.</div>
              ) : (
                movements.map((m) => (
                  <div key={m.id} className="border border-stone-100 rounded-xl p-3 space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-stone-800">{m.type.toUpperCase()}</span>
                      <span className={`font-extrabold ${m.qty_base >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                        {m.qty_base > 0 ? '+' : ''}{formatQty(m.qty_base)}
                      </span>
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
