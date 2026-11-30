import { useEffect, useState } from 'preact/hooks';
import { db } from '../lib/db';
import { resolveLossMovement } from '../lib/ledger';
import { formatDateTimeFull, formatQty, formatRupiah } from '../lib/format';
import type { Category, Product, StockMovement, Unit, User } from '../types/models';
import { isOwner } from '../stores/auth';
import { Icon } from '../components/Icon';

interface KehilanganPageProps {
  user: User;
}

interface LossRecord {
  movement: StockMovement;
  product?: Product;
  categoryName: string;
  unitName: string;
  actorName: string;
  actorRole: string;
  resolvedByName: string;
  lostQty: number;
  estimatedLoss: number;
}

export function KehilanganPage({ user }: KehilanganPageProps) {
  const owner = isOwner(user);
  const [records, setRecords] = useState<LossRecord[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [toast, setToast] = useState('');

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2800);
  };

  const loadData = async () => {
    setLoading(true);
    await db.users.put(user);
    const [movs, products, categories, units, users] = await Promise.all([
      db.stock_movements.orderBy('created_at').reverse().toArray(),
      db.products.toArray(),
      db.categories.toArray(),
      db.units.toArray(),
      db.users.toArray(),
    ]);

    const prodMap = new Map<string, Product>(products.map((p) => [p.id, p]));
    const catMap = new Map<string, Category>(categories.map((c) => [c.id, c]));
    const unitMap = new Map<string, Unit>(units.map((u) => [u.id, u]));
    const userMap = new Map<string, User>(users.map((u) => [u.id, u]));
    userMap.set(user.id, user);

    const losses: LossRecord[] = movs
      .filter((m) => m.ref_type === 'kehilangan')
      .map((m) => {
        const prod = prodMap.get(m.product_id);
        const cat = prod ? catMap.get(prod.category_id) : undefined;
        const unit = prod ? unitMap.get(prod.base_unit_id) : undefined;
        const actor = userMap.get(m.created_by);
        const resolvedByUser = m.resolved_by ? userMap.get(m.resolved_by) : undefined;
        // Use reported_qty for pending (qty_base=0), fallback to abs(qty_base) for older records
        const lostQty = m.reported_qty ?? Math.abs(m.qty_base);
        const estimatedLoss = lostQty * (prod?.buy_price_last ?? 0);
        return {
          movement: m,
          product: prod,
          categoryName: cat?.name ?? '-',
          unitName: unit?.name ?? 'pcs',
          actorName: actor ? actor.name : 'Petugas',
          actorRole: actor ? (actor.role === 'owner' ? 'Admin' : actor.role) : '',
          resolvedByName: resolvedByUser ? resolvedByUser.name : '',
          lostQty,
          estimatedLoss,
        };
      });

    setRecords(losses);
    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleResolve = async (movementId: string) => {
    setResolvingId(movementId);
    try {
      await resolveLossMovement({ movementId, userId: user.id });
      showToast('Stok berhasil dikurangi!');
      await loadData();
    } catch (e: unknown) {
      showToast(e instanceof Error ? e.message : 'Gagal memproses');
    } finally {
      setResolvingId(null);
    }
  };

  const q = search.trim().toLowerCase();
  const filtered = records.filter((r) => {
    if (!q) return true;
    return (
      (r.product?.name ?? '').toLowerCase().includes(q) ||
      r.actorName.toLowerCase().includes(q) ||
      r.categoryName.toLowerCase().includes(q) ||
      r.movement.reason.toLowerCase().includes(q)
    );
  });

  const pending = filtered.filter((r) => r.movement.resolved === false);
  const resolved = filtered.filter((r) => r.movement.resolved !== false);

  const totalLostQty = filtered.reduce((sum, r) => sum + r.lostQty, 0);
  const totalEstimatedLoss = filtered.reduce((sum, r) => sum + r.estimatedLoss, 0);

  return (
    <div class="space-y-4 pb-6">
      {/* Toast */}
      {toast && (
        <div class="fixed top-4 left-1/2 -translate-x-1/2 z-[200] bg-emerald-700 text-white text-sm font-semibold px-5 py-2.5 rounded-2xl shadow-lg">
          {toast}
        </div>
      )}

      <div class="space-y-2">
        <div class="px-1">
          <h2 class="text-sm font-bold text-stone-800">
            Catatan Kehilangan ({filtered.length})
          </h2>
          <p class="text-[11px] text-stone-400">
            Rekap lengkap barang hilang dari cek audit stok real beserta jam, menit, detik &amp; pelapornya
          </p>
        </div>

        {/* Ringkasan */}
        <div class="grid grid-cols-2 gap-2.5">
          <div class="rounded-2xl bg-rose-50 border border-rose-200 p-3">
            <div class="text-[11px] font-semibold text-rose-700">Total Unit Hilang</div>
            <div class="text-lg font-extrabold text-rose-800 mt-0.5">
              {formatQty(totalLostQty)} satuan
            </div>
          </div>
          {owner ? (
            <div class="rounded-2xl bg-stone-50 border border-stone-200 p-3">
              <div class="text-[11px] font-semibold text-stone-500">Estimasi Nilai HPP</div>
              <div class="text-lg font-extrabold text-stone-800 mt-0.5">
                {formatRupiah(totalEstimatedLoss)}
              </div>
            </div>
          ) : (
            <div class="rounded-2xl bg-amber-50 border border-amber-200 p-3">
              <div class="text-[11px] font-semibold text-amber-700">Belum Diproses</div>
              <div class="text-lg font-extrabold text-amber-800 mt-0.5">
                {pending.length} laporan
              </div>
            </div>
          )}
        </div>

        <div class="relative">
          <span class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400">
            <Icon name="search" className="w-4 h-4" />
          </span>
          <input
            type="search"
            value={search}
            onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
            placeholder="Cari nama barang, pelapor, atau keterangan..."
            class="w-full min-h-[44px] pl-10 pr-4 rounded-2xl bg-white border border-stone-200 text-sm focus:outline-none focus:border-rose-500"
          />
        </div>
      </div>

      {loading ? (
        <div class="text-center py-12 text-stone-400 text-sm">Memuat catatan kehilangan...</div>
      ) : filtered.length === 0 ? (
        <div class="bg-white rounded-2xl border border-stone-100 p-8 text-center text-stone-400 text-sm">
          Belum ada catatan barang hilang.
        </div>
      ) : (
        <div class="space-y-5">
          {/* ===== PENDING ===== */}
          {pending.length > 0 && (
            <div class="space-y-2">
              <div class="flex items-center gap-2 px-1">
                <span class="text-xs font-bold text-amber-700 uppercase tracking-wide">
                  Belum Diproses ({pending.length})
                </span>
                <div class="flex-1 h-px bg-amber-200" />
              </div>
              <div class="space-y-3">
                {pending.map((r) => (
                  <div
                    key={r.movement.id}
                    class="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.05)] border border-amber-200 p-4 space-y-2.5"
                  >
                    <div class="flex items-start justify-between gap-2">
                      <div class="min-w-0 flex-1">
                        <div class="flex items-center gap-1.5 flex-wrap mb-1">
                          <span class="text-[10px] font-bold uppercase tracking-wide bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full">
                            Menunggu
                          </span>
                          <span class="text-[10px] font-semibold text-stone-600 bg-stone-100 px-2 py-0.5 rounded-full">
                            {r.categoryName}
                          </span>
                        </div>
                        <div class="font-bold text-sm text-stone-900">
                          {r.product?.name ?? 'Produk tidak ditemukan'}
                        </div>
                        <div class="text-[11px] text-stone-500 mt-0.5">
                          Dilaporkan: <strong class="text-stone-700">{formatDateTimeFull(r.movement.created_at)}</strong>
                        </div>
                        <div class="text-[11px] text-stone-500 mt-0.5">
                          Oleh:{' '}
                          <strong class="text-rose-700">
                            {r.actorName}
                            {r.actorRole ? ` (${r.actorRole})` : ''}
                          </strong>
                        </div>
                      </div>

                      <div class="text-right shrink-0">
                        <div class="text-sm font-extrabold text-rose-700">
                          -{formatQty(r.lostQty)} {r.unitName}
                        </div>
                        {owner && r.estimatedLoss > 0 && (
                          <div class="text-[11px] font-semibold text-stone-500 mt-0.5">
                            {formatRupiah(r.estimatedLoss)}
                          </div>
                        )}
                      </div>
                    </div>

                    {r.movement.reason && (
                      <div class="text-xs text-stone-600 bg-amber-50/70 border border-amber-100 rounded-xl px-3 py-2">
                        {r.movement.reason}
                      </div>
                    )}

                    {/* Tombol Kurangi Stok — hanya admin */}
                    {owner && (
                      <button
                        onClick={() => handleResolve(r.movement.id)}
                        disabled={resolvingId === r.movement.id}
                        class="w-full min-h-[42px] rounded-xl bg-rose-600 text-white text-sm font-bold active:scale-95 transition-transform disabled:opacity-60 flex items-center justify-center gap-1.5"
                      >
                        <Icon name="minus-circle" className="w-4 h-4" />
                        {resolvingId === r.movement.id ? 'Memproses...' : 'Kurangi Stok Sekarang'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ===== RESOLVED ===== */}
          {resolved.length > 0 && (
            <div class="space-y-2">
              <div class="flex items-center gap-2 px-1">
                <span class="text-xs font-bold text-stone-500 uppercase tracking-wide">
                  Sudah Diproses ({resolved.length})
                </span>
                <div class="flex-1 h-px bg-stone-200" />
              </div>
              <div class="space-y-3">
                {resolved.map((r) => (
                  <div
                    key={r.movement.id}
                    class="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.05)] border border-stone-100 p-4 space-y-2.5 opacity-80"
                  >
                    <div class="flex items-start justify-between gap-2">
                      <div class="min-w-0 flex-1">
                        <div class="flex items-center gap-1.5 flex-wrap mb-1">
                          <span class="text-[10px] font-bold uppercase tracking-wide bg-stone-200 text-stone-600 px-2 py-0.5 rounded-full">
                            Stok Sudah Dikurangi
                          </span>
                          <span class="text-[10px] font-semibold text-stone-500 bg-stone-100 px-2 py-0.5 rounded-full">
                            {r.categoryName}
                          </span>
                        </div>
                        <div class="font-bold text-sm text-stone-700">
                          {r.product?.name ?? 'Produk tidak ditemukan'}
                        </div>
                        <div class="text-[11px] text-stone-400 mt-0.5">
                          Dilaporkan: <strong class="text-stone-500">{formatDateTimeFull(r.movement.created_at)}</strong>
                        </div>
                        <div class="text-[11px] text-stone-400 mt-0.5">
                          Oleh:{' '}
                          <strong class="text-stone-500">
                            {r.actorName}
                            {r.actorRole ? ` (${r.actorRole})` : ''}
                          </strong>
                        </div>
                        {r.movement.resolved_at && (
                          <div class="text-[11px] text-emerald-600 mt-0.5">
                            Diproses: <strong>{formatDateTimeFull(r.movement.resolved_at)}</strong>
                            {r.resolvedByName ? ` oleh ${r.resolvedByName}` : ''}
                          </div>
                        )}
                      </div>

                      <div class="text-right shrink-0">
                        <div class="text-sm font-extrabold text-stone-500">
                          -{formatQty(r.lostQty)} {r.unitName}
                        </div>
                        {owner && r.estimatedLoss > 0 && (
                          <div class="text-[11px] font-semibold text-stone-400 mt-0.5">
                            {formatRupiah(r.estimatedLoss)}
                          </div>
                        )}
                      </div>
                    </div>

                    {r.movement.reason && (
                      <div class="text-xs text-stone-500 bg-stone-50 border border-stone-100 rounded-xl px-3 py-2">
                        {r.movement.reason}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
