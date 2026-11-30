import { useEffect, useState } from 'preact/hooks';
import { db } from '../lib/db';
import { getAllProductStocks, recordSale } from '../lib/ledger';
import { formatDateTime, formatQty, formatRupiah, makeInvoiceNo, newId, playBeep } from '../lib/format';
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

  const getPriceForProduct = (product: Product, factor: number): number => {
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
        { product, unitId, unitName, factorToBase: factor, qty: qtyAdd, sellPrice: getPriceForProduct(product, factor) },
      ];
    });
  };

  const handleScan = (code: string) => {
    setScanning(false);
    const foundBarcode = barcodes.find((b) => b.barcode === code);
    if (foundBarcode) {
      const product = products.find((p) => p.id === foundBarcode.product_id);
      if (product) {
        addProductToCart(product, foundBarcode.unit_id, foundBarcode.qty_per_scan || 1);
        playBeep('success');
        setFeedback({ type: 'success', message: `Ditambahkan: ${product.name}` });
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
    paymentMethod === 'tunai' ? Number(paidAmount) || 0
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
      const invoiceNo = makeInvoiceNo('INV');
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

  const searchResults =
    searchQuery.trim().length >= 2
      ? products.filter((p) =>
          p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
          p.sku.toLowerCase().includes(searchQuery.toLowerCase())
        ).slice(0, 6)
      : [];

  return (
    <div class={`space-y-4 ${cart.length > 0 ? 'pb-20' : ''}`}>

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

      {/* Scanner & Search Card */}
      <div class="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.05)] border border-stone-100 p-3.5 space-y-2.5">

        {/* Scan button */}
        {!scanning ? (
          <button
            type="button"
            onClick={() => setScanning(true)}
            class="w-full h-[52px] rounded-2xl font-bold text-sm text-white flex items-center justify-center gap-2 transition active:scale-[0.98]"
            style={{ background: 'linear-gradient(135deg,#92400e,#b45309)', boxShadow: '0 4px 14px rgba(180,83,9,0.3)' }}
          >
            <Icon name="barcode" className="w-5 h-5" />
            Scan Barcode untuk Jual
          </button>
        ) : (
          <div>
            <div class="flex items-center justify-between mb-2">
              <span class="font-bold text-sm text-stone-800">Scan Barcode</span>
              <button type="button" onClick={() => setScanning(false)}
                class="text-xs text-stone-500 font-semibold px-3 py-1.5 rounded-xl bg-stone-100 cursor-pointer">Tutup</button>
            </div>
            <Scanner onScan={handleScan} placeholder="Scan barcode barang yang akan dijual..." />
          </div>
        )}

        {/* Search manual */}
        <div class="relative">
          <span class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400">
            <Icon name="search" className="w-4 h-4" />
          </span>
          <input
            type="text" value={searchQuery}
            onInput={(e) => setSearchQuery((e.target as HTMLInputElement).value)}
            placeholder="Atau cari manual nama barang / SKU..."
            class="w-full min-h-[44px] pl-10 pr-3 rounded-xl bg-stone-50 border border-stone-200 text-sm focus:bg-white focus:outline-none focus:border-amber-600"
          />
          {searchResults.length > 0 && (
            <div class="absolute z-20 left-0 right-0 mt-1.5 bg-white border border-stone-200 rounded-2xl shadow-xl divide-y divide-stone-100 max-h-60 overflow-y-auto">
              {searchResults.map((p) => (
                <button key={p.id} type="button"
                  onClick={() => { addProductToCart(p, p.base_unit_id, 1); playBeep('success'); setSearchQuery(''); }}
                  class="w-full px-4 py-3 text-left active:bg-amber-50 flex items-center justify-between cursor-pointer"
                >
                  <div class="min-w-0 pr-2">
                    <div class="text-sm font-semibold text-stone-900 truncate">{p.name}</div>
                    <div class="text-[11px] text-stone-500">
                      Stok: {formatQty(stockMap[p.id] ?? 0)} {unitMap.get(p.base_unit_id)?.name}
                    </div>
                  </div>
                  <div class="text-sm font-bold text-amber-700 shrink-0">{formatRupiah(p.sell_price)}</div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Pelanggan Selector (bisa diketik) */}
      <div class="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.05)] border border-stone-100 px-3.5 py-2.5 flex items-center justify-between gap-3">
        <span class="text-xs font-semibold text-stone-500 shrink-0">Pelanggan</span>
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
                    <div class="font-bold text-sm text-stone-900 leading-snug">{line.product.name}</div>
                    <div class="text-xs text-stone-500 mt-0.5">
                      {formatRupiah(line.sellPrice)} / {line.unitName} | Stok: {formatQty(avail)}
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

                <div class="flex items-center justify-between pt-1">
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
                  <div class="text-right font-extrabold text-base text-stone-900">
                    {formatRupiah(line.qty * line.sellPrice)}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Bar Checkout Melayang */}
      {cart.length > 0 && (
        <div class="fixed bottom-[64px] left-1/2 -translate-x-1/2 w-full max-w-[440px] z-20 px-4 pb-2 no-print">
          <div class="bg-stone-900 text-white rounded-2xl px-4 py-3 shadow-xl flex items-center justify-between gap-3">
            <div>
              <div class="text-[11px] text-stone-300">Total ({cart.length} item)</div>
              <div class="text-lg font-extrabold tracking-tight">{formatRupiah(total)}</div>
            </div>
            <button type="button"
              onClick={() => { if (!paidAmount) setPaidAmount(String(total)); setPaymentSheetOpen(true); }}
              class="min-h-[44px] px-6 rounded-xl bg-emerald-500 hover:bg-emerald-600 active:scale-95 text-white font-bold text-sm cursor-pointer transition"
            >
              Bayar
            </button>
          </div>
        </div>
      )}

      {/* Bottom Sheet Pembayaran */}
      {paymentSheetOpen && (
        <div class="fixed inset-0 z-50 bg-stone-900/60 flex items-end justify-center">
          <div class="bg-white rounded-t-3xl w-full max-w-[440px] shadow-2xl p-5 space-y-4 max-h-[90dvh] overflow-y-auto">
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
                <input type="number" min={0} value={discount}
                  onInput={(e) => setDiscount(Math.max(0, Number((e.target as HTMLInputElement).value) || 0))}
                  class="w-28 min-h-[38px] px-2.5 rounded-xl bg-white border border-stone-200 text-right font-semibold" />
              </div>
              <div class="flex justify-between text-lg font-extrabold text-stone-900 pt-2 border-t border-stone-200">
                <span>Total Bayar</span><span class="text-amber-700">{formatRupiah(total)}</span>
              </div>
            </div>

            <div>
              <label class="block text-xs font-bold uppercase tracking-wide text-stone-500 mb-2">Metode Pembayaran</label>
              <div class="grid grid-cols-4 gap-2">
                {(['tunai', 'qris', 'transfer', 'kasbon'] as PaymentMethod[]).map((m) => (
                  <button key={m} type="button" onClick={() => setPaymentMethod(m)}
                    class={`min-h-[44px] rounded-xl text-xs font-bold uppercase cursor-pointer transition ${
                      paymentMethod === m ? 'bg-amber-700 text-white shadow-sm' : 'bg-stone-100 text-stone-700'
                    }`}>
                    {m}
                  </button>
                ))}
              </div>
            </div>

            {paymentMethod === 'tunai' && (
              <div class="space-y-2">
                <label class="block text-xs font-bold uppercase tracking-wide text-stone-500">Uang Diterima (Rp)</label>
                <input type="number" min={0} value={paidAmount}
                  onInput={(e) => setPaidAmount((e.target as HTMLInputElement).value)}
                  class="w-full min-h-[48px] px-3.5 rounded-2xl border border-stone-300 text-lg font-bold text-right" />
                <div class="flex gap-1.5 flex-wrap">
                  {[total, 20000, 50000, 100000].map((preset) => (
                    <button key={preset} type="button" onClick={() => setPaidAmount(String(preset))}
                      class="px-3 py-1.5 rounded-full bg-stone-100 text-xs font-semibold text-stone-700 cursor-pointer">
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
      {receiptSale && (
        <div class="fixed inset-0 z-50 bg-stone-900/60 flex items-end sm:items-center justify-center">
          <div class="bg-white rounded-t-3xl sm:rounded-2xl w-full max-w-[440px] shadow-2xl overflow-hidden max-h-[90dvh] overflow-y-auto">
            <div class="p-5 space-y-3 text-sm font-mono">
              <div class="w-10 h-1 bg-stone-300 rounded-full mx-auto mb-2 no-print" />
              <div class="text-center border-b border-dashed border-stone-300 pb-3">
                <div class="font-bold text-base text-stone-900">SERBA BAKING MITARASA</div>
                <div class="text-xs text-stone-500">{receiptSale.sale.invoice_no}</div>
                <div class="text-xs text-stone-500">{formatDateTime(receiptSale.sale.sold_at)}</div>
                <div class="text-xs text-stone-500">Pelanggan: {receiptSale.customerName}</div>
              </div>
              <div class="space-y-1.5 border-b border-dashed border-stone-300 pb-3">
                {receiptSale.lines.map((l, i) => (
                  <div key={i} class="flex justify-between gap-2">
                    <div>
                      <div class="font-semibold text-stone-900">{l.product.name}</div>
                      <div class="text-xs text-stone-500">{formatQty(l.qty)} {l.unitName} x {formatRupiah(l.sellPrice)}</div>
                    </div>
                    <div class="font-semibold">{formatRupiah(l.qty * l.sellPrice)}</div>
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
              <div class="text-center text-xs text-stone-500 pt-2 border-t border-dashed border-stone-300">
                Terima kasih telah berbelanja di Serba Baking Mitarasa
              </div>
            </div>
            <div class="px-5 py-4 bg-stone-50 border-t border-stone-100 flex gap-2 no-print">
              <button type="button" onClick={() => setReceiptSale(null)}
                class="flex-1 min-h-[48px] rounded-2xl border border-stone-300 font-semibold text-sm text-stone-700 cursor-pointer">
                Tutup
              </button>
              <button type="button" onClick={() => window.print()}
                class="flex-1 min-h-[48px] rounded-2xl bg-amber-700 text-white font-semibold text-sm flex items-center justify-center gap-1.5 cursor-pointer">
                <Icon name="printer" className="w-4 h-4" />
                <span>Cetak</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
