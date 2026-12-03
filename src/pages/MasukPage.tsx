import { useEffect, useState } from 'preact/hooks';
import { db } from '../lib/db';
import { recordReceipt } from '../lib/ledger';
import { fullSync } from '../lib/sync';
import {
  formatDate,
  formatDateTimeFull,
  formatQty,
  formatRupiah,
  makeInvoiceNo,
  playBeep,
} from '../lib/format';
import type {
  Category,
  Product,
  Receipt,
  ReceiptItem,
  Unit,
  User,
} from '../types/models';
import { isOwner } from '../stores/auth';
import { Icon } from '../components/Icon';
import { BarcodeLabelModal } from '../components/BarcodeLabelModal';
import { ScanGate, type ScanGateResult } from '../components/ScanGate';

interface MasukPageProps {
  user: User;
}

interface ReceiptHistoryRow {
  item: ReceiptItem;
  receipt: Receipt;
  product?: Product;
  unit?: Unit;
  baseUnit?: Unit;
  category?: Category;
  actor?: User;
  barcode?: string;
  factorToBase: number;
  sellPricePack?: number;
}

export function MasukPage({ user }: MasukPageProps) {
  const owner = isOwner(user);
  const [historyRows, setHistoryRows] = useState<ReceiptHistoryRow[]>([]);
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [labelTarget, setLabelTarget] = useState<{
    name: string;
    barcode: string;
    sellPrice: number;
    unitName: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [scanning, setScanning] = useState(false);

  const loadData = async () => {
    await db.users.put(user);
    const [receipts, items, products, productUnits, barcodes, units, categories, users] =
      await Promise.all([
        db.receipts.toArray(),
        db.receipt_items.toArray(),
        db.products.toArray(),
        db.product_units.toArray(),
        db.product_barcodes.toArray(),
        db.units.toArray(),
        db.categories.toArray(),
        db.users.toArray(),
      ]);

    const receiptMap = new Map(receipts.map((r) => [r.id, r]));
    const productMap = new Map(products.map((p) => [p.id, p]));
    const unitMap = new Map(units.map((u) => [u.id, u]));
    const catMap = new Map(categories.map((c) => [c.id, c]));
    const userMap = new Map(users.map((u) => [u.id, u]));
    userMap.set(user.id, user);

    const rows: ReceiptHistoryRow[] = [];
    for (const item of items) {
      const receipt = receiptMap.get(item.receipt_id);
      if (!receipt) continue;
      const product = productMap.get(item.product_id);
      const unit = unitMap.get(item.unit_id);
      const baseUnit = product ? unitMap.get(product.base_unit_id) : undefined;
      const category = product ? catMap.get(product.category_id) : undefined;
      const actor = userMap.get(receipt.created_by);

      const pu = productUnits.find(
        (x) => x.product_id === item.product_id && x.unit_id === item.unit_id
      );
      const factorToBase =
        product && item.unit_id === product.base_unit_id
          ? 1
          : pu?.factor_to_base ?? (item.qty > 0 ? Math.round(item.qty_base / item.qty) || 1 : 1);

      const bc =
        barcodes.find((b) => b.product_id === item.product_id && b.unit_id === item.unit_id) ??
        barcodes.find((b) => b.product_id === item.product_id);

      rows.push({
        item,
        receipt,
        product,
        unit,
        baseUnit,
        category,
        actor,
        barcode: bc?.barcode ?? product?.sku ?? '-',
        factorToBase,
        sellPricePack: pu?.sell_price,
      });
    }

    rows.sort((a, b) => b.receipt.received_at.localeCompare(a.receipt.received_at));
    setHistoryRows(rows);
  };

  useEffect(() => {
    loadData();
    const onSynced = () => { loadData(); };
    window.addEventListener('serbabaking:synced', onSynced);
    return () => window.removeEventListener('serbabaking:synced', onSynced);
  }, []);

  // Feedback otomatis hilang setelah 3 detik
  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(null), 3500);
    return () => clearTimeout(t);
  }, [feedback]);

  // ── ScanGate callback: langsung simpan ke database & stok ─────────────────

  const handleScanGateConfirm = async (result: ScanGateResult) => {
    setScanning(false);
    setSaving(true);
    try {
      const invoiceNo = makeInvoiceNo('RCV');
      const buyPricePerUnitScan =
        result.factorToBase > 1
          ? result.buyPricePack ?? result.buyPrice * result.factorToBase
          : result.buyPrice;

      const locTag = result.location === 'display' ? '[Display]' : '[Gudang]';
      await recordReceipt({
        supplierId: result.supplierId,
        invoiceNo,
        note: `${locTag} ${result.isNew ? 'Produk baru & stok awal' : 'Barang masuk'}`,
        userId: user.id,
        items: [
          {
            productId: result.product.id,
            unitId: result.unitId,
            qty: result.qty,
            buyPrice: buyPricePerUnitScan,
            keepUnitBuyPrice: result.isNew && result.factorToBase > 1,
            batchNo: result.batchNo,
            expiryDate: result.expiryDate || undefined,
          },
        ],
      });

      await loadData();
      if (navigator.onLine) {
        fullSync({ push: true }).catch(() => {});
      }
      playBeep('success');
      setFeedback({
        type: 'success',
        message: result.isNew
          ? `Produk baru "${result.product.name}" disimpan & stok masuk tercatat (${invoiceNo}).`
          : `Stok masuk "${result.product.name}" berhasil disimpan (${invoiceNo}).`,
      });
    } catch {
      playBeep('error');
      setFeedback({ type: 'error', message: 'Gagal menyimpan barang masuk.' });
    } finally {
      setSaving(false);
    }
  };

  const q = search.trim().toLowerCase();
  const filteredRows = historyRows.filter((r) => {
    if (!r.product || !r.product.active) return false;
    if (!q) return true;
    const prodName = r.product?.name.toLowerCase() ?? '';
    const inv = r.receipt.invoice_no.toLowerCase();
    const actorName = r.actor?.name.toLowerCase() ?? '';
    const batch = r.item.batch_no?.toLowerCase() ?? '';
    return prodName.includes(q) || inv.includes(q) || actorName.includes(q) || batch.includes(q);
  });

  // ─── Render ────────────────────────────────────────────────────────────────

  return (
    <div class="space-y-4 pb-6">
      {/* Feedback toast */}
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

      {/* Tombol scan */}
      {!scanning && (
        <button
          type="button"
          disabled={saving}
          onClick={() => setScanning(true)}
          class="w-full h-[56px] rounded-2xl font-bold text-white text-sm flex items-center justify-center gap-2 transition active:scale-[0.98] disabled:opacity-60"
          style={{
            background: 'linear-gradient(135deg,#92400e,#b45309)',
            boxShadow: '0 4px 16px rgba(180,83,9,0.3)',
          }}
        >
          <Icon name="barcode" className="w-5 h-5" />
          {saving ? 'Menyimpan...' : 'Scan Barcode Barang Masuk'}
        </button>
      )}

      {/* ScanGate — tampil saat scanning */}
      {scanning && (
        <div class="bg-white rounded-2xl border border-stone-200 shadow-sm p-4">
          <div class="flex items-center justify-between mb-3">
            <span class="font-bold text-sm text-stone-800">Scan Barcode</span>
            <button
              type="button"
              onClick={() => setScanning(false)}
              class="text-xs text-stone-500 font-semibold px-3 py-1.5 rounded-xl bg-stone-100 cursor-pointer"
            >
              Tutup
            </button>
          </div>
          <ScanGate showOwnerPrice={owner} userId={user.id} onConfirm={handleScanGateConfirm} />
        </div>
      )}

      {/* Header Riwayat Barang Masuk */}
      <div class="space-y-2.5">
        <div class="px-1">
          <h2 class="text-sm font-bold text-stone-800">
            Riwayat Barang Masuk ({filteredRows.length})
          </h2>
          <p class="text-[11px] text-stone-400">
            Menampilkan semua barang yang didaftarkan &amp; masuk stok beserta petugasnya
          </p>
        </div>

        <input
          type="search"
          value={search}
          onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
          placeholder="Cari nama barang, no. faktur, petugas, atau batch..."
          class="w-full min-h-[44px] px-4 rounded-2xl bg-white border border-stone-200 text-sm focus:outline-none focus:border-amber-600"
        />
      </div>

      {/* Daftar Riwayat Detail */}
      {filteredRows.length === 0 ? (
        <div class="bg-white rounded-2xl border border-stone-100 p-8 text-center text-stone-400 text-sm">
          Belum ada riwayat barang masuk. Tekan tombol scan di atas untuk mendaftarkan atau menambah stok.
        </div>
      ) : (
        <div class="space-y-3">
          {filteredRows.map((row) => {
            const { item, receipt, product, unit, baseUnit, category, actor, barcode, factorToBase, sellPricePack } =
              row;
            const unitName = unit?.name ?? 'pcs';
            const baseUnitName = baseUnit?.name ?? 'pcs';
            const buyPerBase =
              factorToBase > 1
                ? (product?.buy_price_last && product.buy_price_last > 0
                    ? product.buy_price_last
                    : Math.round(item.buy_price / factorToBase))
                : item.buy_price;
            const subtotal = item.qty * item.buy_price;
            const actorLabel = actor
              ? `${actor.name} (${actor.role === 'owner' ? 'Admin' : actor.role})`
              : receipt.created_by === user.id
                ? `${user.name} (${user.role === 'owner' ? 'Admin' : user.role})`
                : 'Admin / Petugas';

            return (
              <div
                key={item.id}
                class="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.05)] border border-stone-100 p-4 space-y-2.5"
              >
                {/* Baris atas: Nama barang, jenis transaksi, cetak label */}
                <div class="flex items-start justify-between gap-2">
                  <div class="min-w-0">
                    <div class="flex items-center gap-1.5 flex-wrap mb-1">
                      <span class="text-[10px] font-bold uppercase tracking-wide bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full">
                        {receipt.note === 'Produk baru & stok awal' ? 'Produk Baru' : 'Stok Masuk'}
                      </span>
                      {category && (
                        <span class="text-[10px] font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-full">
                          {category.name}
                        </span>
                      )}
                    </div>
                    <div class="font-bold text-sm text-stone-900">
                      {product?.name ?? 'Produk tidak ditemukan'}
                    </div>
                    <div class="text-[11px] text-stone-500 mt-0.5">
                      {formatDateTimeFull(receipt.received_at)} &bull; Oleh:{' '}
                      <strong class="text-stone-700">{actorLabel}</strong>
                    </div>
                  </div>

                  {product && (
                    <button
                      type="button"
                      onClick={() =>
                        setLabelTarget({
                          name: product.name,
                          barcode: barcode ?? '-',
                          sellPrice: factorToBase > 1 && sellPricePack ? sellPricePack : product.sell_price,
                          unitName,
                        })
                      }
                      class="w-9 h-9 rounded-full bg-stone-100 hover:bg-stone-200 flex items-center justify-center text-stone-600 shrink-0 cursor-pointer"
                      aria-label="Cetak label barcode"
                    >
                      <Icon name="printer" className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Baris jumlah & kemasan */}
                <div class="flex items-center justify-between text-xs bg-amber-50/60 border border-amber-100 rounded-xl px-3 py-2">
                  <div>
                    <span class="text-stone-500">Jumlah Masuk: </span>
                    <strong class="text-stone-900">
                      {formatQty(item.qty)} {unitName}
                    </strong>
                    {factorToBase > 1 && (
                      <span class="text-stone-500">
                        {' '}
                        (= {formatQty(item.qty_base)} {baseUnitName})
                      </span>
                    )}
                  </div>
                  {factorToBase > 1 && (
                    <span class="text-[10px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">
                      1 {unitName} = {factorToBase} {baseUnitName}
                    </span>
                  )}
                </div>

                {/* Detail Harga Lengkap: HPP & Jual dikelompokkan per kemasan */}
                <div class="rounded-xl bg-stone-50 border border-stone-100 px-3 py-2 text-[11px] text-stone-600 space-y-1">
                  {factorToBase > 1 && (
                    <div class="flex items-center justify-between gap-2 flex-wrap">
                      {owner && (
                        <span>
                          HPP {unitName}: <strong class="text-stone-800">{formatRupiah(item.buy_price)}</strong>
                        </span>
                      )}
                      <span>
                        Jual {unitName}:{' '}
                        <strong class="text-amber-800">
                          {formatRupiah(sellPricePack && sellPricePack > 0 ? sellPricePack : (product?.sell_price ?? 0) * factorToBase)}
                        </strong>
                      </span>
                    </div>
                  )}
                  <div class="flex items-center justify-between gap-2 flex-wrap">
                    {owner && (
                      <span>
                        HPP {baseUnitName}: <strong class="text-stone-800">{formatRupiah(buyPerBase)}</strong>
                      </span>
                    )}
                    <span>
                      Jual {baseUnitName}:{' '}
                      <strong class="text-amber-800">{formatRupiah(product?.sell_price ?? 0)}</strong>
                    </span>
                  </div>
                </div>

                {/* Batch, Expiry, Subtotal */}
                <div class="flex items-center justify-between flex-wrap gap-2 text-[11px] text-stone-500 pt-0.5">
                  <div class="flex items-center gap-3 flex-wrap">
                    {item.batch_no && (
                      <span>
                        Batch: <strong class="text-stone-700 font-mono">{item.batch_no}</strong>
                      </span>
                    )}
                    {item.expiry_date && (
                      <span>
                        Exp: <strong class="text-stone-700">{formatDate(item.expiry_date)}</strong>
                      </span>
                    )}
                    <span class="font-mono text-[10px] text-stone-400">{barcode}</span>
                  </div>
                  {owner && (
                    <div class="text-xs font-extrabold text-stone-800 ml-auto">
                      Total: {formatRupiah(subtotal)}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <BarcodeLabelModal
        open={labelTarget !== null}
        onClose={() => setLabelTarget(null)}
        productName={labelTarget?.name ?? ''}
        barcode={labelTarget?.barcode ?? ''}
        sellPrice={labelTarget?.sellPrice ?? 0}
        unitName={labelTarget?.unitName ?? ''}
      />
    </div>
  );
}
