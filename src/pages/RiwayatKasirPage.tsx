import { useEffect, useState } from 'preact/hooks';
import { db } from '../lib/db';
import { deleteSale } from '../lib/ledger';
import { fullSync } from '../lib/sync';
import { formatDateTimeFull, formatQty, formatRupiah, playBeep } from '../lib/format';
import type { Customer, Product, Sale, SaleItem, Unit, User } from '../types/models';
import { isOwner } from '../stores/auth';
import { Icon } from '../components/Icon';
import { buildReceiptText, printReceiptBluetooth } from '../lib/receipt-printer';

interface RiwayatKasirPageProps {
  user: User;
  adminMode?: boolean;
}

interface SaleCardData {
  sale: Sale;
  items: Array<{
    item: SaleItem;
    productName: string;
    unitName: string;
  }>;
  customerName: string;
  cashierName: string;
}

export function RiwayatKasirPage({ user, adminMode = false }: RiwayatKasirPageProps) {
  const canManage = adminMode && isOwner(user);
  const [rows, setRows] = useState<SaleCardData[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState<Sale | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const loadData = async () => {
    setLoading(true);
    await db.users.put(user);
    const [sales, saleItems, customers, products, units, users] = await Promise.all([
      db.sales.orderBy('sold_at').reverse().toArray(),
      db.sale_items.toArray(),
      db.customers.toArray(),
      db.products.toArray(),
      db.units.toArray(),
      db.users.toArray(),
    ]);

    const custMap = new Map<string, Customer>(customers.map((c) => [c.id, c]));
    const prodMap = new Map<string, Product>(products.map((p) => [p.id, p]));
    const unitMap = new Map<string, Unit>(units.map((u) => [u.id, u]));
    const userMap = new Map<string, User>(users.map((u) => [u.id, u]));
    userMap.set(user.id, user);

    const itemsBySale = new Map<string, SaleItem[]>();
    for (const si of saleItems) {
      const list = itemsBySale.get(si.sale_id) ?? [];
      list.push(si);
      itemsBySale.set(si.sale_id, list);
    }

    const mapped: SaleCardData[] = sales.map((sale) => {
      const items = (itemsBySale.get(sale.id) ?? []).map((item) => ({
        item,
        productName: prodMap.get(item.product_id)?.name ?? 'Produk',
        unitName: unitMap.get(item.unit_id)?.name ?? 'pcs',
      }));
      const cashier = userMap.get(sale.created_by);
      return {
        sale,
        items,
        customerName: (sale.customer_id ? custMap.get(sale.customer_id)?.name : undefined) ?? 'Pelanggan Umum',
        cashierName: cashier ? cashier.name : 'Kasir / Admin',
      };
    });

    setRows(mapped);
    setLoading(false);
  };

  useEffect(() => {
    loadData();
    const onSynced = () => { loadData(); };
    window.addEventListener('serbabaking:synced', onSynced);
    return () => window.removeEventListener('serbabaking:synced', onSynced);
  }, []);

  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(null), 3500);
    return () => clearTimeout(t);
  }, [feedback]);

  const handleConfirmDelete = async (e: Event) => {
    e.preventDefault();
    if (!deleteTarget || !canManage) return;
    setSubmitting(true);
    try {
      await deleteSale({
        saleId: deleteTarget.id,
        userId: user.id,
        reason: deleteReason.trim() || 'Dihapus Admin',
      });
      playBeep('success');
      setFeedback({
        type: 'success',
        message: `Transaksi ${deleteTarget.invoice_no} dihapus, stok dikembalikan & tercatat di Riwayat Aktivitas.`,
      });
      setDeleteTarget(null);
      setDeleteReason('');
      await loadData();
      if (navigator.onLine) {
        fullSync({ push: true }).catch(() => {});
      }
    } catch {
      playBeep('error');
      setFeedback({ type: 'error', message: 'Gagal menghapus transaksi kasir.' });
    } finally {
      setSubmitting(false);
    }
  };

  const q = search.trim().toLowerCase();
  const filtered = rows.filter((r) => {
    if (!q) return true;
    return (
      r.sale.invoice_no.toLowerCase().includes(q) ||
      r.customerName.toLowerCase().includes(q) ||
      r.cashierName.toLowerCase().includes(q) ||
      r.items.some((x) => x.productName.toLowerCase().includes(q))
    );
  });

  const payLabel = (m: string) =>
    m === 'tunai' ? 'Tunai' : m === 'qris' ? 'QRIS' : m === 'transfer' ? 'Transfer' : 'Kasbon';

  return (
    <div class="space-y-4 pb-6">
      {feedback && (
        <div
          class={`rounded-2xl px-4 py-3 text-sm font-semibold flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-green-50 border border-green-200 text-green-800'
              : 'bg-rose-50 border border-rose-200 text-rose-800'
          }`}
        >
          <Icon name={feedback.type === 'success' ? 'check' : 'alert'} className="w-4 h-4 shrink-0" />
          <span>{feedback.message}</span>
        </div>
      )}

      <div class="space-y-2">
        <div class="px-1">
          <h2 class="text-sm font-bold text-stone-800">
            {canManage ? 'Kelola Riwayat Kasir' : 'Riwayat Kasir'} ({filtered.length})
          </h2>
          <p class="text-[11px] text-stone-400">
            {canManage
              ? 'Admin dapat menghapus transaksi yang salah (stok otomatis kembali & tercatat di Riwayat Aktivitas)'
              : 'Daftar transaksi penjualan dari kasir'}
          </p>
        </div>
        <div class="relative">
          <span class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400">
            <Icon name="search" className="w-4 h-4" />
          </span>
          <input
            type="search"
            value={search}
            onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
            placeholder="Cari no. struk, pelanggan, barang, atau kasir..."
            class="w-full min-h-[44px] pl-10 pr-4 rounded-2xl bg-white border border-stone-200 text-sm focus:outline-none focus:border-amber-600"
          />
        </div>
      </div>

      {loading ? (
        <div class="text-center py-12 text-stone-400 text-sm">Memuat riwayat kasir...</div>
      ) : filtered.length === 0 ? (
        <div class="bg-white rounded-2xl border border-stone-100 p-8 text-center text-stone-400 text-sm">
          Belum ada transaksi kasir.
        </div>
      ) : (
        <div class="space-y-3">
          {filtered.map(({ sale, items, customerName, cashierName }) => (
            <div
              key={sale.id}
              class="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.05)] border border-stone-100 p-4 space-y-2.5"
            >
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <div class="flex items-center gap-1.5 flex-wrap mb-1">
                    <span class="text-[11px] font-mono font-bold text-stone-700 bg-stone-100 px-2 py-0.5 rounded-full">
                      {sale.invoice_no}
                    </span>
                    <span
                      class={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        sale.status === 'void'
                          ? 'bg-rose-100 text-rose-700'
                          : sale.payment_method === 'kasbon'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-emerald-100 text-emerald-700'
                      }`}
                    >
                      {sale.status === 'void' ? 'Dibatalkan' : payLabel(sale.payment_method)}
                    </span>
                  </div>
                  <div class="text-xs font-semibold text-stone-800">
                    Pelanggan: {customerName}
                  </div>
                  <div class="text-[11px] text-stone-500 mt-0.5">
                    {formatDateTimeFull(sale.sold_at)} &bull; Kasir: <strong class="text-stone-700">{cashierName}</strong>
                  </div>
                </div>

                <div class="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      const text = buildReceiptText({
                        headerTitle: 'SERBA BAKING MITARASA',
                        dateText: formatDateTimeFull(sale.sold_at),
                        invoiceNo: sale.invoice_no,
                        cashierName,
                        customerName,
                        items: items.map((r) => ({
                          name: r.productName,
                          qtyText: `${formatQty(Number(r.item.qty) || 0)} ${r.unitName}`,
                          unitPriceText: formatRupiah(Number(r.item.sell_price) || 0),
                          subtotalText: formatRupiah((Number(r.item.qty) || 0) * (Number(r.item.sell_price) || 0)),
                        })),
                        totalText: formatRupiah(sale.total),
                        paymentLabel: `Bayar (${sale.payment_method.toUpperCase()})`,
                        paidText: formatRupiah(sale.paid_amount),
                        changeText: formatRupiah(sale.change_amount),
                        note: sale.note,
                        footerNote: 'Terima kasih atas kunjungannya!',
                        paperSize: '58mm',
                      });
                      printReceiptBluetooth(text).catch((err) =>
                        alert((err as Error)?.message || 'Gagal cetak ulang struk.')
                      );
                    }}
                    class="w-9 h-9 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition"
                    title="Cetak Ulang Struk"
                    aria-label="Cetak Ulang Struk"
                  >
                    <Icon name="printer" className="w-4 h-4" />
                  </button>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteTarget(sale);
                        setDeleteReason('');
                      }}
                      class="w-9 h-9 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition"
                      title="Hapus Transaksi"
                      aria-label="Hapus Transaksi"
                    >
                      <Icon name="trash" className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              <div class="rounded-xl bg-stone-50 border border-stone-100 px-3 py-2 space-y-1 text-xs">
                {items.map((row) => {
                  const qtyNum = Number(row.item.qty) || 0;
                  const rawPrice = Number(
                    row.item.sell_price ??
                      (row.item as unknown as { price?: number; unit_price?: number }).price ??
                      (row.item as unknown as { price?: number; unit_price?: number }).unit_price
                  );
                  const unitPrice = Number.isFinite(rawPrice)
                    ? rawPrice
                    : items.length === 1 && qtyNum > 0
                      ? (Number(sale.subtotal) || Number(sale.total) || 0) / qtyNum
                      : 0;
                  return (
                    <div key={row.item.id} class="flex items-center justify-between gap-2">
                      <span class="text-stone-700 truncate">
                        {formatQty(qtyNum)} {row.unitName} &times; {row.productName}
                      </span>
                      <span class="font-semibold text-stone-900 shrink-0">
                        {formatRupiah(qtyNum * unitPrice)}
                      </span>
                    </div>
                  );
                })}
                {sale.discount > 0 && (
                  <div class="flex items-center justify-between text-[11px] text-rose-600 pt-1 border-t border-stone-200/70">
                    <span>Diskon</span>
                    <span>-{formatRupiah(sale.discount)}</span>
                  </div>
                )}
              </div>

              <div class="flex items-center justify-between text-xs pt-0.5">
                <span class="text-stone-500 truncate">{sale.note || ''}</span>
                <span class="font-extrabold text-sm text-amber-800 ml-auto">
                  Total: {formatRupiah(sale.total)}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal Konfirmasi Hapus Transaksi (Admin) */}
      {deleteTarget && canManage && (
        <div class="fixed inset-0 z-50 bg-stone-900/60 flex items-end sm:items-center justify-center">
          <form
            onSubmit={handleConfirmDelete}
            class="bg-white rounded-t-3xl sm:rounded-2xl w-full max-w-[440px] shadow-2xl p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] space-y-4"
          >
            <h3 class="text-base font-bold text-stone-900">Hapus Transaksi Kasir</h3>
            <p class="text-xs text-stone-600">
              Transaksi <strong class="font-mono">{deleteTarget.invoice_no}</strong> senilai{' '}
              <strong>{formatRupiah(deleteTarget.total)}</strong> akan dihapus, stok barang otomatis dikembalikan, dan dicatat di <strong>Riwayat Aktivitas</strong>.
            </p>
            <div>
              <label class="block text-xs font-bold text-stone-600 mb-1">Alasan Penghapusan</label>
              <input
                type="text"
                required
                value={deleteReason}
                onInput={(e) => setDeleteReason((e.target as HTMLInputElement).value)}
                placeholder="Misal: Salah input qty / batal beli"
                class="w-full min-h-[44px] px-3 rounded-xl bg-stone-50 border border-stone-200 text-sm"
              />
            </div>
            <div class="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                class="min-h-[48px] rounded-2xl bg-stone-100 font-bold text-sm text-stone-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting}
                class="min-h-[48px] rounded-2xl bg-rose-600 text-white font-bold text-sm cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Menghapus...' : 'Hapus Transaksi'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
