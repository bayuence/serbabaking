import { useEffect, useState } from 'preact/hooks';
import { db } from '../../lib/db';
import { logAudit } from '../../lib/ledger';
import { newId } from '../../lib/format';
import type { Supplier, User } from '../../types/models';
import { Icon } from '../../components/Icon';

interface SupplierPageProps {
  user: User;
}

export function SupplierPage({ user }: SupplierPageProps) {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');

  const loadData = async () => {
    const list = await db.suppliers.orderBy('name').toArray();
    setSuppliers(list);
  };

  useEffect(() => {
    loadData();
    const onSynced = () => { loadData(); };
    window.addEventListener('serbabaking:synced', onSynced);
    return () => window.removeEventListener('serbabaking:synced', onSynced);
  }, []);

  const openAdd = () => {
    setEditing(null);
    setName('');
    setPhone('');
    setAddress('');
    setShowForm(true);
  };

  const openEdit = (s: Supplier) => {
    setEditing(s);
    setName(s.name);
    setPhone(s.phone ?? '');
    setAddress(s.address ?? '');
    setShowForm(true);
  };

  const handleSave = async (e: Event) => {
    e.preventDefault();
    if (!name.trim()) return;
    const item: Supplier = {
      id: editing?.id ?? newId(),
      name: name.trim(),
      phone: phone.trim(),
      address: address.trim(),
      note: editing?.note ?? '',
    };
    await db.suppliers.put(item);
    await logAudit({
      userId: user.id,
      action: editing ? 'edit' : 'tambah',
      entity: 'supplier',
      entityId: item.id,
      detail: `${editing ? 'Edit' : 'Tambah'} supplier ${item.name}`,
    });
    setShowForm(false);
    await loadData();
  };

  const handleDelete = async (s: Supplier) => {
    if (!confirm(`Hapus supplier "${s.name}"?`)) return;
    await db.suppliers.delete(s.id);
    await logAudit({
      userId: user.id,
      action: 'hapus',
      entity: 'supplier',
      entityId: s.id,
      detail: `Hapus supplier ${s.name}`,
    });
    await loadData();
  };

  const q = search.trim().toLowerCase();
  const filtered = suppliers.filter((s) => {
    if (!q) return true;
    return (
      s.name.toLowerCase().includes(q) ||
      (s.phone ?? '').toLowerCase().includes(q) ||
      (s.address ?? '').toLowerCase().includes(q)
    );
  });

  return (
    <div class="space-y-4 pb-6">
      <div class="flex gap-2">
        <div class="relative flex-1">
          <span class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400">
            <Icon name="search" className="w-4 h-4" />
          </span>
          <input
            type="search"
            value={search}
            onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
            placeholder="Cari nama atau No HP supplier..."
            class="w-full min-h-[42px] pl-10 pr-3 rounded-2xl bg-white border border-stone-200 text-sm focus:outline-none focus:border-amber-600"
          />
        </div>
        <button
          type="button"
          onClick={openAdd}
          class="min-h-[42px] px-4 rounded-2xl bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <Icon name="plus" className="w-4 h-4" />
          <span>Tambah</span>
        </button>
      </div>

      {filtered.length === 0 ? (
        <div class="bg-white rounded-2xl border border-stone-100 p-8 text-center text-stone-400 text-sm">
          Belum ada data supplier.
        </div>
      ) : (
        <div class="space-y-2.5">
          {filtered.map((s) => (
            <div
              key={s.id}
              class="bg-white rounded-2xl border border-stone-100 shadow-[0_1px_3px_rgba(0,0,0,0.05)] p-4 flex items-start justify-between gap-3"
            >
              <div class="min-w-0">
                <div class="font-bold text-sm text-stone-900">{s.name}</div>
                {s.phone && <div class="text-xs text-stone-600 font-mono mt-0.5">{s.phone}</div>}
                {s.address && <div class="text-[11px] text-stone-400 mt-0.5">{s.address}</div>}
              </div>
              <div class="flex gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => openEdit(s)}
                  class="w-9 h-9 rounded-xl bg-stone-100 flex items-center justify-center text-stone-600 cursor-pointer"
                  aria-label="Edit"
                >
                  <Icon name="edit" className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(s)}
                  class="w-9 h-9 rounded-xl bg-rose-50 flex items-center justify-center text-rose-600 cursor-pointer"
                  aria-label="Hapus"
                >
                  <Icon name="trash" className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {showForm && (
        <div class="fixed inset-0 z-50 bg-stone-900/60 flex items-end sm:items-center justify-center">
          <form
            onSubmit={handleSave}
            class="bg-white rounded-t-3xl sm:rounded-2xl w-full max-w-[440px] p-5 space-y-3 shadow-2xl"
          >
            <div class="flex items-center justify-between">
              <h3 class="font-bold text-base text-stone-900">
                {editing ? 'Edit Supplier' : 'Tambah Supplier'}
              </h3>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                class="w-9 h-9 rounded-full bg-stone-100 flex items-center justify-center text-stone-500 cursor-pointer"
              >
                <Icon name="close" className="w-5 h-5" />
              </button>
            </div>
            <div>
              <label class="block text-xs font-bold text-stone-700 mb-1">Nama Supplier *</label>
              <input
                type="text"
                required
                value={name}
                onInput={(e) => setName((e.target as HTMLInputElement).value)}
                placeholder="Contoh: PT Sumber Makmur"
                class="w-full min-h-[42px] px-3 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            <div>
              <label class="block text-xs font-bold text-stone-700 mb-1">No. HP / WhatsApp</label>
              <input
                type="tel"
                value={phone}
                onInput={(e) => setPhone((e.target as HTMLInputElement).value)}
                placeholder="Contoh: 08123456789"
                class="w-full min-h-[42px] px-3 rounded-xl border border-stone-200 text-sm font-mono"
              />
            </div>
            <div>
              <label class="block text-xs font-bold text-stone-700 mb-1">Alamat (Opsional)</label>
              <input
                type="text"
                value={address}
                onInput={(e) => setAddress((e.target as HTMLInputElement).value)}
                placeholder="Alamat supplier..."
                class="w-full min-h-[42px] px-3 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            <button
              type="submit"
              class="w-full min-h-[46px] rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-sm font-bold cursor-pointer"
            >
              Simpan Supplier
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
