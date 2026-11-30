/**
 * ScanGate.tsx
 *
 * Komponen cerdas yang menangani seluruh alur scan barcode:
 * - Barcode dikenal  → tampilkan info produk + form tambah qty masuk
 * - Barcode baru     → cek nama mirip (anti-duplikasi) → form daftar produk baru
 *
 * Dipakai di MasukPage dan BarangPage.
 */

import { useEffect, useRef, useState } from 'preact/hooks';
import { db } from '../lib/db';
import { newId } from '../lib/format';
import type { Category, Product, ProductBarcode, Unit } from '../types/models';
import { Scanner } from './Scanner';

// ─── Tipe kemasan yang dikenal pengguna ─────────────────────────────────────

interface PackagingOption {
  key: string;
  label: string;        // label user-friendly
  hint: string;         // contoh
  needsConversion: boolean;
  defaultFactor?: number;
}

const PACKAGING_OPTIONS: PackagingOption[] = [
  { key: 'eceran', label: 'Eceran / Satuan',  hint: 'Satuan terkecil (pcs, buah, lembar)', needsConversion: false },
  { key: 'kg',     label: 'Kilogram (kg)',     hint: 'Produk yang ditimbang', needsConversion: false },
  { key: 'liter',  label: 'Liter / mL',        hint: 'Produk cairan', needsConversion: false },
  { key: 'pack',   label: 'Pack / Bungkus',    hint: 'Beberapa satuan dalam satu kemasan', needsConversion: true },
  { key: 'lusin',  label: 'Lusin (12 pcs)',    hint: '1 lusin = 12 satuan', needsConversion: true, defaultFactor: 12 },
  { key: 'dus',    label: 'Dus / Karton',      hint: 'Box karton berisi beberapa satuan', needsConversion: true },
  { key: 'karung', label: 'Karung / Sak',      hint: 'Kantong besar (tepung, gula curah)', needsConversion: true },
];

// ─── Helper: kesamaan nama (sederhana, cukup untuk anti-duplikasi) ───────────

function similarity(a: string, b: string): number {
  const na = a.toLowerCase().replace(/\s+/g, '');
  const nb = b.toLowerCase().replace(/\s+/g, '');
  if (na === nb) return 1;
  const longer = na.length > nb.length ? na : nb;
  const shorter = na.length > nb.length ? nb : na;
  if (longer.length === 0) return 1;
  let matches = 0;
  for (let i = 0; i < shorter.length; i++) {
    if (longer.includes(shorter[i])) matches++;
  }
  return matches / longer.length;
}

// ─── Props ───────────────────────────────────────────────────────────────────

export interface ScanGateResult {
  /** produk yang ditemukan / baru didaftarkan */
  product: Product;
  /** barcode yang di-scan */
  barcode: string;
  /** unit id untuk kemasan barcode ini */
  unitId: string;
  /** faktor konversi ke satuan dasar */
  factorToBase: number;
  /** jumlah masuk (dalam satuan kemasan) */
  qty: number;
  /** harga beli per satuan dasar */
  buyPrice: number;
  /** nomor batch */
  batchNo: string;
  /** tanggal kedaluwarsa ISO */
  expiryDate: string;
  /** apakah produk ini baru didaftarkan saat sesi ini */
  isNew: boolean;
}

interface ScanGateProps {
  /** dipanggil setelah konfirmasi — baik produk lama maupun baru */
  onConfirm: (result: ScanGateResult) => void;
  showOwnerPrice?: boolean;
}

// ─── Komponen utama ───────────────────────────────────────────────────────────

export function ScanGate({ onConfirm, showOwnerPrice = false }: ScanGateProps) {
  const [products, setProducts] = useState<Product[]>([]);
  const [barcodes, setBarcodes] = useState<ProductBarcode[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);

  const [step, setStep] = useState<
    'scan' | 'known' | 'unknown-check' | 'unknown-new' | 'confirm-merge'
  >('scan');

  const [scannedCode, setScannedCode] = useState('');
  const [foundProduct, setFoundProduct] = useState<Product | null>(null);
  const [foundUnit, setFoundUnit] = useState<Unit | null>(null);
  const [foundFactor, setFoundFactor] = useState(1);
  const [similarProducts, setSimilarProducts] = useState<Product[]>([]);

  // Form barang masuk (produk dikenal)
  const [qty, setQty] = useState('1');
  const [buyPrice, setBuyPrice] = useState('0');
  const [batchNo, setBatchNo] = useState('');
  const [expiryDate, setExpiryDate] = useState('');

  // Form produk baru
  const [newName, setNewName] = useState('');
  const [newBrand, setNewBrand] = useState('');
  const [newCatId, setNewCatId] = useState('');
  const [newBaseUnitKey, setNewBaseUnitKey] = useState('eceran');
  const [newPackagingKey, setNewPackagingKey] = useState('eceran');
  const [newFactor, setNewFactor] = useState('1');
  const [newSellPrice, setNewSellPrice] = useState('0');
  const [newBuyPriceNew, setNewBuyPriceNew] = useState('0');
  const [newWholesale, setNewWholesale] = useState('0');
  const [newMinStock, setNewMinStock] = useState('5');
  const [newQty, setNewQty] = useState('1');
  const [newExpiry, setNewExpiry] = useState('');
  const [newBatchNo, setNewBatchNo] = useState('');
  const [mergeTarget, setMergeTarget] = useState<Product | null>(null);

  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    Promise.all([
      db.products.filter((x) => x.active).toArray(),
      db.product_barcodes.toArray(),
      db.categories.toArray(),
      db.units.toArray(),
    ]).then(([p, b, c, u]) => {
      setProducts(p); setBarcodes(b); setCategories(c); setUnits(u);
      setNewCatId(c[0]?.id ?? '');
    });
  }, []);

  const unitMap = new Map(units.map((u) => [u.id, u]));

  // Konversi packaging key ke unit name
  function packagingKeyToUnitName(key: string): string {
    if (key === 'kg') return 'kg';
    if (key === 'liter') return 'liter';
    return key; // eceran, pack, lusin, dus, karung
  }

  // Cari atau buat unit berdasarkan nama
  async function getOrCreateUnit(name: string): Promise<Unit> {
    const existing = units.find((u) => u.name.toLowerCase() === name.toLowerCase());
    if (existing) return existing;
    const nu: Unit = { id: newId(), name };
    await db.units.put(nu);
    setUnits((prev) => [...prev, nu]);
    return nu;
  }

  // ── Saat barcode di-scan ──────────────────────────────────────────────────

  const handleScan = async (code: string) => {
    setScannedCode(code);

    // Cari barcode di database
    const bc = barcodes.find((b) => b.barcode === code);
    if (bc) {
      // DIKENAL
      const prod = products.find((p) => p.id === bc.product_id) ?? null;
      const unit = unitMap.get(bc.unit_id) ?? null;

      // Cari faktor konversi
      const pUnit = await db.product_units
        .where('product_id').equals(bc.product_id)
        .filter((pu) => pu.unit_id === bc.unit_id)
        .first();
      const factor = pUnit?.factor_to_base ?? 1;

      setFoundProduct(prod);
      setFoundUnit(unit);
      setFoundFactor(factor);
      setBuyPrice(prod ? String(prod.buy_price_last) : '0');
      setQty('1');
      setBatchNo('');
      setExpiryDate('');
      setStep('known');
    } else {
      // TIDAK DIKENAL
      setStep('unknown-check');
      setTimeout(() => nameInputRef.current?.focus(), 100);
    }
  };

  // ── Cek nama mirip real-time ──────────────────────────────────────────────

  const handleNewNameChange = (val: string) => {
    setNewName(val);
    if (val.trim().length < 3) { setSimilarProducts([]); return; }
    const similar = products.filter((p) => similarity(p.name, val) > 0.65).slice(0, 3);
    setSimilarProducts(similar);
  };

  // ── Konfirmasi produk dikenal ─────────────────────────────────────────────

  const handleConfirmKnown = () => {
    if (!foundProduct) return;
    onConfirm({
      product: foundProduct,
      barcode: scannedCode,
      unitId: foundUnit?.id ?? foundProduct.base_unit_id,
      factorToBase: foundFactor,
      qty: parseFloat(qty) || 1,
      buyPrice: parseFloat(buyPrice) || 0,
      batchNo,
      expiryDate,
      isNew: false,
    });
    setStep('scan');
  };

  // ── Daftarkan produk baru + konfirmasi ────────────────────────────────────

  const handleSaveNewProduct = async () => {
    if (!newName.trim()) return;

    const packOpt = PACKAGING_OPTIONS.find((p) => p.key === newPackagingKey)!;
    const factor = packOpt.needsConversion ? (parseFloat(newFactor) || 1) : 1;

    // Tentukan unit dasar berdasarkan pilihan
    const baseUnitName = packagingKeyToUnitName(newBaseUnitKey);
    const baseUnit = await getOrCreateUnit(baseUnitName);

    // Tentukan unit kemasan
    const pkgUnitName = packOpt.needsConversion ? packagingKeyToUnitName(newPackagingKey) : baseUnitName;
    const pkgUnit = packOpt.needsConversion ? await getOrCreateUnit(pkgUnitName) : baseUnit;

    const sku = 'SBM-' + Date.now().toString().slice(-6);
    const productId = newId();
    const barcodeId = newId();

    const product: Product = {
      id: productId,
      sku,
      name: newName.trim(),
      category_id: newCatId,
      brand: newBrand.trim(),
      base_unit_id: baseUnit.id,
      buy_price_last: parseFloat(newBuyPriceNew) || 0,
      sell_price: parseFloat(newSellPrice) || 0,
      wholesale_price: parseFloat(newWholesale) || 0,
      min_stock: parseFloat(newMinStock) || 5,
      track_expiry: true,
      active: true,
      photo_url: '',
      created_at: new Date().toISOString(),
    };

    const barcode: ProductBarcode = {
      id: barcodeId,
      product_id: productId,
      barcode: scannedCode,
      unit_id: pkgUnit.id,
      qty_per_scan: factor,
    };

    await db.products.put(product);
    await db.product_barcodes.put(barcode);

    // Daftarkan product_unit jika kemasan berbeda dari satuan dasar
    if (pkgUnit.id !== baseUnit.id) {
      await db.product_units.put({
        id: newId(),
        product_id: productId,
        unit_id: pkgUnit.id,
        factor_to_base: factor,
      });
    }

    setProducts((prev) => [...prev, product]);
    setBarcodes((prev) => [...prev, barcode]);

    onConfirm({
      product,
      barcode: scannedCode,
      unitId: pkgUnit.id,
      factorToBase: factor,
      qty: parseFloat(newQty) || 1,
      buyPrice: parseFloat(newBuyPriceNew) || 0,
      batchNo: newBatchNo,
      expiryDate: newExpiry,
      isNew: true,
    });
    setStep('scan');
  };

  // ── Gabung barcode ke produk lama ─────────────────────────────────────────

  const handleMerge = async () => {
    if (!mergeTarget) return;
    const packOpt = PACKAGING_OPTIONS.find((p) => p.key === newPackagingKey)!;
    const factor = packOpt.needsConversion ? (parseFloat(newFactor) || 1) : 1;
    const baseUnit = unitMap.get(mergeTarget.base_unit_id)!;
    const pkgUnitName = packOpt.needsConversion ? packagingKeyToUnitName(newPackagingKey) : baseUnit?.name ?? 'pcs';
    const pkgUnit = packOpt.needsConversion ? await getOrCreateUnit(pkgUnitName) : baseUnit;

    const barcode: ProductBarcode = {
      id: newId(),
      product_id: mergeTarget.id,
      barcode: scannedCode,
      unit_id: pkgUnit?.id ?? mergeTarget.base_unit_id,
      qty_per_scan: factor,
    };
    await db.product_barcodes.put(barcode);
    if (pkgUnit && pkgUnit.id !== mergeTarget.base_unit_id) {
      await db.product_units.put({
        id: newId(),
        product_id: mergeTarget.id,
        unit_id: pkgUnit.id,
        factor_to_base: factor,
      });
    }
    setBarcodes((prev) => [...prev, barcode]);

    onConfirm({
      product: mergeTarget,
      barcode: scannedCode,
      unitId: pkgUnit?.id ?? mergeTarget.base_unit_id,
      factorToBase: factor,
      qty: parseFloat(newQty) || 1,
      buyPrice: mergeTarget.buy_price_last,
      batchNo: newBatchNo,
      expiryDate: newExpiry,
      isNew: false,
    });
    setStep('scan');
  };

  // ─── Render ───────────────────────────────────────────────────────────────

  const inputCls = 'w-full h-[50px] px-4 rounded-2xl border border-stone-200 bg-stone-50 text-sm font-semibold text-stone-900 focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-100 focus:bg-white transition';
  const labelCls = 'block text-xs font-bold text-stone-500 uppercase tracking-widest mb-1.5';
  const btnPrimary = 'w-full h-[52px] rounded-2xl font-bold text-white text-sm transition active:scale-[0.98]';

  // ── STEP: scan ─────────────────────────────────────────────────────────────
  if (step === 'scan') {
    return (
      <Scanner
        onScan={handleScan}
        placeholder="Arahkan kamera atau gunakan scanner barcode"
      />
    );
  }

  const renderPostScan = () => {
  // ── STEP: known (produk dikenal) ───────────────────────────────────────────
  if (step === 'known') {
    const catName = categories.find((c) => c.id === foundProduct?.category_id)?.name ?? '-';
    const baseUnitName = unitMap.get(foundProduct?.base_unit_id ?? '')?.name ?? 'pcs';
    const pkgLabel = foundUnit
      ? foundUnit.name + (foundFactor > 1 ? ` (1 ${foundUnit.name} = ${foundFactor} ${baseUnitName})` : '')
      : baseUnitName;

    return (
      <div class="flex flex-col gap-4 pb-4">
        {/* Info produk */}
        <div class="rounded-2xl border border-stone-200 bg-white p-4 flex flex-col gap-1 shadow-sm">
          <div class="flex items-center gap-2 mb-1">
            <span class="text-[10px] font-bold uppercase tracking-widest bg-green-100 text-green-700 px-2 py-0.5 rounded-full">Produk Dikenal</span>
            <span class="text-[10px] text-stone-400 font-mono">{scannedCode}</span>
          </div>
          <div class="font-bold text-base text-stone-900">{foundProduct?.name ?? 'Produk tidak ditemukan'}</div>
          <div class="text-xs text-stone-500">{catName} &bull; Kemasan: <strong>{pkgLabel}</strong></div>
          {showOwnerPrice && (
            <div class="text-xs text-stone-400 mt-0.5">
              Harga beli terakhir: Rp {foundProduct?.buy_price_last.toLocaleString('id')}
            </div>
          )}
        </div>

        {/* Form masuk */}
        <div class="flex flex-col gap-3">
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class={labelCls}>Jumlah Masuk</label>
              <input class={inputCls} type="number" inputMode="numeric" value={qty}
                onInput={(e) => setQty((e.target as HTMLInputElement).value)} min="1" step="1" />
              <span class="text-[10px] text-stone-400 mt-1 block">dalam satuan: {foundUnit?.name ?? baseUnitName}</span>
            </div>
            {showOwnerPrice && (
              <div>
                <label class={labelCls}>Harga Beli (per {unitMap.get(foundProduct?.base_unit_id ?? '')?.name ?? 'pcs'})</label>
                <input class={inputCls} type="number" inputMode="numeric" value={buyPrice}
                  onInput={(e) => setBuyPrice((e.target as HTMLInputElement).value)} />
              </div>
            )}
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class={labelCls}>Tgl. Kedaluwarsa</label>
              <input class={inputCls} type="date" value={expiryDate}
                onInput={(e) => setExpiryDate((e.target as HTMLInputElement).value)} />
            </div>
            <div>
              <label class={labelCls}>No. Batch</label>
              <input class={inputCls} type="text" value={batchNo} placeholder="opsional"
                onInput={(e) => setBatchNo((e.target as HTMLInputElement).value)} />
            </div>
          </div>
        </div>

        <div class="flex gap-3">
          <button class={`${btnPrimary} bg-stone-200 text-stone-700`} onClick={() => setStep('scan')}>Batal</button>
          <button
            class={`${btnPrimary} flex-1`}
            style={{ background: 'linear-gradient(135deg,#92400e,#b45309)' }}
            onClick={handleConfirmKnown}
          >
            Tambah ke Daftar
          </button>
        </div>
      </div>
    );
  }

  // ── STEP: unknown-check (barcode baru, input nama) ────────────────────────
  if (step === 'unknown-check') {
    return (
      <div class="flex flex-col gap-4 pb-4">
        <div class="rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <div class="flex items-center gap-2 mb-1">
            <span class="text-[10px] font-bold uppercase tracking-widest bg-amber-200 text-amber-800 px-2 py-0.5 rounded-full">Barcode Baru</span>
            <span class="text-[10px] text-stone-400 font-mono">{scannedCode}</span>
          </div>
          <p class="text-sm text-amber-800 font-medium">Barcode ini belum terdaftar. Ketik nama produk untuk mendaftarkannya.</p>
        </div>

        <div>
          <label class={labelCls}>Nama Produk</label>
          <input
            ref={nameInputRef}
            class={inputCls}
            type="text"
            placeholder="Contoh: Tepung Terigu Bogasari Segitiga Biru 1kg"
            value={newName}
            onInput={(e) => handleNewNameChange((e.target as HTMLInputElement).value)}
            autoComplete="off"
          />
        </div>

        {/* Peringatan produk mirip */}
        {similarProducts.length > 0 && (
          <div class="rounded-2xl border border-rose-200 bg-rose-50 p-3 flex flex-col gap-2">
            <p class="text-xs font-bold text-rose-700">Produk dengan nama serupa sudah ada. Apakah barcode ini kemasan lain dari produk berikut?</p>
            {similarProducts.map((sp) => (
              <button
                key={sp.id}
                type="button"
                class="w-full text-left rounded-xl border border-rose-200 bg-white p-3 hover:bg-rose-50 transition"
                onClick={() => {
                  setMergeTarget(sp);
                  setNewPackagingKey('eceran');
                  setNewFactor('1');
                  setNewQty('1');
                  setStep('confirm-merge');
                }}
              >
                <div class="font-semibold text-sm text-stone-900">{sp.name}</div>
                <div class="text-xs text-stone-500 mt-0.5">
                  {categories.find((c) => c.id === sp.category_id)?.name ?? '-'} &bull; Satuan: {unitMap.get(sp.base_unit_id)?.name ?? '-'}
                </div>
                <div class="text-[10px] text-rose-600 font-bold mt-1">Ketuk untuk menambah barcode ke produk ini</div>
              </button>
            ))}
            <p class="text-[10px] text-stone-500 mt-1">Atau abaikan jika ini memang produk berbeda.</p>
          </div>
        )}

        <div class="flex gap-3">
          <button class={`${btnPrimary} bg-stone-200 text-stone-700`} onClick={() => setStep('scan')}>Batal</button>
          <button
            class={`${btnPrimary} flex-1`}
            style={{ background: 'linear-gradient(135deg,#92400e,#b45309)', opacity: newName.trim().length < 2 ? 0.5 : 1 }}
            disabled={newName.trim().length < 2}
            onClick={() => { setStep('unknown-new'); }}
          >
            Ini Produk Baru
          </button>
        </div>
      </div>
    );
  }

  // ── STEP: unknown-new (form produk baru lengkap) ──────────────────────────
  if (step === 'unknown-new') {
    const packOpt = PACKAGING_OPTIONS.find((p) => p.key === newPackagingKey)!;
    const baseUnitLabel = packagingKeyToUnitName(newBaseUnitKey);

    return (
      <div class="flex flex-col gap-4 pb-6">
        <div class="rounded-2xl border border-amber-200 bg-amber-50 p-3">
          <p class="text-xs font-bold text-amber-800">Daftarkan produk baru: <span class="text-amber-900">{newName}</span></p>
          <p class="text-[10px] text-amber-700 mt-0.5">Barcode: {scannedCode}</p>
        </div>

        {/* Kategori & Merek */}
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class={labelCls}>Kategori</label>
            <select class={inputCls} value={newCatId} onChange={(e) => setNewCatId((e.target as HTMLSelectElement).value)}>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label class={labelCls}>Merek (opsional)</label>
            <input class={inputCls} type="text" value={newBrand} placeholder="Bogasari, Anchor..."
              onInput={(e) => setNewBrand((e.target as HTMLInputElement).value)} />
          </div>
        </div>

        {/* Satuan dasar */}
        <div>
          <label class={labelCls}>Satuan Dasar Produk Ini</label>
          <select class={inputCls} value={newBaseUnitKey} onChange={(e) => setNewBaseUnitKey((e.target as HTMLSelectElement).value)}>
            {PACKAGING_OPTIONS.filter(p => !p.needsConversion).map((p) => (
              <option key={p.key} value={p.key}>{p.label} — {p.hint}</option>
            ))}
          </select>
        </div>

        {/* Kemasan barcode ini */}
        <div>
          <label class={labelCls}>Barcode ini mewakili kemasan apa?</label>
          <select class={inputCls} value={newPackagingKey} onChange={(e) => setNewPackagingKey((e.target as HTMLSelectElement).value)}>
            {PACKAGING_OPTIONS.map((p) => (
              <option key={p.key} value={p.key}>{p.label} — {p.hint}</option>
            ))}
          </select>
        </div>

        {/* Konversi jika kemasan bukan satuan dasar */}
        {packOpt.needsConversion && (
          <div class="rounded-2xl bg-blue-50 border border-blue-200 p-3 flex flex-col gap-2">
            <p class="text-xs font-bold text-blue-800">
              1 {packOpt.label} = berapa {baseUnitLabel}?
            </p>
            {packOpt.defaultFactor ? (
              <p class="text-xs text-blue-700">Sudah otomatis: 1 {packOpt.label} = {packOpt.defaultFactor} {baseUnitLabel}</p>
            ) : (
              <input class={inputCls} type="number" inputMode="numeric" value={newFactor} min="1"
                placeholder={`Contoh: 1 ${packOpt.label} = 25 ${baseUnitLabel}`}
                onInput={(e) => setNewFactor((e.target as HTMLInputElement).value)} />
            )}
          </div>
        )}

        {/* Harga */}
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class={labelCls}>Harga Beli (per {baseUnitLabel})</label>
            <input class={inputCls} type="number" inputMode="numeric" value={newBuyPriceNew}
              onInput={(e) => setNewBuyPriceNew((e.target as HTMLInputElement).value)} />
          </div>
          <div>
            <label class={labelCls}>Harga Jual (per {baseUnitLabel})</label>
            <input class={inputCls} type="number" inputMode="numeric" value={newSellPrice}
              onInput={(e) => setNewSellPrice((e.target as HTMLInputElement).value)} />
          </div>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class={labelCls}>Harga Grosir (opsional)</label>
            <input class={inputCls} type="number" inputMode="numeric" value={newWholesale}
              onInput={(e) => setNewWholesale((e.target as HTMLInputElement).value)} />
          </div>
          <div>
            <label class={labelCls}>Stok Minimum Peringatan</label>
            <input class={inputCls} type="number" inputMode="numeric" value={newMinStock}
              onInput={(e) => setNewMinStock((e.target as HTMLInputElement).value)} />
          </div>
        </div>

        {/* Stok awal dari scan ini */}
        <div class="rounded-2xl bg-stone-50 border border-stone-200 p-3 flex flex-col gap-3">
          <p class="text-xs font-bold text-stone-700">Jumlah yang baru saja masuk dari scan ini:</p>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class={labelCls}>Jumlah</label>
              <input class={inputCls} type="number" inputMode="numeric" value={newQty} min="1"
                onInput={(e) => setNewQty((e.target as HTMLInputElement).value)} />
              <span class="text-[10px] text-stone-400 mt-1 block">dalam satuan: {packOpt.label}</span>
            </div>
            <div>
              <label class={labelCls}>Tgl. Kedaluwarsa</label>
              <input class={inputCls} type="date" value={newExpiry}
                onInput={(e) => setNewExpiry((e.target as HTMLInputElement).value)} />
            </div>
          </div>
          <div>
            <label class={labelCls}>No. Batch (opsional)</label>
            <input class={inputCls} type="text" value={newBatchNo} placeholder="misal: B2412"
              onInput={(e) => setNewBatchNo((e.target as HTMLInputElement).value)} />
          </div>
        </div>

        <div class="flex gap-3">
          <button class={`${btnPrimary} bg-stone-200 text-stone-700`} onClick={() => setStep('unknown-check')}>Kembali</button>
          <button
            class={`${btnPrimary} flex-1`}
            style={{ background: 'linear-gradient(135deg,#92400e,#b45309)' }}
            onClick={handleSaveNewProduct}
          >
            Daftarkan & Tambah
          </button>
        </div>
      </div>
    );
  }

  // ── STEP: confirm-merge (gabung barcode ke produk lama) ───────────────────
  if (step === 'confirm-merge' && mergeTarget) {
    const packOpt = PACKAGING_OPTIONS.find((p) => p.key === newPackagingKey)!;
    const baseUnitName = unitMap.get(mergeTarget.base_unit_id)?.name ?? 'pcs';

    return (
      <div class="flex flex-col gap-4 pb-6">
        <div class="rounded-2xl border border-green-200 bg-green-50 p-4">
          <p class="text-xs font-bold text-green-700 mb-1">Tambah barcode ke produk lama</p>
          <p class="font-bold text-sm text-stone-900">{mergeTarget.name}</p>
          <p class="text-xs text-stone-500">Satuan dasar: {baseUnitName}</p>
        </div>

        <div>
          <label class={labelCls}>Barcode ini mewakili kemasan apa?</label>
          <select class={inputCls} value={newPackagingKey} onChange={(e) => setNewPackagingKey((e.target as HTMLSelectElement).value)}>
            {PACKAGING_OPTIONS.map((p) => (
              <option key={p.key} value={p.key}>{p.label} — {p.hint}</option>
            ))}
          </select>
        </div>

        {packOpt.needsConversion && !packOpt.defaultFactor && (
          <div>
            <label class={labelCls}>1 {packOpt.label} = berapa {baseUnitName}?</label>
            <input class={inputCls} type="number" inputMode="numeric" value={newFactor} min="1"
              onInput={(e) => setNewFactor((e.target as HTMLInputElement).value)} />
          </div>
        )}

        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class={labelCls}>Jumlah Masuk</label>
            <input class={inputCls} type="number" inputMode="numeric" value={newQty} min="1"
              onInput={(e) => setNewQty((e.target as HTMLInputElement).value)} />
            <span class="text-[10px] text-stone-400 mt-1 block">dalam: {packOpt.label}</span>
          </div>
          <div>
            <label class={labelCls}>Tgl. Kedaluwarsa</label>
            <input class={inputCls} type="date" value={newExpiry}
              onInput={(e) => setNewExpiry((e.target as HTMLInputElement).value)} />
          </div>
        </div>

        <div class="flex gap-3">
          <button class={`${btnPrimary} bg-stone-200 text-stone-700`} onClick={() => setStep('unknown-check')}>Kembali</button>
          <button
            class={`${btnPrimary} flex-1`}
            style={{ background: 'linear-gradient(135deg,#059669,#047857)' }}
            onClick={handleMerge}
          >
            Gabungkan & Tambah
          </button>
        </div>
      </div>
    );
  }

  return null;
  };

  return (
    <div class="fixed inset-0 z-50 bg-stone-900/60 flex items-end sm:items-center justify-center">
      <div class="bg-white rounded-t-3xl sm:rounded-2xl w-full max-w-[440px] shadow-2xl max-h-[90dvh] overflow-y-auto p-5">
        {renderPostScan()}
      </div>
    </div>
  );
}
