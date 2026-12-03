import { useEffect, useState } from 'preact/hooks';
import { db } from '../../lib/db';
import { formatQty, formatRupiah } from '../../lib/format';
import type { Product, ProductUnit, StockMovement } from '../../types/models';
import { Icon } from '../../components/Icon';

interface StokRow {
  id: string;
  sku: string;
  nama: string;
  merek: string;
  isiPerDus: number;
  totalMasuk: number;
  totalKeluar: number;
  stokDus: number;
  displayPcs: number;
  status: 'AMAN' | 'HABIS';
  nilaiAset: number;
}

export function StokGudangPage() {
  const [rows, setRows] = useState<StokRow[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const loadData = async () => {
    setLoading(true);
    const [products, pUnits, movs] = await Promise.all([
      db.products.filter((p) => p.active).toArray(),
      db.product_units.toArray(),
      db.stock_movements.toArray(),
    ]);

    const factorByProd = new Map<string, number>();
    for (const pu of pUnits as ProductUnit[]) {
      if (pu.factor_to_base > 1) factorByProd.set(pu.product_id, pu.factor_to_base);
    }

    const masukMap = new Map<string, number>();
    const keluarMap = new Map<string, number>();
    for (const m of movs as StockMovement[]) {
      if (m.qty_base > 0) {
        masukMap.set(m.product_id, (masukMap.get(m.product_id) ?? 0) + m.qty_base);
      } else if (m.qty_base < 0) {
        keluarMap.set(m.product_id, (keluarMap.get(m.product_id) ?? 0) + Math.abs(m.qty_base));
      }
    }

    const mapped: StokRow[] = (products as Product[])
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((p) => {
        const isi = factorByProd.get(p.id) ?? 1;
        const masuk = masukMap.get(p.id) ?? 0;
        const keluar = keluarMap.get(p.id) ?? 0;
        const saldo = Math.max(0, masuk - keluar);
        const stokDus = isi > 1 ? Math.floor(saldo / isi) : 0;
        const displayPcs = isi > 1 ? saldo % isi : saldo;
        return {
          id: p.id,
          sku: p.sku,
          nama: p.name,
          merek: p.brand || '-',
          isiPerDus: isi,
          totalMasuk: masuk,
          totalKeluar: keluar,
          stokDus,
          displayPcs,
          status: saldo <= 0 ? 'HABIS' : 'AMAN',
          nilaiAset: saldo * (p.buy_price_last ?? 0),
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
    if (!q) return true;
    return (
      r.nama.toLowerCase().includes(q) ||
      r.sku.toLowerCase().includes(q) ||
      r.merek.toLowerCase().includes(q)
    );
  });

  const totalDus = filtered.reduce((s, r) => s + r.stokDus, 0);
  const totalDisplay = filtered.reduce((s, r) => s + r.displayPcs, 0);
  const totalAset = filtered.reduce((s, r) => s + r.nilaiAset, 0);

  return (
    <div class="space-y-4 pb-6">
      <div class="grid grid-cols-3 gap-2">
        <div class="rounded-2xl bg-slate-50 border border-slate-200 p-3">
          <div class="text-[10px] font-semibold text-slate-500">Total Dus Gudang</div>
          <div class="text-base font-extrabold text-slate-800 mt-0.5">{formatQty(totalDus)}</div>
        </div>
        <div class="rounded-2xl bg-slate-50 border border-slate-200 p-3">
          <div class="text-[10px] font-semibold text-slate-500">Total Display (Pcs)</div>
          <div class="text-base font-extrabold text-slate-800 mt-0.5">{formatQty(totalDisplay)}</div>
        </div>
        <div class="rounded-2xl bg-emerald-50 border border-emerald-200 p-3">
          <div class="text-[10px] font-semibold text-emerald-700">Nilai Aset Modal</div>
          <div class="text-sm font-extrabold text-emerald-800 mt-0.5 truncate">{formatRupiah(totalAset)}</div>
        </div>
      </div>

      <div class="relative">
        <span class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400">
          <Icon name="search" className="w-4 h-4" />
        </span>
        <input
          type="search"
          value={search}
          onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
          placeholder="Cari nama barang, kode, atau merek..."
          class="w-full min-h-[42px] pl-10 pr-3 rounded-2xl bg-white border border-stone-200 text-sm focus:outline-none focus:border-slate-500"
        />
      </div>

      {loading ? (
        <div class="text-center py-12 text-stone-400 text-sm">Memuat stok gudang...</div>
      ) : filtered.length === 0 ? (
        <div class="bg-white rounded-2xl border border-stone-100 p-8 text-center text-stone-400 text-sm">
          Belum ada data stok gudang.
        </div>
      ) : (
        <div class="space-y-2.5">
          {filtered.map((r) => (
            <div key={r.id} class="bg-white rounded-2xl border border-stone-100 shadow-[0_1px_3px_rgba(0,0,0,0.05)] p-3.5 space-y-2">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <div class="flex items-center gap-1.5 mb-0.5">
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        r.status === 'AMAN'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {r.status}
                    </span>
                    <span class="text-[10px] font-mono text-stone-400">{r.sku}</span>
                  </div>
                  <div class="font-bold text-sm text-stone-900 truncate">{r.nama}</div>
                  <div class="text-[11px] text-stone-500">
                    Isi/Dus: <strong>{r.isiPerDus}</strong> &bull; Masuk: <strong>{formatQty(r.totalMasuk)}</strong> &bull; Keluar: <strong>{formatQty(r.totalKeluar)}</strong>
                  </div>
                </div>
                <div class="text-right shrink-0 space-y-0.5">
                  <div class="text-xs font-extrabold text-amber-800">
                    Gudang: {formatQty(r.stokDus)} Dus ({formatQty(r.stokDus * r.isiPerDus)} Pcs)
                  </div>
                  <div class="text-xs font-bold text-teal-700">
                    Display: {formatQty(r.displayPcs)} Pcs
                  </div>
                  <div class="text-[11px] font-semibold text-emerald-700">
                    Aset: {formatRupiah(r.nilaiAset)}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
