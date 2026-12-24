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
import { findByBarcode, lookupVariants } from '../lib/barcode';
import { fetchBarcodeFromServer } from '../lib/sync';
import { formatRibuan, newId, parseRibuan } from '../lib/format';
import type { Category, Product, ProductBarcode, ProductUnit, Supplier, Unit } from '../types/models';
import { Scanner } from './Scanner';
import { Icon } from './Icon';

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
  /** harga beli per kemasan besar (jika factorToBase > 1) */
  buyPricePack?: number;
  /** harga jual per kemasan besar (jika factorToBase > 1) */
  sellPricePack?: number;
  /** nomor batch */
  batchNo: string;
  /** tanggal kedaluwarsa ISO */
  expiryDate: string;
  /** apakah produk ini baru didaftarkan saat sesi ini */
  isNew: boolean;
  /** supplier id (opsional jika memilih Atur Nanti) */
  supplierId?: string;
  /** tujuan masuk: gudang atau display */
  location?: 'gudang' | 'display';
}

interface ScanGateProps {
  /** dipanggil setelah konfirmasi — baik produk lama maupun baru */
  onConfirm: (result: ScanGateResult) => void | Promise<void>;
  showOwnerPrice?: boolean;
  userId?: string;
}

// ─── Komponen utama ───────────────────────────────────────────────────────────

export function ScanGate({ onConfirm, showOwnerPrice = false, userId }: ScanGateProps) {
  const [products, setProducts] = useState<Product[]>([]);
  const [productUnits, setProductUnits] = useState<ProductUnit[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>('');
  const [selectedSalesName, setSelectedSalesName] = useState<string>('');
  const [location, setLocation] = useState<'gudang' | 'display'>('gudang');
  const [manualQuery, setManualQuery] = useState('');
  const [showScanner, setShowScanner] = useState(false);

  const [step, setStep] = useState<
    'scan' | 'known' | 'unknown-check' | 'unknown-new' | 'confirm-merge'
  >('scan');

  const [scannedCode, setScannedCode] = useState('');
  const [foundProduct, setFoundProduct] = useState<Product | null>(null);
  const [foundUnit, setFoundUnit] = useState<Unit | null>(null);
  const [foundFactor, setFoundFactor] = useState(1);
  const [foundSellPricePack, setFoundSellPricePack] = useState<number | undefined>(undefined);
  const [similarProducts, setSimilarProducts] = useState<Product[]>([]);

  // Form barang masuk (produk dikenal)
  const [qty, setQty] = useState('1');
  const [buyPrice, setBuyPrice] = useState('0');
  const [batchNo, setBatchNo] = useState('');
  const [expiryDate, setExpiryDate] = useState('');

  // Form produk baru
  const [newName, setNewName] = useState('');
  const [newCatId, setNewCatId] = useState('');
  const [productType, setProductType] = useState<'satuan' | 'dus' | 'curah'>('dus');
  const [buyPriceMode, setBuyPriceMode] = useState<'total' | 'per_unit'>('total');
  const [totalBuyInput, setTotalBuyInput] = useState('');
  const [curahKgPerPack, setCurahKgPerPack] = useState('50');
  const [curahBaseType, setCurahBaseType] = useState<'gram' | 'ml'>('gram');
  const [newPackagingKey, setNewPackagingKey] = useState('dus');
  const [newBaseUnitKey, setNewBaseUnitKey] = useState('eceran');
  const [newFactor, setNewFactor] = useState('24');
  const [newUnitBarcode, setNewUnitBarcode] = useState('');
  const [scanningUnitBarcode, setScanningUnitBarcode] = useState(false);
  const [newSellPriceUnit, setNewSellPriceUnit] = useState('');
  const [newBuyPriceUnit, setNewBuyPriceUnit] = useState('');
  const [newSellPricePack, setNewSellPricePack] = useState('');
  const [newBuyPricePack, setNewBuyPricePack] = useState('');
  const [newMinStock, setNewMinStock] = useState('5');
  const [newQty, setNewQty] = useState('1');
  const [newExpiry, setNewExpiry] = useState('');
  const [newBatchNo, setNewBatchNo] = useState('');
  const [mergeTarget, setMergeTarget] = useState<Product | null>(null);
  const [savingNew, setSavingNew] = useState(false);
  const [saveError, setSaveError] = useState('');

  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const loadMeta = () => {
      Promise.all([
        db.products.filter((x) => x.active).toArray(),
        db.product_units.toArray(),
        db.categories.toArray(),
        db.units.toArray(),
        db.suppliers.orderBy('name').toArray(),
      ]).then(([p, pu, c, u, s]) => {
        setProducts(p); setProductUnits(pu); setCategories(c); setUnits(u); setSuppliers(s);
        setNewCatId((prev) => (prev && c.some((cat) => cat.id === prev) ? prev : (c[0]?.id ?? '')));
        if (s.length === 1) {
          setSelectedSupplierId((prev) => prev || s[0].id);
        }
      });
    };
    loadMeta();
    window.addEventListener('serbabaking:synced', loadMeta);
    return () => window.removeEventListener('serbabaking:synced', loadMeta);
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

  // Hapus barcode lama (mis. dari produk yang sudah dihapus) sebelum menyimpan barcode baru
  async function replaceOrPutBarcode(
    barcodeValue: string,
    productId: string,
    unitId: string,
    qtyPerScan: number
  ): Promise<ProductBarcode> {
    const existing = await db.product_barcodes.where('barcode').equals(barcodeValue).toArray();
    for (const old of existing) {
      await db.product_barcodes.delete(old.id);
    }
    const entry: ProductBarcode = {
      id: newId(),
      product_id: productId,
      barcode: barcodeValue,
      unit_id: unitId,
      qty_per_scan: qtyPerScan,
    };
    await db.product_barcodes.put(entry);
    return entry;
  }

  // ── Saat barcode di-scan ──────────────────────────────────────────────────

  const handleScan = async (rawCode: string) => {
    const code = rawCode.trim();
    if (!code) return;
    setShowScanner(false);
    setSaveError('');
    setSavingNew(false);
    setScannedCode(code);

    // Cari barcode langsung di Dexie agar selalu sinkron (termasuk barcode satuan/dus yang baru disimpan)
    let match = await findByBarcode(code);
    if (!match && navigator.onLine) {
      // Belum ada di lokal → cek server dulu agar barang lama tidak terdaftar ganda
      const found = await fetchBarcodeFromServer(lookupVariants(code));
      if (found) {
        match = await findByBarcode(code);
        const [p, pu] = await Promise.all([
          db.products.filter((x) => x.active).toArray(),
          db.product_units.toArray(),
        ]);
        setProducts(p); setProductUnits(pu);
      }
    }
    const matchedBarcodes = match ? [match.barcode] : [];
    let bc: ProductBarcode | undefined;
    let prod: Product | null = null;
    for (const candidate of matchedBarcodes) {
      const p = await db.products.get(candidate.product_id);
      if (p && p.active) {
        bc = candidate;
        prod = p;
        break;
      }
    }

    if (bc && prod) {
      // DIKENAL
      const matchedUnitId = match?.unitId ?? bc.unit_id;
      const unit = unitMap.get(matchedUnitId) ?? (await db.units.get(matchedUnitId)) ?? null;

      // Cari faktor konversi
      const pUnit = await db.product_units
        .where('product_id').equals(bc.product_id)
        .filter((pu) => pu.unit_id === matchedUnitId)
        .first();
      const factor = matchedUnitId === prod.base_unit_id ? 1 : (pUnit?.factor_to_base ?? 1);

      setFoundProduct(prod);
      setFoundUnit(unit);
      setFoundFactor(factor);
      setFoundSellPricePack(pUnit?.sell_price);
      const initialBuy = factor > 1
        ? (pUnit?.buy_price || (prod ? prod.buy_price_last * factor : 0))
        : (prod ? prod.buy_price_last : 0);
      setBuyPrice(initialBuy > 0 ? formatRibuan(initialBuy) : '');
      setQty('1');
      setBatchNo('');
      setExpiryDate('');
      setStep('known');
    } else {
      // TIDAK DIKENAL -> reset form dan langsung ke form pendaftaran lengkap
      setNewName('');
      setSimilarProducts([]);
      setProductType('dus');
      setBuyPriceMode('total');
      setTotalBuyInput('');
      setCurahKgPerPack('50');
      setCurahBaseType('gram');
      setNewPackagingKey('dus');
      setNewBaseUnitKey('eceran');
      setNewFactor('24');
      setNewUnitBarcode('');
      setScanningUnitBarcode(false);
      setNewSellPriceUnit('');
      setNewBuyPriceUnit('');
      setNewSellPricePack('');
      setNewBuyPricePack('');
      setNewMinStock('5');
      setNewQty('1');
      setNewExpiry('');
      setNewBatchNo('');
      setStep('unknown-new');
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

  const handleConfirmKnown = async () => {
    if (!foundProduct) return;
    const enteredBuy = parseRibuan(buyPrice);
    const buyPriceUnit = foundFactor > 1
      ? (enteredBuy > 0 ? Math.round(enteredBuy / foundFactor) : foundProduct.buy_price_last)
      : (enteredBuy || foundProduct.buy_price_last || 0);
    await onConfirm({
      product: foundProduct,
      barcode: scannedCode,
      unitId: foundUnit?.id ?? foundProduct.base_unit_id,
      factorToBase: foundFactor,
      qty: parseFloat(qty) || 1,
      buyPrice: buyPriceUnit,
      buyPricePack: foundFactor > 1 ? (enteredBuy || buyPriceUnit * foundFactor) : undefined,
      sellPricePack: foundFactor > 1 ? foundSellPricePack : undefined,
      batchNo,
      expiryDate,
      isNew: false,
      location,
    });
    setStep('scan');
  };

  // ── Daftarkan produk baru + konfirmasi ────────────────────────────────────

  const handleSaveNewProduct = async (skipPriceCheck = false) => {
    if (savingNew) return;
    setSaveError('');
    if (!newName.trim()) {
      setSaveError('Nama barang wajib diisi.');
      return;
    }
    if (!newCatId) {
      setSaveError('Kategori barang belum dipilih.');
      return;
    }

    setSavingNew(true);
    try {
      const qtyNum = Math.max(0.001, parseFloat(newQty) || 1);
      const totalNotaNum = parseRibuan(totalBuyInput);

      let factor = 1;
      let baseUnitName = packagingKeyToUnitName(newBaseUnitKey);
      let pkgUnitName = baseUnitName;
      let needsBulk = false;
      let buyPricePerPack = 0;
      let buyPricePerUnit = 0;
      let sellPricePerPack = 0;
      let sellPricePerUnit = 0;

      if (productType === 'satuan') {
        factor = 1;
        baseUnitName = packagingKeyToUnitName(newBaseUnitKey);
        pkgUnitName = baseUnitName;
        needsBulk = false;
        buyPricePerUnit = buyPriceMode === 'total'
          ? (qtyNum > 0 ? Math.round(totalNotaNum / qtyNum) : 0)
          : parseRibuan(newBuyPriceUnit);
        sellPricePerUnit = parseRibuan(newSellPriceUnit);
      } else if (productType === 'dus') {
        const packOpt = PACKAGING_OPTIONS.find((p) => p.key === newPackagingKey) ?? PACKAGING_OPTIONS[5];
        factor = Math.max(1, parseFloat(newFactor) || 1);
        baseUnitName = packagingKeyToUnitName(newBaseUnitKey);
        pkgUnitName = packagingKeyToUnitName(packOpt.key);
        needsBulk = factor > 1;
        buyPricePerPack = buyPriceMode === 'total'
          ? (qtyNum > 0 ? Math.round(totalNotaNum / qtyNum) : 0)
          : parseRibuan(newBuyPricePack);
        buyPricePerUnit = parseRibuan(newBuyPriceUnit) || (factor > 0 ? Math.round(buyPricePerPack / factor) : buyPricePerPack);
        sellPricePerPack = parseRibuan(newSellPricePack);
        sellPricePerUnit = parseRibuan(newSellPriceUnit);
      } else {
        // Curah / Timbangan (Karung/Kg/Liter -> gram/ml)
        const kgOrLPerPack = newPackagingKey === 'karung' ? Math.max(0.1, parseFloat(curahKgPerPack) || 50) : 1;
        factor = Math.round(kgOrLPerPack * 1000);
        baseUnitName = curahBaseType;
        pkgUnitName = newPackagingKey === 'karung' ? 'karung' : (curahBaseType === 'ml' ? 'liter' : 'kg');
        needsBulk = true;
        buyPricePerPack = buyPriceMode === 'total'
          ? (qtyNum > 0 ? Math.round(totalNotaNum / qtyNum) : 0)
          : parseRibuan(newBuyPricePack);
        buyPricePerUnit = factor > 0 ? Math.round(buyPricePerPack / factor) : 0;
        sellPricePerPack = parseRibuan(newSellPricePack);
        // User inputs Harga Jual per 1 Kg / 1 Liter in newSellPriceUnit -> convert to per gram/ml
        const sellPerKgOrL = parseRibuan(newSellPriceUnit);
        sellPricePerUnit = sellPerKgOrL > 0 ? Math.round(sellPerKgOrL / 1000) : 0;
      }

      // Aturan harga: tidak boleh menjual di bawah harga beli (kecuali Atur Nanti)
      if (!skipPriceCheck && needsBulk && buyPricePerPack > 0 && sellPricePerPack > 0 && sellPricePerPack < buyPricePerPack) {
        setSaveError('Harga jual kemasan tidak boleh di bawah harga beli.');
        return;
      }
      if (!skipPriceCheck && buyPricePerUnit > 0 && sellPricePerUnit > 0 && sellPricePerUnit < buyPricePerUnit) {
        setSaveError('Harga jual satuan tidak boleh di bawah HPP/beli.');
        return;
      }

      const baseUnit = await getOrCreateUnit(baseUnitName);
      const pkgUnit = needsBulk ? await getOrCreateUnit(pkgUnitName) : baseUnit;

      const sku = 'SBM-' + Date.now().toString().slice(-6);
      const productId = newId();

      const nowIso = new Date().toISOString();
      const product: Product = {
        id: productId,
        sku,
        name: newName.trim(),
        category_id: newCatId,
        brand: '',
        base_unit_id: baseUnit.id,
        buy_price_last: buyPricePerUnit,
        sell_price: sellPricePerUnit,
        wholesale_price: 0,
        min_stock: parseFloat(newMinStock) || 5,
        track_expiry: true,
        active: true,
        photo_url: '',
        created_at: nowIso,
        updated_at: nowIso,
        updated_by: userId,
      };

      await db.products.put(product);

      // 1. Simpan barcode utama yang di-scan (timpa jika barcode lama berasal dari produk non-aktif)
      await replaceOrPutBarcode(scannedCode, productId, pkgUnit.id, factor);

      // 2. Jika kemasan besar dan diinput barcode satuan, simpan juga barcode satuannya!
      if (needsBulk && newUnitBarcode.trim() && newUnitBarcode.trim() !== scannedCode) {
        await replaceOrPutBarcode(newUnitBarcode.trim(), productId, baseUnit.id, 1);
      }

      // 3. Daftarkan product_unit kemasan besar dengan faktor konversi & harga kemasan
      if (pkgUnit.id !== baseUnit.id) {
        const pu: ProductUnit = {
          id: newId(),
          product_id: productId,
          unit_id: pkgUnit.id,
          factor_to_base: factor,
          buy_price: buyPricePerPack,
          sell_price: sellPricePerPack,
        };
        await db.product_units.put(pu);
        setProductUnits((prev) => [...prev, pu]);
      }

      setProducts((prev) => [...prev, product]);

      await onConfirm({
        product,
        barcode: scannedCode,
        unitId: pkgUnit.id,
        factorToBase: factor,
        qty: qtyNum,
        buyPrice: buyPricePerUnit,
        buyPricePack: needsBulk ? buyPricePerPack : undefined,
        sellPricePack: needsBulk ? sellPricePerPack : undefined,
        batchNo: newBatchNo,
        expiryDate: newExpiry,
        isNew: true,
        supplierId: selectedSupplierId || undefined,
        location,
      });
      setStep('scan');
    } catch (err) {
      setSaveError((err as Error)?.message || 'Gagal menyimpan produk baru. Coba lagi.');
    } finally {
      setSavingNew(false);
    }
  };

  // ── Gabung barcode ke produk lama ─────────────────────────────────────────

  const handleMerge = async () => {
    if (!mergeTarget) return;
    const packOpt = PACKAGING_OPTIONS.find((p) => p.key === newPackagingKey)!;
    const factor = packOpt.needsConversion ? (parseFloat(newFactor) || 1) : 1;
    const baseUnit = unitMap.get(mergeTarget.base_unit_id)!;
    const pkgUnitName = packOpt.needsConversion ? packagingKeyToUnitName(newPackagingKey) : baseUnit?.name ?? 'pcs';
    const pkgUnit = packOpt.needsConversion ? await getOrCreateUnit(pkgUnitName) : baseUnit;

    await replaceOrPutBarcode(
      scannedCode,
      mergeTarget.id,
      pkgUnit?.id ?? mergeTarget.base_unit_id,
      factor
    );
    if (pkgUnit && pkgUnit.id !== mergeTarget.base_unit_id) {
      const existingPu = await db.product_units
        .where('product_id').equals(mergeTarget.id)
        .filter((u) => u.unit_id === pkgUnit.id)
        .first();
      await db.product_units.put({
        id: existingPu?.id ?? newId(),
        product_id: mergeTarget.id,
        unit_id: pkgUnit.id,
        factor_to_base: factor,
        buy_price: existingPu?.buy_price,
        sell_price: existingPu?.sell_price,
      });
    }
    await onConfirm({
      product: mergeTarget,
      barcode: scannedCode,
      unitId: pkgUnit?.id ?? mergeTarget.base_unit_id,
      factorToBase: factor,
      qty: parseFloat(newQty) || 1,
      buyPrice: mergeTarget.buy_price_last,
      batchNo: newBatchNo,
      expiryDate: newExpiry,
      isNew: false,
      supplierId: selectedSupplierId || undefined,
      location,
    });
    setStep('scan');
  };

  // ─── Render ───────────────────────────────────────────────────────────────

  const inputCls = 'w-full h-[50px] px-4 rounded-2xl border border-stone-200 bg-stone-50 text-sm font-semibold text-stone-900 focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-100 focus:bg-white transition';
  const labelCls = 'block text-xs font-bold text-stone-500 uppercase tracking-widest mb-1.5';
  const btnSecondary = 'px-6 h-[52px] rounded-2xl font-bold text-sm transition active:scale-[0.98] shrink-0 bg-stone-200 text-stone-700';
  const btnSubmit = 'flex-1 h-[52px] px-4 rounded-2xl font-bold text-white text-sm transition active:scale-[0.98] whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed';

  const handleSelectManualProduct = async (prod: Product, bulk?: ProductUnit) => {
    const unitId = bulk ? bulk.unit_id : prod.base_unit_id;
    const unit = unitMap.get(unitId) ?? (await db.units.get(unitId)) ?? null;
    const factor = bulk ? bulk.factor_to_base : 1;
    const bc = await db.product_barcodes
      .where('product_id').equals(prod.id)
      .filter((b) => b.unit_id === unitId)
      .first();

    setScannedCode(bc?.barcode ?? prod.sku);
    setFoundProduct(prod);
    setFoundUnit(unit);
    setFoundFactor(factor);
    setFoundSellPricePack(bulk?.sell_price);
    const initialBuy = factor > 1
      ? (bulk?.buy_price || prod.buy_price_last * factor)
      : prod.buy_price_last;
    setBuyPrice(initialBuy > 0 ? formatRibuan(initialBuy) : '');
    setQty('1');
    setBatchNo('');
    setExpiryDate('');
    setManualQuery('');
    setStep('known');
  };

  const handleCreateManualNew = async (initialName: string) => {
    const autoCode = `SBM${Date.now().toString().slice(-8)}`;
    await handleScan(autoCode);
    if (initialName.trim()) {
      setNewName(initialName.trim());
    }
    setManualQuery('');
  };

  // ── STEP: scan ─────────────────────────────────────────────────────────────
  if (step === 'scan') {
    const mq = manualQuery.trim().toLowerCase();
    const matchedProducts = mq
      ? products.filter((p) =>
          p.name.toLowerCase().includes(mq) ||
          p.sku.toLowerCase().includes(mq) ||
          (p.brand ?? '').toLowerCase().includes(mq)
        ).slice(0, 6)
      : [];

    return (
      <div class="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-20 bg-[#F4F5F7]/95 backdrop-blur-sm -mx-4 px-4 py-2 space-y-2.5">
        {/* Baris utama: Kiri = Cari / Auto-rekom nama barang, Kanan = Logo Scan Barcode */}
        <div class="flex items-center gap-2">
          <div class="relative flex-1">
            <span class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400">
              <Icon name="search" className="w-4 h-4" />
            </span>
            <input
              type="search"
              value={manualQuery}
              onInput={(e) => setManualQuery((e.target as HTMLInputElement).value)}
              placeholder="Cari nama barang atau ketik baru..."
              class="w-full min-h-[50px] pl-10 pr-3 rounded-2xl bg-white border border-stone-200 shadow-sm text-sm font-medium text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-amber-600 focus:ring-2 focus:ring-amber-100"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowScanner((v) => !v)}
            aria-label="Scan Barcode"
            title="Scan Barcode"
            class={`w-[54px] h-[50px] rounded-2xl flex items-center justify-center shrink-0 cursor-pointer transition active:scale-95 shadow-sm ${
              showScanner
                ? 'bg-rose-600 text-white'
                : 'text-white'
            }`}
            style={showScanner ? undefined : { background: 'linear-gradient(135deg,#92400e,#b45309)' }}
          >
            <Icon name={showScanner ? 'close' : 'barcode'} className="w-6 h-6" />
          </button>
        </div>

        {/* Scanner Barcode (tampil saat logo scan di kanan ditekan) */}
        {showScanner && (
          <div class="bg-white rounded-2xl border border-stone-200 shadow-sm p-3">
            <Scanner
              autoStartCamera
              onScan={handleScan}
              placeholder="Arahkan kamera atau gunakan scanner barcode"
            />
          </div>
        )}

        {/* Dropdown Auto-Rekomendasi + Pilihan Input Baru di paling bawah */}
        {mq && (
          <div class="rounded-2xl border border-amber-200 bg-amber-50/70 p-2.5 space-y-1.5 shadow-sm">
            {matchedProducts.map((p) => {
              const bulk = productUnits.find((pu) => pu.product_id === p.id && pu.factor_to_base > 1);
              const bulkName = bulk ? (unitMap.get(bulk.unit_id)?.name ?? 'Dus') : '';
              const baseName = unitMap.get(p.base_unit_id)?.name ?? 'Eceran';
              const catName = categories.find((c) => c.id === p.category_id)?.name ?? '-';
              return (
                <div key={p.id} class="rounded-xl bg-white border border-stone-200 p-2.5 space-y-2">
                  <div>
                    <div class="font-bold text-xs text-stone-900">{p.name}</div>
                    <div class="text-[10px] text-stone-500">
                      {catName}{bulk ? ` • 1 ${bulkName} = ${bulk.factor_to_base} ${baseName}` : ''}
                    </div>
                  </div>
                  <div class="flex gap-1.5">
                    {bulk && (
                      <button
                        type="button"
                        onClick={() => handleSelectManualProduct(p, bulk)}
                        class="flex-1 min-h-[34px] px-2.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-[11px] font-bold cursor-pointer"
                      >
                        + Masuk {bulkName} (isi {bulk.factor_to_base})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleSelectManualProduct(p)}
                      class="flex-1 min-h-[34px] px-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-bold cursor-pointer"
                    >
                      + Masuk {baseName}
                    </button>
                  </div>
                </div>
              );
            })}

            <button
              type="button"
              onClick={() => handleCreateManualNew(manualQuery)}
              class="w-full min-h-[42px] px-3 rounded-xl border border-dashed border-amber-500 bg-white hover:bg-amber-100/70 text-amber-900 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition"
            >
              <Icon name="plus" className="w-4 h-4" />
              <span>Input Baru &ldquo;{manualQuery.trim()}&rdquo;</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  const renderPostScan = () => {
  // ── STEP: known (produk dikenal) ───────────────────────────────────────────
  if (step === 'known') {
    const catName = categories.find((c) => c.id === foundProduct?.category_id)?.name ?? '-';
    const baseUnitName = unitMap.get(foundProduct?.base_unit_id ?? '')?.name ?? 'pcs';

    const isBulk = foundFactor > 1;
    const tipeLabel = isBulk
      ? `${foundUnit?.name ?? 'Dus'} (isi ${foundFactor} ${baseUnitName})`
      : `${foundUnit?.name ?? baseUnitName} (Satuan)`;
    const sellPriceDisplay = isBulk
      ? (foundSellPricePack && foundSellPricePack > 0
          ? foundSellPricePack
          : (foundProduct?.sell_price ?? 0) * foundFactor)
      : (foundProduct?.sell_price ?? 0);
    const qtyNum = Math.max(1, parseInt(qty, 10) || 1);

    return (
      <div class="flex flex-col gap-3.5 pb-4">
        {/* Info produk singkat & jelas */}
        <div class="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-1.5 shadow-sm">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[10px] font-bold uppercase tracking-wider bg-emerald-600 text-white px-2.5 py-0.5 rounded-full">
              Terdeteksi &bull; {isBulk ? 'Kemasan Dus' : 'Satuan / Eceran'}
            </span>
            <span class="text-[10px] text-stone-500 font-mono">{scannedCode}</span>
          </div>
          <div class="text-xs text-emerald-900">
            Barcode <strong>{tipeLabel}</strong> milik:
          </div>
          <div class="font-extrabold text-lg text-stone-900 leading-tight">
            {foundProduct?.name ?? 'Produk tidak ditemukan'}
          </div>
          <div class="flex items-center justify-between text-xs text-stone-600 pt-1 border-t border-emerald-200/70">
            <span>Kategori: <strong>{catName}</strong></span>
            <span>Jual: <strong class="text-amber-800">Rp {sellPriceDisplay.toLocaleString('id')}</strong></span>
          </div>
        </div>

        {/* Stepper Jumlah Cepat */}
        <div class="rounded-2xl border border-stone-200 bg-white p-3.5 flex items-center justify-between gap-3">
          <div>
            <div class="text-xs font-bold text-stone-800">Jumlah Masuk</div>
            <div class="text-[11px] text-stone-500">
              {qtyNum} {foundUnit?.name ?? baseUnitName}
              {isBulk ? ` (= ${qtyNum * foundFactor} ${baseUnitName})` : ''}
            </div>
          </div>
          <div class="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setQty(String(Math.max(1, qtyNum - 1)))}
              class="w-10 h-10 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 font-extrabold text-lg flex items-center justify-center cursor-pointer"
            >
              -
            </button>
            <input
              type="number"
              inputMode="numeric"
              min="1"
              step="1"
              value={qty}
              onInput={(e) => setQty((e.target as HTMLInputElement).value)}
              class="w-16 h-10 text-center rounded-xl border border-stone-200 font-extrabold text-base text-stone-900"
            />
            <button
              type="button"
              onClick={() => setQty(String(qtyNum + 1))}
              class="w-10 h-10 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 font-extrabold text-lg flex items-center justify-center cursor-pointer"
            >
              +
            </button>
          </div>
        </div>

        {/* Pilihan Langsung: Gudang atau Display */}
        <div>
          <label class={labelCls}>Simpan ke Mana?</label>
          <div class="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setLocation('gudang')}
              class={`min-h-[46px] rounded-xl font-bold text-xs border transition cursor-pointer ${
                location === 'gudang'
                  ? 'bg-amber-700 border-amber-700 text-white shadow-sm'
                  : 'bg-white border-stone-200 text-stone-700'
              }`}
            >
              Simpan di Gudang
            </button>
            <button
              type="button"
              onClick={() => setLocation('display')}
              class={`min-h-[46px] rounded-xl font-bold text-xs border transition cursor-pointer ${
                location === 'display'
                  ? 'bg-teal-700 border-teal-700 text-white shadow-sm'
                  : 'bg-white border-stone-200 text-stone-700'
              }`}
            >
              Simpan di Display / Rak
            </button>
          </div>
        </div>

        {/* Opsi tambahan (tersembunyi agar tidak mengganggu scan cepat) */}
        <details class="rounded-2xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-xs">
          <summary class="font-semibold text-stone-600 cursor-pointer select-none">
            Opsi tambahan (Harga Beli / Batch / Exp)
          </summary>
          <div class="pt-3 space-y-2.5">
            {showOwnerPrice && (
              <div>
                <label class={labelCls}>Harga Beli (per {foundUnit?.name ?? baseUnitName}) (Rp)</label>
                <input
                  class={`${inputCls} font-bold text-stone-800`}
                  type="text"
                  inputMode="numeric"
                  value={buyPrice}
                  onInput={(e) => {
                    const raw = (e.target as HTMLInputElement).value;
                    const num = parseRibuan(raw);
                    setBuyPrice(num ? formatRibuan(num) : '');
                  }}
                />
              </div>
            )}
            <div class="grid grid-cols-2 gap-2.5">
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
        </details>

        <div class="flex gap-3">
          <button type="button" class={btnSecondary} onClick={() => setStep('scan')}>Batal</button>
          <button
            type="button"
            class={btnSubmit}
            style={{ background: 'linear-gradient(135deg,#92400e,#b45309)' }}
            onClick={handleConfirmKnown}
          >
            Simpan ({location === 'display' ? 'Display' : 'Gudang'})
          </button>
        </div>
      </div>
    );
  }

  // ── STEP: unknown-new (form produk baru pintar: 3 tipe + auto HPP) ──────────
  if (step === 'unknown-new') {
    const qtyNum = Math.max(0.001, parseFloat(newQty) || 1);
    const totalNotaNum = parseRibuan(totalBuyInput);
    const baseUnitLabel = productType === 'curah' ? curahBaseType : packagingKeyToUnitName(newBaseUnitKey);

    const factorNum =
      productType === 'satuan'
        ? 1
        : productType === 'dus'
        ? Math.max(1, parseFloat(newFactor) || 1)
        : (newPackagingKey === 'karung' ? Math.max(0.1, parseFloat(curahKgPerPack) || 50) : 1) * 1000;

    const packLabel =
      productType === 'satuan'
        ? baseUnitLabel
        : productType === 'dus'
        ? (PACKAGING_OPTIONS.find((p) => p.key === newPackagingKey)?.label ?? 'Dus')
        : newPackagingKey === 'karung'
        ? 'Karung / Sak'
        : curahBaseType === 'ml'
        ? 'Liter'
        : 'Kilogram (Kg)';

    const buyPackNum =
      productType === 'satuan'
        ? 0
        : buyPriceMode === 'total'
        ? Math.round(totalNotaNum / qtyNum)
        : parseRibuan(newBuyPricePack);

    const effectiveBuyUnit =
      productType === 'satuan'
        ? (buyPriceMode === 'total' ? Math.round(totalNotaNum / qtyNum) : parseRibuan(newBuyPriceUnit))
        : (parseRibuan(newBuyPriceUnit) || (factorNum > 0 ? Math.round(buyPackNum / factorNum) : 0));

    const sellPackNum = parseRibuan(newSellPricePack);
    const sellUnitNum = parseRibuan(newSellPriceUnit);
    const effectiveSellUnitForCheck = productType === 'curah' ? Math.round(sellUnitNum / 1000) : sellUnitNum;

    const packPriceInvalid = productType !== 'satuan' && buyPackNum > 0 && sellPackNum > 0 && sellPackNum < buyPackNum;
    const unitPriceInvalid = effectiveBuyUnit > 0 && effectiveSellUnitForCheck > 0 && effectiveSellUnitForCheck < effectiveBuyUnit;
    const hasPriceError = packPriceInvalid || unitPriceInvalid;

    const curahBuyPerKgOrL = productType === 'curah'
      ? Math.round(buyPackNum / (newPackagingKey === 'karung' ? Math.max(0.1, parseFloat(curahKgPerPack) || 50) : 1))
      : 0;

    return (
      <div class="flex flex-col gap-4 pb-6">
        <div class="rounded-2xl border border-amber-200 bg-amber-50 p-3">
          <div class="flex items-center gap-2 mb-0.5">
            <span class="text-[10px] font-bold uppercase tracking-widest bg-amber-200 text-amber-800 px-2 py-0.5 rounded-full">Barcode Baru</span>
            <span class="text-[10px] text-amber-700 font-mono">{scannedCode}</span>
          </div>
          <p class="text-xs text-amber-800 font-medium">Lengkapi data produk baru, atau hubungkan ke barang gudang yang sudah ada.</p>
        </div>

        {/* Hubungkan ke barang gudang yang sudah ada */}
        {products.length > 0 && (
          <div class="rounded-2xl border border-stone-200 bg-stone-50 p-3 space-y-1.5">
            <label class="block text-[11px] font-bold text-stone-700">
              Sudah ada di Gudang? Hubungkan Barcode Ini ke Barang:
            </label>
            <select
              class={inputCls}
              value=""
              onChange={(e) => {
                const pid = (e.target as HTMLSelectElement).value;
                const target = products.find((p) => p.id === pid);
                if (!target) return;
                setMergeTarget(target);
                setNewPackagingKey('eceran');
                setNewFactor('1');
                setNewQty('1');
                setStep('confirm-merge');
              }}
            >
              <option value="">— Pilih barang gudang (jika kemasan lain) —</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({unitMap.get(p.base_unit_id)?.name ?? 'pcs'})
                </option>
              ))}
            </select>
          </div>
        )}

        {/* 1. Merek / Nama Barang * */}
        <div>
          <label class={labelCls}>Merek / Nama Barang <span class="text-rose-600">*</span></label>
          <input
            ref={nameInputRef}
            class={inputCls}
            type="text"
            placeholder="Contoh: Gula Pasir Gulaku / Tepung Bogasari / Loyang 20cm"
            value={newName}
            onInput={(e) => handleNewNameChange((e.target as HTMLInputElement).value)}
            autoComplete="off"
          />
        </div>

        {similarProducts.length > 0 && (
          <div class="rounded-2xl border border-rose-200 bg-rose-50 p-3 flex flex-col gap-2">
            <p class="text-xs font-bold text-rose-700">Produk serupa sudah ada. Ketuk jika ingin digabung:</p>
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
              </button>
            ))}
          </div>
        )}

        {/* 2. Kategori * & 3. Supplier * */}
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class={labelCls}>Kategori <span class="text-rose-600">*</span></label>
            {categories.length === 0 ? (
              <div class="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs font-semibold text-amber-800">
                Atur kategori di <strong>Kelola Kategori &amp; Satuan</strong>.
              </div>
            ) : (
              <select class={inputCls} value={newCatId} onChange={(e) => setNewCatId((e.target as HTMLSelectElement).value)}>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            )}
          </div>

          <div>
            <label class={labelCls}>Distributor / Sales <span class="text-rose-600">*</span></label>
            {suppliers.length === 0 ? (
              <div class="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs font-semibold text-amber-800">
                Tambah di <strong>Supplier &rarr; Kelola Supplier</strong>.
              </div>
            ) : (
              <>
                <select
                  class={inputCls}
                  value={selectedSupplierId}
                  onChange={(e) => {
                    setSelectedSupplierId((e.target as HTMLSelectElement).value);
                    setSelectedSalesName('');
                  }}
                >
                  <option value="">— Pilih Distributor / Sales —</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.type === 'sales_brand' ? `[Sales] ${s.name}` : `[Distributor] ${s.name}`}
                    </option>
                  ))}
                </select>
                {(() => {
                  const sel = suppliers.find((x) => x.id === selectedSupplierId);
                  if (!sel) return null;
                  if (sel.type === 'sales_brand') {
                    const pts = (sel.distributor_ids ?? [])
                      .map((id) => suppliers.find((x) => x.id === id)?.name)
                      .filter(Boolean);
                    return pts.length > 0 ? (
                      <div class="mt-1.5 text-[11px] font-semibold text-purple-700 bg-purple-50 border border-purple-200 rounded-lg px-2.5 py-1">
                        Ikut PT: {pts.join(', ')}
                      </div>
                    ) : null;
                  }
                  const directSales = sel.sales_list ?? [];
                  const linkedSales = suppliers.filter(
                    (x) => x.type === 'sales_brand' && (x.distributor_ids ?? []).includes(sel.id)
                  );
                  const allSales = [
                    ...directSales.map((r) => ({ key: `d-${r.id}`, label: `${r.name}${r.phone ? ` (${r.phone})` : ''}` })),
                    ...linkedSales.map((r) => ({ key: `b-${r.id}`, label: `${r.name}${r.phone ? ` (${r.phone})` : ''}` })),
                  ];
                  if (allSales.length === 0) return null;
                  return (
                    <div class="mt-2">
                      <label class={labelCls}>Pilih Sales (Opsional)</label>
                      <select
                        class={inputCls}
                        value={selectedSalesName}
                        onChange={(e) => setSelectedSalesName((e.target as HTMLSelectElement).value)}
                      >
                        <option value="">— Langsung Distributor (Tanpa Sales) —</option>
                        {allSales.map((rep) => (
                          <option key={rep.key} value={rep.label}>{rep.label}</option>
                        ))}
                      </select>
                    </div>
                  );
                })()}
              </>
            )}
          </div>
        </div>

        {/* 4. Tujuan Masuk: Gudang atau Display */}
        <div>
          <label class={labelCls}>Tujuan Masuk Barang</label>
          <div class="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setLocation('gudang')}
              class={`min-h-[42px] rounded-xl font-bold text-xs border transition cursor-pointer ${
                location === 'gudang' ? 'bg-amber-700 border-amber-700 text-white shadow-sm' : 'bg-white border-stone-200 text-stone-700'
              }`}
            >
              Simpan di Gudang
            </button>
            <button
              type="button"
              onClick={() => setLocation('display')}
              class={`min-h-[42px] rounded-xl font-bold text-xs border transition cursor-pointer ${
                location === 'display' ? 'bg-teal-700 border-teal-700 text-white shadow-sm' : 'bg-white border-stone-200 text-stone-700'
              }`}
            >
              Langsung ke Display / Rak
            </button>
          </div>
        </div>

        {/* 5. Pemilih 3 Tipe Barang Toko */}
        <div class="space-y-2">
          <label class={labelCls}>Tipe Barang &amp; Cara Jual</label>
          <div class="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => { setProductType('satuan'); setNewPackagingKey('eceran'); setNewBaseUnitKey('eceran'); setNewFactor('1'); }}
              class={`p-2.5 rounded-xl border text-center transition cursor-pointer ${
                productType === 'satuan' ? 'bg-amber-700 border-amber-700 text-white shadow-sm' : 'bg-white border-stone-200 text-stone-700'
              }`}
            >
              <div class="text-xs font-extrabold">Satuan</div>
              <div class={`text-[10px] mt-0.5 ${productType === 'satuan' ? 'text-amber-100' : 'text-stone-400'}`}>Beli &amp; jual pcs</div>
            </button>
            <button
              type="button"
              onClick={() => { setProductType('dus'); setNewPackagingKey('dus'); setNewBaseUnitKey('eceran'); setNewFactor('24'); }}
              class={`p-2.5 rounded-xl border text-center transition cursor-pointer ${
                productType === 'dus' ? 'bg-amber-700 border-amber-700 text-white shadow-sm' : 'bg-white border-stone-200 text-stone-700'
              }`}
            >
              <div class="text-xs font-extrabold">Dus / Box</div>
              <div class={`text-[10px] mt-0.5 ${productType === 'dus' ? 'text-amber-100' : 'text-stone-400'}`}>Jual dus &amp; ecer</div>
            </button>
            <button
              type="button"
              onClick={() => { setProductType('curah'); setNewPackagingKey('karung'); setCurahBaseType('gram'); setCurahKgPerPack('50'); }}
              class={`p-2.5 rounded-xl border text-center transition cursor-pointer ${
                productType === 'curah' ? 'bg-amber-700 border-amber-700 text-white shadow-sm' : 'bg-white border-stone-200 text-stone-700'
              }`}
            >
              <div class="text-xs font-extrabold">Timbangan</div>
              <div class={`text-[10px] mt-0.5 ${productType === 'curah' ? 'text-amber-100' : 'text-stone-400'}`}>Karung / Kg / Gr</div>
            </button>
          </div>
        </div>

        {/* 6. Pembelian & Kalkulator HPP Otomatis */}
        <div class="rounded-2xl bg-amber-50/70 border border-amber-200 p-3.5 space-y-3">
          <div class="text-xs font-extrabold text-amber-950">1. Rincian Pembelian (Dari Nota Supplier)</div>

          {/* Opsi Kemasan per Tipe */}
          {productType === 'satuan' && (
            <div>
              <label class={labelCls}>Satuan Barang</label>
              <select class={inputCls} value={newBaseUnitKey} onChange={(e) => setNewBaseUnitKey((e.target as HTMLSelectElement).value)}>
                <option value="eceran">Eceran / Pcs / Buah</option>
                <option value="pack">Pack / Bungkus</option>
                <option value="liter">Botol / Liter</option>
              </select>
            </div>
          )}

          {productType === 'dus' && (
            <div class="grid grid-cols-2 gap-2.5">
              <div>
                <label class={labelCls}>Kemasan Besar</label>
                <select
                  class={inputCls}
                  value={newPackagingKey}
                  onChange={(e) => {
                    const val = (e.target as HTMLSelectElement).value;
                    setNewPackagingKey(val);
                    if (val === 'dus') setNewFactor('24');
                    else if (val === 'lusin') setNewFactor('12');
                    else if (val === 'pack') setNewFactor('10');
                  }}
                >
                  <option value="dus">Dus / Karton</option>
                  <option value="pack">Pack / Box</option>
                  <option value="lusin">Lusin (12)</option>
                </select>
              </div>
              <div>
                <label class={labelCls}>Isi per 1 {packLabel}</label>
                <input
                  class={inputCls}
                  type="number"
                  inputMode="numeric"
                  min="1"
                  value={newFactor}
                  onInput={(e) => setNewFactor((e.target as HTMLInputElement).value)}
                />
              </div>
            </div>
          )}

          {productType === 'curah' && (
            <div class="space-y-2.5">
              <div class="grid grid-cols-2 gap-2.5">
                <div>
                  <label class={labelCls}>Bentuk Beli</label>
                  <select
                    class={inputCls}
                    value={newPackagingKey}
                    onChange={(e) => setNewPackagingKey((e.target as HTMLSelectElement).value)}
                  >
                    <option value="karung">Karung / Sak</option>
                    <option value="kg">Kilogram (Kg)</option>
                    <option value="liter">Liter (L)</option>
                  </select>
                </div>
                <div>
                  <label class={labelCls}>Satuan Ecer Terkecil</label>
                  <select
                    class={inputCls}
                    value={curahBaseType}
                    onChange={(e) => {
                      const v = (e.target as HTMLSelectElement).value as 'gram' | 'ml';
                      setCurahBaseType(v);
                      if (newPackagingKey !== 'karung') setNewPackagingKey(v === 'ml' ? 'liter' : 'kg');
                    }}
                  >
                    <option value="gram">Gram (g)</option>
                    <option value="ml">Mililiter (mL)</option>
                  </select>
                </div>
              </div>
              {newPackagingKey === 'karung' && (
                <div>
                  <label class={labelCls}>Berat 1 Karung (dalam {curahBaseType === 'ml' ? 'Liter' : 'Kg'})</label>
                  <input
                    class={inputCls}
                    type="number"
                    step="any"
                    min="0.1"
                    value={curahKgPerPack}
                    onInput={(e) => setCurahKgPerPack((e.target as HTMLInputElement).value)}
                  />
                  <span class="text-[10px] text-amber-800 mt-1 block">
                    = {formatRibuan(factorNum)} {curahBaseType} per karung
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Jumlah Masuk + Mode Harga Beli */}
          <div class="grid grid-cols-2 gap-2.5">
            <div>
              <label class={labelCls}>Jumlah Dibeli ({packLabel})</label>
              <input
                class={`${inputCls} font-bold text-amber-900`}
                type="number"
                step="any"
                min="0.01"
                value={newQty}
                onInput={(e) => setNewQty((e.target as HTMLInputElement).value)}
              />
              {productType !== 'satuan' && (
                <span class="text-[10px] text-amber-800 mt-1 block">
                  Total: {formatRibuan(Math.round(qtyNum * factorNum))} {baseUnitLabel}
                </span>
              )}
            </div>

            <div>
              <div class="flex items-center justify-between mb-1.5">
                <label class="text-[10px] font-bold text-stone-500 uppercase tracking-wider">Harga Beli</label>
                <button
                  type="button"
                  onClick={() => setBuyPriceMode((m) => (m === 'total' ? 'per_unit' : 'total'))}
                  class="text-[10px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-md cursor-pointer"
                >
                  {buyPriceMode === 'total' ? 'Total Nota' : `Per ${packLabel}`}
                </button>
              </div>
              {buyPriceMode === 'total' ? (
                <input
                  class={`${inputCls} font-bold text-stone-900`}
                  type="text"
                  inputMode="numeric"
                  value={totalBuyInput}
                  placeholder="Total nota (misal 1.000.000)"
                  onInput={(e) => {
                    const num = parseRibuan((e.target as HTMLInputElement).value);
                    setTotalBuyInput(num ? formatRibuan(num) : '');
                  }}
                />
              ) : productType === 'satuan' ? (
                <input
                  class={`${inputCls} font-bold text-stone-900`}
                  type="text"
                  inputMode="numeric"
                  value={newBuyPriceUnit}
                  placeholder={`HPP per ${baseUnitLabel}`}
                  onInput={(e) => {
                    const num = parseRibuan((e.target as HTMLInputElement).value);
                    setNewBuyPriceUnit(num ? formatRibuan(num) : '');
                  }}
                />
              ) : (
                <input
                  class={`${inputCls} font-bold text-stone-900`}
                  type="text"
                  inputMode="numeric"
                  value={newBuyPricePack}
                  placeholder={`HPP per ${packLabel}`}
                  onInput={(e) => {
                    const num = parseRibuan((e.target as HTMLInputElement).value);
                    setNewBuyPricePack(num ? formatRibuan(num) : '');
                  }}
                />
              )}
            </div>
          </div>

          {/* Live Auto HPP Breakdown */}
          {(buyPackNum > 0 || effectiveBuyUnit > 0) && (
            <div class="rounded-xl bg-white border border-amber-200 px-3 py-2.5 text-xs space-y-1">
              <div class="font-bold text-stone-700 text-[11px]">Hasil Hitung HPP Otomatis:</div>
              {productType === 'satuan' && (
                <div class="flex justify-between">
                  <span class="text-stone-500">HPP per {baseUnitLabel}</span>
                  <strong class="text-stone-900">Rp {formatRibuan(effectiveBuyUnit)}</strong>
                </div>
              )}
              {productType === 'dus' && (
                <>
                  <div class="flex justify-between">
                    <span class="text-stone-500">HPP per 1 {packLabel}</span>
                    <strong class="text-stone-900">Rp {formatRibuan(buyPackNum)}</strong>
                  </div>
                  <div class="flex justify-between">
                    <span class="text-stone-500">HPP per 1 {baseUnitLabel}</span>
                    <strong class="text-amber-800">Rp {formatRibuan(effectiveBuyUnit)}</strong>
                  </div>
                </>
              )}
              {productType === 'curah' && (
                <>
                  <div class="flex justify-between">
                    <span class="text-stone-500">HPP per 1 {curahBaseType === 'ml' ? 'Liter' : 'Kg'}</span>
                    <strong class="text-stone-900">Rp {formatRibuan(curahBuyPerKgOrL)}</strong>
                  </div>
                  <div class="flex justify-between">
                    <span class="text-stone-500">HPP ½ {curahBaseType === 'ml' ? 'L (500mL)' : 'Kg (500g)'}</span>
                    <strong class="text-stone-700">Rp {formatRibuan(Math.round(curahBuyPerKgOrL / 2))}</strong>
                  </div>
                  <div class="flex justify-between">
                    <span class="text-stone-500">HPP ¼ {curahBaseType === 'ml' ? 'L (250mL)' : 'Kg (250g)'}</span>
                    <strong class="text-stone-700">Rp {formatRibuan(Math.round(curahBuyPerKgOrL / 4))}</strong>
                  </div>
                  <div class="flex justify-between">
                    <span class="text-stone-500">HPP per 1 {curahBaseType}</span>
                    <strong class="text-amber-800">Rp {formatRibuan(effectiveBuyUnit)}</strong>
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* 7. Barcode Tambahan (untuk Dus) */}
        {productType === 'dus' && (
          <div class="rounded-2xl bg-stone-50 border border-stone-200 p-3.5 space-y-2">
            <div class="flex items-center justify-between">
              <label class={labelCls}>Barcode Eceran ({baseUnitLabel}) — Opsional</label>
              <button
                type="button"
                onClick={() => setScanningUnitBarcode((v) => !v)}
                class="text-xs font-bold text-amber-800 bg-amber-100 hover:bg-amber-200 px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer"
              >
                <Icon name="barcode" className="w-3.5 h-3.5" />
                <span>{scanningUnitBarcode ? 'Tutup' : 'Scan Eceran'}</span>
              </button>
            </div>
            {scanningUnitBarcode ? (
              <div class="bg-white p-2.5 rounded-xl border border-amber-300">
                <Scanner
                  onScan={(scanned) => { setNewUnitBarcode(scanned); setScanningUnitBarcode(false); }}
                  placeholder="Scan barcode satuan..."
                />
              </div>
            ) : (
              <input
                class={`${inputCls} font-mono`}
                type="text"
                value={newUnitBarcode}
                placeholder="Scan / ketik barcode satuan eceran..."
                onInput={(e) => setNewUnitBarcode((e.target as HTMLInputElement).value)}
              />
            )}
          </div>
        )}

        {/* 8. Penentuan Harga Jual */}
        <div class="rounded-2xl bg-stone-50 border border-stone-200 p-3.5 space-y-3">
          <div class="text-xs font-extrabold text-stone-800">2. Tentukan Harga Jual</div>

          {productType === 'satuan' && (
            <div>
              <label class={labelCls}>Harga Jual per {baseUnitLabel} (Rp)</label>
              <input
                class={`${inputCls} font-bold ${unitPriceInvalid ? 'border-rose-500 text-rose-700 bg-rose-50' : 'text-amber-800'}`}
                type="text"
                inputMode="numeric"
                value={newSellPriceUnit}
                placeholder="0"
                onInput={(e) => {
                  const num = parseRibuan((e.target as HTMLInputElement).value);
                  setNewSellPriceUnit(num ? formatRibuan(num) : '');
                }}
              />
            </div>
          )}

          {productType === 'dus' && (
            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class={labelCls}>Jual 1 {packLabel} (Rp)</label>
                <input
                  class={`${inputCls} font-bold ${packPriceInvalid ? 'border-rose-500 text-rose-700 bg-rose-50' : 'text-amber-800'}`}
                  type="text"
                  inputMode="numeric"
                  value={newSellPricePack}
                  placeholder="0"
                  onInput={(e) => {
                    const num = parseRibuan((e.target as HTMLInputElement).value);
                    setNewSellPricePack(num ? formatRibuan(num) : '');
                  }}
                />
              </div>
              <div>
                <label class={labelCls}>Jual 1 {baseUnitLabel} (Rp)</label>
                <input
                  class={`${inputCls} font-bold ${unitPriceInvalid ? 'border-rose-500 text-rose-700 bg-rose-50' : 'text-amber-800'}`}
                  type="text"
                  inputMode="numeric"
                  value={newSellPriceUnit}
                  placeholder="0"
                  onInput={(e) => {
                    const num = parseRibuan((e.target as HTMLInputElement).value);
                    setNewSellPriceUnit(num ? formatRibuan(num) : '');
                  }}
                />
              </div>
            </div>
          )}

          {productType === 'curah' && (
            <div class="space-y-2.5">
              <div class="grid grid-cols-2 gap-3">
                <div>
                  <label class={labelCls}>Jual per 1 {curahBaseType === 'ml' ? 'Liter' : 'Kg'} (Rp)</label>
                  <input
                    class={`${inputCls} font-bold ${unitPriceInvalid ? 'border-rose-500 text-rose-700 bg-rose-50' : 'text-amber-800'}`}
                    type="text"
                    inputMode="numeric"
                    value={newSellPriceUnit}
                    placeholder="0"
                    onInput={(e) => {
                      const num = parseRibuan((e.target as HTMLInputElement).value);
                      setNewSellPriceUnit(num ? formatRibuan(num) : '');
                    }}
                  />
                </div>
                {newPackagingKey === 'karung' && (
                  <div>
                    <label class={labelCls}>Jual per 1 Karung (Rp)</label>
                    <input
                      class={`${inputCls} font-bold ${packPriceInvalid ? 'border-rose-500 text-rose-700 bg-rose-50' : 'text-amber-800'}`}
                      type="text"
                      inputMode="numeric"
                      value={newSellPricePack}
                      placeholder="Opsional"
                      onInput={(e) => {
                        const num = parseRibuan((e.target as HTMLInputElement).value);
                        setNewSellPricePack(num ? formatRibuan(num) : '');
                      }}
                    />
                  </div>
                )}
              </div>
              {sellUnitNum > 0 && (
                <div class="text-[11px] text-amber-800 bg-amber-50 rounded-xl px-3 py-2 flex justify-between">
                  <span>½ {curahBaseType === 'ml' ? 'L' : 'Kg'}: <strong>Rp {formatRibuan(Math.round(sellUnitNum / 2))}</strong></span>
                  <span>¼ {curahBaseType === 'ml' ? 'L' : 'Kg'}: <strong>Rp {formatRibuan(Math.round(sellUnitNum / 4))}</strong></span>
                  <span>1 {curahBaseType}: <strong>Rp {formatRibuan(Math.round(sellUnitNum / 1000))}</strong></span>
                </div>
              )}
            </div>
          )}

          {hasPriceError && (
            <div class="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700">
              Harga jual tidak boleh di bawah HPP/beli.
            </div>
          )}
        </div>

        {/* 9. Info Batch / Exp Opsional */}
        <details class="rounded-2xl bg-stone-50 border border-stone-200 px-3.5 py-2.5 text-xs">
          <summary class="font-bold text-stone-700 cursor-pointer select-none">
            Opsi Tambahan (Stok Minimum / Tgl. Kedaluwarsa / No. Batch)
          </summary>
          <div class="pt-3 space-y-2.5">
            <div class="grid grid-cols-2 gap-2.5">
              <div>
                <label class={labelCls}>Stok Minimum</label>
                <input class={inputCls} type="number" inputMode="numeric" value={newMinStock}
                  onInput={(e) => setNewMinStock((e.target as HTMLInputElement).value)} />
              </div>
              <div>
                <label class={labelCls}>Tgl. Kedaluwarsa</label>
                <input class={inputCls} type="date" value={newExpiry}
                  onInput={(e) => setNewExpiry((e.target as HTMLInputElement).value)} />
              </div>
            </div>
            <div>
              <label class={labelCls}>No. Batch (opsional)</label>
              <input class={inputCls} type="text" value={newBatchNo} placeholder="Contoh: B2412"
                onInput={(e) => setNewBatchNo((e.target as HTMLInputElement).value)} />
            </div>
          </div>
        </details>

        {saveError && (
          <div class="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700">
            {saveError}
          </div>
        )}

        {(!newName.trim() || !newCatId || (suppliers.length > 0 && !selectedSupplierId)) && (
          <div class="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
            Lengkapi {!newName.trim() ? 'Nama Barang' : !newCatId ? 'Kategori' : 'Supplier'} terlebih dahulu agar bisa disimpan.
          </div>
        )}

        <div class="flex gap-2">
          <button type="button" class={btnSecondary} disabled={savingNew} onClick={() => setStep('scan')}>Batal</button>
          <button
            type="button"
            class="h-[52px] px-3.5 rounded-2xl border border-amber-400 bg-amber-50 hover:bg-amber-100 text-amber-900 font-bold text-xs transition active:scale-[0.98] whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            disabled={savingNew || !newName.trim() || !newCatId || (suppliers.length > 0 && !selectedSupplierId)}
            onClick={() => handleSaveNewProduct(true)}
          >
            {savingNew ? 'Menyimpan...' : 'Atur Nanti'}
          </button>
          <button
            type="button"
            class={btnSubmit}
            style={{ background: 'linear-gradient(135deg,#92400e,#b45309)' }}
            disabled={savingNew || !newName.trim() || !newCatId || (suppliers.length > 0 && !selectedSupplierId) || hasPriceError}
            onClick={() => handleSaveNewProduct(false)}
          >
            {savingNew ? 'Menyimpan...' : 'Simpan'}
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
          <button class={btnSecondary} onClick={() => setStep('unknown-new')}>Kembali</button>
          <button
            class={btnSubmit}
            style={{ background: 'linear-gradient(135deg,#059669,#047857)' }}
            onClick={handleMerge}
          >
            Gabungkan &amp; Simpan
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
