import { useEffect, useState } from 'preact/hooks';
import { db } from '../lib/db';
import { getAllProductStocks } from '../lib/ledger';
import { daysUntil, formatDate, formatQty, formatRupiah } from '../lib/format';
import type { Product, StockBatch, Unit, User } from '../types/models';
import { isOwner } from '../stores/auth';
import { Icon } from '../components/Icon';

export type NavTab =
  | 'dashboard'
  | 'keluar'
  | 'kasir'
  | 'riwayat-kasir'
  | 'masuk'
  | 'barang'
  | 'kehilangan'
  | 'riwayat'
  | 'admin-barang'
  | 'gudang-master'
  | 'gudang-mutasi'
  | 'gudang-stok'
  | 'gudang-non-supplier'
  | 'gudang-supplier'
  | 'supplier-barang'
  | 'admin-masuk'
  | 'admin-keluar'
  | 'admin-online'
  | 'admin-outlet'
  | 'admin-qris'
  | 'admin-struk'
  | 'admin-kasir'
  | 'admin-riwayat-kasir'
  | 'audit'
  | 'laporan'
  | 'master';

interface DashboardPageProps {
  user: User;
  online: boolean;
  onNavigate: (tab: NavTab) => void;
}

interface LowStockItem {
  product: Product;
  stock: number;
  unitName: string;
}

interface ExpiryAlertItem {
  product: Product;
  batch: StockBatch;
  daysLeft: number;
  unitName: string;
}

export function DashboardPage({ user, onNavigate }: DashboardPageProps) {
  const owner = isOwner(user);
  const [todaySales, setTodaySales] = useState(0);
  const [todayProfit, setTodayProfit] = useState(0);
  const [monthSales, setMonthSales] = useState(0);
  const [unsyncedCount, setUnsyncedCount] = useState(0);
  const [lowStocks, setLowStocks] = useState<LowStockItem[]>([]);
  const [expiryAlerts, setExpiryAlerts] = useState<ExpiryAlertItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      const [products, units, stockMap, batches, sales, saleItems, unsynced] = await Promise.all([
        db.products.filter((p) => p.active).toArray(),
        db.units.toArray(),
        getAllProductStocks(),
        db.stock_batches.filter((b) => b.qty_remaining_base > 0).toArray(),
        db.sales.filter((s) => s.status !== 'void').toArray(),
        db.sale_items.toArray(),
        db.stock_movements.filter((m) => !m.synced).count(),
      ]);

      if (!active) return;

      const unitMap = new Map<string, Unit>(units.map((u) => [u.id, u]));
      const prodMap = new Map<string, Product>(products.map((p) => [p.id, p]));

      const now = new Date();
      const todayPrefix = now.toISOString().slice(0, 10);
      const monthPrefix = now.toISOString().slice(0, 7);

      let tSales = 0;
      let mSales = 0;
      const todaySaleIds = new Set<string>();

      for (const s of sales) {
        if (s.sold_at.startsWith(todayPrefix)) {
          tSales += s.total;
          todaySaleIds.add(s.id);
        }
        if (s.sold_at.startsWith(monthPrefix)) {
          mSales += s.total;
        }
      }

      let todayCogs = 0;
      for (const si of saleItems) {
        if (todaySaleIds.has(si.sale_id)) {
          todayCogs += si.cogs;
        }
      }

      const low: LowStockItem[] = [];
      for (const p of products) {
        const qty = stockMap[p.id] ?? 0;
        if (qty <= p.min_stock) {
          low.push({
            product: p,
            stock: qty,
            unitName: unitMap.get(p.base_unit_id)?.name ?? '',
          });
        }
      }
      low.sort((a, b) => a.stock - b.stock);

      const exp: ExpiryAlertItem[] = [];
      for (const b of batches) {
        const d = daysUntil(b.expiry_date);
        if (d !== null && d <= 30) {
          const p = prodMap.get(b.product_id);
          if (p) {
            exp.push({
              product: p,
              batch: b,
              daysLeft: d,
              unitName: unitMap.get(p.base_unit_id)?.name ?? '',
            });
          }
        }
      }
      exp.sort((a, b) => a.daysLeft - b.daysLeft);

      setTodaySales(tSales);
      setTodayProfit(tSales - todayCogs);
      setMonthSales(mSales);
      setUnsyncedCount(unsynced);
      setLowStocks(low);
      setExpiryAlerts(exp);
      setLoading(false);
    }

    load();
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-40 rounded-3xl bg-stone-200" />
        <div className="grid grid-cols-2 gap-3">
          <div className="h-20 rounded-2xl bg-stone-200" />
          <div className="h-20 rounded-2xl bg-stone-200" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Hero Summary Card */}
      <div className="rounded-3xl bg-gradient-to-br from-amber-700 via-amber-700 to-amber-800 text-white p-5 shadow-md space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-xs font-medium text-amber-100/90">Omzet Hari Ini</div>
            <div className="text-3xl font-extrabold tracking-tight mt-0.5">
              {formatRupiah(todaySales)}
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-white/15 text-[11px] font-semibold text-amber-50">
            Antrean: {unsyncedCount}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 pt-3 border-t border-white/15">
          <div>
            <div className="text-[11px] text-amber-100/80">Omzet Bulan Ini</div>
            <div className="text-sm font-bold mt-0.5">{formatRupiah(monthSales)}</div>
          </div>
          {owner && (
            <div>
              <div className="text-[11px] text-amber-100/80">Laba Kotor Hari Ini</div>
              <div className="text-sm font-bold text-emerald-200 mt-0.5">
                {formatRupiah(todayProfit)}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Menu Aksi Cepat */}
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => onNavigate('keluar')}
          className="bg-white rounded-2xl p-4 shadow-[0_1px_3px_rgba(0,0,0,0.05)] border border-stone-100 flex items-center gap-3 active:scale-[0.98] transition cursor-pointer text-left"
        >
          <div className="w-11 h-11 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
            <Icon name="minus" className="w-6 h-6" />
          </div>
          <div>
            <div className="font-bold text-sm text-stone-900">Barang Keluar</div>
            <div className="text-[11px] text-stone-500">Catat ambil barang</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('masuk')}
          className="bg-white rounded-2xl p-4 shadow-[0_1px_3px_rgba(0,0,0,0.05)] border border-stone-100 flex items-center gap-3 active:scale-[0.98] transition cursor-pointer text-left"
        >
          <div className="w-11 h-11 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
            <Icon name="inbox" className="w-6 h-6" />
          </div>
          <div>
            <div className="font-bold text-sm text-stone-900">Barang Masuk</div>
            <div className="text-[11px] text-stone-500">Terima stok</div>
          </div>
        </button>
      </div>

      {/* Stok Menipis */}
      <section className="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.05)] border border-stone-100 overflow-hidden">
        <div className="px-4 py-3.5 border-b border-stone-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-amber-500" />
            <h2 className="font-bold text-sm text-stone-900">Stok Menipis ({lowStocks.length})</h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('barang')}
            className="text-xs font-semibold text-amber-700 cursor-pointer"
          >
            Lihat Semua
          </button>
        </div>

        <div className="divide-y divide-stone-100">
          {lowStocks.length === 0 ? (
            <div className="p-4 text-xs text-stone-500">Semua stok aman di atas batas minimum.</div>
          ) : (
            lowStocks.slice(0, 5).map((item) => (
              <div key={item.product.id} className="px-4 py-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-sm text-stone-900 truncate">{item.product.name}</div>
                  <div className="text-[11px] text-stone-500">
                    Min: {formatQty(item.product.min_stock)} {item.unitName}
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 text-xs font-bold shrink-0">
                  {formatQty(item.stock)} {item.unitName}
                </span>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Hampir Kadaluarsa */}
      <section className="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.05)] border border-stone-100 overflow-hidden">
        <div className="px-4 py-3.5 border-b border-stone-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-rose-500" />
            <h2 className="font-bold text-sm text-stone-900">
              Hampir Kadaluarsa ({expiryAlerts.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('barang')}
            className="text-xs font-semibold text-amber-700 cursor-pointer"
          >
            Cek Batch
          </button>
        </div>

        <div className="divide-y divide-stone-100">
          {expiryAlerts.length === 0 ? (
            <div className="p-4 text-xs text-stone-500">Tidak ada barang kadaluarsa dalam 30 hari.</div>
          ) : (
            expiryAlerts.slice(0, 5).map((item) => (
              <div key={item.batch.id} className="px-4 py-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-sm text-stone-900 truncate">{item.product.name}</div>
                  <div className="text-[11px] text-stone-500">
                    Batch {item.batch.batch_no} | Sisa {formatQty(item.batch.qty_remaining_base)} {item.unitName}
                  </div>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 ${
                    item.daysLeft <= 0
                      ? 'bg-rose-50 text-rose-700'
                      : 'bg-amber-50 text-amber-800'
                  }`}
                >
                  {item.daysLeft <= 0
                    ? 'Kadaluarsa'
                    : `${item.daysLeft}h (${formatDate(item.batch.expiry_date)})`}
                </span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
