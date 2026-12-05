import { useEffect, useState } from 'preact/hooks';
import { db } from '../lib/db';
import { formatDateTimeFull, formatQty, formatRupiah } from '../lib/format';
import type { AuditLog, Product, Sale, StockMovement, Unit, User } from '../types/models';
import { Icon } from '../components/Icon';
import { Scanner } from '../components/Scanner';

type RiwayatFilter = 'all' | 'sale' | 'in' | 'adjust' | 'admin';

interface RiwayatItem {
  id: string;
  type: 'sale' | 'in' | 'adjust' | 'admin';
  title: string;
  subtitle: string;
  qtyText: string;
  actorName: string;
  timestamp: string;
  note?: string;
}

export function RiwayatPage() {
  const [items, setItems] = useState<RiwayatItem[]>([]);
  const [filter, setFilter] = useState<RiwayatFilter>('all');
  const [search, setSearch] = useState('');
  const [scanning, setScanning] = useState(false);
  const [loading, setLoading] = useState(true);

  const handleScanBarcode = async (rawCode: string) => {
    const code = rawCode.trim();
    if (!code) return;
    const bc = await db.product_barcodes.where('barcode').equals(code).first();
    const prod = bc ? await db.products.get(bc.product_id) : undefined;
    setSearch(prod?.name ?? code);
    setScanning(false);
  };

  const loadData = async () => {
    setLoading(true);
    const [movs, audits, prods, units, users, sales] = await Promise.all([
      db.stock_movements.orderBy('created_at').reverse().toArray(),
      db.audit_logs.orderBy('created_at').reverse().toArray(),
      db.products.toArray(),
      db.units.toArray(),
      db.users.toArray(),
      db.sales.orderBy('sold_at').reverse().toArray(),
    ]);

    const prodMap = new Map<string, Product>(prods.map((p) => [p.id, p]));
    const unitMap = new Map<string, Unit>(units.map((u) => [u.id, u]));
    const userMap = new Map<string, User>(users.map((u) => [u.id, u]));
    const saleMap = new Map<string, Sale>(sales.map((s) => [s.id, s]));

    const mappedMovs: RiwayatItem[] = movs.map((m: StockMovement) => {
      const prod = prodMap.get(m.product_id);
      const unitName = prod ? unitMap.get(prod.base_unit_id)?.name ?? 'pcs' : 'pcs';
      const actor = userMap.get(m.created_by)?.name ?? 'Admin / Petugas';
      const isSale = m.type === 'out' || (m.qty_base < 0 && m.ref_type === 'sale');
      const isIn = m.type === 'in' || (m.qty_base > 0 && m.ref_type === 'receive');
      const itemType: 'sale' | 'in' | 'adjust' = isSale ? 'sale' : isIn ? 'in' : 'adjust';

      let subtitle = prod?.sku ?? '';
      if (isSale && m.ref_id) {
        const s = saleMap.get(m.ref_id);
        if (s) subtitle = `${s.invoice_no} | ${formatRupiah(s.total)}`;
      }

      const sign = m.qty_base > 0 ? '+' : '';
      let qtyText = `${sign}${formatQty(m.qty_base)} ${unitName}`;
      if (m.ref_type === 'kehilangan' && m.resolved === false) {
        qtyText = `-${formatQty(m.reported_qty ?? 0)} ${unitName} (Menunggu)`;
      } else if (m.ref_type === 'quick_audit') {
        qtyText = 'Sesuai';
      }
      return {
        id: `mov-${m.id}`,
        type: itemType,
        title: prod?.name ?? 'Produk',
        subtitle,
        qtyText,
        actorName: actor,
        timestamp: m.created_at,
        note: m.reason,
      };
    });

    const mappedAudits: RiwayatItem[] = audits.map((a: AuditLog) => {
      const actor = userMap.get(a.user_id)?.name ?? 'Admin / Petugas';
      return {
        id: `aud-${a.id}`,
        type: 'admin',
        title: `${a.action.toUpperCase()} — ${a.entity}`,
        subtitle: '',
        qtyText: 'Admin',
        actorName: actor,
        timestamp: a.created_at,
        note: a.detail,
      };
    });

    const merged = [...mappedMovs, ...mappedAudits].sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
    setItems(merged);
    setLoading(false);
  };

  useEffect(() => {
    loadData();
    const onSynced = () => { loadData(); };
    window.addEventListener('serbabaking:synced', onSynced);
    return () => window.removeEventListener('serbabaking:synced', onSynced);
  }, []);

  const q = search.trim().toLowerCase();
  const filtered = items.filter((item) => {
    if (filter !== 'all' && item.type !== filter) return false;
    if (!q) return true;
    return (
      item.title.toLowerCase().includes(q) ||
      item.subtitle.toLowerCase().includes(q) ||
      item.actorName.toLowerCase().includes(q) ||
      (item.note ?? '').toLowerCase().includes(q)
    );
  });

  const FILTERS: Array<[RiwayatFilter, string]> = [
    ['all', 'Semua'],
    ['sale', 'Barang Keluar'],
    ['in', 'Barang Masuk'],
    ['adjust', 'Koreksi / Opname'],
    ['admin', 'Aktivitas Admin'],
  ];

  return (
    <div className="space-y-4">
      {/* Search + Barcode Scan */}
      <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-20 bg-[#F4F5F7]/95 backdrop-blur-sm -mx-4 px-4 py-2 space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400">
              <Icon name="search" className="w-4 h-4" />
            </span>
            <input
              type="search"
              value={search}
              onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
              placeholder="Cari barang, faktur, pelaku, atau scan barcode..."
              className="w-full min-h-[50px] pl-10 pr-3 rounded-2xl bg-white border border-stone-200 text-sm font-medium text-stone-900 shadow-sm focus:outline-none focus:border-amber-600 focus:ring-2 focus:ring-amber-100"
            />
          </div>
          <button
            type="button"
            onClick={() => setScanning((v) => !v)}
            aria-label="Scan Barcode"
            title="Scan Barcode"
            className={`w-[54px] h-[50px] rounded-2xl flex items-center justify-center shrink-0 cursor-pointer transition active:scale-95 shadow-sm ${
              scanning ? 'bg-rose-600 text-white' : 'text-white'
            }`}
            style={scanning ? undefined : { background: 'linear-gradient(135deg,#92400e,#b45309)' }}
          >
            <Icon name={scanning ? 'close' : 'barcode'} className="w-6 h-6" />
          </button>
        </div>

        {scanning && (
          <div className="bg-white rounded-2xl border border-stone-200 shadow-sm p-3">
            <Scanner autoStartCamera onScan={handleScanBarcode} placeholder="Scan barcode untuk filter riwayat barang..." />
          </div>
        )}
      </div>

      {/* Filter Chips */}
      <div className="flex gap-2 no-scrollbar overflow-x-auto pb-1">
        {FILTERS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`shrink-0 min-h-[36px] px-4 rounded-full text-xs font-bold cursor-pointer transition ${
              filter === key
                ? 'bg-amber-700 text-white shadow-sm'
                : 'bg-white border border-stone-200 text-stone-600'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* List */}
      {loading ? (
        <div className="bg-white rounded-2xl p-8 text-center text-sm text-stone-400">
          Memuat riwayat...
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-stone-100 p-8 text-center text-sm text-stone-400">
          Belum ada riwayat aktivitas.
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((item) => {
            const badgeClass =
              item.type === 'sale'
                ? 'bg-amber-100 text-amber-800'
                : item.type === 'in'
                ? 'bg-emerald-100 text-emerald-800'
                : item.type === 'admin'
                ? 'bg-purple-100 text-purple-800'
                : 'bg-blue-100 text-blue-800';
            const badgeLabel =
              item.type === 'sale'
                ? 'Barang Keluar'
                : item.type === 'in'
                ? 'Barang Masuk'
                : item.type === 'admin'
                ? 'Aktivitas Admin'
                : 'Koreksi / Opname';

            return (
              <div
                key={item.id}
                className="bg-white rounded-2xl border border-stone-100 p-3.5 shadow-[0_1px_3px_rgba(0,0,0,0.05)] space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full ${badgeClass}`}>
                      {badgeLabel}
                    </span>
                    <div className="font-bold text-sm text-stone-900 truncate mt-1">
                      {item.title}
                    </div>
                    {item.subtitle && (
                      <div className="text-[11px] text-stone-500 font-mono">{item.subtitle}</div>
                    )}
                  </div>
                  <div
                    className={`text-sm font-extrabold shrink-0 ${
                      item.type === 'in'
                        ? 'text-emerald-700'
                        : item.type === 'sale'
                        ? 'text-amber-700'
                        : item.type === 'admin'
                        ? 'text-purple-700'
                        : 'text-blue-700'
                    }`}
                  >
                    {item.qtyText}
                  </div>
                </div>

                {item.note && (
                  <div className="text-xs text-stone-600 bg-stone-50 rounded-xl px-3 py-1.5">
                    {item.note}
                  </div>
                )}

                <div className="flex items-center justify-between text-[11px] text-stone-500 pt-1 border-t border-stone-100">
                  <span>
                    Pelaku: <strong className="text-stone-800">{item.actorName}</strong>
                  </span>
                  <span className="font-mono">{formatDateTimeFull(item.timestamp)}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
