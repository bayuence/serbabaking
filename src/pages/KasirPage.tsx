import { useEffect, useState } from 'preact/hooks';
import { db } from '../lib/db';
import { findByBarcode } from '../lib/barcode';
import { getAllProductStocks, recordSale } from '../lib/ledger';
import { formatDateTime, formatQty, formatRibuan, formatRupiah, newId, parseRibuan, playBeep } from '../lib/format';
import type {
  Category,
  Customer,
  PaymentMethod,
  Product,
  ProductBarcode,
  ProductUnit,
  Sale,
  Unit,
  User,
} from '../types/models';
import { isOwner } from '../stores/auth';
import { Scanner } from '../components/Scanner';
import { Icon } from '../components/Icon';
import {
  ARABIC_FOOTER,
  buildReceiptText,
  normalizeFooterText,
  printReceiptBluetooth,
} from '../lib/receipt-printer';

import type { OutletStore } from './KelolaOutletPage';
import { QrSvgPreview, type QrisConfig } from './KelolaQrisPage';
import type { StoreReceiptConfig } from './KelolaStrukPage';
import { buildDynamicQris } from '../lib/qris';

interface CartLine {
  product: Product;
  unitId: string;
  unitName: string;
  factorToBase: number;
  qty: number;
  sellPrice: number;
}

interface KasirPageProps {
  user: User;
}

export function KasirPage({ user }: KasirPageProps) {
  const owner = isOwner(user);
  const [products, setProducts] = useState<Product[]>([]);
  const [barcodes, setBarcodes] = useState<ProductBarcode[]>([]);
  const [productUnits, setProductUnits] = useState<ProductUnit[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [stockMap, setStockMap] = useState<Record<string, number>>({});

  const [cart, setCart] = useState<CartLine[]>([]);
  const [customerId, setCustomerId] = useState('cust-umum');
  const [customerInput, setCustomerInput] = useState('');
  const [outlets, setOutlets] = useState<OutletStore[]>([]);
  const [selectedOutletId, setSelectedOutletId] = useState('offline-utama');
  const [receiptConfigs, setReceiptConfigs] = useState<Record<string, StoreReceiptConfig>>({});
  const [qrisConfigs, setQrisConfigs] = useState<Record<string, QrisConfig>>({});
  const [discount, setDiscount] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('tunai');
  const [paidAmount, setPaidAmount] = useState('');
  const [note, setNote] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [scanning, setScanning] = useState(false);

  const [paymentSheetOpen, setPaymentSheetOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [receiptSale, setReceiptSale] = useState<{
    sale: Sale;
    lines: CartLine[];
    customerName: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadData = async () => {
    const [p, b, pu, u, c, cust, stocks] = await Promise.all([
      db.products.filter((x) => x.active).toArray(),
      db.product_barcodes.toArray(),
      db.product_units.toArray(),
      db.units.toArray(),
      db.categories.toArray(),
      db.customers.toArray(),
      getAllProductStocks(),
    ]);
    setProducts(p); setBarcodes(b); setProductUnits(pu);
    setUnits(u); setCategories(c); setCustomers(cust); setStockMap(stocks);

    const [offSetting, cfgSetting, qrisSetting] = await Promise.all([
      db.settings.get('offline_stores'),
      db.settings.get('receipt_configs'),
      db.settings.get('qris_configs'),
    ]);
    let parsedOutlets: OutletStore[] = [
      { id: 'offline-utama', name: 'Serba Baking Mitarasa' },
    ];
    if (offSetting?.value) {
      try {
        const arr = JSON.parse(offSetting.value) as OutletStore[];
        if (Array.isArray(arr) && arr.length > 0) parsedOutlets = arr;
      } catch {
        // default
      }
    }
    setOutlets(parsedOutlets);
    setSelectedOutletId((prev) =>
      prev && parsedOutlets.some((o) => o.id === prev) ? prev : parsedOutlets[0].id
    );
    if (cfgSetting?.value) {
      try {
        setReceiptConfigs(JSON.parse(cfgSetting.value) as Record<string, StoreReceiptConfig>);
      } catch {
        // default
      }
    }
    if (qrisSetting?.value) {
      try {
        setQrisConfigs(JSON.parse(qrisSetting.value) as Record<string, QrisConfig>);
      } catch {
        // default
      }
    }
  };

  useEffect(() => { loadData(); }, []);

  // Feedback auto-clear
  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(null), 3000);
    return () => clearTimeout(t);
  }, [feedback]);

  const unitMap = new Map(units.map((u) => [u.id, u]));
  const selectedCustomer = customers.find((c) => c.id === customerId);
  const useWholesale = selectedCustomer && selectedCustomer.type !== 'umum';

  // suppress unused warning - categories used in search
  void categories;

  const getPriceForProduct = (product: Product, factor: number, unitId?: string): number => {
    if (unitId && unitId !== product.base_unit_id && !useWholesale) {
      const pu = productUnits.find((u) => u.product_id === product.id && u.unit_id === unitId);
      if (pu?.sell_price && pu.sell_price > 0) {
        return pu.sell_price;
      }
    }
    const basePrice =
      useWholesale && product.wholesale_price > 0
        ? product.wholesale_price
        : product.sell_price;
    return basePrice * factor;
  };

  const addProductToCart = (product: Product, unitId: string, qtyAdd = 1) => {
    const factor =
      unitId === product.base_unit_id
        ? 1
        : productUnits.find((u) => u.product_id === product.id && u.unit_id === unitId)?.factor_to_base ?? 1;
    const unitName = unitMap.get(unitId)?.name ?? '';

    setCart((prev) => {
      const idx = prev.findIndex((l) => l.product.id === product.id && l.unitId === unitId);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: Number((next[idx].qty + qtyAdd).toFixed(3)) };
        return next;
      }
      return [
        ...prev,
        { product, unitId, unitName, factorToBase: factor, qty: qtyAdd, sellPrice: getPriceForProduct(product, factor, unitId) },
      ];
    });
  };

  const handleScan = async (code: string) => {
    setScanning(false);
    const match = await findByBarcode(code);
    const foundBarcode = match ? { ...match.barcode, unit_id: match.unitId } : undefined;
    if (foundBarcode) {
      const product = products.find((p) => p.id === foundBarcode.product_id);
      if (product) {
        // Jika barcode yang di-scan adalah kemasan dus (unit_id bukan base_unit),
        // maka qty kemasan yang ditambah adalah 1 dus (bukan 24 dus)
        const unitIsBase = foundBarcode.unit_id === product.base_unit_id;
        const addQty = 1;
        addProductToCart(product, foundBarcode.unit_id, addQty);
        playBeep('success');
        const unitName = unitMap.get(foundBarcode.unit_id)?.name ?? '';
        setFeedback({
          type: 'success',
          message: `Ditambahkan: ${product.name} (1 ${unitName || (unitIsBase ? 'pcs' : 'kemasan')})`,
        });
        return;
      }
    }
    const bySku = products.find((p) => p.sku.toLowerCase() === code.toLowerCase());
    if (bySku) {
      addProductToCart(bySku, bySku.base_unit_id, 1);
      playBeep('success');
      setFeedback({ type: 'success', message: `Ditambahkan: ${bySku.name}` });
      return;
    }
    playBeep('error');
    setFeedback({ type: 'error', message: `Barcode "${code}" belum terdaftar. Daftarkan dulu di menu Barang Masuk.` });
  };

  const handleCustomerInput = (val: string) => {
    setCustomerInput(val);
    const cust = customers.find((c) => c.name.toLowerCase() === val.trim().toLowerCase());
    setCustomerId(cust ? cust.id : 'cust-umum');
    const wholesale = cust && cust.type !== 'umum';
    setCart((prev) =>
      prev.map((line) => ({
        ...line,
        sellPrice:
          (wholesale && line.product.wholesale_price > 0
            ? line.product.wholesale_price
            : line.product.sell_price) * line.factorToBase,
      }))
    );
  };

  const subtotal = cart.reduce((sum, l) => sum + l.qty * l.sellPrice, 0);
  const total = Math.max(0, subtotal - discount);
  const paidNum =
    paymentMethod === 'tunai' ? parseRibuan(paidAmount)
    : paymentMethod === 'kasbon' ? 0
    : total;
  const change = paymentMethod === 'tunai' ? Math.max(0, paidNum - total) : 0;

  const stockIssues = cart.filter((l) => {
    const avail = stockMap[l.product.id] ?? 0;
    return l.qty * l.factorToBase > avail;
  });

  const handleCheckout = async () => {
    if (cart.length === 0) return;
    if (stockIssues.length > 0 && !owner) {
      playBeep('error');
      setFeedback({ type: 'error', message: `Stok tidak cukup untuk ${stockIssues[0].product.name}. Hubungi Pemilik.` });
      setPaymentSheetOpen(false);
      return;
    }
    if (paymentMethod === 'tunai' && paidNum < total) {
      setFeedback({ type: 'error', message: 'Jumlah bayar tunai kurang dari total.' });
      return;
    }
    setSubmitting(true);
    try {
      const trimmedCust = customerInput.trim();
      let finalCustomerId = customerId;
      if (trimmedCust && !customers.some((c) => c.name.toLowerCase() === trimmedCust.toLowerCase())) {
        const newCustId = newId();
        await db.customers.add({
          id: newCustId,
          name: trimmedCust,
          phone: '',
          address: '',
          type: 'umum',
          note: 'Ditambahkan dari Kasir',
        });
        finalCustomerId = newCustId;
      }
      const activeOutlet = outlets.find((o) => o.id === selectedOutletId);
      const outletName = activeOutlet?.name || 'Serba Baking Mitarasa';
      const initials =
        outletName
          .trim()
          .split(/\s+/)
          .filter(Boolean)
          .map((w) => w[0].toUpperCase())
          .join('') || 'SB';
      const now = new Date();
      const ddmmyy =
        String(now.getDate()).padStart(2, '0') +
        String(now.getMonth() + 1).padStart(2, '0') +
        String(now.getFullYear()).slice(-2);
      const existingCount = await db.sales.count();
      const seq = String(existingCount + 1).padStart(3, '0');
      const invoiceNo = `${initials}-${seq}-${ddmmyy}`;
      const sale = await recordSale({
        invoiceNo, customerId: finalCustomerId, discount, paymentMethod, paidAmount: paidNum, note,
        userId: user.id,
        items: cart.map((l) => ({ productId: l.product.id, unitId: l.unitId, qty: l.qty, sellPrice: l.sellPrice })),
      });
      playBeep('success');
      setPaymentSheetOpen(false);
      setReceiptSale({ sale, lines: [...cart], customerName: trimmedCust || selectedCustomer?.name || 'Pelanggan Umum' });
      setCart([]); setDiscount(0); setPaidAmount(''); setNote(''); setCustomerInput(''); setCustomerId('cust-umum');
      setFeedback({ type: 'success', message: `Transaksi ${invoiceNo} berhasil disimpan.` });
      await loadData();
    } catch {
      playBeep('error');
      setFeedback({ type: 'error', message: 'Gagal menyimpan transaksi.' });
    } finally {
      setSubmitting(false);
    }
  };

  const qSearch = searchQuery.trim().toLowerCase();
  const searchResults =
    qSearch.length >= 2
      ? products.filter((p) =>
          p.name.toLowerCase().includes(qSearch) ||
          p.sku.toLowerCase().includes(qSearch) ||
          barcodes.some((b) => b.product_id === p.id && b.barcode.toLowerCase().includes(qSearch))
        ).slice(0, 6)
      : [];

  return (
    <div class={`space-y-4 ${cart.length > 0 ? 'pb-28' : ''}`}>

      {/* Feedback toast */}
      {feedback && (
        <div class={`rounded-2xl px-4 py-3 text-sm font-semibold flex items-center gap-2 ${
          feedback.type === 'success'
            ? 'bg-green-50 border border-green-200 text-green-800'
            : 'bg-rose-50 border border-rose-200 text-rose-800'
        }`}>
          <Icon name={feedback.type === 'success' ? 'check' : 'alert'} className="w-4 h-4 shrink-0" />
          {feedback.message}
        </div>
      )}

      {/* Baris utama: Kiri = Cari barang / ketik barcode, Kanan = Logo Scan Barcode */}
      <div class="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-20 bg-[#F4F5F7]/95 backdrop-blur-sm -mx-4 px-4 py-2 space-y-2.5">
        <div class="relative">
          <div class="flex items-center gap-2">
            <div class="relative flex-1">
              <span class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400">
                <Icon name="search" className="w-4 h-4" />
              </span>
              <input
                type="search"
                value={searchQuery}
                onInput={(e) => setSearchQuery((e.target as HTMLInputElement).value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && searchQuery.trim()) {
                    e.preventDefault();
                    handleScan(searchQuery.trim());
                    setSearchQuery('');
                  }
                }}
                placeholder="Cari nama barang, SKU, atau ketik/scan barcode..."
                class="w-full min-h-[50px] pl-10 pr-3 rounded-2xl bg-white border border-stone-200 shadow-sm text-sm font-medium text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-amber-600 focus:ring-2 focus:ring-amber-100"
              />
            </div>
            <button
              type="button"
              onClick={() => setScanning((v) => !v)}
              aria-label="Scan Barcode"
              title="Scan Barcode"
              class={`w-[54px] h-[50px] rounded-2xl flex items-center justify-center shrink-0 cursor-pointer transition active:scale-95 shadow-sm ${
                scanning ? 'bg-rose-600 text-white' : 'text-white'
              }`}
              style={scanning ? undefined : { background: 'linear-gradient(135deg,#92400e,#b45309)' }}
            >
              <Icon name={scanning ? 'close' : 'barcode'} className="w-6 h-6" />
            </button>
          </div>

          {searchResults.length > 0 && (
            <div class="absolute z-20 left-0 right-0 mt-1.5 bg-white border border-stone-200 rounded-2xl shadow-xl divide-y divide-stone-100 max-h-72 overflow-y-auto">
              {searchResults.map((p) => {
                const baseUnitName = unitMap.get(p.base_unit_id)?.name ?? 'pcs';
                const pStock = stockMap[p.id] ?? 0;
                const bulkUnit = productUnits.find((pu) => pu.product_id === p.id && pu.factor_to_base > 1);
                const bulkUnitName = bulkUnit ? (unitMap.get(bulkUnit.unit_id)?.name ?? 'dus') : '';
                const bulkPrice = bulkUnit ? getPriceForProduct(p, bulkUnit.factor_to_base, bulkUnit.unit_id) : 0;
                const basePrice = getPriceForProduct(p, 1, p.base_unit_id);

                return (
                  <div key={p.id} class="px-4 py-3 space-y-2">
                    <div class="flex items-center justify-between gap-2">
                      <div class="min-w-0">
                        <div class="text-sm font-semibold text-stone-900 truncate">{p.name}</div>
                        <div class="text-[11px] text-stone-500">
                          Stok: {formatQty(pStock)} {baseUnitName}
                          {bulkUnit && bulkUnit.factor_to_base > 1 && ` (${Math.floor(pStock / bulkUnit.factor_to_base)} ${bulkUnitName})`}
                        </div>
                      </div>
                    </div>
                    <div class="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => { addProductToCart(p, p.base_unit_id, 1); playBeep('success'); setSearchQuery(''); }}
                        class="px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-xs font-bold text-amber-900 cursor-pointer active:scale-95 transition"
                      >
                        + 1 {baseUnitName} ({formatRupiah(basePrice)})
                      </button>
                      {bulkUnit && bulkUnit.factor_to_base > 1 && (
                        <button
                          type="button"
                          onClick={() => { addProductToCart(p, bulkUnit.unit_id, 1); playBeep('success'); setSearchQuery(''); }}
                          class="px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 border border-stone-200 text-xs font-bold text-stone-800 cursor-pointer active:scale-95 transition"
                        >
                          + 1 {bulkUnitName} ({formatRupiah(bulkPrice)})
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Scanner Barcode (tampil saat logo scan di kanan ditekan) */}
        {scanning && (
          <div class="bg-white rounded-2xl border border-stone-200 shadow-sm p-3">
            <Scanner onScan={handleScan} placeholder="Scan barcode barang yang akan dijual..." />
          </div>
        )}
      </div>

      {/* Pilihan Outlet / Toko + Pelanggan */}
      <div class="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.05)] border border-stone-100 px-3.5 py-2.5 space-y-2">
        {outlets.length > 0 && (
          <div class="flex items-center gap-3">
            <span class="text-xs font-semibold text-stone-500 shrink-0 w-16">Outlet</span>
            <select
              value={selectedOutletId}
              onChange={(e) => setSelectedOutletId((e.target as HTMLSelectElement).value)}
              class="flex-1 min-h-[40px] px-3 rounded-xl bg-stone-50 border border-stone-200 text-sm font-semibold text-stone-800 focus:outline-none focus:border-amber-600"
            >
              {outlets.map((o) => (
                <option key={o.id} value={o.id}>{o.name}</option>
              ))}
            </select>
          </div>
        )}
        <div class="flex items-center justify-between gap-3">
          <span class="text-xs font-semibold text-stone-500 shrink-0 w-16">Pelanggan</span>
          <input
            type="text"
            list="kasir-customers"
            value={customerInput}
            onInput={(e) => handleCustomerInput((e.target as HTMLInputElement).value)}
            placeholder="Ketik nama pelanggan (opsional)..."
            class="flex-1 min-h-[40px] px-3 rounded-xl bg-stone-50 border border-stone-200 text-sm font-semibold text-stone-800 focus:outline-none focus:border-amber-600"
          />
          <datalist id="kasir-customers">
            {customers.map((c) => (
              <option key={c.id} value={c.name} />
            ))}
          </datalist>
        </div>
      </div>

      {/* Keranjang */}
      <div class="space-y-2.5">
        <div class="flex items-center justify-between px-1">
          <h2 class="text-sm font-bold text-stone-800">Keranjang Belanja ({cart.length})</h2>
          {cart.length > 0 && (
            <button type="button" onClick={() => setCart([])}
              class="text-xs font-semibold text-rose-600 cursor-pointer">Kosongkan</button>
          )}
        </div>

        {cart.length === 0 ? (
          <div class="bg-white rounded-2xl border border-stone-100 p-8 text-center text-stone-400 text-sm">
            Scan barcode atau cari barang untuk mulai transaksi.
          </div>
        ) : (
          cart.map((line, idx) => {
            const avail = stockMap[line.product.id] ?? 0;
            const overStock = line.qty * line.factorToBase > avail;
            return (
              <div key={`${line.product.id}-${line.unitId}`}
                class="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.05)] border border-stone-100 p-3.5 space-y-2.5"
              >
                <div class="flex items-start justify-between gap-2">
                  <div class="min-w-0">
                    <div class="flex items-center gap-1.5 flex-wrap">
                      <span class="font-bold text-sm text-stone-900 leading-snug">{line.product.name}</span>
                      <span class={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        line.factorToBase > 1 ? 'bg-amber-100 text-amber-800' : 'bg-teal-50 text-teal-800'
                      }`}>
                        {line.unitName}
                      </span>
                    </div>
                    <div className="text-xs text-stone-500 mt-0.5">
                      {formatRupiah(line.sellPrice)} / {line.unitName}
                      {line.factorToBase > 1 && (
                        <span className="text-amber-700 font-semibold ml-1">
                          (isi {line.factorToBase} {unitMap.get(line.product.base_unit_id)?.name ?? 'pcs'})
                        </span>
                      )}
                      {' '}| Stok: {formatQty(avail)} {unitMap.get(line.product.base_unit_id)?.name ?? 'pcs'}
                      {line.factorToBase > 1 && avail >= line.factorToBase && (
                        <span className="text-stone-400 text-[11px] ml-1">
                          (~{Math.floor(avail / line.factorToBase)} {line.unitName})
                        </span>
                      )}
                    </div>
                  </div>
                  <button type="button"
                    onClick={() => setCart((prev) => prev.filter((_, i) => i !== idx))}
                    class="w-8 h-8 rounded-full text-stone-400 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center shrink-0 cursor-pointer"
                    aria-label="Hapus"
                  >
                    <Icon name="trash" className="w-4 h-4" />
                  </button>
                </div>

                {overStock && (
                  <div class="text-xs font-semibold text-rose-600 bg-rose-50 px-2.5 py-1 rounded-lg">
                    Stok tidak cukup ({owner ? 'Pemilik dapat lanjut' : 'Diblokir untuk staf'})
                  </div>
                )}

                <div class="flex items-center justify-between gap-3 pt-1">
                  {line.unitName.toLowerCase() === 'gram' || line.unitName.toLowerCase() === 'ml' ? (
                    <div class="flex items-center gap-2">
                      <input
                        type="number"
                        step="any"
                        min="0.01"
                        inputMode="decimal"
                        value={line.qty}
                        onInput={(e) => {
                          const val = parseFloat((e.target as HTMLInputElement).value);
                          if (isNaN(val) || val <= 0) return;
                          setCart((prev) => prev.map((item, i) => (i === idx ? { ...item, qty: val } : item)));
                        }}
                        class="w-24 min-h-[40px] px-3 rounded-xl bg-stone-50 border border-stone-200 font-extrabold text-sm text-stone-900 focus:bg-white focus:outline-none focus:border-amber-600"
                      />
                      <span class="text-xs font-bold text-stone-500">{line.unitName}</span>
                    </div>
                  ) : (
                    <div class="flex items-center gap-2">
                      <div class="inline-flex items-center rounded-full bg-stone-100 p-1 gap-1">
                      <button type="button"
                        onClick={() => setCart((prev) =>
                          prev.map((item, i) => i === idx ? { ...item, qty: Number((item.qty - 1).toFixed(3)) } : item)
                              .filter((item) => item.qty > 0)
                        )}
                        class="w-9 h-9 rounded-full bg-white shadow-sm flex items-center justify-center text-stone-700 active:scale-95 cursor-pointer"
                        aria-label="Kurangi"
                      >
                        <Icon name="minus" className="w-4 h-4" />
                      </button>
                      <input
                        type="number" step="any" min="0.01" value={line.qty}
                        onInput={(e) => {
                          const val = parseFloat((e.target as HTMLInputElement).value);
                          if (isNaN(val) || val <= 0) return;
                          setCart((prev) => prev.map((item, i) => i === idx ? { ...item, qty: val } : item));
                        }}
                        class="w-14 text-center font-bold text-sm bg-transparent focus:outline-none"
                      />
                      <button type="button"
                        onClick={() => setCart((prev) =>
                          prev.map((item, i) => i === idx ? { ...item, qty: Number((item.qty + 1).toFixed(3)) } : item)
                        )}
                        class="w-9 h-9 rounded-full bg-amber-700 text-white shadow-sm flex items-center justify-center active:scale-95 cursor-pointer"
                        aria-label="Tambah"
                      >
                        <Icon name="plus" className="w-4 h-4" />
                      </button>
                      </div>
                      <span class="text-xs font-bold text-stone-600">{line.unitName}</span>
                    </div>
                  )}
                  <div class="text-right font-extrabold text-base text-stone-900">
                    {formatRupiah(line.qty * line.sellPrice)}
                  </div>
                </div>
                {(line.unitName.toLowerCase() === 'gram' || line.unitName.toLowerCase() === 'ml') && (() => {
                  const isMl = line.unitName.toLowerCase() === 'ml';
                  const presets = isMl
                    ? [
                        { label: '100mL', val: 100 },
                        { label: '250mL', val: 250 },
                        { label: '500mL', val: 500 },
                        { label: '1 L', val: 1000 },
                      ]
                    : [
                        { label: '100g', val: 100 },
                        { label: '250g', val: 250 },
                        { label: '500g', val: 500 },
                        { label: '1 Kg', val: 1000 },
                      ];
                  return (
                    <div class="flex flex-wrap gap-1.5 pt-1">
                      {presets.map((pr) => (
                        <button
                          key={pr.val}
                          type="button"
                          onClick={() =>
                            setCart((prev) => prev.map((item, i) => (i === idx ? { ...item, qty: pr.val } : item)))
                          }
                          class={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition ${
                            line.qty === pr.val
                              ? 'bg-amber-700 border-amber-700 text-white'
                              : 'bg-amber-50 border-amber-200 text-amber-900 hover:bg-amber-100'
                          }`}
                        >
                          {pr.label}
                        </button>
                      ))}
                    </div>
                  );
                })()}
              </div>
            );
          })
        )}
      </div>

      {/* Bar Checkout Melayang */}
      {cart.length > 0 && (
        <div class="fixed bottom-[calc(68px+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 w-full max-w-[440px] z-40 px-4 pb-2 no-print">
          <div class="bg-stone-900 text-white rounded-2xl px-4 py-3 shadow-xl flex items-center justify-between gap-3">
            <div>
              <div class="text-[11px] text-stone-300">Total ({cart.length} item)</div>
              <div class="text-lg font-extrabold tracking-tight">{formatRupiah(total)}</div>
            </div>
            <button type="button"
              onClick={() => setPaymentSheetOpen(true)}
              class="min-h-[44px] px-6 rounded-xl bg-emerald-500 hover:bg-emerald-600 active:scale-95 text-white font-bold text-sm cursor-pointer transition"
            >
              Bayar
            </button>
          </div>
        </div>
      )}

      {/* Bottom Sheet Pembayaran */}
      {paymentSheetOpen && (
        <div class="fixed inset-0 z-[60] bg-stone-900/60 flex items-end justify-center">
          <div class="bg-white rounded-t-3xl w-full max-w-[440px] shadow-2xl p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] space-y-4 max-h-[90dvh] overflow-y-auto">
            <div class="w-10 h-1 bg-stone-300 rounded-full mx-auto" />
            <div class="flex items-center justify-between">
              <h3 class="text-lg font-bold text-stone-900">Pembayaran</h3>
              <button type="button" onClick={() => setPaymentSheetOpen(false)}
                class="w-9 h-9 rounded-full bg-stone-100 flex items-center justify-center text-stone-500 cursor-pointer">
                <Icon name="close" className="w-5 h-5" />
              </button>
            </div>

            <div class="bg-stone-50 rounded-2xl p-3.5 space-y-2 text-sm">
              <div class="flex justify-between text-stone-600">
                <span>Subtotal</span><span class="font-semibold">{formatRupiah(subtotal)}</span>
              </div>
              <div class="flex items-center justify-between gap-2 text-stone-600">
                <span>Diskon (Rp)</span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={discount > 0 ? formatRibuan(discount) : ''}
                  placeholder="0"
                  onInput={(e) => {
                    const raw = (e.target as HTMLInputElement).value;
                    setDiscount(parseRibuan(raw));
                  }}
                  class="w-32 min-h-[38px] px-2.5 rounded-xl bg-white border border-stone-200 text-right font-semibold"
                />
              </div>
              <div class="flex justify-between text-lg font-extrabold text-stone-900 pt-2 border-t border-stone-200">
                <span>Total Bayar</span><span class="text-amber-700">{formatRupiah(total)}</span>
              </div>
            </div>

            <div>
              <label class="block text-xs font-bold uppercase tracking-wide text-stone-500 mb-2">Metode Pembayaran</label>
              <div class="grid grid-cols-3 gap-2">
                {(['tunai', 'qris', 'transfer'] as PaymentMethod[]).map((m) => (
                  <button key={m} type="button"
                    onClick={() => {
                      setPaymentMethod(m);
                      if (m === 'qris' || m === 'transfer') {
                        setPaidAmount(total > 0 ? formatRibuan(total) : '');
                      }
                    }}
                    class={`min-h-[44px] rounded-xl text-xs font-bold uppercase cursor-pointer transition ${
                      paymentMethod === m ? 'bg-amber-700 text-white shadow-sm' : 'bg-stone-100 text-stone-700'
                    }`}>
                    {m}
                  </button>
                ))}
              </div>
            </div>

            {paymentMethod === 'qris' && (() => {
              const qrisCfg = qrisConfigs[selectedOutletId];
              const dynamicCode = qrisCfg?.payload ? buildDynamicQris(qrisCfg.payload, total) : '';
              return (
                <div class="rounded-2xl bg-stone-50 border border-stone-200 p-4 text-center space-y-2">
                  {dynamicCode ? (
                    <>
                      <div class="text-xs font-extrabold text-stone-800">
                        Scan QRIS Dinamis &bull; {formatRupiah(total)}
                      </div>
                      <QrSvgPreview value={dynamicCode} size={200} />
                      <div class="text-[11px] text-emerald-700 font-semibold">
                        Nominal otomatis terisi — pelanggan tinggal scan &amp; bayar
                      </div>
                    </>
                  ) : (
                    <div class="text-xs font-semibold text-amber-800">
                      QRIS untuk outlet ini belum diatur. Tambahkan foto QRIS di <strong>Menu Admin → Atur QRIS</strong>.
                    </div>
                  )}
                </div>
              );
            })()}

            {paymentMethod === 'tunai' && (
              <div class="space-y-2">
                <label class="block text-xs font-bold uppercase tracking-wide text-stone-500">Uang Diterima (Rp)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={paidAmount}
                  placeholder="0"
                  onInput={(e) => {
                    const raw = (e.target as HTMLInputElement).value;
                    const num = parseRibuan(raw);
                    setPaidAmount(num ? formatRibuan(num) : '');
                  }}
                  class="w-full min-h-[48px] px-3.5 rounded-2xl border border-stone-300 text-lg font-bold text-right"
                />
                <div class="flex gap-1.5 flex-wrap">
                  {[total, 20000, 50000, 100000].map((preset) => (
                    <button key={preset} type="button"
                      onClick={() => setPaidAmount(formatRibuan(preset))}
                      class="px-3 py-1.5 rounded-full bg-stone-100 hover:bg-stone-200 text-xs font-semibold text-stone-700 cursor-pointer">
                      {preset === total ? 'Uang Pas' : formatRupiah(preset)}
                    </button>
                  ))}
                </div>
                <div class="flex justify-between text-sm font-bold text-emerald-700 pt-1">
                  <span>Kembalian</span><span>{formatRupiah(change)}</span>
                </div>
              </div>
            )}

            <input type="text" value={note}
              onInput={(e) => setNote((e.target as HTMLInputElement).value)}
              placeholder="Catatan transaksi (opsional)"
              class="w-full min-h-[44px] px-3.5 rounded-xl bg-stone-50 border border-stone-200 text-sm" />

            <button type="button" disabled={submitting} onClick={handleCheckout}
              class="w-full min-h-[52px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] disabled:bg-stone-300 text-white font-bold text-base cursor-pointer transition">
              {submitting ? 'Menyimpan...' : 'Selesaikan Pembayaran'}
            </button>
          </div>
        </div>
      )}

      {/* Bottom Sheet Struk */}
      {receiptSale && (() => {
        const activeOutlet = outlets.find((o) => o.id === selectedOutletId);
        const cfg = receiptConfigs[selectedOutletId];
        const headerTitle = cfg?.headerTitle || activeOutlet?.name?.toUpperCase() || 'SERBA BAKING MITARASA';
        const address = cfg?.address || activeOutlet?.address || '';
        const phone = cfg?.phone || activeOutlet?.phone || '';
        const footerText = normalizeFooterText(cfg?.footerNote || 'Terima kasih atas kunjungannya!');
        const paperSize = cfg?.paperSize || '58mm';
        return (
        <div class="fixed inset-0 z-50 bg-stone-900/60 flex items-end sm:items-center justify-center">
          <div class="bg-white rounded-t-3xl sm:rounded-2xl w-full max-w-[440px] shadow-2xl overflow-hidden max-h-[90dvh] overflow-y-auto">
            <div class="p-5 space-y-3 text-sm font-mono">
              <div class="w-10 h-1 bg-stone-300 rounded-full mx-auto mb-2 no-print" />
              <div class="text-center border-b border-dashed border-stone-300 pb-3">
                <div class="font-bold text-base text-stone-900">{headerTitle}</div>
                {address && <div class="text-xs text-stone-500">{address}</div>}
                {phone && <div class="text-xs text-stone-500">WA: {phone}</div>}
                <div class="text-xs text-stone-500 mt-1">{receiptSale.sale.invoice_no}</div>
                <div class="text-xs text-stone-500">{formatDateTime(receiptSale.sale.sold_at)}</div>
                <div class="text-xs text-stone-500">Pelanggan: {receiptSale.customerName}</div>
              </div>
              <div class="space-y-1.5 border-b border-dashed border-stone-300 pb-2.5">
                {receiptSale.lines.map((l, i) => (
                  <div key={i} class="text-xs space-y-0.5">
                    <div class="font-semibold text-stone-900">{l.product.name}</div>
                    <div class="flex justify-between items-baseline gap-2 text-stone-600">
                      <span>{formatQty(l.qty)} {l.unitName} &times; {formatRupiah(l.sellPrice)}</span>
                      <span class="font-semibold text-stone-900 shrink-0">{formatRupiah(l.qty * l.sellPrice)}</span>
                    </div>
                  </div>
                ))}
              </div>
              <div class="space-y-1">
                <div class="flex justify-between"><span>Subtotal</span><span>{formatRupiah(receiptSale.sale.subtotal)}</span></div>
                {receiptSale.sale.discount > 0 && (
                  <div class="flex justify-between"><span>Diskon</span><span>-{formatRupiah(receiptSale.sale.discount)}</span></div>
                )}
                <div class="flex justify-between font-bold text-base"><span>Total</span><span>{formatRupiah(receiptSale.sale.total)}</span></div>
                <div class="flex justify-between text-xs text-stone-600">
                  <span>Bayar ({receiptSale.sale.payment_method.toUpperCase()})</span>
                  <span>{formatRupiah(receiptSale.sale.paid_amount)}</span>
                </div>
                <div class="flex justify-between text-xs text-stone-600">
                  <span>Kembali</span><span>{formatRupiah(receiptSale.sale.change_amount)}</span>
                </div>
              </div>
              <div class="text-center text-xs text-stone-500 pt-2 border-t border-dashed border-stone-300 space-y-1.5">
                {receiptSale.sale.note && (
                  <div class="text-stone-700 italic">Catatan: {receiptSale.sale.note}</div>
                )}
                <div>{footerText}</div>
                <div dir="rtl" class="font-bold text-sm text-stone-900 whitespace-nowrap">
                  {ARABIC_FOOTER}
                </div>
              </div>
            </div>
            <div class="px-5 py-4 bg-stone-50 border-t border-stone-100 flex gap-2 no-print">
              <button type="button" onClick={() => setReceiptSale(null)}
                class="px-4 min-h-[48px] rounded-2xl border border-stone-300 font-semibold text-sm text-stone-700 cursor-pointer">
                Tutup
              </button>
              <button
                type="button"
                onClick={() => {
                  const text = buildReceiptText({
                    headerTitle,
                    address,
                    phone,
                    dateText: formatDateTime(receiptSale.sale.sold_at),
                    invoiceNo: receiptSale.sale.invoice_no,
                    cashierName: user.name,
                    customerName: receiptSale.customerName,
                    items: receiptSale.lines.map((l) => ({
                      name: l.product.name,
                      qtyText: `${formatQty(l.qty)} ${l.unitName}`,
                      unitPriceText: formatRupiah(l.sellPrice),
                      subtotalText: formatRupiah(l.qty * l.sellPrice),
                    })),
                    totalText: formatRupiah(receiptSale.sale.total),
                    paymentLabel: `Bayar (${receiptSale.sale.payment_method.toUpperCase()})`,
                    paidText: formatRupiah(receiptSale.sale.paid_amount),
                    changeText: formatRupiah(receiptSale.sale.change_amount),
                    note: receiptSale.sale.note,
                    footerNote: footerText,
                    paperSize,
                  });
                  printReceiptBluetooth(text).catch((err) =>
                    alert((err as Error)?.message || 'Gagal cetak Bluetooth.')
                  );
                }}
                class="flex-1 min-h-[48px] rounded-2xl bg-stone-900 text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Icon name="printer" className="w-4 h-4" />
                <span>Bluetooth</span>
              </button>
              <button type="button" onClick={() => window.print()}
                class="flex-1 min-h-[48px] rounded-2xl bg-amber-700 text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer">
                <Icon name="printer" className="w-4 h-4" />
                <span>Browser</span>
              </button>
            </div>
          </div>
        </div>
        );
      })()}
    </div>
  );
}
