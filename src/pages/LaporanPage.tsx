import { useEffect, useState } from 'preact/hooks';
import { db } from '../lib/db';
import { getAllProductStocks, voidSale } from '../lib/ledger';
import { formatDateTime, formatRupiah } from '../lib/format';
import type { Sale, SaleItem, User } from '../types/models';
import { isOwner } from '../stores/auth';
import { Icon } from '../components/Icon';

interface LaporanPageProps { user: User; }

export function LaporanPage({ user }: LaporanPageProps) {
  const owner = isOwner(user);
  const [sales, setSales] = useState<Sale[]>([]);
  const [saleItems, setSaleItems] = useState<SaleItem[]>([]);
  const [inventoryValue, setInventoryValue] = useState(0);
  const [dateFilter, setDateFilter] = useState(() => new Date().toISOString().slice(0, 10));
  const [voidTarget, setVoidTarget] = useState<Sale | null>(null);
  const [voidReason, setVoidReason] = useState('');

  const loadData = async () => {
    const [allSales, allItems, products, stockMap] = await Promise.all([
      db.sales.orderBy('sold_at').reverse().toArray(),
      db.sale_items.toArray(),
      db.products.filter((p) => p.active).toArray(),
      getAllProductStocks(),
    ]);
    setSales(allSales);
    setSaleItems(allItems);
    const invVal = products.reduce(
      (sum, p) => sum + Math.max(0, stockMap[p.id] ?? 0) * p.buy_price_last, 0
    );
    setInventoryValue(invVal);
  };

  useEffect(() => { loadData(); }, []);

  const filteredSales = sales.filter((s) => dateFilter ? s.sold_at.startsWith(dateFilter) : true);
  const validSales = filteredSales.filter((s) => s.status !== 'void');
  const validSaleIds = new Set(validSales.map((s) => s.id));
  const totalRevenue = validSales.reduce((sum, s) => sum + s.total, 0);
  const totalCogs = saleItems.filter((si) => validSaleIds.has(si.sale_id)).reduce((sum, si) => sum + si.cogs, 0);
  const grossProfit = totalRevenue - totalCogs;

  const handleVoid = async (e: Event) => {
    e.preventDefault();
    if (!voidTarget || !voidReason.trim() || !owner) return;
    await voidSale({ saleId: voidTarget.id, reason: voidReason, userId: user.id });
    setVoidTarget(null);
    setVoidReason('');
    await loadData();
  };

  const payMethodLabel: Record<string, string> = {
    tunai: 'Tunai', qris: 'QRIS', transfer: 'Transfer', kasbon: 'Kasbon',
  };

  return (
    <div className="space-y-4">
      {/* Date Filter */}
      <div className="flex gap-2">
        <input
          type="date" value={dateFilter}
          onInput={(e) => setDateFilter((e.target as HTMLInputElement).value)}
          className="flex-1 min-h-[44px] px-3.5 rounded-2xl bg-white border border-stone-200 text-sm shadow-[0_1px_3px_rgba(0,0,0,0.05)] focus:outline-none"
        />
        {dateFilter && (
          <button type="button" onClick={() => setDateFilter('')}
            className="min-h-[44px] px-4 rounded-2xl bg-white border border-stone-200 text-xs font-semibold text-stone-600 cursor-pointer shadow-[0_1px_3px_rgba(0,0,0,0.05)]">
            Semua
          </button>
        )}
      </div>

      {/* Summary Cards */}
      <div className="rounded-3xl bg-gradient-to-br from-amber-700 to-amber-800 text-white p-5 shadow-md">
        <div className="text-xs font-medium text-amber-100/90 mb-1">Total Penjualan</div>
        <div className="text-3xl font-extrabold">{formatRupiah(totalRevenue)}</div>
        <div className="text-xs text-amber-100/80 mt-0.5">{validSales.length} transaksi valid</div>
        {owner && (
          <div className="mt-3 pt-3 border-t border-white/15 grid grid-cols-2 gap-3">
            <div>
              <div className="text-[11px] text-amber-100/80">Laba Kotor</div>
              <div className="text-sm font-bold text-emerald-200">{formatRupiah(grossProfit)}</div>
              <div className="text-[10px] text-amber-100/60">HPP: {formatRupiah(totalCogs)}</div>
            </div>
            <div>
              <div className="text-[11px] text-amber-100/80">Nilai Persediaan</div>
              <div className="text-sm font-bold">{formatRupiah(inventoryValue)}</div>
              <div className="text-[10px] text-amber-100/60">Harga beli terakhir</div>
            </div>
          </div>
        )}
      </div>

      {/* Transactions List */}
      <div>
        <h2 className="text-sm font-bold text-stone-800 px-1 mb-2">
          Daftar Transaksi ({filteredSales.length})
        </h2>
        <div className="space-y-2">
          {filteredSales.length === 0 ? (
            <div className="bg-white rounded-2xl border border-stone-100 p-8 text-center text-sm text-stone-400">
              Belum ada transaksi pada periode ini.
            </div>
          ) : (
            filteredSales.map((s) => {
              const statusColor = s.status === 'void'
                ? 'bg-rose-100 text-rose-700'
                : s.status === 'debt'
                ? 'bg-amber-100 text-amber-800'
                : 'bg-emerald-100 text-emerald-700';

              return (
                <div key={s.id} className="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.05)] border border-stone-100 px-4 py-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-sm text-stone-900">{s.invoice_no}</span>
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold uppercase ${statusColor}`}>
                          {s.status}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-stone-100 text-stone-600 text-[11px] font-semibold">
                          {payMethodLabel[s.payment_method] || s.payment_method}
                        </span>
                      </div>
                      <div className="text-[11px] text-stone-500 mt-1">{formatDateTime(s.sold_at)}</div>
                      {s.note ? <div className="text-[11px] text-stone-400 mt-0.5">{s.note}</div> : null}
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-extrabold text-base text-stone-900">{formatRupiah(s.total)}</div>
                      {owner && s.status !== 'void' && (
                        <button type="button"
                          onClick={() => { setVoidTarget(s); setVoidReason(''); }}
                          className="mt-1 text-[11px] font-bold text-rose-600 cursor-pointer">
                          Void
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Bottom Sheet Void Confirm */}
      {voidTarget && (
        <div className="fixed inset-0 z-50 bg-stone-900/60 flex items-end justify-center">
          <form onSubmit={handleVoid}
            className="bg-white rounded-t-3xl w-full max-w-[440px] p-5 shadow-2xl space-y-4">
            <div className="w-10 h-1 bg-stone-300 rounded-full mx-auto" />
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-bold text-base text-stone-900">Batalkan Transaksi</h3>
                <p className="text-xs text-stone-500">{voidTarget.invoice_no}</p>
              </div>
              <button type="button" onClick={() => setVoidTarget(null)}
                className="w-9 h-9 rounded-full bg-stone-100 flex items-center justify-center text-stone-500 cursor-pointer">
                <Icon name="close" className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-stone-500 bg-stone-50 rounded-xl p-3">
              Status diubah menjadi VOID dan stok dikembalikan ke buku besar. Tindakan ini tidak bisa dibatalkan.
            </p>
            <input type="text" required value={voidReason}
              onInput={(e) => setVoidReason((e.target as HTMLInputElement).value)}
              placeholder="Alasan pembatalan wajib diisi..." autoFocus
              className="w-full min-h-[48px] px-4 rounded-2xl bg-stone-50 border border-stone-200 text-sm"
            />
            <div className="grid grid-cols-2 gap-2.5 pb-2">
              <button type="button" onClick={() => setVoidTarget(null)}
                className="min-h-[48px] rounded-2xl bg-stone-100 font-bold text-sm text-stone-700 cursor-pointer">
                Batal
              </button>
              <button type="submit"
                className="min-h-[48px] rounded-2xl bg-rose-600 text-white font-bold text-sm cursor-pointer active:scale-[0.99] transition">
                Konfirmasi Void
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
