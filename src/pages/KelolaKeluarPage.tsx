import { useEffect, useState } from 'preact/hooks';
import { db } from '../lib/db';
import { deleteOutgoingMovement } from '../lib/ledger';
import { fullSync } from '../lib/sync';
import { formatDateTimeFull, formatQty } from '../lib/format';
import type { Product, StockMovement, Unit, User } from '../types/models';
import { Icon } from '../components/Icon';

interface KelolaKeluarPageProps {
  user: User;
}

interface OutgoingRow {
  movement: StockMovement;
  productName: string;
  unitName: string;
  actorName: string;
}

export function KelolaKeluarPage({ user }: KelolaKeluarPageProps) {
  const [rows, setRows] = useState<OutgoingRow[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const loadData = async () => {
    setLoading(true);
    await db.users.put(user);
    const [movs, products, units, users] = await Promise.all([
      db.stock_movements.toArray(),
      db.products.toArray(),
      db.units.toArray(),
      db.users.toArray(),
    ]);

    const prodMap = new Map<string, Product>(products.map((p) => [p.id, p]));
    const unitMap = new Map<string, Unit>(units.map((u) => [u.id, u]));
    const userMap = new Map<string, User>(users.map((u) => [u.id, u]));
    userMap.set(user.id, user);

    const mapped: OutgoingRow[] = movs
      .filter((m) => m.ref_type === 'keluar' || (m.type === 'out' && m.qty_base < 0 && m.ref_type !== 'sale'))
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .map((m) => {
        const prod = prodMap.get(m.product_id);
        const unit = prod ? unitMap.get(prod.base_unit_id) : undefined;
        const actor = userMap.get(m.created_by);
        return {
          movement: m,
          productName: prod?.name ?? 'Produk',
          unitName: unit?.name ?? 'pcs',
          actorName: actor?.name ?? 'Petugas',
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
    const t = setTimeout(() => setFeedback(null), 3200);
    return () => clearTimeout(t);
  }, [feedback]);

  const handleDelete = async (row: OutgoingRow) => {
    const qtyAbs = Math.abs(row.movement.qty_base);
    if (!confirm(`Hapus catatan keluar "${row.productName}" (${formatQty(qtyAbs)} ${row.unitName})? Stok akan dikembalikan.`)) {
      return;
    }
    try {
      await deleteOutgoingMovement({
        movementId: row.movement.id,
        userId: user.id,
      });
      await loadData();
      if (navigator.onLine) {
        fullSync({ push: true }).catch(() => {});
      }
      setFeedback({
        type: 'success',
        message: `Catatan keluar "${row.productName}" dihapus & stok dikembalikan.`,
      });
    } catch {
      setFeedback({ type: 'error', message: 'Gagal menghapus catatan barang keluar.' });
    }
  };

  const q = search.trim().toLowerCase();
  const filtered = rows.filter((r) => {
    if (!q) return true;
    return (
      r.productName.toLowerCase().includes(q) ||
      r.actorName.toLowerCase().includes(q) ||
      r.movement.reason.toLowerCase().includes(q)
    );
  });

  return (
    <div class="space-y-4 pb-6">
      {feedback && (
        <div
          class={`rounded-2xl px-4 py-3 text-sm font-semibold flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border border-rose-200 text-rose-800'
          }`}
        >
          <Icon name={feedback.type === 'success' ? 'check' : 'alert'} className="w-4 h-4 shrink-0" />
          <span>{feedback.message}</span>
        </div>
      )}

      <div class="px-1">
        <h2 class="text-sm font-bold text-stone-800">
          Kelola Barang Keluar ({filtered.length})
        </h2>
        <p class="text-[11px] text-stone-400">
          Hapus catatan barang keluar jika ada kesalahan input (stok otomatis dikembalikan &amp; tercatat di Riwayat Aktivitas)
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
          placeholder="Cari nama barang, pengambil, divisi, atau pencatat..."
          class="w-full min-h-[44px] pl-10 pr-4 rounded-2xl bg-white border border-stone-200 text-sm focus:outline-none focus:border-amber-600"
        />
      </div>

      {loading ? (
        <div class="text-center py-12 text-stone-400 text-sm">Memuat riwayat barang keluar...</div>
      ) : filtered.length === 0 ? (
        <div class="bg-white rounded-2xl border border-stone-100 p-8 text-center text-stone-400 text-sm">
          Belum ada catatan barang keluar.
        </div>
      ) : (
        <div class="space-y-2.5">
          {filtered.map((r) => (
            <div
              key={r.movement.id}
              class="bg-white rounded-2xl border border-stone-100 shadow-[0_1px_3px_rgba(0,0,0,0.05)] p-4 flex items-start justify-between gap-3"
            >
              <div class="min-w-0 flex-1 space-y-1">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="text-[10px] font-bold uppercase tracking-wide bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full">
                    Keluar {formatQty(r.movement.qty_base)} {r.unitName}
                  </span>
                </div>
                <div class="font-bold text-sm text-stone-900 truncate">{r.productName}</div>
                <div class="text-[11px] text-stone-400">
                  {formatDateTimeFull(r.movement.created_at)} &bull; Dicatat: <strong class="text-stone-600">{r.actorName}</strong>
                </div>
                {r.movement.reason && (
                  <div class="text-xs text-stone-600 bg-stone-50 rounded-xl px-2.5 py-1.5">
                    {r.movement.reason}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => handleDelete(r)}
                class="w-9 h-9 rounded-xl bg-rose-50 hover:bg-rose-100 flex items-center justify-center text-rose-600 shrink-0 cursor-pointer active:scale-95 transition"
                aria-label="Hapus & Kembalikan Stok"
                title="Hapus & Kembalikan Stok"
              >
                <Icon name="trash" className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
