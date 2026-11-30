import { useEffect, useState } from 'preact/hooks';
import { db } from '../lib/db';
import { getAllProductStocks, recordSale } from '../lib/ledger';
import { formatDateTime, formatQty, formatRupiah, makeInvoiceNo, playBeep } from '../lib/format';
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
import { QuickAddProductModal } from '../components/QuickAddProductModal';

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
  const [discount, setDiscount] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('tunai');
  const [paidAmount, setPaidAmount] = useState('');
  const [note, setNote] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  const [paymentSheetOpen, setPaymentSheetOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [unknownBarcode, setUnknownBarcode] = useState<string | null>(null);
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
    setProducts(p);
    setBarcodes(b);
    setProductUnits(pu);
    setUnits(u);
    setCategories(c);
    setCustomers(cust);
    setStockMap(stocks);
  };

  useEffect(() => {
    loadData();
  }, []);

  const unitMap = new Map(units.map((u) => [u.id, u]));
  const selectedCustomer = customers.find((c) => c.id === customerId);
  const useWholesale = selectedCustomer && selectedCustomer.type !== 'umum';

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
        {
          product,
          unitId,
          unitName,
          factorToBase: factor,
          qty: qtyAdd,
          sellPrice: getPriceForProduct(product, factor),
        },
      ];
    });
  };

  const handleScan = (code: string) => {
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
    setFeedback({ type: 'error', message: `Barcode "${code}" belum terdaftar.` });
    setUnknownBarcode(code);
  };

  const handleCustomerChange = (newId: string) => {
    setCustomerId(newId);
    const cust = customers.find((c) => c.id === newId);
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
    paymentMethod === 'tunai'
      ? Number(paidAmount) || 0
      : paymentMethod === 'kasbon'
      ? 0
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
      setFeedback({
        type: 'error',
        message: `Stok tidak cukup untuk ${stockIssues[0].product.name}. Hubungi Pemilik.`,
      });
      setPaymentSheetOpen(false);
      return;
    }
    if (paymentMethod === 'tunai' && paidNum < total) {
      setFeedback({ type: 'error', message: 'Jumlah bayar tunai kurang dari total.' });
      return;
    }

    setSubmitting(true);
    try {
      const invoiceNo = makeInvoiceNo('INV');
      const sale = await recordSale({
        invoiceNo,
        customerId,
        discount,
        paymentMethod,
        paidAmount: paidNum,
        note,
        userId: user.id,
        items: cart.map((l) => ({
          productId: l.product.id,
          unitId: l.unitId,
          qty: l.qty,
          sellPrice: l.sellPrice,
        })),
      });

      playBeep('success');
      setPaymentSheetOpen(false);
      setReceiptSale({
        sale,
        lines: [...cart],
        customerName: selectedCustomer?.name ?? 'Pelanggan Umum',
      });
      setCart([]);
      setDiscount(0);
      setPaidAmount('');
      setNote('');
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
      ? products
          .filter(
            (p) =>
              p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
              p.sku.toLowerCase().includes(searchQuery.toLowerCase())
          )
          .slice(0, 6)
      : [];

  return (
    <div className={`space-y-4 ${cart.length > 0 ? 'pb-20' : ''}`}>
      {/* Scanner & Search Card */}
      <div className="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.05)] border border-stone-100 p-3.5 space-y-2.5">
        <Scanner onScan={handleScan} feedback={feedback} />

        <div className="relative">
          <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400">
            <Icon name="search" className="w-4 h-4" />
          </span>
          <input
            type="text"
            value={searchQuery}
            onInput={(e) => setSearchQuery((e.target as HTMLInputElement).value)}
            placeholder="Cari manual nama barang atau SKU..."
            className="w-full min-h-[44px] pl-10 pr-3 rounded-xl bg-stone-50 border border-stone-200 text-sm focus:bg-white focus:outline-none focus:border-amber-600"
          />
          {searchResults.length > 0 && (
            <div className="absolute z-20 left-0 right-0 mt-1.5 bg-white border border-stone-200 rounded-2xl shadow-xl divide-y divide-stone-100 max-h-60 overflow-y-auto">
              {searchResults.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    addProductToCart(p, p.base_unit_id, 1);
                    playBeep('success');
                    setSearchQuery('');
                  }}
                  className="w-full px-4 py-3 text-left active:bg-amber-50 flex items-center justify-between cursor-pointer"
                >
                  <div className="min-w-0 pr-2">
                    <div className="text-sm font-semibold text-stone-900 truncate">{p.name}</div>
                    <div className="text-[11px] text-stone-500">
                      Stok: {formatQty(stockMap[p.id] ?? 0)} {unitMap.get(p.base_unit_id)?.name}
                    </div>
                  </div>
                  <div className="text-sm font-bold text-amber-700 shrink-0">
                    {formatRupiah(p.sell_price)}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Pelanggan Selector */}
      <div className="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.05)] border border-stone-100 px-3.5 py-2.5 flex items-center justify-between gap-3">
        <span className="text-xs font-semibold text-stone-500 shrink-0">Pelanggan</span>
        <select
          value={customerId}
          onChange={(e) => handleCustomerChange((e.target as HTMLSelectElement).value)}
          className="flex-1 min-h-[40px] px-2.5 rounded-xl bg-stone-50 border border-stone-200 text-sm font-semibold text-stone-800"
        >
          {customers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.type})
            </option>
          ))}
        </select>
      </div>

      {/* Keranjang */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-sm font-bold text-stone-800">
            Keranjang Belanja ({cart.length})
          </h2>
          {cart.length > 0 && (
            <button
              type="button"
              onClick={() => setCart([])}
              className="text-xs font-semibold text-rose-600 cursor-pointer"
            >
              Kosongkan
            </button>
          )}
        </div>

        {cart.length === 0 ? (
          <div className="bg-white rounded-2xl border border-stone-100 p-8 text-center text-stone-400 text-sm">
            Scan barcode atau cari barang untuk mulai transaksi.
          </div>
        ) : (
          cart.map((line, idx) => {
            const avail = stockMap[line.product.id] ?? 0;
            const overStock = line.qty * line.factorToBase > avail;
            return (
              <div
                key={`${line.product.id}-${line.unitId}`}
                className="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.05)] border border-stone-100 p-3.5 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-stone-900 leading-snug">
                      {line.product.name}
                    </div>
                    <div className="text-xs text-stone-500 mt-0.5">
                      {formatRupiah(line.sellPrice)} / {line.unitName} | Stok: {formatQty(avail)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCart((prev) => prev.filter((_, i) => i !== idx))}
                    className="w-8 h-8 rounded-full text-stone-400 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center shrink-0 cursor-pointer"
                    aria-label="Hapus"
                  >
                    <Icon name="trash" className="w-4 h-4" />
                  </button>
                </div>

                {overStock && (
                  <div className="text-xs font-semibold text-rose-600 bg-rose-50 px-2.5 py-1 rounded-lg">
                    Stok tidak cukup ({owner ? 'Pemilik dapat lanjut' : 'Diblokir untuk staf'})
                  </div>
                )}

                <div className="flex items-center justify-between pt-1">
                  <div className="inline-flex items-center rounded-full bg-stone-100 p-1 gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setCart((prev) =>
                          prev
                            .map((item, i) =>
                              i === idx ? { ...item, qty: Number((item.qty - 1).toFixed(3)) } : item
                            )
                            .filter((item) => item.qty > 0)
                        )
                      }
                      className="w-9 h-9 rounded-full bg-white shadow-sm flex items-center justify-center text-stone-700 active:scale-95 cursor-pointer"
                      aria-label="Kurangi"
                    >
                      <Icon name="minus" className="w-4 h-4" />
                    </button>
                    <input
                      type="number"
                      step="any"
                      min="0.01"
                      value={line.qty}
                      onInput={(e) => {
                        const val = parseFloat((e.target as HTMLInputElement).value);
                        if (isNaN(val) || val <= 0) return;
                        setCart((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, qty: val } : item))
                        );
                      }}
                      className="w-14 text-center font-bold text-sm bg-transparent focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setCart((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, qty: Number((item.qty + 1).toFixed(3)) } : item
                          )
                        )
                      }
                      className="w-9 h-9 rounded-full bg-amber-700 text-white shadow-sm flex items-center justify-center active:scale-95 cursor-pointer"
                      aria-label="Tambah"
                    >
                      <Icon name="plus" className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="text-right font-extrabold text-base text-stone-900">
                    {formatRupiah(line.qty * line.sellPrice)}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Bar Checkout Melayang di Atas Bottom Nav */}
      {cart.length > 0 && (
        <div className="fixed bottom-[64px] left-1/2 -translate-x-1/2 w-full max-w-[440px] z-20 px-4 pb-2 no-print">
          <div className="bg-stone-900 text-white rounded-2xl px-4 py-3 shadow-xl flex items-center justify-between gap-3">
            <div>
              <div className="text-[11px] text-stone-300">
                Total ({cart.length} item)
              </div>
              <div className="text-lg font-extrabold tracking-tight">{formatRupiah(total)}</div>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!paidAmount) setPaidAmount(String(total));
                setPaymentSheetOpen(true);
              }}
              className="min-h-[44px] px-6 rounded-xl bg-emerald-500 hover:bg-emerald-600 active:scale-95 text-white font-bold text-sm cursor-pointer transition"
            >
              Bayar
            </button>
          </div>
        </div>
      )}

      {/* Bottom Sheet Pembayaran */}
      {paymentSheetOpen && (
        <div className="fixed inset-0 z-50 bg-stone-900/60 flex items-end justify-center">
          <div className="bg-white rounded-t-3xl w-full max-w-[440px] shadow-2xl p-5 space-y-4 max-h-[90dvh] overflow-y-auto">
            <div className="w-10 h-1 bg-stone-300 rounded-full mx-auto" />
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-stone-900">Pembayaran</h3>
              <button
                type="button"
                onClick={() => setPaymentSheetOpen(false)}
                className="w-9 h-9 rounded-full bg-stone-100 flex items-center justify-center text-stone-500 cursor-pointer"
              >
                <Icon name="close" className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-stone-50 rounded-2xl p-3.5 space-y-2 text-sm">
              <div className="flex justify-between text-stone-600">
                <span>Subtotal</span>
                <span className="font-semibold">{formatRupiah(subtotal)}</span>
              </div>
              <div className="flex items-center justify-between gap-2 text-stone-600">
                <span>Diskon (Rp)</span>
                <input
                  type="number"
                  min={0}
                  value={discount}
                  onInput={(e) => setDiscount(Math.max(0, Number((e.target as HTMLInputElement).value) || 0))}
                  className="w-28 min-h-[38px] px-2.5 rounded-xl bg-white border border-stone-200 text-right font-semibold"
                />
              </div>
              <div className="flex justify-between text-lg font-extrabold text-stone-900 pt-2 border-t border-stone-200">
                <span>Total Bayar</span>
                <span className="text-amber-700">{formatRupiah(total)}</span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wide text-stone-500 mb-2">
                Metode Pembayaran
              </label>
              <div className="grid grid-cols-4 gap-2">
                {(['tunai', 'qris', 'transfer', 'kasbon'] as PaymentMethod[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPaymentMethod(m)}
                    className={`min-h-[44px] rounded-xl text-xs font-bold uppercase cursor-pointer transition ${
                      paymentMethod === m
                        ? 'bg-amber-700 text-white shadow-sm'
                        : 'bg-stone-100 text-stone-700'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            {paymentMethod === 'tunai' && (
              <div className="space-y-2">
                <label className="block text-xs font-bold uppercase tracking-wide text-stone-500">
                  Uang Diterima (Rp)
                </label>
                <input
                  type="number"
                  min={0}
                  value={paidAmount}
                  onInput={(e) => setPaidAmount((e.target as HTMLInputElement).value)}
                  className="w-full min-h-[48px] px-3.5 rounded-2xl border border-stone-300 text-lg font-bold text-right"
                />
                <div className="flex gap-1.5 flex-wrap">
                  {[total, 20000, 50000, 100000].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setPaidAmount(String(preset))}
                      className="px-3 py-1.5 rounded-full bg-stone-100 text-xs font-semibold text-stone-700 cursor-pointer"
                    >
                      {preset === total ? 'Uang Pas' : formatRupiah(preset)}
                    </button>
                  ))}
                </div>
                <div className="flex justify-between text-sm font-bold text-emerald-700 pt-1">
                  <span>Kembalian</span>
                  <span>{formatRupiah(change)}</span>
                </div>
              </div>
            )}

            <input
              type="text"
              value={note}
              onInput={(e) => setNote((e.target as HTMLInputElement).value)}
              placeholder="Catatan transaksi (opsional)"
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-stone-50 border border-stone-200 text-sm"
            />

            <button
              type="button"
              disabled={submitting}
              onClick={handleCheckout}
              className="w-full min-h-[52px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] disabled:bg-stone-300 text-white font-bold text-base cursor-pointer transition"
            >
              {submitting ? 'Menyimpan...' : 'Selesaikan Pembayaran'}
            </button>
          </div>
        </div>
      )}

      <QuickAddProductModal
        open={unknownBarcode !== null}
        barcode={unknownBarcode ?? ''}
        categories={categories}
        units={units}
        onClose={() => setUnknownBarcode(null)}
        onCreated={async (prod, unitId) => {
          setUnknownBarcode(null);
          await loadData();
          addProductToCart(prod, unitId, 1);
          playBeep('success');
          setFeedback({ type: 'success', message: `Barang baru ditambahkan: ${prod.name}` });
        }}
      />

      {/* Bottom Sheet Struk */}
      {receiptSale && (
        <div className="fixed inset-0 z-50 bg-stone-900/60 flex items-end sm:items-center justify-center">
          <div className="bg-white rounded-t-3xl sm:rounded-2xl w-full max-w-[440px] shadow-2xl overflow-hidden max-h-[90dvh] overflow-y-auto">
            <div className="p-5 space-y-3 text-sm font-mono">
              <div className="w-10 h-1 bg-stone-300 rounded-full mx-auto mb-2 no-print" />
              <div className="text-center border-b border-dashed border-stone-300 pb-3">
                <div className="font-bold text-base text-stone-900">SERBA BAKING MITARASA</div>
                <div className="text-xs text-stone-500">{receiptSale.sale.invoice_no}</div>
                <div className="text-xs text-stone-500">{formatDateTime(receiptSale.sale.sold_at)}</div>
                <div className="text-xs text-stone-500">Pelanggan: {receiptSale.customerName}</div>
              </div>

              <div className="space-y-1.5 border-b border-dashed border-stone-300 pb-3">
                {receiptSale.lines.map((l, i) => (
                  <div key={i} className="flex justify-between gap-2">
                    <div>
                      <div className="font-semibold text-stone-900">{l.product.name}</div>
                      <div className="text-xs text-stone-500">
                        {formatQty(l.qty)} {l.unitName} x {formatRupiah(l.sellPrice)}
                      </div>
                    </div>
                    <div className="font-semibold">{formatRupiah(l.qty * l.sellPrice)}</div>
                  </div>
                ))}
              </div>

              <div className="space-y-1">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span>{formatRupiah(receiptSale.sale.subtotal)}</span>
                </div>
                {receiptSale.sale.discount > 0 && (
                  <div className="flex justify-between">
                    <span>Diskon</span>
                    <span>-{formatRupiah(receiptSale.sale.discount)}</span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-base">
                  <span>Total</span>
                  <span>{formatRupiah(receiptSale.sale.total)}</span>
                </div>
                <div className="flex justify-between text-xs text-stone-600">
                  <span>Bayar ({receiptSale.sale.payment_method.toUpperCase()})</span>
                  <span>{formatRupiah(receiptSale.sale.paid_amount)}</span>
                </div>
                <div className="flex justify-between text-xs text-stone-600">
                  <span>Kembali</span>
                  <span>{formatRupiah(receiptSale.sale.change_amount)}</span>
                </div>
              </div>

              <div className="text-center text-xs text-stone-500 pt-2 border-t border-dashed border-stone-300">
                Terima kasih telah berbelanja di Serba Baking Mitarasa
              </div>
            </div>

            <div className="px-5 py-4 bg-stone-50 border-t border-stone-100 flex gap-2 no-print">
              <button
                type="button"
                onClick={() => setReceiptSale(null)}
                className="flex-1 min-h-[48px] rounded-2xl border border-stone-300 font-semibold text-sm text-stone-700 cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 min-h-[48px] rounded-2xl bg-amber-700 text-white font-semibold text-sm flex items-center justify-center gap-1.5 cursor-pointer"
              >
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
