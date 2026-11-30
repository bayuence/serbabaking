import { useState } from 'preact/hooks';
import { db } from '../lib/db';
import { newId } from '../lib/format';
import type { Category, Product, Unit } from '../types/models';
import { Icon } from './Icon';

interface QuickAddProductModalProps {
  open: boolean;
  barcode: string;
  categories: Category[];
  units: Unit[];
  onClose: () => void;
  onCreated: (product: Product, unitId: string) => void;
}

export function QuickAddProductModal({
  open,
  barcode,
  categories,
  units,
  onClose,
  onCreated,
}: QuickAddProductModalProps) {
  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState(categories[0]?.id ?? '');
  const [unitId, setUnitId] = useState(units[0]?.id ?? '');
  const [sellPrice, setSellPrice] = useState('');
  const [buyPrice, setBuyPrice] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const handleSave = async (e: Event) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Nama barang wajib diisi');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const productId = newId();
      const now = new Date().toISOString();
      const chosenUnitId = unitId || units[0]?.id || 'unit-pcs';
      const product: Product = {
        id: productId,
        sku: 'SBM-' + Date.now().toString().slice(-5),
        name: name.trim(),
        category_id: categoryId || categories[0]?.id || 'cat-tepung',
        brand: '',
        base_unit_id: chosenUnitId,
        buy_price_last: Number(buyPrice) || 0,
        sell_price: Number(sellPrice) || 0,
        wholesale_price: Number(sellPrice) || 0,
        min_stock: 5,
        track_expiry: true,
        active: true,
        created_at: now,
      };

      await db.transaction('rw', [db.products, db.product_barcodes], async () => {
        await db.products.add(product);
        await db.product_barcodes.add({
          id: newId(),
          product_id: productId,
          barcode,
          unit_id: chosenUnitId,
          qty_per_scan: 1,
        });
      });

      setName('');
      setSellPrice('');
      setBuyPrice('');
      onCreated(product, chosenUnitId);
    } catch {
      setError('Gagal menyimpan barang baru');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-stone-900/60 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white rounded-t-3xl sm:rounded-2xl w-full max-w-md shadow-xl overflow-hidden max-h-[90dvh] overflow-y-auto">
        <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold text-stone-900">Tambah Barang Baru Cepat</h3>
            <p className="text-xs text-stone-500">Barcode belum terdaftar: {barcode}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 cursor-pointer"
          >
            <Icon name="close" className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-3">
          {error && (
            <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm">
              {error}
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">Nama Barang</label>
            <input
              type="text"
              value={name}
              onInput={(e) => setName((e.target as HTMLInputElement).value)}
              placeholder="Contoh: Cokelat Meses Ceres 200g"
              autoFocus
              className="w-full min-h-[44px] px-3 rounded-xl border border-stone-300 focus:outline-none focus:border-amber-600"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">Kategori</label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId((e.target as HTMLSelectElement).value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-stone-300 bg-white"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">Satuan Dasar</label>
              <select
                value={unitId}
                onChange={(e) => setUnitId((e.target as HTMLSelectElement).value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-stone-300 bg-white"
              >
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">Harga Beli (Rp)</label>
              <input
                type="number"
                min={0}
                value={buyPrice}
                onInput={(e) => setBuyPrice((e.target as HTMLInputElement).value)}
                placeholder="0"
                className="w-full min-h-[44px] px-3 rounded-xl border border-stone-300"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">Harga Jual (Rp)</label>
              <input
                type="number"
                min={0}
                value={sellPrice}
                onInput={(e) => setSellPrice((e.target as HTMLInputElement).value)}
                placeholder="0"
                className="w-full min-h-[44px] px-3 rounded-xl border border-stone-300"
              />
            </div>
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-xl border border-stone-300 text-stone-700 font-semibold text-sm cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white font-semibold text-sm cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : 'Simpan & Lanjut Scan'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
