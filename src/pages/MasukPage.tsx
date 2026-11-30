import { useEffect, useState } from 'preact/hooks';
import { db } from '../lib/db';
import { recordReceipt } from '../lib/ledger';
import { formatRupiah, makeInvoiceNo, playBeep } from '../lib/format';
import type { Supplier, Unit, User } from '../types/models';
import { isOwner } from '../stores/auth';
import { Icon } from '../components/Icon';
import { BarcodeLabelModal } from '../components/BarcodeLabelModal';
import { ScanGate, type ScanGateResult } from '../components/ScanGate';

interface IncomingLine extends ScanGateResult {
  // ScanGateResult sudah berisi semua field yang dibutuhkan
}

interface MasukPageProps {
  user: User;
}

export function MasukPage({ user }: MasukPageProps) {
  const owner = isOwner(user);
  const [units, setUnits] = useState<Unit[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);

  const [supplierId, setSupplierId] = useState('');
  const [invoiceNo, setInvoiceNo] = useState(() => makeInvoiceNo('RCV'));
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<IncomingLine[]>([]);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [labelTarget, setLabelTarget] = useState<{
    name: string; barcode: string; sellPrice: number; unitName: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [scanning, setScanning] = useState(false);

  const loadData = async () => {
    const [u, sup] = await Promise.all([db.units.toArray(), db.suppliers.toArray()]);
    setUnits(u);
    setSuppliers(sup);
  };

  useEffect(() => { loadData(); }, []);

  const unitMap = new Map(units.map((u) => [u.id, u]));

  // Feedback otomatis hilang setelah 3 detik
  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(null), 3000);
    return () => clearTimeout(t);
  }, [feedback]);

  // ── ScanGate callback ──────────────────────────────────────────────────────

  const handleScanGateConfirm = (result: ScanGateResult) => {
    setScanning(false);

    // Jika produk + unit sama sudah ada di daftar, tambah qty-nya
    setLines((prev) => {
      const idx = prev.findIndex(
        (l) => l.product.id === result.product.id && l.unitId === result.unitId
      );
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: next[idx].qty + result.qty };
        return next;
      }
      return [...prev, result];
    });

    playBeep('success');
    const label = result.isNew ? `Produk baru didaftarkan: ${result.product.name}` : `Ditambahkan: ${result.product.name}`;
    setFeedback({ type: 'success', message: label });
  };

  // ── Simpan penerimaan ──────────────────────────────────────────────────────

  const handleSave = async () => {
    if (lines.length === 0) return;
    setSaving(true);
    try {
      await recordReceipt({
        supplierId: supplierId || undefined,
        invoiceNo: invoiceNo.trim() || makeInvoiceNo('RCV'),
        note,
        userId: user.id,
        items: lines.map((l) => ({
          productId: l.product.id,
          unitId: l.unitId,
          qty: l.qty,
          buyPrice: l.buyPrice,
          batchNo: l.batchNo,
          expiryDate: l.expiryDate || undefined,
        })),
      });
      playBeep('success');
      setFeedback({ type: 'success', message: `Penerimaan ${invoiceNo} berhasil disimpan (${lines.length} barang).` });
      setLines([]);
      setInvoiceNo(makeInvoiceNo('RCV'));
      setNote('');
    } catch {
      playBeep('error');
      setFeedback({ type: 'error', message: 'Gagal menyimpan penerimaan barang.' });
    } finally {
      setSaving(false);
    }
  };

  // ─── Render ────────────────────────────────────────────────────────────────

  return (
    <div class={`space-y-4 ${lines.length > 0 ? 'pb-20' : ''}`}>

      {/* Feedback toast */}
      {feedback && (
        <div class={`rounded-2xl px-4 py-3 text-sm font-semibold flex items-center gap-2 ${
          feedback.type === 'success'
            ? 'bg-green-50 border border-green-200 text-green-800'
            : 'bg-rose-50 border border-rose-200 text-rose-800'
        }`}>
          <Icon name={feedback.type === 'success' ? 'check' : 'alert'} className="w-4 h-4 shrink-0" />
          {feedback.message}
        </div>
      )}

      {/* Tombol scan */}
      {!scanning && (
        <button
          type="button"
          onClick={() => setScanning(true)}
          class="w-full h-[56px] rounded-2xl font-bold text-white text-sm flex items-center justify-center gap-2 transition active:scale-[0.98]"
          style={{ background: 'linear-gradient(135deg,#92400e,#b45309)', boxShadow: '0 4px 16px rgba(180,83,9,0.3)' }}
        >
          <Icon name="barcode" className="w-5 h-5" />
          Scan Barcode Barang Masuk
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
          <ScanGate
            showOwnerPrice={owner}
            onConfirm={handleScanGateConfirm}
          />
        </div>
      )}

      {/* Tombol Opsional Info Faktur -> buka Pop-up */}
      <button
        type="button"
        onClick={() => setInfoOpen(true)}
        class="w-full px-4 py-2.5 rounded-2xl bg-white border border-stone-200 text-xs font-semibold text-stone-600 flex items-center justify-between cursor-pointer active:scale-[0.99]"
      >
        <span>
          Info Faktur (Opsional): <span class="font-mono text-amber-700">{invoiceNo}</span>
        </span>
        <span class="text-amber-700 font-bold">Ubah</span>
      </button>

      {/* Pop-up Info Faktur */}
      {infoOpen && (
        <div class="fixed inset-0 z-50 bg-stone-900/60 flex items-end sm:items-center justify-center" onClick={() => setInfoOpen(false)}>
          <div class="bg-white rounded-t-3xl sm:rounded-2xl w-full max-w-[440px] shadow-2xl p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
            <div class="flex items-center justify-between">
              <h3 class="text-base font-bold text-stone-900">Info Faktur (Opsional)</h3>
              <button
                type="button"
                onClick={() => setInfoOpen(false)}
                class="w-8 h-8 rounded-full bg-stone-100 flex items-center justify-center text-stone-500 cursor-pointer"
              >
                <Icon name="close" className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label class="block text-xs font-semibold text-stone-500 mb-1">Supplier</label>
              <select
                value={supplierId}
                onChange={(e) => setSupplierId((e.target as HTMLSelectElement).value)}
                class="w-full min-h-[44px] px-3 rounded-xl bg-stone-50 border border-stone-200 text-sm"
              >
                <option value="">-- Tanpa Supplier --</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div>
              <label class="block text-xs font-semibold text-stone-500 mb-1">Nomor Faktur</label>
              <input
                type="text" value={invoiceNo}
                onInput={(e) => setInvoiceNo((e.target as HTMLInputElement).value)}
                class="w-full min-h-[44px] px-3 rounded-xl bg-stone-50 border border-stone-200 text-sm font-semibold"
              />
            </div>
            <div>
              <label class="block text-xs font-semibold text-stone-500 mb-1">Catatan</label>
              <input
                type="text" value={note}
                onInput={(e) => setNote((e.target as HTMLInputElement).value)}
                placeholder="Opsional..."
                class="w-full min-h-[44px] px-3 rounded-xl bg-stone-50 border border-stone-200 text-sm"
              />
            </div>
            <button
              type="button"
              onClick={() => setInfoOpen(false)}
              class="w-full min-h-[44px] rounded-xl bg-amber-700 text-white text-sm font-bold cursor-pointer"
            >
              Selesai
            </button>
          </div>
        </div>
      )}

      {/* Daftar penerimaan */}
      <div class="flex items-center justify-between px-1">
        <h2 class="text-sm font-bold text-stone-800">Daftar Penerimaan ({lines.length})</h2>
        {lines.length > 0 && (
          <button type="button" onClick={() => setLines([])} class="text-xs font-semibold text-rose-600 cursor-pointer">
            Kosongkan
          </button>
        )}
      </div>

      {lines.length === 0 ? (
        <div class="bg-white rounded-2xl border border-stone-100 p-8 text-center text-stone-400 text-sm">
          Scan barcode barang untuk menambah ke daftar penerimaan.
        </div>
      ) : (
        lines.map((line, idx) => {
          const unitName = unitMap.get(line.unitId)?.name ?? '-';
          const baseUnitName = unitMap.get(line.product.base_unit_id)?.name ?? 'pcs';
          return (
            <div key={`${line.product.id}-${idx}`} class="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.05)] border border-stone-100 p-4 space-y-3">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  {line.isNew && (
                    <span class="inline-block text-[10px] font-bold bg-green-100 text-green-700 px-2 py-0.5 rounded-full mb-1">Produk Baru</span>
                  )}
                  <div class="font-bold text-sm text-stone-900">{line.product.name}</div>
                  <div class="text-[11px] text-stone-500 font-mono">{line.barcode}</div>
                  <div class="text-[11px] text-stone-500 mt-0.5">
                    Kemasan: {unitName}
                    {line.factorToBase > 1 && ` (1 ${unitName} = ${line.factorToBase} ${baseUnitName})`}
                  </div>
                </div>
                <div class="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setLabelTarget({ name: line.product.name, barcode: line.barcode, sellPrice: line.product.sell_price, unitName })}
                    class="w-9 h-9 rounded-full bg-stone-100 flex items-center justify-center text-stone-600 cursor-pointer"
                    aria-label="Cetak label"
                  >
                    <Icon name="printer" className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                    class="w-9 h-9 rounded-full bg-stone-100 flex items-center justify-center text-rose-500 cursor-pointer"
                    aria-label="Hapus"
                  >
                    <Icon name="trash" className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div class="grid grid-cols-2 gap-2.5">
                <div>
                  <label class="block text-[11px] font-semibold text-stone-500 mb-1">Jumlah ({unitName})</label>
                  <input
                    type="number" step="any" min="0.01" value={line.qty}
                    onInput={(e) => {
                      const v = parseFloat((e.target as HTMLInputElement).value) || 0;
                      setLines((prev) => prev.map((x, i) => i === idx ? { ...x, qty: v } : x));
                    }}
                    class="w-full min-h-[44px] px-3 rounded-xl bg-stone-50 border border-stone-200 font-bold text-center"
                  />
                </div>
                {owner && (
                  <div>
                    <label class="block text-[11px] font-semibold text-stone-500 mb-1">Harga Beli (per {baseUnitName})</label>
                    <input
                      type="number" min={0} value={line.buyPrice}
                      onInput={(e) => {
                        const v = Number((e.target as HTMLInputElement).value) || 0;
                        setLines((prev) => prev.map((x, i) => i === idx ? { ...x, buyPrice: v } : x));
                      }}
                      class="w-full min-h-[44px] px-3 rounded-xl bg-stone-50 border border-stone-200 font-semibold"
                    />
                  </div>
                )}
                <div>
                  <label class="block text-[11px] font-semibold text-stone-500 mb-1">No. Batch</label>
                  <input
                    type="text" value={line.batchNo}
                    onInput={(e) => {
                      const v = (e.target as HTMLInputElement).value;
                      setLines((prev) => prev.map((x, i) => i === idx ? { ...x, batchNo: v } : x));
                    }}
                    class="w-full min-h-[44px] px-3 rounded-xl bg-stone-50 border border-stone-200 text-sm"
                  />
                </div>
                <div>
                  <label class="block text-[11px] font-semibold text-stone-500 mb-1">Tgl. Kedaluwarsa</label>
                  <input
                    type="date" value={line.expiryDate}
                    onInput={(e) => {
                      const v = (e.target as HTMLInputElement).value;
                      setLines((prev) => prev.map((x, i) => i === idx ? { ...x, expiryDate: v } : x));
                    }}
                    class="w-full min-h-[44px] px-3 rounded-xl bg-stone-50 border border-stone-200 text-sm"
                  />
                </div>
              </div>

              {owner && (
                <div class="text-right text-xs font-bold text-stone-600">
                  Subtotal: {formatRupiah(line.qty * line.factorToBase * line.buyPrice)}
                </div>
              )}
            </div>
          );
        })
      )}

      {/* Bar simpan melayang */}
      {lines.length > 0 && (
        <div class="fixed bottom-[64px] left-1/2 -translate-x-1/2 w-full max-w-[440px] z-20 px-4 pb-2 no-print">
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            class="w-full min-h-[52px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-stone-300 text-white font-bold text-base shadow-xl cursor-pointer transition"
          >
            {saving ? 'Menyimpan...' : `Simpan ${lines.length} Barang Masuk`}
          </button>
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
