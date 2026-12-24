import { useEffect, useState } from 'preact/hooks';
import { db } from '../../lib/db';
import { getAllProductStocks, logAudit } from '../../lib/ledger';
import { fullSync } from '../../lib/sync';
import { formatQty } from '../../lib/format';
import type { Product, Supplier, Unit, User } from '../../types/models';
import { Icon } from '../../components/Icon';

interface Props {
  user: User;
}

export function BarangNonSupplierPage({ user }: Props) {
  const [products, setProducts] = useState<Product[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [stockMap, setStockMap] = useState<Record<string, number>>({});
  const [search, setSearch] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadData = async () => {
    setLoading(true);
    const [prods, sups, unitList, stocks] = await Promise.all([
      db.products.filter((x) => x.active && !x.supplier_id).toArray(),
      db.suppliers.orderBy('name').toArray(),
      db.units.toArray(),
      getAllProductStocks(),
    ]);
    prods.sort((a, b) => a.name.localeCompare(b.name, 'id', { sensitivity: 'base' }));
    setProducts(prods);
    setSuppliers(sups);
    setUnits(unitList);
    setStockMap(stocks);
    setLoading(false);
  };

  useEffect(() => {
    loadData();
    const onSynced = () => { loadData(); };
    window.addEventListener('serbabaking:synced', onSynced);
    return () => window.removeEventListener('serbabaking:synced', onSynced);
  }, []);

  const handleAssignSupplier = async (p: Product, supplierId: string) => {
    if (!supplierId) return;
    setSavingId(p.id);
    try {
      await db.products.update(p.id, {
        supplier_id: supplierId,
        updated_at: new Date().toISOString(),
        updated_by: user.id,
      });
      const supName = suppliers.find((s) => s.id === supplierId)?.name ?? supplierId;
      await logAudit({
        userId: user.id,
        action: 'edit',
        entity: 'product',
        entityId: p.id,
        detail: `Atur supplier ${p.name} -> ${supName}`,
      });
      await loadData();
      if (navigator.onLine) fullSync({ push: true }).catch(() => {});
    } finally {
      setSavingId(null);
    }
  };

  const unitMap = new Map(units.map((u) => [u.id, u.name]));
  const q = search.trim().toLowerCase();
  const filtered = products.filter(
    (p) => !q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q)
  );

  return (
    <div class="space-y-4 pb-24">
      <div class="bg-white rounded-2xl border border-stone-100 shadow-[0_1px_3px_rgba(0,0,0,0.05)] p-4 space-y-3">
        <div class="flex items-center justify-between gap-2">
          <div>
            <h2 class="text-base font-extrabold text-stone-900">Barang Non Supplier</h2>
            <p class="text-xs text-stone-500 mt-0.5">
              Daftar barang yang belum diatur Distributor / Sales-nya ({products.length} barang).
            </p>
          </div>
        </div>
        <div class="relative">
          <Icon name="search" className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
            placeholder="Cari nama barang atau SKU..."
            class="w-full min-h-[42px] pl-10 pr-3.5 rounded-xl border border-stone-200 bg-stone-50 text-xs text-stone-800"
          />
        </div>
      </div>

      {loading ? (
        <div class="bg-white rounded-2xl border border-stone-100 p-8 text-center text-sm text-stone-400">
          Memuat data barang...
        </div>
      ) : filtered.length === 0 ? (
        <div class="bg-white rounded-2xl border border-stone-100 p-8 text-center text-sm text-emerald-700 font-semibold">
          Semua barang sudah memiliki supplier!
        </div>
      ) : (
        <div class="space-y-2.5">
          {filtered.map((p) => {
            const stock = stockMap[p.id] ?? 0;
            const unitName = unitMap.get(p.base_unit_id) ?? 'pcs';
            return (
              <div
                key={p.id}
                class="bg-white rounded-2xl border border-stone-100 shadow-[0_1px_3px_rgba(0,0,0,0.05)] p-4 space-y-2.5"
              >
                <div class="flex items-start justify-between gap-2">
                  <div class="min-w-0 flex-1">
                    <div class="font-bold text-sm text-stone-900 break-words">{p.name}</div>
                    <div class="text-[11px] text-stone-500 mt-0.5">{p.sku}</div>
                  </div>
                  <span class="px-2.5 py-1 rounded-full text-xs font-bold bg-stone-100 text-stone-700 shrink-0">
                    {formatQty(stock)} {unitName}
                  </span>
                </div>

                <div>
                  <select
                    disabled={savingId === p.id || suppliers.length === 0}
                    value=""
                    onChange={(e) => handleAssignSupplier(p, (e.target as HTMLSelectElement).value)}
                    class="w-full min-h-[40px] px-3 rounded-xl border border-amber-300 bg-amber-50/60 text-xs font-semibold text-stone-800 cursor-pointer"
                  >
                    <option value="">
                      {savingId === p.id ? 'Menyimpan...' : '— Pilih Distributor / Sales untuk barang ini —'}
                    </option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.type === 'sales_brand' ? `[Sales] ${s.name}` : `[Distributor] ${s.name}`}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
