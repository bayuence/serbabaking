import { useEffect, useState } from 'preact/hooks';
import { db } from '../../lib/db';
import { formatDateTimeFull, formatQty } from '../../lib/format';
import type { Product, ProductBarcode, StockMovement, Unit } from '../../types/models';
import { Icon } from '../../components/Icon';

interface MutasiRow {
  id: string;
  tanggal: string;
  jenis: 'Masuk' | 'Keluar';
  barcode: string;
  sku: string;
  nama: string;
  satuan: string;
  qty: number;
  totalPcs: number;
  keterangan: string;
}

export function LogMutasiPage() {
  const [rows, setRows] = useState<MutasiRow[]>([]);
  const [search, setSearch] = useState('');
  const [filterJenis, setFilterJenis] = useState<'all' | 'Masuk' | 'Keluar'>('all');
  const [loading, setLoading] = useState(true);

  const loadData = async () => {
    setLoading(true);
    const [movs, products, barcodes, pUnits, units] = await Promise.all([
      db.stock_movements.orderBy('created_at').reverse().toArray(),
      db.products.toArray(),
      db.product_barcodes.toArray(),
      db.product_units.toArray(),
      db.units.toArray(),
    ]);

    const prodMap = new Map<string, Product>(products.map((p) => [p.id, p]));
    const unitMap = new Map<string, Unit>(units.map((u) => [u.id, u]));
    const bcByProd = new Map<string, ProductBarcode[]>();
    for (const b of barcodes) {
      const list = bcByProd.get(b.product_id) ?? [];
      list.push(b);
      bcByProd.set(b.product_id, list);
    }
    const factorByProd = new Map<string, number>();
    for (const pu of pUnits) {
      if (pu.factor_to_base > 1) factorByProd.set(pu.product_id, pu.factor_to_base);
    }

    const mapped: MutasiRow[] = movs
      .filter((m: StockMovement) => m.qty_base !== 0)
      .map((m: StockMovement) => {
        const prod = prodMap.get(m.product_id);
        const listBc = bcByProd.get(m.product_id) ?? [];
        const bcPcs = listBc.find((b) => b.unit_id === prod?.base_unit_id)?.barcode;
        const bcDus = listBc.find((b) => b.unit_id !== prod?.base_unit_id)?.barcode;
        const baseUnitName = prod ? (unitMap.get(prod.base_unit_id)?.name ?? 'Pcs') : 'Pcs';
        const absPcs = Math.abs(m.qty_base);

        return {
          id: m.id,
          tanggal: m.created_at,
          jenis: m.qty_base > 0 ? 'Masuk' : 'Keluar',
          barcode: bcPcs || bcDus || prod?.sku || '-',
          sku: prod?.sku ?? '-',
          nama: prod?.name ?? 'Produk',
          satuan: baseUnitName,
          qty: absPcs,
          totalPcs: absPcs,
          keterangan: m.reason || '-',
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

  const q = search.trim().toLowerCase();
  const filtered = rows.filter((r) => {
    if (filterJenis !== 'all' && r.jenis !== filterJenis) return false;
    if (!q) return true;
    return (
      r.nama.toLowerCase().includes(q) ||
      r.sku.toLowerCase().includes(q) ||
      r.barcode.toLowerCase().includes(q) ||
      r.keterangan.toLowerCase().includes(q)
    );
  });

  const totalMasuk = filtered.filter((r) => r.jenis === 'Masuk').reduce((s, r) => s + r.totalPcs, 0);
  const totalKeluar = filtered.filter((r) => r.jenis === 'Keluar').reduce((s, r) => s + r.totalPcs, 0);

  return (
    <div class="space-y-4 pb-6">
      <div class="grid grid-cols-3 gap-2">
        <div class="rounded-2xl bg-slate-50 border border-slate-200 p-3">
          <div class="text-[10px] font-semibold text-slate-500">Total Transaksi</div>
          <div class="text-base font-extrabold text-slate-800 mt-0.5">{filtered.length}</div>
        </div>
        <div class="rounded-2xl bg-emerald-50 border border-emerald-200 p-3">
          <div class="text-[10px] font-semibold text-emerald-700">Total Masuk</div>
          <div class="text-base font-extrabold text-emerald-800 mt-0.5">{formatQty(totalMasuk)}</div>
        </div>
        <div class="rounded-2xl bg-amber-50 border border-amber-200 p-3">
          <div class="text-[10px] font-semibold text-amber-700">Total Keluar</div>
          <div class="text-base font-extrabold text-amber-800 mt-0.5">{formatQty(totalKeluar)}</div>
        </div>
      </div>

      <div class="flex gap-2">
        <div class="relative flex-1">
          <span class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400">
            <Icon name="search" className="w-4 h-4" />
          </span>
          <input
            type="search"
            value={search}
            onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
            placeholder="Cari nama, kode, barcode, keterangan..."
            class="w-full min-h-[42px] pl-10 pr-3 rounded-2xl bg-white border border-stone-200 text-sm focus:outline-none focus:border-slate-500"
          />
        </div>
        <select
          value={filterJenis}
          onChange={(e) => setFilterJenis((e.target as HTMLSelectElement).value as 'all' | 'Masuk' | 'Keluar')}
          class="min-h-[42px] px-3 rounded-2xl bg-white border border-stone-200 text-xs font-bold text-stone-700"
        >
          <option value="all">Semua</option>
          <option value="Masuk">Masuk</option>
          <option value="Keluar">Keluar</option>
        </select>
      </div>

      {loading ? (
        <div class="text-center py-12 text-stone-400 text-sm">Memuat log mutasi...</div>
      ) : filtered.length === 0 ? (
        <div class="bg-white rounded-2xl border border-stone-100 p-8 text-center text-stone-400 text-sm">
          Belum ada log mutasi barang.
        </div>
      ) : (
        <div class="space-y-2.5">
          {filtered.map((r) => (
            <div key={r.id} class="bg-white rounded-2xl border border-stone-100 shadow-[0_1px_3px_rgba(0,0,0,0.05)] p-3.5 space-y-1.5">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <div class="flex items-center gap-1.5 mb-0.5">
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        r.jenis === 'Masuk'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {r.jenis}
                    </span>
                    <span class="text-[10px] font-mono text-stone-400">{r.sku}</span>
                  </div>
                  <div class="font-bold text-sm text-stone-900 truncate">{r.nama}</div>
                  <div class="text-[11px] text-stone-400 font-mono">
                    {formatDateTimeFull(r.tanggal)} &bull; {r.barcode}
                  </div>
                </div>
                <div class="text-right shrink-0">
                  <div class={`text-sm font-extrabold ${r.jenis === 'Masuk' ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {r.jenis === 'Masuk' ? '+' : '-'}{formatQty(r.totalPcs)} {r.satuan}
                  </div>
                </div>
              </div>
              {r.keterangan !== '-' && (
                <div class="text-[11px] text-stone-600 bg-stone-50 rounded-xl px-2.5 py-1.5">
                  {r.keterangan}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
