import { useEffect, useState } from 'preact/hooks';
import { db } from '../lib/db';
import { adjustStock, getAllProductStocks, sortBatchesFEFO } from '../lib/ledger';
import { daysUntil, formatDate, formatDateTime, formatQty } from '../lib/format';
import type { Product, ProductBarcode, StockBatch, StockMovement, Unit, User } from '../types/models';
import { isOwner } from '../stores/auth';
import { Icon } from '../components/Icon';
import { Scanner } from '../components/Scanner';

interface StokPageProps { user: User; }
type FilterMode = 'all' | 'low' | 'expiry' | 'zero';

export function StokPage({ user }: StokPageProps) {
  const owner = isOwner(user);
  const [products, setProducts] = useState<Product[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [stockMap, setStockMap] = useState<Record<string, number>>({});
  const [batches, setBatches] = useState<StockBatch[]>([]);
  const [filter, setFilter] = useState<FilterMode>('all');
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [adjDiff, setAdjDiff] = useState('');
  const [adjReason, setAdjReason] = useState('');
  const [adjError, setAdjError] = useState('');
  const [scanningStok, setScanningStok] = useState(false);
  const [barcodes, setBarcodes] = useState<ProductBarcode[]>([]);

  const loadData = async () => {
    const [p, u, s, b, bc] = await Promise.all([
      db.products.filter((x) => x.active).toArray(),
      db.units.toArray(),
      getAllProductStocks(),
      db.stock_batches.filter((x) => x.qty_remaining_base > 0).toArray(),
      db.product_barcodes.toArray(),
    ]);
    setProducts(p); setUnits(u); setStockMap(s); setBatches(b); setBarcodes(bc);
  };

  useEffect(() => { loadData(); }, []);

  const unitMap = new Map(units.map((u) => [u.id, u]));

  const openStockCard = async (p: Product) => {
    setSelectedProduct(p);
    setAdjDiff(''); setAdjReason(''); setAdjError('');
    const movs = await db.stock_movements
      .where('product_id').equals(p.id).reverse().sortBy('created_at');
    setMovements(movs.reverse());
  };

  const handleAdjust = async (e: Event) => {
    e.preventDefault();
    if (!selectedProduct || !owner) return;
    const diff = parseFloat(adjDiff);
    if (isNaN(diff) || diff === 0) { setAdjError('Masukkan selisih jumlah (bukan 0)'); return; }
    if (!adjReason.trim()) { setAdjError('Alasan koreksi wajib diisi'); return; }
    try {
      await adjustStock({ productId: selectedProduct.id, diffBase: diff, reason: adjReason, userId: user.id });
      await loadData();
      await openStockCard(selectedProduct);
    } catch (err) { setAdjError((err as Error).message); }
  };

  const filteredProducts = products.filter((p) => {
    const qty = stockMap[p.id] ?? 0;
    if (filter === 'low') return qty <= p.min_stock;
    if (filter === 'zero') return qty <= 0;
    if (filter === 'expiry') {
      return batches.some((b) => {
        if (b.product_id !== p.id) return false;
        const d = daysUntil(b.expiry_date);
        return d !== null && d <= 30;
      });
    }
    return true;
  });

  const FILTERS: Array<[FilterMode, string]> = [
    ['all', 'Semua'], ['low', 'Menipis'], ['expiry', 'Kadaluarsa'], ['zero', 'Kosong'],
  ];

  const handleScanStok = async (code: string) => {
    setScanningStok(false);
    const bc = barcodes.find((b) => b.barcode === code);
    const prod = bc ? products.find((p) => p.id === bc.product_id) : products.find((p) => p.sku === code);
    if (prod) await openStockCard(prod);
    else alert(`Barcode "${code}" tidak ditemukan di data stok.`);
  };

  return (
    <div className="space-y-4">
      {/* Scan-to-Check */}
      {scanningStok ? (
        <div className="bg-white rounded-2xl p-4 shadow-[0_1px_3px_rgba(0,0,0,0.06)] space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-sm font-bold text-stone-900">Scan Cek Kartu Stok</div>
            <button
              type="button"
              onClick={() => setScanningStok(false)}
              className="text-xs font-semibold text-stone-500 px-2.5 py-1 rounded-lg bg-stone-100 cursor-pointer"
            >
              Tutup
            </button>
          </div>
          <Scanner onScan={handleScanStok} placeholder="Ketik atau scan barcode / SKU..." />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setScanningStok(true)}
          style={{ background: 'linear-gradient(135deg,#0f766e,#0d9488)' }}
          className="w-full min-h-[46px] rounded-2xl text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm active:scale-[0.99] cursor-pointer transition"
        >
          <Icon name="barcode" className="w-5 h-5" />
          <span>Scan Barcode untuk Cek Kartu Stok</span>
        </button>
      )}

      {/* Filter Chips */}
      <div className="flex gap-2 no-scrollbar overflow-x-auto pb-1">
        {FILTERS.map(([key, label]) => (
          <button key={key} type="button" onClick={() => setFilter(key)}
            className={`shrink-0 min-h-[36px] px-4 rounded-full text-xs font-bold cursor-pointer transition ${
              filter === key ? 'bg-amber-700 text-white shadow-sm' : 'bg-white border border-stone-200 text-stone-600'
            }`}>
            {label}
          </button>
        ))}
      </div>

      {/* Stok List */}
      <div className="space-y-2">
        {filteredProducts.length === 0 ? (
          <div className="bg-white rounded-2xl border border-stone-100 p-8 text-center text-sm text-stone-400">
            Tidak ada barang pada filter ini.
          </div>
        ) : (
          filteredProducts.map((p) => {
            const qty = stockMap[p.id] ?? 0;
            const unitName = unitMap.get(p.base_unit_id)?.name ?? '';
            const prodBatches = sortBatchesFEFO(batches.filter((b) => b.product_id === p.id));
            const nearestExp = prodBatches.find((b) => b.expiry_date)?.expiry_date;
            const dLeft = daysUntil(nearestExp);
            const lowStock = qty <= p.min_stock;
            const expired = dLeft !== null && dLeft <= 0;
            const nearExp = dLeft !== null && dLeft > 0 && dLeft <= 30;

            return (
              <button key={p.id} type="button" onClick={() => openStockCard(p)}
                className="w-full bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.05)] border border-stone-100 px-4 py-3.5 flex items-center justify-between gap-3 active:scale-[0.99] cursor-pointer transition text-left">
                <div className="min-w-0">
                  <div className="font-bold text-sm text-stone-900 truncate">{p.name}</div>
                  <div className="text-[11px] text-stone-500 mt-0.5">
                    {prodBatches.length} batch{nearestExp ? ` | Exp: ${formatDate(nearestExp)}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {expired && (
                    <span className="px-2 py-1 rounded-full bg-rose-100 text-rose-700 text-[11px] font-bold">Expired</span>
                  )}
                  {nearExp && !expired && (
                    <span className="px-2 py-1 rounded-full bg-amber-100 text-amber-800 text-[11px] font-bold">{dLeft}h</span>
                  )}
                  <span className={`px-3 py-1.5 rounded-full text-xs font-bold ${
                    lowStock ? 'bg-amber-100 text-amber-800' : 'bg-emerald-50 text-emerald-700'
                  }`}>
                    {formatQty(qty)} {unitName}
                  </span>
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Bottom Sheet Kartu Stok */}
      {selectedProduct && (
        <div className="fixed inset-0 z-50 bg-stone-900/60 flex items-end justify-center">
          <div className="bg-white rounded-t-3xl w-full max-w-[440px] shadow-2xl max-h-[90dvh] flex flex-col">
            {/* Header sheet */}
            <div className="px-5 pt-4 pb-3 border-b border-stone-100">
              <div className="w-10 h-1 bg-stone-300 rounded-full mx-auto mb-3" />
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-bold text-base text-stone-900 leading-snug truncate">
                    {selectedProduct.name}
                  </h3>
                  <p className="text-xs text-stone-500 mt-0.5">
                    Stok saat ini: {formatQty(stockMap[selectedProduct.id] ?? 0)} {unitMap.get(selectedProduct.base_unit_id)?.name}
                  </p>
                </div>
                <button type="button" onClick={() => setSelectedProduct(null)}
                  className="w-9 h-9 rounded-full bg-stone-100 flex items-center justify-center text-stone-500 shrink-0 cursor-pointer">
                  <Icon name="close" className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="overflow-y-auto flex-1 p-5 space-y-5">
              {/* Batch FEFO */}
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wide text-stone-500 mb-2">
                  Batch Aktif (Urutan FEFO)
                </h4>
                <div className="space-y-1.5">
                  {sortBatchesFEFO(batches.filter((b) => b.product_id === selectedProduct.id)).map((b) => {
                    const d = daysUntil(b.expiry_date);
                    return (
                      <div key={b.id} className={`rounded-2xl px-3.5 py-2.5 flex items-center justify-between border ${
                        d !== null && d <= 0 ? 'border-rose-200 bg-rose-50' :
                        d !== null && d <= 30 ? 'border-amber-200 bg-amber-50' :
                        'border-stone-100 bg-stone-50'
                      }`}>
                        <div>
                          <div className="font-semibold text-sm text-stone-800">{b.batch_no}</div>
                          <div className="text-[11px] text-stone-500">Exp: {formatDate(b.expiry_date)}</div>
                        </div>
                        <div className="font-bold text-sm">
                          {formatQty(b.qty_remaining_base)} {unitMap.get(selectedProduct.base_unit_id)?.name}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Koreksi Stok — Pemilik Only */}
              {owner && (
                <form onSubmit={handleAdjust} className="bg-stone-50 rounded-2xl p-4 space-y-2.5 border border-stone-200">
                  <h4 className="text-sm font-bold text-stone-900">Koreksi Stok (Pemilik)</h4>
                  {adjError && <div className="text-xs text-rose-600 font-semibold">{adjError}</div>}
                  <input type="number" step="any" value={adjDiff}
                    onInput={(e) => setAdjDiff((e.target as HTMLInputElement).value)}
                    placeholder="Selisih: mis. -2 atau +5"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-white border border-stone-200 text-sm" />
                  <input type="text" value={adjReason}
                    onInput={(e) => setAdjReason((e.target as HTMLInputElement).value)}
                    placeholder="Alasan wajib (rusak, opname, hilang)"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-white border border-stone-200 text-sm" />
                  <button type="submit"
                    className="w-full min-h-[44px] rounded-xl bg-stone-800 text-white text-sm font-bold cursor-pointer active:scale-[0.99] transition">
                    Simpan Koreksi
                  </button>
                </form>
              )}

              {/* Riwayat Pergerakan */}
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wide text-stone-500 mb-2">Riwayat Pergerakan</h4>
                <div className="space-y-1.5">
                  {movements.map((m) => (
                    <div key={m.id} className="bg-stone-50 rounded-xl px-3.5 py-2.5 flex items-center justify-between border border-stone-100">
                      <div className="min-w-0">
                        <div className="font-medium text-sm text-stone-800 truncate">{m.reason || m.type}</div>
                        <div className="text-[11px] text-stone-400">{formatDateTime(m.created_at)}</div>
                      </div>
                      <span className={`font-extrabold text-sm shrink-0 ml-2 ${
                        m.qty_base >= 0 ? 'text-emerald-600' : 'text-rose-600'
                      }`}>
                        {m.qty_base >= 0 ? '+' : ''}{formatQty(m.qty_base)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
