import { useEffect, useState } from 'preact/hooks';
import { BrowserQRCodeReader, BrowserQRCodeSvgWriter } from '@zxing/browser';
import { db } from '../lib/db';
import { getSupabase } from '../lib/supabase';
import type { OutletStore } from './KelolaOutletPage';

export interface QrisConfig {
  outletId: string;
  outletName: string;
  payload: string;
  updatedAt: string;
}

const QRIS_SETTINGS_KEY = 'qris_configs';
const OFFLINE_STORES_KEY = 'offline_stores';

const DEFAULT_OUTLETS: OutletStore[] = [
  { id: 'offline-utama', name: 'Serba Baking Mitarasa' },
];

async function saveQrisMap(map: Record<string, QrisConfig>): Promise<void> {
  const value = JSON.stringify(map);
  await db.settings.put({ key: QRIS_SETTINGS_KEY, value });
  if (navigator.onLine) {
    try {
      const supabase = getSupabase();
      await supabase.from('settings').upsert({ key: QRIS_SETTINGS_KEY, value }, { onConflict: 'key' });
    } catch {
      // Abaikan jika offline
    }
  }
}

export function QrSvgPreview({ value, size = 180 }: { value: string; size?: number }) {
  const [svgHtml, setSvgHtml] = useState('');
  useEffect(() => {
    if (!value) {
      setSvgHtml('');
      return;
    }
    try {
      const writer = new BrowserQRCodeSvgWriter();
      const el = writer.write(value, size, size);
      el.setAttribute('style', 'width:100%;height:auto;max-width:' + size + 'px;display:block;margin:auto;');
      setSvgHtml(el.outerHTML);
    } catch {
      setSvgHtml('');
    }
  }, [value, size]);

  if (!svgHtml) return null;
  return <div dangerouslySetInnerHTML={{ __html: svgHtml }} />;
}

export function KelolaQrisPage() {
  const [outlets, setOutlets] = useState<OutletStore[]>(DEFAULT_OUTLETS);
  const [configs, setConfigs] = useState<Record<string, QrisConfig>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [manualPayload, setManualPayload] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [savedMsg, setSavedMsg] = useState(false);
  const [decoding, setDecoding] = useState(false);

  const loadAll = async () => {
    const [offSetting, qrisSetting] = await Promise.all([
      db.settings.get(OFFLINE_STORES_KEY),
      db.settings.get(QRIS_SETTINGS_KEY),
    ]);
    let list: OutletStore[] = DEFAULT_OUTLETS;
    if (offSetting?.value) {
      try {
        const parsed = JSON.parse(offSetting.value) as OutletStore[];
        if (Array.isArray(parsed) && parsed.length > 0) list = parsed;
      } catch {
        // default
      }
    }
    setOutlets(list);

    let map: Record<string, QrisConfig> = {};
    if (qrisSetting?.value) {
      try {
        map = JSON.parse(qrisSetting.value) as Record<string, QrisConfig>;
      } catch {
        map = {};
      }
    } else if (navigator.onLine) {
      try {
        const supabase = getSupabase();
        const { data } = await supabase.from('settings').select('value').eq('key', QRIS_SETTINGS_KEY).maybeSingle();
        if (data?.value) {
          map = JSON.parse(data.value) as Record<string, QrisConfig>;
          await db.settings.put({ key: QRIS_SETTINGS_KEY, value: data.value });
        }
      } catch {
        // default
      }
    }
    setConfigs(map);
  };

  useEffect(() => {
    loadAll();
    const onSynced = () => { loadAll(); };
    window.addEventListener('serbabaking:synced', onSynced);
    return () => window.removeEventListener('serbabaking:synced', onSynced);
  }, []);

  const openOutlet = (o: OutletStore) => {
    setSelectedId(o.id);
    setManualPayload(configs[o.id]?.payload ?? '');
    setErrorMsg('');
    setSavedMsg(false);
  };

  const handleFileUpload = async (e: Event) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    setErrorMsg('');
    setDecoding(true);
    const url = URL.createObjectURL(file);
    try {
      const reader = new BrowserQRCodeReader();
      const result = await reader.decodeFromImageUrl(url);
      const text = result.getText().trim();
      if (!text.startsWith('000201')) {
        setErrorMsg('Gambar QR bukan format QRIS standar (harus diawali 000201).');
      } else {
        setManualPayload(text);
      }
    } catch {
      setErrorMsg('QRIS tidak terbaca dari foto. Pastikan foto QRIS jelas & tidak terpotong.');
    } finally {
      URL.revokeObjectURL(url);
      setDecoding(false);
    }
  };

  const handleSave = async (e: Event) => {
    e.preventDefault();
    if (!selectedId) return;
    const outlet = outlets.find((o) => o.id === selectedId);
    const trimmed = manualPayload.trim();
    if (!trimmed) {
      setErrorMsg('Upload foto QRIS atau tempel kode QRIS terlebih dahulu.');
      return;
    }
    const next: Record<string, QrisConfig> = {
      ...configs,
      [selectedId]: {
        outletId: selectedId,
        outletName: outlet?.name ?? selectedId,
        payload: trimmed,
        updatedAt: new Date().toISOString(),
      },
    };
    setConfigs(next);
    await saveQrisMap(next);
    setSavedMsg(true);
    setTimeout(() => setSavedMsg(false), 2000);
  };

  const handleDelete = async () => {
    if (!selectedId || !configs[selectedId]) return;
    if (!confirm('Hapus QRIS untuk outlet ini?')) return;
    const next = { ...configs };
    delete next[selectedId];
    setConfigs(next);
    setManualPayload('');
    await saveQrisMap(next);
  };

  if (selectedId) {
    const outlet = outlets.find((o) => o.id === selectedId);
    return (
      <div class="space-y-4 pb-6">
        <div class="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSelectedId(null)}
            class="px-3 py-2 rounded-xl bg-white border border-stone-200 text-xs font-bold text-stone-700 hover:bg-stone-50 cursor-pointer flex items-center gap-1.5"
          >
            <span>&larr;</span>
            <span>Pilih Outlet Lain</span>
          </button>
          {savedMsg && (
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
            QRIS: {outlet?.name}
          </div>

          <div>
            <label class="block text-xs font-bold text-stone-600 mb-1.5">Upload Foto QRIS Statis</label>
            <input
              type="file"
              accept="image/*"
              onChange={handleFileUpload}
              class="block w-full text-xs text-stone-600 file:mr-3 file:py-2 file:px-3.5 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-amber-700 file:text-white hover:file:bg-amber-800 cursor-pointer"
            />
            {decoding && <div class="text-xs text-amber-700 font-semibold mt-1.5">Membaca QRIS dari foto...</div>}
          </div>

          <div>
            <label class="block text-xs font-bold text-stone-600 mb-1">Kode QRIS Terbaca</label>
            <textarea
              rows={3}
              value={manualPayload}
              onInput={(e) => setManualPayload((e.target as HTMLTextAreaElement).value)}
              placeholder="Otomatis terisi setelah upload foto QRIS..."
              class="w-full px-3 py-2 rounded-xl bg-stone-50 border border-stone-200 font-mono text-[11px] text-stone-800 focus:bg-white focus:outline-none focus:border-amber-600"
            />
          </div>

          {errorMsg && (
            <div class="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700">
              {errorMsg}
            </div>
          )}

          {manualPayload.trim() && (
            <div class="rounded-2xl bg-stone-50 border border-stone-200 p-4 text-center space-y-2">
              <div class="text-[11px] font-bold text-stone-500 uppercase">Pratinjau QRIS</div>
              <QrSvgPreview value={manualPayload.trim()} size={180} />
            </div>
          )}

          <div class="flex gap-2">
            {configs[selectedId] && (
              <button
                type="button"
                onClick={handleDelete}
                class="px-4 min-h-[46px] rounded-xl bg-rose-50 text-rose-600 font-bold text-xs cursor-pointer"
              >
                Hapus
              </button>
            )}
            <button
              type="submit"
              class="flex-1 min-h-[46px] rounded-xl bg-amber-700 hover:bg-amber-800 text-white font-bold text-sm cursor-pointer transition"
            >
              Simpan QRIS
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div class="space-y-3 pb-6">
      <div class="px-1 text-xs font-bold text-stone-500 uppercase tracking-wider">
        Pilih Outlet untuk Atur QRIS ({outlets.length})
      </div>
      {outlets.map((o) => {
        const hasQris = !!configs[o.id]?.payload;
        return (
          <div
            key={o.id}
            onClick={() => openOutlet(o)}
            class="bg-white rounded-2xl border border-stone-100 shadow-[0_1px_3px_rgba(0,0,0,0.05)] px-4 py-3.5 flex items-center justify-between gap-2 cursor-pointer hover:border-amber-300 active:scale-[0.99] transition"
          >
            <div class="min-w-0">
              <div class="text-sm font-bold text-stone-900 truncate">{o.name}</div>
              <div class={`text-[11px] mt-0.5 font-semibold ${hasQris ? 'text-emerald-700' : 'text-stone-400'}`}>
                {hasQris ? 'QRIS Terpasang (Siap Dinamis)' : 'Belum diatur • Ketuk untuk upload'}
              </div>
            </div>
            <span class="text-stone-400 font-bold text-base shrink-0">&rsaquo;</span>
          </div>
        );
      })}
    </div>
  );
}
