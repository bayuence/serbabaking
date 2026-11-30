import { useEffect, useState } from 'preact/hooks';
import { db } from '../lib/db';
import { adjustStock, getAllProductStocks } from '../lib/ledger';
import { formatQty } from '../lib/format';
import type { Product, ProductBarcode, Unit, User } from '../types/models';
import { isOwner } from '../stores/auth';
import { Icon } from '../components/Icon';
import { Scanner } from '../components/Scanner';

interface OpnamePageProps {
  user: User;
}

interface OpnameLine {
  product: Product;
  unitName: string;
  systemQty: number;
  countedQty: number;
  diff: number;
}

export function OpnamePage({ user }: OpnamePageProps) {
  const owner = isOwner(user);
  const [products, setProducts] = useState<Product[]>([]);
  const [barcodes, setBarcodes] = useState<ProductBarcode[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [stockMap, setStockMap] = useState<Record<string, number>>({});

  const [scanning, setScanning] = useState(false);
  const [activeProduct, setActiveProduct] = useState<Product | null>(null);
  const [countedInput, setCountedInput] = useState('');
  const [lines, setLines] = useState<OpnameLine[]>([]);
  const [applying, setApplying] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; message: string } | null>(null);

  const loadData = async () => {
    const [p, b, u, s] = await Promise.all([
      db.products.filter((x) => x.active).toArray(),
      db.product_barcodes.toArray(),
      db.units.toArray(),
      getAllProductStocks(),
    ]);
    setProducts(p);
    setBarcodes(b);
    setUnits(u);
    setStockMap(s);
  };

  useEffect(() => {
    loadData();
  }, []);

  const unitMap = new Map(units.map((u) => [u.id, u]));

  const handleScan = (code: string) => {
    setScanning(false);
    setFeedback(null);
    const bc = barcodes.find((b) => b.barcode === code);
    const prod = bc
      ? products.find((p) => p.id === bc.product_id)
      : products.find((p) => p.sku === code);
    if (!prod) {
      setFeedback({ type: 'err', message: `Barcode "${code}" belum terdaftar di Data Barang.` });
      return;
    }
    const sysQty = stockMap[prod.id] ?? 0;
    const existing = lines.find((l) => l.product.id === prod.id);
    setActiveProduct(prod);
    setCountedInput(String(existing ? existing.countedQty : sysQty));
  };

  const handleAddLine = (e: Event) => {
    e.preventDefault();
    if (!activeProduct) return;
    const counted = parseFloat(countedInput);
    if (isNaN(counted) || counted < 0) {
      setFeedback({ type: 'err', message: 'Jumlah fisik harus angka 0 atau lebih.' });
      return;
    }
    const sysQty = stockMap[activeProduct.id] ?? 0;
    const unitName = unitMap.get(activeProduct.base_unit_id)?.name ?? 'pcs';
    const diff = counted - sysQty;

    setLines((prev) => {
      const idx = prev.findIndex((l) => l.product.id === activeProduct.id);
      const nextLine: OpnameLine = {
        product: activeProduct,
        unitName,
        systemQty: sysQty,
        countedQty: counted,
        diff,
      };
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = nextLine;
        return copy;
      }
      return [nextLine, ...prev];
    });
    setActiveProduct(null);
    setCountedInput('');
    setFeedback({ type: 'ok', message: `${activeProduct.name} ditambahkan ke daftar opname.` });
  };

  const removeLine = (productId: string) => {
    setLines((prev) => prev.filter((l) => l.product.id !== productId));
  };

  const diffLines = lines.filter((l) => l.diff !== 0);

  const handleApplyCorrections = async () => {
    if (!owner || diffLines.length === 0 || applying) return;
    setApplying(true);
    setFeedback(null);
    try {
      for (const line of diffLines) {
        await adjustStock({
          productId: line.product.id,
          diffBase: line.diff,
          reason: `Audit Opname (Sistem: ${line.systemQty}, Fisik: ${line.countedQty})`,
          userId: user.id,
        });
      }
      await loadData();
      setLines([]);
      setFeedback({
        type: 'ok',
        message: `Berhasil menerapkan koreksi stok untuk ${diffLines.length} produk.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', message: (err as Error).message });
    } finally {
      setApplying(false);
    }
  };

  const activeSysQty = activeProduct ? stockMap[activeProduct.id] ?? 0 : 0;
  const activeUnit = activeProduct
    ? unitMap.get(activeProduct.base_unit_id)?.name ?? 'pcs'
    : 'pcs';
  const parsedCounted = parseFloat(countedInput);
  const previewDiff =
    activeProduct && !isNaN(parsedCounted) ? parsedCounted - activeSysQty : null;

  return (
    <div className="space-y-4 pb-24">
      {/* Header Card */}
      <div
        style={{ background: 'linear-gradient(135deg,#1d4ed8,#2563eb)' }}
        className="rounded-2xl p-4 text-white shadow-sm"
      >
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center">
            <Icon name="check" className="w-5 h-5 text-white" />
          </div>
          <div>
            <h2 className="text-base font-extrabold">Audit Stok (Opname)</h2>
            <p className="text-xs text-blue-100">
              Scan barang, hitung fisik, dan koreksi selisih stok.
            </p>
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-2xl px-4 py-3 text-xs font-semibold border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          {feedback.message}
        </div>
      )}

      {/* Scanner or Scan Button */}
      {scanning ? (
        <div className="bg-white rounded-2xl p-4 shadow-[0_1px_3px_rgba(0,0,0,0.06)] space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-sm font-bold text-stone-900">Scan Barang untuk Opname</div>
            <button
              type="button"
              onClick={() => setScanning(false)}
              className="text-xs font-semibold text-stone-500 px-2.5 py-1 rounded-lg bg-stone-100 cursor-pointer"
            >
              Tutup
            </button>
          </div>
          <Scanner onScan={handleScan} placeholder="Ketik atau scan barcode / SKU..." />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setScanning(true)}
          className="w-full min-h-[48px] rounded-2xl bg-blue-600 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm active:scale-[0.99] cursor-pointer transition"
        >
          <Icon name="barcode" className="w-5 h-5" />
          <span>Scan Barcode untuk Hitung Fisik</span>
        </button>
      )}

      {/* Active Product Count Form */}
      {activeProduct && (
        <form
          onSubmit={handleAddLine}
          className="bg-white rounded-2xl p-4 border border-blue-200 shadow-sm space-y-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-[11px] font-bold text-blue-700 uppercase">Hitung Fisik</div>
              <div className="text-sm font-extrabold text-stone-900">{activeProduct.name}</div>
              <div className="text-xs text-stone-400 font-mono">{activeProduct.sku}</div>
            </div>
            <button
              type="button"
              onClick={() => setActiveProduct(null)}
              className="w-8 h-8 rounded-full bg-stone-100 flex items-center justify-center text-stone-500 cursor-pointer"
            >
              <Icon name="close" className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 bg-stone-50 rounded-xl p-3">
            <div>
              <div className="text-[11px] text-stone-500">Stok Sistem</div>
              <div className="text-base font-extrabold text-stone-900">
                {formatQty(activeSysQty)} {activeUnit}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-stone-500">Selisih</div>
              <div
                className={`text-base font-extrabold ${
                  previewDiff === null
                    ? 'text-stone-400'
                    : previewDiff === 0
                    ? 'text-emerald-600'
                    : previewDiff > 0
                    ? 'text-blue-600'
                    : 'text-rose-600'
                }`}
              >
                {previewDiff === null
                  ? '-'
                  : previewDiff === 0
                  ? 'Sesuai (0)'
                  : `${previewDiff > 0 ? '+' : ''}${previewDiff} ${activeUnit}`}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-600 mb-1">
              Jumlah Fisik ({activeUnit})
            </label>
            <input
              type="number"
              step="any"
              min="0"
              value={countedInput}
              onInput={(e) => setCountedInput((e.target as HTMLInputElement).value)}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-stone-200 text-sm font-bold focus:outline-none focus:border-blue-600"
              required
            />
          </div>

          <button
            type="submit"
            className="w-full min-h-[46px] rounded-xl bg-blue-600 text-white font-bold text-sm cursor-pointer active:scale-[0.99]"
          >
            Tambah ke Opname
          </button>
        </form>
      )}

      {/* Opname List */}
      <div className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <span className="text-xs font-bold text-stone-600">
            Daftar Opname ({lines.length} produk)
          </span>
          {diffLines.length > 0 && (
            <span className="text-xs font-bold text-blue-700">
              {diffLines.length} ada selisih
            </span>
          )}
        </div>

        {lines.length === 0 ? (
          <div className="bg-white rounded-2xl border border-stone-100 p-8 text-center text-sm text-stone-400">
            Belum ada barang di-scan untuk opname.
          </div>
        ) : (
          lines.map((line) => (
            <div
              key={line.product.id}
              className="bg-white rounded-2xl border border-stone-100 p-3.5 shadow-[0_1px_3px_rgba(0,0,0,0.05)] space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-stone-900 truncate">
                    {line.product.name}
                  </div>
                  <div className="text-[11px] text-stone-400 font-mono">{line.product.sku}</div>
                </div>
                <button
                  type="button"
                  onClick={() => removeLine(line.product.id)}
                  className="w-8 h-8 rounded-lg bg-stone-100 flex items-center justify-center text-stone-500 cursor-pointer shrink-0"
                  aria-label="Hapus"
                >
                  <Icon name="trash" className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2 bg-stone-50 rounded-xl p-2.5 text-center">
                <div>
                  <div className="text-[10px] text-stone-500">Sistem</div>
                  <div className="text-xs font-bold text-stone-800">
                    {formatQty(line.systemQty)} {line.unitName}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-stone-500">Fisik</div>
                  <div className="text-xs font-bold text-stone-900">
                    {formatQty(line.countedQty)} {line.unitName}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-stone-500">Selisih</div>
                  <div
                    className={`text-xs font-extrabold ${
                      line.diff === 0
                        ? 'text-emerald-600'
                        : line.diff > 0
                        ? 'text-blue-600'
                        : 'text-rose-600'
                    }`}
                  >
                    {line.diff === 0
                      ? '0'
                      : `${line.diff > 0 ? '+' : ''}${line.diff} ${line.unitName}`}
                  </div>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Non-owner warning */}
      {!owner && diffLines.length > 0 && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs font-semibold text-amber-800">
          Hanya Pemilik/Admin yang dapat menerapkan koreksi stok.
        </div>
      )}

      {/* Floating Apply Bar */}
      {owner && diffLines.length > 0 && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 w-full max-w-[440px] px-4 z-30">
          <button
            type="button"
            disabled={applying}
            onClick={handleApplyCorrections}
            className="w-full min-h-[50px] rounded-2xl bg-blue-600 text-white font-extrabold text-sm shadow-lg active:scale-[0.99] cursor-pointer disabled:opacity-60"
          >
            {applying
              ? 'Menerapkan Koreksi...'
              : `Terapkan Koreksi ${diffLines.length} Produk`}
          </button>
        </div>
      )}
    </div>
  );
}
