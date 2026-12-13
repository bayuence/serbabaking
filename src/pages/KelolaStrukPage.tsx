import { useEffect, useState } from 'preact/hooks';
import { db } from '../lib/db';
import { getSupabase } from '../lib/supabase';
import { newId } from '../lib/format';
import { Icon } from '../components/Icon';
import {
  ARABIC_FOOTER,
  buildReceiptText,
  formatItemLine,
  normalizeFooterText,
  printReceiptBluetooth,
  wrapAndCenter,
} from '../lib/receipt-printer';
import type { OnlineStore } from './KelolaJualanOnlinePage';

export interface OfflineStore {
  id: string;
  name: string;
}

export interface StoreReceiptConfig {
  storeKey: string;
  storeLabel: string;
  headerTitle: string;
  address: string;
  phone: string;
  footerNote: string;
  paperSize: '58mm' | '80mm';
  showPrice: boolean;
  showCashier: boolean;
  showSku: boolean;
  showNote: boolean;
}

const RECEIPT_SETTINGS_KEY = 'receipt_configs';
const OFFLINE_STORES_KEY = 'offline_stores';
const ONLINE_STORES_KEY = 'online_stores';

const DEFAULT_OFFLINE_STORES: OfflineStore[] = [
  { id: 'offline-utama', name: 'Serba Baking Mitarasa (Utama)' },
];

const DEFAULT_ONLINE_STORES: OnlineStore[] = [
  { id: 'store-shopee', name: 'Shopee', active: true },
  { id: 'store-tokopedia', name: 'Tokopedia', active: true },
  { id: 'store-tiktok', name: 'TikTok Shop', active: true },
  { id: 'store-whatsapp', name: 'WhatsApp', active: true },
];

function makeDefaultConfig(storeKey: string, storeLabel: string, isOffline: boolean): StoreReceiptConfig {
  return {
    storeKey,
    storeLabel,
    headerTitle: isOffline ? storeLabel.toUpperCase() : `SERBA BAKING — ${storeLabel.toUpperCase()}`,
    address: '',
    phone: '',
    footerNote: isOffline
      ? `Terima kasih telah berbelanja di ${storeLabel}`
      : `Terima kasih telah order via ${storeLabel}!`,
    paperSize: '58mm',
    showPrice: isOffline,
    showCashier: true,
    showSku: false,
    showNote: true,
  };
}

async function saveSetting(key: string, data: unknown): Promise<void> {
  const value = JSON.stringify(data);
  await db.settings.put({ key, value });
  if (navigator.onLine) {
    try {
      const supabase = getSupabase();
      await supabase.from('settings').upsert({ key, value }, { onConflict: 'key' });
    } catch {
      // Abaikan jika offline
    }
  }
}

async function loadSetting<T>(key: string, fallback: T): Promise<T> {
  const local = await db.settings.get(key);
  if (local?.value) {
    try {
      return JSON.parse(local.value) as T;
    } catch {
      // fallback
    }
  }
  if (navigator.onLine) {
    try {
      const supabase = getSupabase();
      const { data } = await supabase.from('settings').select('value').eq('key', key).maybeSingle();
      if (data?.value) {
        await db.settings.put({ key, value: data.value });
        return JSON.parse(data.value) as T;
      }
    } catch {
      // fallback
    }
  }
  return fallback;
}

export function KelolaStrukPage() {
  const [offlineStores, setOfflineStores] = useState<OfflineStore[]>(DEFAULT_OFFLINE_STORES);
  const [onlineStores, setOnlineStores] = useState<OnlineStore[]>(DEFAULT_ONLINE_STORES);
  const [configs, setConfigs] = useState<Record<string, StoreReceiptConfig>>({});
  const [newOfflineName, setNewOfflineName] = useState('');

  // Jika null -> tampilkan daftar toko; jika terisi -> tampilkan editor struk toko tsb
  const [editingDraft, setEditingDraft] = useState<StoreReceiptConfig | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [printMsg, setPrintMsg] = useState('');

  const loadAll = async () => {
    const [off, onl, cfg] = await Promise.all([
      loadSetting<OfflineStore[]>(OFFLINE_STORES_KEY, DEFAULT_OFFLINE_STORES),
      loadSetting<OnlineStore[]>(ONLINE_STORES_KEY, DEFAULT_ONLINE_STORES),
      loadSetting<Record<string, StoreReceiptConfig>>(RECEIPT_SETTINGS_KEY, {}),
    ]);
    setOfflineStores(Array.isArray(off) && off.length > 0 ? off : DEFAULT_OFFLINE_STORES);
    setOnlineStores(Array.isArray(onl) ? onl : DEFAULT_ONLINE_STORES);
    setConfigs(cfg && typeof cfg === 'object' ? cfg : {});
  };

  useEffect(() => {
    loadAll();
    const onSynced = () => { loadAll(); };
    window.addEventListener('serbabaking:synced', onSynced);
    return () => window.removeEventListener('serbabaking:synced', onSynced);
  }, []);

  const handleAddOfflineStore = async (e: Event) => {
    e.preventDefault();
    const trimmed = newOfflineName.trim();
    if (!trimmed) return;
    if (offlineStores.some((s) => s.name.toLowerCase() === trimmed.toLowerCase())) {
      setNewOfflineName('');
      return;
    }
    const next = [...offlineStores, { id: `offline-${newId().slice(0, 8)}`, name: trimmed }];
    setOfflineStores(next);
    setNewOfflineName('');
    await saveSetting(OFFLINE_STORES_KEY, next);
  };

  const handleDeleteOfflineStore = async (st: OfflineStore, e: Event) => {
    e.stopPropagation();
    if (offlineStores.length <= 1) return;
    if (!confirm(`Hapus toko offline "${st.name}"?`)) return;
    const next = offlineStores.filter((x) => x.id !== st.id);
    setOfflineStores(next);
    await saveSetting(OFFLINE_STORES_KEY, next);
  };

  const openEditor = (key: string, label: string, isOffline: boolean) => {
    setSavedNotice(false);
    setEditingDraft(configs[key] ?? makeDefaultConfig(key, label, isOffline));
  };

  const handleSave = async (e: Event) => {
    e.preventDefault();
    if (!editingDraft) return;
    const next = { ...configs, [editingDraft.storeKey]: editingDraft };
    setConfigs(next);
    await saveSetting(RECEIPT_SETTINGS_KEY, next);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2000);
  };

  const inputCls =
    'w-full min-h-[42px] px-3.5 rounded-xl bg-stone-50 border border-stone-200 text-sm font-semibold text-stone-900 focus:bg-white focus:outline-none focus:border-amber-600';

  // ── VIEW 2: EDITOR STRUK TOKO TERPILIH ───────────────────────────────────
  if (editingDraft) {
    return (
      <div class="space-y-4 pb-6">
        <div class="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setEditingDraft(null)}
            class="px-3 py-2 rounded-xl bg-white border border-stone-200 text-xs font-bold text-stone-700 hover:bg-stone-50 cursor-pointer flex items-center gap-1.5"
          >
            <span>&larr;</span>
            <span>Pilih Toko Lain</span>
          </button>
          {savedNotice && (
            <span class="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-full">
              Tersimpan
            </span>
          )}
        </div>

        <form
          onSubmit={handleSave}
          class="bg-white rounded-2xl border border-stone-100 shadow-[0_1px_3px_rgba(0,0,0,0.05)] p-4 space-y-3.5"
        >
          <div class="text-sm font-extrabold text-stone-900 pb-1 border-b border-stone-100">
            {editingDraft.storeLabel}
          </div>

          <div>
            <label class="block text-xs font-bold text-stone-600 mb-1">Judul / Nama di Struk</label>
            <input
              type="text"
              value={editingDraft.headerTitle}
              onInput={(e) => setEditingDraft({ ...editingDraft, headerTitle: (e.target as HTMLInputElement).value })}
              class={inputCls}
            />
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-bold text-stone-600 mb-1">Alamat</label>
              <input
                type="text"
                value={editingDraft.address}
                onInput={(e) => setEditingDraft({ ...editingDraft, address: (e.target as HTMLInputElement).value })}
                placeholder="Alamat toko..."
                class={inputCls}
              />
            </div>
            <div>
              <label class="block text-xs font-bold text-stone-600 mb-1">No. HP / WA</label>
              <input
                type="text"
                value={editingDraft.phone}
                onInput={(e) => setEditingDraft({ ...editingDraft, phone: (e.target as HTMLInputElement).value })}
                placeholder="0812-xxxx-xxxx"
                class={inputCls}
              />
            </div>
          </div>

          <div>
            <label class="block text-xs font-bold text-stone-600 mb-1">Catatan Bawah (Footer)</label>
            <textarea
              rows={2}
              value={editingDraft.footerNote}
              onInput={(e) => setEditingDraft({ ...editingDraft, footerNote: (e.target as HTMLTextAreaElement).value })}
              class="w-full px-3.5 py-2.5 rounded-xl bg-stone-50 border border-stone-200 text-sm font-medium text-stone-900 focus:bg-white focus:outline-none focus:border-amber-600"
            />
          </div>

          <div>
            <label class="block text-xs font-bold text-stone-600 mb-1.5">Ukuran Kertas</label>
            <div class="grid grid-cols-2 gap-2">
              {(['58mm', '80mm'] as const).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setEditingDraft({ ...editingDraft, paperSize: sz })}
                  class={`min-h-[40px] rounded-xl text-xs font-bold border cursor-pointer transition ${
                    editingDraft.paperSize === sz
                      ? 'bg-amber-700 border-amber-700 text-white'
                      : 'bg-stone-50 border-stone-200 text-stone-700'
                  }`}
                >
                  {sz}
                </button>
              ))}
            </div>
          </div>

          <div class="space-y-2">
            {(
              [
                ['showPrice', 'Tampilkan Harga & Total'],
                ['showCashier', 'Tampilkan Nama Petugas'],
                ['showSku', 'Tampilkan Kode Barang (SKU)'],
                ['showNote', 'Tampilkan Catatan Transaksi'],
              ] as const
            ).map(([field, label]) => (
              <label
                key={field}
                class="flex items-center justify-between px-3 py-2.5 rounded-xl bg-stone-50 border border-stone-200 cursor-pointer"
              >
                <span class="text-xs font-semibold text-stone-800">{label}</span>
                <input
                  type="checkbox"
                  checked={editingDraft[field]}
                  onChange={(e) =>
                    setEditingDraft({ ...editingDraft, [field]: (e.target as HTMLInputElement).checked })
                  }
                  class="w-4 h-4 accent-amber-700 cursor-pointer"
                />
              </label>
            ))}
          </div>

          <button
            type="submit"
            class="w-full min-h-[46px] rounded-xl bg-amber-700 hover:bg-amber-800 text-white font-bold text-sm cursor-pointer transition active:scale-[0.99]"
          >
            Simpan
          </button>
        </form>

        {/* Pratinjau Struk (32 karakter untuk 58mm, 48 karakter untuk 80mm) */}
        <div class="bg-white rounded-2xl border border-stone-100 shadow-[0_1px_3px_rgba(0,0,0,0.05)] p-4 space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <div class="text-[11px] font-bold text-stone-400 uppercase tracking-wider">
              Pratinjau ({editingDraft.paperSize})
            </div>
            <button
              type="button"
              onClick={async () => {
                setPrintMsg('');
                try {
                  const text = buildReceiptText({
                    headerTitle: editingDraft.headerTitle,
                    address: editingDraft.address,
                    phone: editingDraft.phone,
                    dateText: '13/12/2026 12:15',
                    cashierName: 'Admin',
                    items: [{ name: 'Tepung Cakra', qtyText: '2 pcs', subtotalText: 'Rp 26.000', sku: 'SBM-068339' }],
                    totalText: 'Rp 26.000',
                    note: 'Contoh catatan',
                    footerNote: editingDraft.footerNote,
                    paperSize: editingDraft.paperSize,
                    showPrice: editingDraft.showPrice,
                    showCashier: editingDraft.showCashier,
                    showSku: editingDraft.showSku,
                    showNote: editingDraft.showNote,
                  });
                  await printReceiptBluetooth(text);
                  setPrintMsg('Tes cetak Bluetooth berhasil.');
                } catch (err) {
                  setPrintMsg((err as Error)?.message || 'Gagal cetak Bluetooth.');
                }
              }}
              class="px-3 py-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Icon name="printer" className="w-3.5 h-3.5" />
              <span>Tes Cetak Bluetooth</span>
            </button>
          </div>
          {printMsg && (
            <div class="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-1.5">
              {printMsg}
            </div>
          )}
          {(() => {
            const w = editingDraft.paperSize === '80mm' ? 48 : 32;
            const sep = '-'.repeat(w);
            const headerLines = [
              ...wrapAndCenter(editingDraft.headerTitle || 'NAMA TOKO', w),
              ...(editingDraft.address ? wrapAndCenter(editingDraft.address, w) : []),
              ...(editingDraft.phone ? wrapAndCenter(`WA: ${editingDraft.phone}`, w) : []),
            ];
            const footerLines = editingDraft.footerNote
              ? wrapAndCenter(normalizeFooterText(editingDraft.footerNote), w)
              : [];
            return (
              <div
                class={`mx-auto bg-stone-50 border border-dashed border-stone-300 rounded-xl p-3 font-mono text-[11px] leading-snug text-stone-800 ${
                  editingDraft.paperSize === '58mm' ? 'max-w-[260px]' : 'max-w-[340px]'
                }`}
              >
                <pre class="whitespace-pre font-mono text-[11px] overflow-x-hidden">
{[
  ...headerLines,
  sep,
  formatItemLine('Tanggal', '13/12/2026 12:15', w),
  ...(editingDraft.showCashier ? [formatItemLine('Petugas', 'Admin', w)] : []),
  sep,
  formatItemLine('Tepung Cakra (2 pcs)', editingDraft.showPrice ? 'Rp 26.000' : '', w),
  ...(editingDraft.showSku ? ['SBM-068339'] : []),
  ...(editingDraft.showPrice ? [sep, formatItemLine('TOTAL', 'Rp 26.000', w)] : []),
  ...(editingDraft.showNote ? [sep, ...wrapAndCenter('Catatan: Contoh catatan', w)] : []),
  sep,
  ...footerLines,
].join('\n')}
                </pre>
                <div
                  dir="rtl"
                  class="mt-1.5 text-center font-bold text-xs text-stone-900 whitespace-nowrap"
                >
                  {ARABIC_FOOTER}
                </div>
              </div>
            );
          })()}
        </div>
      </div>
    );
  }

  // ── VIEW 1: DAFTAR TOKO (PILIH TOKO YANG MAU DIATUR) ─────────────────────
  return (
    <div class="space-y-4 pb-6">
      {/* Tambah Toko Offline */}
      <form
        onSubmit={handleAddOfflineStore}
        class="bg-white rounded-2xl border border-stone-100 shadow-[0_1px_3px_rgba(0,0,0,0.05)] p-3 flex gap-2"
      >
        <input
          type="text"
          value={newOfflineName}
          onInput={(e) => setNewOfflineName((e.target as HTMLInputElement).value)}
          placeholder="Tambah toko offline / cabang baru..."
          class="flex-1 min-h-[42px] px-3 rounded-xl bg-stone-50 border border-stone-200 text-sm font-semibold text-stone-900 focus:bg-white focus:outline-none focus:border-amber-600"
        />
        <button
          type="submit"
          disabled={!newOfflineName.trim()}
          class="min-h-[42px] px-3.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white font-bold text-xs flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-40 transition"
        >
          <Icon name="plus" className="w-4 h-4" />
          <span>Tambah</span>
        </button>
      </form>

      {/* Daftar Toko Offline */}
      <div class="space-y-2">
        <div class="px-1 text-xs font-bold text-stone-500 uppercase tracking-wider">
          Toko Offline ({offlineStores.length})
        </div>
        <div class="space-y-2">
          {offlineStores.map((st) => {
            const configured = !!configs[st.id];
            return (
              <div
                key={st.id}
                onClick={() => openEditor(st.id, st.name, true)}
                class="bg-white rounded-2xl border border-stone-100 shadow-[0_1px_3px_rgba(0,0,0,0.05)] px-4 py-3.5 flex items-center justify-between gap-2 cursor-pointer hover:border-amber-300 active:scale-[0.99] transition"
              >
                <div class="min-w-0">
                  <div class="text-sm font-bold text-stone-900 truncate">{st.name}</div>
                  <div class="text-[11px] text-stone-400 mt-0.5">
                    {configured ? `Diatur • ${configs[st.id].paperSize}` : 'Default • Ketuk untuk atur'}
                  </div>
                </div>
                <div class="flex items-center gap-2 shrink-0">
                  {offlineStores.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => handleDeleteOfflineStore(st, e)}
                      aria-label={`Hapus ${st.name}`}
                      class="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 hover:bg-rose-100 flex items-center justify-center cursor-pointer"
                    >
                      <Icon name="trash" className="w-4 h-4" />
                    </button>
                  )}
                  <span class="text-stone-400 font-bold text-base">&rsaquo;</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Daftar Toko Online */}
      <div class="space-y-2">
        <div class="px-1 text-xs font-bold text-stone-500 uppercase tracking-wider">
          Toko Online ({onlineStores.length})
        </div>
        <div class="space-y-2">
          {onlineStores.map((st) => {
            const configured = !!configs[st.id];
            return (
              <div
                key={st.id}
                onClick={() => openEditor(st.id, st.name, false)}
                class="bg-white rounded-2xl border border-stone-100 shadow-[0_1px_3px_rgba(0,0,0,0.05)] px-4 py-3.5 flex items-center justify-between gap-2 cursor-pointer hover:border-amber-300 active:scale-[0.99] transition"
              >
                <div class="min-w-0">
                  <div class="text-sm font-bold text-stone-900 truncate">{st.name}</div>
                  <div class="text-[11px] text-stone-400 mt-0.5">
                    {configured ? `Diatur • ${configs[st.id].paperSize}` : 'Default • Ketuk untuk atur'}
                  </div>
                </div>
                <span class="text-stone-400 font-bold text-base shrink-0">&rsaquo;</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
