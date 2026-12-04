import { useEffect, useState } from 'preact/hooks';
import { db } from '../lib/db';
import { deleteReceiptItem, updateReceiptItem } from '../lib/ledger';
import {
  formatDate,
  formatDateTimeFull,
  formatQty,
  formatRibuan,
  formatRupiah,
  parseRibuan,
  playBeep,
} from '../lib/format';
import type { Product, Receipt, ReceiptItem, Unit, User } from '../types/models';
import { Icon } from '../components/Icon';

interface KelolaMasukPageProps {
  user: User;
}

interface EditableReceiptRow {
  item: ReceiptItem;
  receipt: Receipt;
  productName: string;
  unitName: string;
  actorName: string;
}

export function KelolaMasukPage({ user }: KelolaMasukPageProps) {
  const [rows, setRows] = useState<EditableReceiptRow[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<EditableReceiptRow | null>(null);
  const [editQty, setEditQty] = useState('1');
  const [editBuyPrice, setEditBuyPrice] = useState('');
  const [editBatchNo, setEditBatchNo] = useState('');
  const [editExpiry, setEditExpiry] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const loadData = async () => {
    setLoading(true);
    await db.users.put(user);
    const [receipts, items, products, units, users] = await Promise.all([
      db.receipts.toArray(),
      db.receipt_items.toArray(),
      db.products.toArray(),
      db.units.toArray(),
      db.users.toArray(),
    ]);

    const receiptMap = new Map<string, Receipt>(receipts.map((r) => [r.id, r]));
    const prodMap = new Map<string, Product>(products.map((p) => [p.id, p]));
    const unitMap = new Map<string, Unit>(units.map((u) => [u.id, u]));
    const userMap = new Map<string, User>(users.map((u) => [u.id, u]));
    userMap.set(user.id, user);

    const mapped: EditableReceiptRow[] = [];
    for (const item of items) {
      const receipt = receiptMap.get(item.receipt_id);
      if (!receipt) continue;
      const prod = prodMap.get(item.product_id);
      const unit = unitMap.get(item.unit_id);
      const actor = userMap.get(receipt.created_by);
      mapped.push({
        item,
        receipt,
        productName: prod?.name ?? 'Produk',
        unitName: unit?.name ?? 'pcs',
        actorName: actor ? actor.name : 'Admin / Petugas',
      });
    }

    mapped.sort((a, b) => new Date(b.receipt.received_at).getTime() - new Date(a.receipt.received_at).getTime());
    setRows(mapped);
    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(null), 3500);
    return () => clearTimeout(t);
  }, [feedback]);

  const openEdit = (row: EditableReceiptRow) => {
    setEditing(row);
    setEditQty(String(row.item.qty));
    setEditBuyPrice(row.item.buy_price > 0 ? formatRibuan(row.item.buy_price) : '');
    setEditBatchNo(row.item.batch_no ?? '');
    setEditExpiry(row.item.expiry_date ?? '');
  };

  const handleSaveEdit = async (e: Event) => {
    e.preventDefault();
    if (!editing) return;
    const qtyNum = parseFloat(editQty);
    if (isNaN(qtyNum) || qtyNum <= 0) return;

    setSubmitting(true);
    try {
      await updateReceiptItem({
        itemId: editing.item.id,
        newQty: qtyNum,
        newBuyPrice: parseRibuan(editBuyPrice),
        newBatchNo: editBatchNo.trim(),
        newExpiryDate: editExpiry || undefined,
        userId: user.id,
        productName: editing.productName,
      });
      playBeep('success');
      setFeedback({
        type: 'success',
        message: `Barang masuk "${editing.productName}" diperbarui & tercatat di Riwayat Aktivitas.`,
      });
      setEditing(null);
      await loadData();
    } catch {
      playBeep('error');
      setFeedback({ type: 'error', message: 'Gagal menyimpan perubahan barang masuk.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (row: EditableReceiptRow) => {
    if (!confirm(`Hapus barang masuk "${row.productName}" (${formatQty(row.item.qty)} ${row.unitName})? Stok akan dikurangi kembali.`)) {
      return;
    }
    try {
      await deleteReceiptItem({
        itemId: row.item.id,
        userId: user.id,
        productName: row.productName,
      });
      playBeep('success');
      setFeedback({
        type: 'success',
        message: `Barang masuk "${row.productName}" dihapus & tercatat di Riwayat Aktivitas.`,
      });
      await loadData();
    } catch {
      playBeep('error');
      setFeedback({ type: 'error', message: 'Gagal menghapus barang masuk.' });
    }
  };

  const q = search.trim().toLowerCase();
  const filtered = rows.filter((r) => {
    if (!q) return true;
    return (
      r.productName.toLowerCase().includes(q) ||
      r.actorName.toLowerCase().includes(q) ||
      (r.item.batch_no ?? '').toLowerCase().includes(q)
    );
  });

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
          <h2 class="text-sm font-bold text-stone-800">Edit Barang Masuk ({filtered.length})</h2>
          <p class="text-[11px] text-stone-400">
            Perbaiki kesalahan input barang masuk; stok &amp; Riwayat Aktivitas otomatis diperbarui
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
            placeholder="Cari nama barang, petugas, atau batch..."
            class="w-full min-h-[44px] pl-10 pr-4 rounded-2xl bg-white border border-stone-200 text-sm focus:outline-none focus:border-amber-600"
          />
        </div>
      </div>

      {loading ? (
        <div class="text-center py-12 text-stone-400 text-sm">Memuat data barang masuk...</div>
      ) : filtered.length === 0 ? (
        <div class="bg-white rounded-2xl border border-stone-100 p-8 text-center text-stone-400 text-sm">
          Belum ada data barang masuk.
        </div>
      ) : (
        <div class="space-y-3">
          {filtered.map((row) => (
            <div
              key={row.item.id}
              class="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.05)] border border-stone-100 p-4 space-y-2"
            >
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <div class="font-bold text-sm text-stone-900">{row.productName}</div>
                  <div class="text-[11px] text-stone-500 mt-0.5">
                    {formatDateTimeFull(row.receipt.received_at)} &bull; Oleh: <strong class="text-stone-700">{row.actorName}</strong>
                  </div>
                </div>
                <div class="flex gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEdit(row)}
                    class="w-9 h-9 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 flex items-center justify-center cursor-pointer active:scale-95"
                    title="Edit Barang Masuk"
                  >
                    <Icon name="edit" className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(row)}
                    class="w-9 h-9 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 flex items-center justify-center cursor-pointer active:scale-95"
                    title="Hapus Barang Masuk"
                  >
                    <Icon name="trash" className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div class="rounded-xl bg-stone-50 border border-stone-100 px-3 py-2 text-xs flex items-center justify-between flex-wrap gap-2">
                <span>
                  Masuk: <strong>{formatQty(row.item.qty)} {row.unitName}</strong>
                  {row.item.qty_base !== row.item.qty && ` (${formatQty(row.item.qty_base)} eceran)`}
                </span>
                <span>
                  HPP / {row.unitName}: <strong class="text-stone-800">{formatRupiah(row.item.buy_price)}</strong>
                </span>
              </div>

              {(row.item.batch_no || row.item.expiry_date) && (
                <div class="text-[11px] text-stone-500 flex gap-3">
                  {row.item.batch_no && <span>Batch: <strong class="font-mono">{row.item.batch_no}</strong></span>}
                  {row.item.expiry_date && <span>Exp: <strong>{formatDate(row.item.expiry_date)}</strong></span>}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Modal Edit Barang Masuk */}
      {editing && (
        <div class="fixed inset-0 z-50 bg-stone-900/60 flex items-end sm:items-center justify-center">
          <form
            onSubmit={handleSaveEdit}
            class="bg-white rounded-t-3xl sm:rounded-2xl w-full max-w-[440px] shadow-2xl p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] space-y-4"
          >
            <div>
              <h3 class="text-base font-bold text-stone-900">Edit Barang Masuk</h3>
              <p class="text-xs text-stone-500 mt-0.5">{editing.productName}</p>
            </div>
            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-bold text-stone-600 mb-1">Jumlah ({editing.unitName})</label>
                <input
                  type="number"
                  step="any"
                  min="0.01"
                  required
                  value={editQty}
                  onInput={(e) => setEditQty((e.target as HTMLInputElement).value)}
                  class="w-full min-h-[44px] px-3 rounded-xl bg-stone-50 border border-stone-200 font-bold"
                />
              </div>
              <div>
                <label class="block text-xs font-bold text-stone-600 mb-1">HPP / {editing.unitName} (Rp)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={editBuyPrice}
                  placeholder="0"
                  onInput={(e) => {
                    const n = parseRibuan((e.target as HTMLInputElement).value);
                    setEditBuyPrice(n ? formatRibuan(n) : '');
                  }}
                  class="w-full min-h-[44px] px-3 rounded-xl bg-stone-50 border border-stone-200 font-semibold"
                />
              </div>
            </div>
            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-bold text-stone-600 mb-1">No. Batch</label>
                <input
                  type="text"
                  value={editBatchNo}
                  onInput={(e) => setEditBatchNo((e.target as HTMLInputElement).value)}
                  class="w-full min-h-[44px] px-3 rounded-xl bg-stone-50 border border-stone-200 text-sm"
                />
              </div>
              <div>
                <label class="block text-xs font-bold text-stone-600 mb-1">Tgl. Kedaluwarsa</label>
                <input
                  type="date"
                  value={editExpiry}
                  onInput={(e) => setEditExpiry((e.target as HTMLInputElement).value)}
                  class="w-full min-h-[44px] px-3 rounded-xl bg-stone-50 border border-stone-200 text-sm"
                />
              </div>
            </div>
            <div class="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setEditing(null)}
                class="min-h-[48px] rounded-2xl bg-stone-100 font-bold text-sm text-stone-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting}
                class="min-h-[48px] rounded-2xl bg-amber-700 text-white font-bold text-sm cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Menyimpan...' : 'Simpan Perubahan'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
