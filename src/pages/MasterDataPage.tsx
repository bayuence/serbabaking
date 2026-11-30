import { useEffect, useState } from 'preact/hooks';
import { db } from '../lib/db';
import { newId } from '../lib/format';
import type { Category, Unit } from '../types/models';
import { Icon } from '../components/Icon';
import { getSupabase } from '../lib/supabase';
import { pullCategories, pullUnits, subscribeRealtime } from '../lib/sync';

export function MasterDataPage() {
  const [subTab, setSubTab] = useState<'kategori' | 'satuan'>('kategori');
  const [categories, setCategories] = useState<Category[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);

  const [catName, setCatName] = useState('');
  const [editingCat, setEditingCat] = useState<Category | null>(null);

  const [unitName, setUnitName] = useState('');
  const [editingUnit, setEditingUnit] = useState<Unit | null>(null);

  const loadData = async () => {
    if (navigator.onLine) {
      await Promise.all([pullCategories(), pullUnits()]).catch(() => {});
    }
    const [c, u] = await Promise.all([
      db.categories.toArray(),
      db.units.toArray(),
    ]);

    // Hapus duplikasi nama di tampilan
    const uniqueCats = Array.from(new Map(c.map(item => [item.name.toLowerCase().trim(), item])).values());
    const uniqueUnits = Array.from(new Map(u.map(item => [item.name.toLowerCase().trim(), item])).values());

    setCategories(uniqueCats);
    setUnits(uniqueUnits);
  };

  useEffect(() => {
    loadData();
    const unsubscribe = subscribeRealtime(() => {
      loadData();
    });
    return () => unsubscribe();
  }, []);

  const handleSaveCat = async (e: Event) => {
    e.preventDefault();
    const trimmed = catName.trim();
    if (!trimmed) return;
    const supabase = getSupabase();

    if (editingCat) {
      await db.categories.update(editingCat.id, { name: trimmed });
      if (navigator.onLine) {
        await supabase.from('categories').update({ name: trimmed }).eq('id', editingCat.id);
      }
      setEditingCat(null);
    } else {
      const catId = newId();
      await db.categories.add({ id: catId, name: trimmed });
      if (navigator.onLine) {
        await supabase.from('categories').insert({ id: catId, name: trimmed });
      }
    }
    setCatName('');
    await loadData();
  };

  const handleDeleteCat = async (id: string) => {
    if (!confirm('Hapus kategori ini?')) return;
    await db.categories.delete(id);
    if (navigator.onLine) {
      const supabase = getSupabase();
      await supabase.from('categories').delete().eq('id', id);
    }
    await loadData();
  };

  const handleSaveUnit = async (e: Event) => {
    e.preventDefault();
    const trimmed = unitName.trim();
    if (!trimmed) return;
    const supabase = getSupabase();

    if (editingUnit) {
      await db.units.update(editingUnit.id, { name: trimmed });
      if (navigator.onLine) {
        await supabase.from('units').update({ name: trimmed }).eq('id', editingUnit.id);
      }
      setEditingUnit(null);
    } else {
      const unitId = newId();
      await db.units.add({ id: unitId, name: trimmed });
      if (navigator.onLine) {
        await supabase.from('units').insert({ id: unitId, name: trimmed });
      }
    }
    setUnitName('');
    await loadData();
  };

  const handleDeleteUnit = async (id: string) => {
    if (!confirm('Hapus satuan ini?')) return;
    await db.units.delete(id);
    if (navigator.onLine) {
      const supabase = getSupabase();
      await supabase.from('units').delete().eq('id', id);
    }
    await loadData();
  };

  return (
    <div className="space-y-4">
      {/* Sub-tab */}
      <div className="grid grid-cols-2 gap-2 bg-white p-1.5 rounded-2xl border border-stone-100 shadow-sm">
        <button
          type="button"
          onClick={() => setSubTab('kategori')}
          className={`min-h-[40px] rounded-xl text-xs font-bold cursor-pointer transition ${
            subTab === 'kategori' ? 'bg-amber-700 text-white' : 'text-stone-600'
          }`}
        >
          Kelola Kategori
        </button>
        <button
          type="button"
          onClick={() => setSubTab('satuan')}
          className={`min-h-[40px] rounded-xl text-xs font-bold cursor-pointer transition ${
            subTab === 'satuan' ? 'bg-amber-700 text-white' : 'text-stone-600'
          }`}
        >
          Kelola Satuan
        </button>
      </div>

      {subTab === 'kategori' ? (
        <div className="space-y-3">
          <form onSubmit={handleSaveCat} className="bg-white rounded-2xl p-4 border border-stone-100 shadow-sm space-y-2.5">
            <div className="text-xs font-bold text-stone-700">
              {editingCat ? 'Ubah Kategori' : 'Tambah Kategori Baru'}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={catName}
                onInput={(e) => setCatName((e.target as HTMLInputElement).value)}
                placeholder="Nama kategori (misal: Tepung, Cokelat)..."
                className="flex-1 min-h-[42px] px-3 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-amber-600"
                required
              />
              <button
                type="submit"
                className="px-4 min-h-[42px] rounded-xl bg-amber-700 text-white text-xs font-bold cursor-pointer"
              >
                {editingCat ? 'Simpan' : 'Tambah'}
              </button>
              {editingCat && (
                <button
                  type="button"
                  onClick={() => { setEditingCat(null); setCatName(''); }}
                  className="px-3 min-h-[42px] rounded-xl bg-stone-100 text-stone-600 text-xs font-bold cursor-pointer"
                >
                  Batal
                </button>
              )}
            </div>
          </form>

          <div className="space-y-2">
            {categories.map((c) => (
              <div key={c.id} className="bg-white rounded-2xl px-4 py-3 border border-stone-100 flex items-center justify-between">
                <span className="text-sm font-bold text-stone-800">{c.name}</span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => { setEditingCat(c); setCatName(c.name); }}
                    className="w-8 h-8 rounded-lg bg-stone-100 flex items-center justify-center text-stone-600 cursor-pointer"
                  >
                    <Icon name="edit" className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteCat(c.id)}
                    className="w-8 h-8 rounded-lg bg-rose-50 flex items-center justify-center text-rose-600 cursor-pointer"
                  >
                    <Icon name="trash" className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <form onSubmit={handleSaveUnit} className="bg-white rounded-2xl p-4 border border-stone-100 shadow-sm space-y-2.5">
            <div className="text-xs font-bold text-stone-700">
              {editingUnit ? 'Ubah Satuan' : 'Tambah Satuan / Kemasan Baru'}
            </div>
            <input
              type="text"
              value={unitName}
              onInput={(e) => setUnitName((e.target as HTMLInputElement).value)}
              placeholder="Nama satuan/kemasan (pcs, dus, kg, pack)..."
              className="w-full min-h-[42px] px-3 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-amber-600"
              required
            />
            <div className="flex gap-2">
              <button
                type="submit"
                className="flex-1 min-h-[42px] rounded-xl bg-amber-700 text-white text-xs font-bold cursor-pointer"
              >
                {editingUnit ? 'Simpan Perubahan' : 'Tambah Satuan'}
              </button>
              {editingUnit && (
                <button
                  type="button"
                  onClick={() => { setEditingUnit(null); setUnitName(''); }}
                  className="px-4 min-h-[42px] rounded-xl bg-stone-100 text-stone-600 text-xs font-bold cursor-pointer"
                >
                  Batal
                </button>
              )}
            </div>
          </form>

          <div className="space-y-2">
            {units.map((u) => (
              <div key={u.id} className="bg-white rounded-2xl px-4 py-3 border border-stone-100 flex items-center justify-between">
                <span className="text-sm font-bold text-stone-800">{u.name}</span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => { setEditingUnit(u); setUnitName(u.name); }}
                    className="w-8 h-8 rounded-lg bg-stone-100 flex items-center justify-center text-stone-600 cursor-pointer"
                  >
                    <Icon name="edit" className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteUnit(u.id)}
                    className="w-8 h-8 rounded-lg bg-rose-50 flex items-center justify-center text-rose-600 cursor-pointer"
                  >
                    <Icon name="trash" className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
