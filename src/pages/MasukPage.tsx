import { useEffect, useState } from 'preact/hooks';
import { db } from '../lib/db';
import { recordReceipt } from '../lib/ledger';
import { formatRupiah, makeInvoiceNo, playBeep } from '../lib/format';
import type {
  Category,
  Product,
  ProductBarcode,
  ProductUnit,
  Supplier,
  Unit,
  User,
} from '../types/models';
import { isOwner } from '../stores/auth';
import { Scanner } from '../components/Scanner';
import { Icon } from '../components/Icon';
import { QuickAddProductModal } from '../components/QuickAddProductModal';
import { BarcodeLabelModal } from '../components/BarcodeLabelModal';

interface IncomingLine {
  product: Product;
  barcode: string;
  unitId: string;
  qty: number;
  buyPrice: number;
  batchNo: string;
  expiryDate: string;
}

interface MasukPageProps {
  user: User;
}

export function MasukPage({ user }: MasukPageProps) {
  const owner = isOwner(user);
  const [products, setProducts] = useState<Product[]>([]);
  const [barcodes, setBarcodes] = useState<ProductBarcode[]>([]);
  const [productUnits, setProductUnits] = useState<ProductUnit[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);

  const [supplierId, setSupplierId] = useState('');
  const [invoiceNo, setInvoiceNo] = useState(() => makeInvoiceNo('RCV'));
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<IncomingLine[]>([]);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [unknownBarcode, setUnknownBarcode] = useState<string | null>(null);
  const [labelTarget, setLabelTarget] = useState<{
    name: string;
    barcode: string;
    sellPrice: number;
    unitName: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);

  const loadData = async () => {
    const [p, b, pu, u, c, sup] = await Promise.all([
      db.products.filter((x) => x.active).toArray(),
      db.product_barcodes.toArray(),
      db.product_units.toArray(),
      db.units.toArray(),
      db.categories.toArray(),
      db.suppliers.toArray(),
    ]);
    setProducts(p);
    setBarcodes(b);
    setProductUnits(pu);
    setUnits(u);
    setCategories(c);
    setSuppliers(sup);
  };

  useEffect(() => { loadData(); }, []);

  const unitMap = new Map(units.map((u) => [u.id, u]));

  const addLineForProduct = (product: Product, unitId: string, barcode: string) => {
    setLines((prev) => {
      const idx = prev.findIndex((l) => l.product.id === product.id && l.unitId === unitId);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: next[idx].qty + 1 };
        return next;
      }
      return [
        ...prev,
        {
          product,
          barcode,
          unitId,
          qty: 1,
          buyPrice: product.buy_price_last,
          batchNo: `B-${Date.now().toString().slice(-4)}`,
          expiryDate: '',
        },
      ];
    });
  };

  const handleScan = (code: string) => {
    const found = barcodes.find((b) => b.barcode === code);
    if (found) {
      const product = products.find((p) => p.id === found.product_id);
      if (product) {
        addLineForProduct(product, found.unit_id, found.barcode);
        playBeep('success');
        setFeedback({ type: 'success', message: `Ditambahkan: ${product.name}` });
        return;
      }
    }
    const bySku = products.find((p) => p.sku.toLowerCase() === code.toLowerCase());
    if (bySku) {
      addLineForProduct(bySku, bySku.base_unit_id, code);
      playBeep('success');
      setFeedback({ type: 'success', message: `Ditambahkan: ${bySku.name}` });
      return;
    }
    playBeep('error');
    setFeedback({ type: 'error', message: `Barcode "${code}" belum terdaftar.` });
    setUnknownBarcode(code);
  };

  const handleSave = async () => {
    if (lines.length === 0) return;
    setSaving(true);
    try {
      await recordReceipt({
        supplierId: supplierId || undefined,
        invoiceNo: invoiceNo.trim() || makeInvoiceNo('RCV'),
        note,
        userId: user.id,
        items: lines.map((l) => ({
          productId: l.product.id,
          unitId: l.unitId,
          qty: l.qty,
          buyPrice: l.buyPrice,
          batchNo: l.batchNo,
          expiryDate: l.expiryDate || undefined,
        })),
      });
      playBeep('success');
      setFeedback({ type: 'success', message: `Penerimaan ${invoiceNo} berhasil (${lines.length} barang).` });
      setLines([]);
      setInvoiceNo(makeInvoiceNo('RCV'));
      setNote('');
      await loadData();
    } catch {
      playBeep('error');
      setFeedback({ type: 'error', message: 'Gagal menyimpan penerimaan barang.' });
    } finally {
      setSaving(false);
    }
  };

  const getAvailableUnitsForProduct = (product: Product): Unit[] => {
    const extraIds = productUnits
      .filter((pu) => pu.product_id === product.id)
      .map((pu) => pu.unit_id);
    const allIds = Array.from(new Set([product.base_unit_id, ...extraIds]));
    return allIds.map((id) => unitMap.get(id)).filter((u): u is Unit => Boolean(u));
  };

  return (
    <div className={`space-y-4 ${lines.length > 0 ? 'pb-20' : ''}`}>
      {/* Scanner */}
      <div className="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.05)] border border-stone-100 p-3.5">
        <Scanner onScan={handleScan} placeholder="Scan barcode barang masuk..." feedback={feedback} />
      </div>

      {/* Info Faktur — collapsible */}
      <div className="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.05)] border border-stone-100 overflow-hidden">
        <button
          type="button"
          onClick={() => setInfoOpen((v) => !v)}
          className="w-full px-4 py-3.5 flex items-center justify-between cursor-pointer"
        >
          <span className="font-bold text-sm text-stone-800">
            Info Faktur: <span className="font-mono text-amber-700">{invoiceNo}</span>
          </span>
          <Icon name={infoOpen ? 'minus' : 'plus'} className="w-4 h-4 text-stone-400" />
        </button>
        {infoOpen && (
          <div className="px-4 pb-4 space-y-3 border-t border-stone-100 pt-3">
            <div>
              <label className="block text-xs font-semibold text-stone-500 mb-1">Supplier</label>
              <select
                value={supplierId}
                onChange={(e) => setSupplierId((e.target as HTMLSelectElement).value)}
                className="w-full min-h-[44px] px-3 rounded-xl bg-stone-50 border border-stone-200 text-sm"
              >
                <option value="">-- Tanpa Supplier --</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-500 mb-1">Nomor Faktur</label>
              <input
                type="text"
                value={invoiceNo}
                onInput={(e) => setInvoiceNo((e.target as HTMLInputElement).value)}
                className="w-full min-h-[44px] px-3 rounded-xl bg-stone-50 border border-stone-200 text-sm font-semibold"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-500 mb-1">Catatan</label>
              <input
                type="text"
                value={note}
                onInput={(e) => setNote((e.target as HTMLInputElement).value)}
                placeholder="Opsional..."
                className="w-full min-h-[44px] px-3 rounded-xl bg-stone-50 border border-stone-200 text-sm"
              />
            </div>
          </div>
        )}
      </div>

      {/* Daftar Penerimaan */}
      <div className="flex items-center justify-between px-1">
        <h2 className="text-sm font-bold text-stone-800">Daftar Penerimaan ({lines.length})</h2>
        {lines.length > 0 && (
          <button
            type="button"
            onClick={() => setLines([])}
            className="text-xs font-semibold text-rose-600 cursor-pointer"
          >
            Kosongkan
          </button>
        )}
      </div>

      {lines.length === 0 ? (
        <div className="bg-white rounded-2xl border border-stone-100 p-8 text-center text-stone-400 text-sm">
          Scan barcode barang untuk menambah ke daftar penerimaan.
        </div>
      ) : (
        lines.map((line, idx) => {
          const prodUnits = getAvailableUnitsForProduct(line.product);
          return (
            <div key={`${line.product.id}-${idx}`} className="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.05)] border border-stone-100 p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-sm text-stone-900">{line.product.name}</div>
                  <div className="text-[11px] text-stone-500 font-mono">{line.barcode}</div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setLabelTarget({
                      name: line.product.name,
                      barcode: line.barcode,
                      sellPrice: line.product.sell_price,
                      unitName: unitMap.get(line.product.base_unit_id)?.name ?? '',
                    })}
                    className="w-9 h-9 rounded-full bg-stone-100 flex items-center justify-center text-stone-600 cursor-pointer"
                    aria-label="Cetak label"
                  >
                    <Icon name="printer" className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                    className="w-9 h-9 rounded-full bg-stone-100 flex items-center justify-center text-rose-500 cursor-pointer"
                    aria-label="Hapus"
                  >
                    <Icon name="trash" className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-stone-500 mb-1">Jumlah</label>
                  <input
                    type="number" step="any" min="0.01" value={line.qty}
                    onInput={(e) => {
                      const v = parseFloat((e.target as HTMLInputElement).value) || 0;
                      setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, qty: v } : x)));
                    }}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-stone-50 border border-stone-200 font-bold text-center"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-stone-500 mb-1">Satuan</label>
                  <select
                    value={line.unitId}
                    onChange={(e) => {
                      const v = (e.target as HTMLSelectElement).value;
                      setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, unitId: v } : x)));
                    }}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-stone-50 border border-stone-200 text-sm"
                  >
                    {prodUnits.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </select>
                </div>
                {owner && (
                  <div>
                    <label className="block text-[11px] font-semibold text-stone-500 mb-1">Harga Beli (Rp)</label>
                    <input
                      type="number" min={0} value={line.buyPrice}
                      onInput={(e) => {
                        const v = Number((e.target as HTMLInputElement).value) || 0;
                        setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, buyPrice: v } : x)));
                      }}
                      className="w-full min-h-[44px] px-3 rounded-xl bg-stone-50 border border-stone-200 font-semibold"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-[11px] font-semibold text-stone-500 mb-1">No. Batch</label>
                  <input
                    type="text" value={line.batchNo}
                    onInput={(e) => {
                      const v = (e.target as HTMLInputElement).value;
                      setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, batchNo: v } : x)));
                    }}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-stone-50 border border-stone-200 text-sm"
                  />
                </div>
                <div className={owner ? 'col-span-2' : ''}>
                  <label className="block text-[11px] font-semibold text-stone-500 mb-1">Tanggal Kadaluarsa</label>
                  <input
                    type="date" value={line.expiryDate}
                    onInput={(e) => {
                      const v = (e.target as HTMLInputElement).value;
                      setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, expiryDate: v } : x)));
                    }}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-stone-50 border border-stone-200 text-sm"
                  />
                </div>
              </div>

              {owner && (
                <div className="text-right text-xs font-bold text-stone-600">
                  Subtotal: {formatRupiah(line.qty * line.buyPrice)}
                </div>
              )}
            </div>
          );
        })
      )}

      {/* Bar Simpan Melayang */}
      {lines.length > 0 && (
        <div className="fixed bottom-[64px] left-1/2 -translate-x-1/2 w-full max-w-[440px] z-20 px-4 pb-2 no-print">
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="w-full min-h-[52px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-stone-300 text-white font-bold text-base shadow-xl cursor-pointer transition"
          >
            {saving ? 'Menyimpan...' : `Simpan ${lines.length} Barang Masuk`}
          </button>
        </div>
      )}

      <QuickAddProductModal
        open={unknownBarcode !== null}
        barcode={unknownBarcode ?? ''}
        categories={categories}
        units={units}
        onClose={() => setUnknownBarcode(null)}
        onCreated={async (prod, unitId) => {
          const code = unknownBarcode ?? '';
          setUnknownBarcode(null);
          await loadData();
          addLineForProduct(prod, unitId, code);
          playBeep('success');
          setFeedback({ type: 'success', message: `Barang baru: ${prod.name}` });
        }}
      />

      <BarcodeLabelModal
        open={labelTarget !== null}
        onClose={() => setLabelTarget(null)}
        productName={labelTarget?.name ?? ''}
        barcode={labelTarget?.barcode ?? ''}
        sellPrice={labelTarget?.sellPrice ?? 0}
        unitName={labelTarget?.unitName ?? ''}
      />
    </div>
  );
}
