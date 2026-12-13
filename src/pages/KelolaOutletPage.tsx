import { useEffect, useState } from 'preact/hooks';
import { db } from '../lib/db';
import { getSupabase } from '../lib/supabase';
import { newId } from '../lib/format';
import { Icon } from '../components/Icon';

export interface OutletStore {
  id: string;
  name: string;
  address?: string;
  phone?: string;
}

const OFFLINE_STORES_KEY = 'offline_stores';

const DEFAULT_OUTLETS: OutletStore[] = [
  { id: 'offline-utama', name: 'Serba Baking Mitarasa', address: '', phone: '' },
];

async function saveOutlets(list: OutletStore[]): Promise<void> {
  const value = JSON.stringify(list);
  await db.settings.put({ key: OFFLINE_STORES_KEY, value });
  if (navigator.onLine) {
    try {
      const supabase = getSupabase();
      await supabase.from('settings').upsert({ key: OFFLINE_STORES_KEY, value }, { onConflict: 'key' });
    } catch {
      // Abaikan jika offline
    }
  }
}

export function KelolaOutletPage() {
  const [outlets, setOutlets] = useState<OutletStore[]>(DEFAULT_OUTLETS);
  const [newName, setNewName] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [newPhone, setNewPhone] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editPhone, setEditPhone] = useState('');

  const loadOutlets = async () => {
    const local = await db.settings.get(OFFLINE_STORES_KEY);
    if (local?.value) {
      try {
        const parsed = JSON.parse(local.value) as OutletStore[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          setOutlets(parsed);
          return;
        }
      } catch {
        // fallback
      }
    }
    if (navigator.onLine) {
      try {
        const supabase = getSupabase();
        const { data } = await supabase.from('settings').select('value').eq('key', OFFLINE_STORES_KEY).maybeSingle();
        if (data?.value) {
          const parsed = JSON.parse(data.value) as OutletStore[];
          if (Array.isArray(parsed) && parsed.length > 0) {
            await db.settings.put({ key: OFFLINE_STORES_KEY, value: data.value });
            setOutlets(parsed);
            return;
          }
        }
      } catch {
        // fallback
      }
    }
    setOutlets(DEFAULT_OUTLETS);
  };

  useEffect(() => {
    loadOutlets();
    const onSynced = () => { loadOutlets(); };
    window.addEventListener('serbabaking:synced', onSynced);
    return () => window.removeEventListener('serbabaking:synced', onSynced);
  }, []);

  const handleAdd = async (e: Event) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    if (outlets.some((o) => o.name.toLowerCase() === trimmed.toLowerCase())) return;
    const next: OutletStore[] = [
      ...outlets,
      { id: `offline-${newId().slice(0, 8)}`, name: trimmed, address: newAddress.trim(), phone: newPhone.trim() },
    ];
    setOutlets(next);
    setNewName(''); setNewAddress(''); setNewPhone('');
    await saveOutlets(next);
  };

  const startEdit = (o: OutletStore) => {
    setEditingId(o.id);
    setEditName(o.name);
    setEditAddress(o.address ?? '');
    setEditPhone(o.phone ?? '');
  };

  const handleSaveEdit = async (e: Event) => {
    e.preventDefault();
    if (!editingId || !editName.trim()) return;
    const next = outlets.map((o) =>
      o.id === editingId
        ? { ...o, name: editName.trim(), address: editAddress.trim(), phone: editPhone.trim() }
        : o
    );
    setOutlets(next);
    setEditingId(null);
    await saveOutlets(next);
  };

  const handleDelete = async (o: OutletStore) => {
    if (outlets.length <= 1) return;
    if (!confirm(`Hapus outlet "${o.name}"?`)) return;
    const next = outlets.filter((x) => x.id !== o.id);
    setOutlets(next);
    await saveOutlets(next);
  };

  const inputCls =
    'w-full min-h-[42px] px-3 rounded-xl bg-stone-50 border border-stone-200 text-sm font-semibold text-stone-900 focus:bg-white focus:outline-none focus:border-amber-600';

  return (
    <div class="space-y-4 pb-6">
      <form
        onSubmit={handleAdd}
        class="bg-white rounded-2xl border border-stone-100 shadow-[0_1px_3px_rgba(0,0,0,0.05)] p-4 space-y-2.5"
      >
        <div class="text-xs font-bold text-stone-600">Tambah Outlet / Toko</div>
        <input
          type="text"
          value={newName}
          onInput={(e) => setNewName((e.target as HTMLInputElement).value)}
          placeholder="Nama toko / outlet (misal: Serba Baking Cabang 2)..."
          class={inputCls}
        />
        <div class="grid grid-cols-2 gap-2">
          <input
            type="text"
            value={newAddress}
            onInput={(e) => setNewAddress((e.target as HTMLInputElement).value)}
            placeholder="Alamat (opsional)..."
            class={inputCls}
          />
          <input
            type="text"
            value={newPhone}
            onInput={(e) => setNewPhone((e.target as HTMLInputElement).value)}
            placeholder="No. HP / WA (opsional)..."
            class={inputCls}
          />
        </div>
        <button
          type="submit"
          disabled={!newName.trim()}
          class="w-full min-h-[44px] rounded-xl bg-amber-700 hover:bg-amber-800 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 transition"
        >
          <Icon name="plus" className="w-4 h-4" />
          <span>Tambah Outlet</span>
        </button>
      </form>

      <div class="space-y-2">
        <div class="px-1 text-xs font-bold text-stone-500">
          Daftar Outlet ({outlets.length})
        </div>
        {outlets.map((o) => (
          <div
            key={o.id}
            class="bg-white rounded-2xl border border-stone-100 shadow-[0_1px_3px_rgba(0,0,0,0.05)] p-4"
          >
            {editingId === o.id ? (
              <form onSubmit={handleSaveEdit} class="space-y-2.5">
                <input
                  type="text"
                  value={editName}
                  onInput={(e) => setEditName((e.target as HTMLInputElement).value)}
                  class={inputCls}
                  autoFocus
                />
                <div class="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={editAddress}
                    onInput={(e) => setEditAddress((e.target as HTMLInputElement).value)}
                    placeholder="Alamat..."
                    class={inputCls}
                  />
                  <input
                    type="text"
                    value={editPhone}
                    onInput={(e) => setEditPhone((e.target as HTMLInputElement).value)}
                    placeholder="No. HP / WA..."
                    class={inputCls}
                  />
                </div>
                <div class="flex gap-2">
                  <button
                    type="submit"
                    disabled={!editName.trim()}
                    class="flex-1 min-h-[40px] rounded-xl bg-amber-700 text-white text-xs font-bold cursor-pointer disabled:opacity-40"
                  >
                    Simpan
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingId(null)}
                    class="px-4 min-h-[40px] rounded-xl bg-stone-100 text-stone-700 text-xs font-bold cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              </form>
            ) : (
              <div class="flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <div class="text-sm font-bold text-stone-900 truncate">{o.name}</div>
                  {(o.address || o.phone) && (
                    <div class="text-[11px] text-stone-500 mt-0.5 truncate">
                      {[o.address, o.phone].filter(Boolean).join(' • ')}
                    </div>
                  )}
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => startEdit(o)}
                    aria-label={`Edit ${o.name}`}
                    class="w-8 h-8 rounded-xl bg-stone-100 text-stone-600 hover:bg-stone-200 flex items-center justify-center cursor-pointer"
                  >
                    <Icon name="edit" className="w-4 h-4" />
                  </button>
                  {outlets.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleDelete(o)}
                      aria-label={`Hapus ${o.name}`}
                      class="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 hover:bg-rose-100 flex items-center justify-center cursor-pointer"
                    >
                      <Icon name="trash" className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
