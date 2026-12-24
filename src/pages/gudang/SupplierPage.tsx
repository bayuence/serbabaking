import { useEffect, useState } from 'preact/hooks';
import { db } from '../../lib/db';
import { fullSync } from '../../lib/sync';
import { getSupabase } from '../../lib/supabase';
import { logAudit } from '../../lib/ledger';
import { newId } from '../../lib/format';
import type { Supplier, SupplierSalesRep, User } from '../../types/models';
import { Icon } from '../../components/Icon';

interface SupplierPageProps {
  user: User;
}

export function SupplierPage({ user }: SupplierPageProps) {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [activeTab, setActiveTab] = useState<'distributor' | 'sales_brand'>('distributor');
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [supType, setSupType] = useState<'distributor' | 'sales_brand'>('distributor');
  const [brand, setBrand] = useState('');
  const [salesList, setSalesList] = useState<SupplierSalesRep[]>([]);
  const [newSalesName, setNewSalesName] = useState('');
  const [newSalesPhone, setNewSalesPhone] = useState('');
  const [distributorIds, setDistributorIds] = useState<string[]>([]);
  const [linkedSalesIds, setLinkedSalesIds] = useState<string[]>([]);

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
    setSupType(activeTab);
    setBrand('');
    setSalesList([]);
    setNewSalesName('');
    setNewSalesPhone('');
    setDistributorIds([]);
    setLinkedSalesIds([]);
    setShowForm(true);
  };

  const openEdit = (s: Supplier) => {
    setEditing(s);
    setName(s.name);
    setPhone(s.phone ?? '');
    setAddress(s.address ?? '');
    setSupType(s.type ?? 'distributor');
    setBrand(s.brand ?? '');
    setSalesList(s.sales_list ? [...s.sales_list] : []);
    setNewSalesName('');
    setNewSalesPhone('');
    setDistributorIds(s.distributor_ids ? [...s.distributor_ids] : []);
    setLinkedSalesIds(
      suppliers
        .filter((x) => x.type === 'sales_brand' && (x.distributor_ids ?? []).includes(s.id))
        .map((x) => x.id)
    );
    setShowForm(true);
  };

  const handleAddSalesRep = () => {
    if (!newSalesName.trim()) return;
    setSalesList((prev) => [
      ...prev,
      { id: newId(), name: newSalesName.trim(), phone: newSalesPhone.trim() },
    ]);
    setNewSalesName('');
    setNewSalesPhone('');
  };

  const normalizedInputName = name.trim().toLowerCase();
  const duplicateSupplier = normalizedInputName
    ? suppliers.find(
        (s) =>
          s.id !== editing?.id &&
          (s.type ?? 'distributor') === supType &&
          s.name.trim().toLowerCase() === normalizedInputName
      )
    : undefined;

  const handleSave = async (e: Event) => {
    e.preventDefault();
    if (!name.trim() || duplicateSupplier) return;
    const item: Supplier = {
      id: editing?.id ?? newId(),
      name: name.trim(),
      phone: phone.trim(),
      address: address.trim(),
      note: editing?.note ?? '',
      type: supType,
      brand: supType === 'sales_brand' ? brand.trim() : undefined,
      sales_list: supType === 'distributor' ? salesList : [],
      distributor_ids: supType === 'sales_brand' ? distributorIds : [],
    };
    await db.suppliers.put(item);
    if (supType === 'distributor') {
      const allBrandSales = suppliers.filter((x) => x.type === 'sales_brand');
      for (const bs of allBrandSales) {
        const currentIds = bs.distributor_ids ?? [];
        const shouldLink = linkedSalesIds.includes(bs.id);
        const isLinked = currentIds.includes(item.id);
        if (shouldLink && !isLinked) {
          await db.suppliers.put({ ...bs, distributor_ids: [...currentIds, item.id] });
        } else if (!shouldLink && isLinked) {
          await db.suppliers.put({ ...bs, distributor_ids: currentIds.filter((id) => id !== item.id) });
        }
      }
      // Sinkronkan juga sales internal PT ke tab Atur Sales agar muncul di kedua tab
      for (const rep of salesList) {
        const existing = allBrandSales.find(
          (x) => x.name.trim().toLowerCase() === rep.name.trim().toLowerCase()
        );
        if (!existing) {
          await db.suppliers.put({
            id: newId(),
            name: rep.name.trim(),
            phone: rep.phone?.trim() ?? '',
            address: '',
            note: '',
            type: 'sales_brand',
            distributor_ids: [item.id],
          });
        } else if (!(existing.distributor_ids ?? []).includes(item.id)) {
          await db.suppliers.put({
            ...existing,
            distributor_ids: [...(existing.distributor_ids ?? []), item.id],
          });
        }
      }
    }
    await logAudit({
      userId: user.id,
      action: editing ? 'edit' : 'tambah',
      entity: 'supplier',
      entityId: item.id,
      detail: `${editing ? 'Edit' : 'Tambah'} supplier ${item.name}`,
    });
    setShowForm(false);
    await loadData();
    if (navigator.onLine) fullSync({ push: true }).catch(() => {});
  };

  const handleDelete = async (s: Supplier) => {
    if (!confirm(`Hapus supplier "${s.name}"?`)) return;
    await db.suppliers.delete(s.id);
    if (navigator.onLine) {
      await getSupabase().from('suppliers').delete().eq('id', s.id);
    }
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
  const distributorCount = suppliers.filter((s) => s.type !== 'sales_brand').length;
  const salesCount = suppliers.filter((s) => s.type === 'sales_brand').length;
  const filtered = suppliers.filter((s) => {
    const isSalesBrand = s.type === 'sales_brand';
    if (activeTab === 'distributor' && isSalesBrand) return false;
    if (activeTab === 'sales_brand' && !isSalesBrand) return false;
    if (!q) return true;
    return (
      s.name.toLowerCase().includes(q) ||
      (s.brand ?? '').toLowerCase().includes(q) ||
      (s.phone ?? '').toLowerCase().includes(q) ||
      (s.address ?? '').toLowerCase().includes(q) ||
      (s.sales_list ?? []).some(
        (rep) => rep.name.toLowerCase().includes(q) || (rep.phone ?? '').toLowerCase().includes(q)
      )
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
          <span>{activeTab === 'distributor' ? 'Tambah PT' : 'Tambah Sales'}</span>
        </button>
      </div>

      <div class="grid grid-cols-2 gap-2 bg-stone-100 p-1 rounded-2xl">
        <button
          type="button"
          onClick={() => setActiveTab('distributor')}
          class={`min-h-[40px] rounded-xl text-xs font-bold cursor-pointer transition ${
            activeTab === 'distributor'
              ? 'bg-white text-amber-800 shadow-sm'
              : 'text-stone-600 hover:text-stone-900'
          }`}
        >
          Atur Distributor ({distributorCount})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('sales_brand')}
          class={`min-h-[40px] rounded-xl text-xs font-bold cursor-pointer transition ${
            activeTab === 'sales_brand'
              ? 'bg-white text-purple-800 shadow-sm'
              : 'text-stone-600 hover:text-stone-900'
          }`}
        >
          Atur Sales ({salesCount})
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
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    s.type === 'sales_brand'
                      ? ((s.distributor_ids?.length ?? 0) > 1
                          ? 'bg-purple-50 text-purple-700 border border-purple-200'
                          : 'bg-teal-50 text-teal-800 border border-teal-200')
                      : 'bg-amber-50 text-amber-800 border border-amber-200'
                  }`}>
                    {s.type === 'sales_brand'
                      ? ((s.distributor_ids?.length ?? 0) > 1 ? 'Sales Brand' : 'Sales')
                      : 'Distributor / PT'}
                  </span>
                  <div class="font-bold text-sm text-stone-900 break-words">{s.name}</div>
                  {s.type === 'sales_brand' && s.brand && (
                    <span class="text-[11px] font-semibold text-purple-700">({s.brand})</span>
                  )}
                </div>
                {s.phone && <div class="text-xs text-stone-600 font-mono mt-0.5">{s.type === 'sales_brand' ? 'WA:' : 'Kantor:'} {s.phone}</div>}
                {s.address && <div class="text-[11px] text-stone-400 mt-0.5">{s.address}</div>}
                {s.type === 'sales_brand' ? (
                  <div class="mt-2 flex flex-wrap gap-1.5">
                    {(s.distributor_ids && s.distributor_ids.length > 0) ? (
                      s.distributor_ids.map((ptId) => {
                        const pt = suppliers.find((x) => x.id === ptId);
                        if (!pt) return null;
                        return (
                          <span
                            key={ptId}
                            class="text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 rounded-lg"
                          >
                            Ikut PT: {pt.name}
                          </span>
                        );
                      })
                    ) : (
                      <span class="text-[10px] font-semibold text-stone-500 bg-stone-100 px-2 py-0.5 rounded-lg">
                        Tanpa PT / Langsung
                      </span>
                    )}
                  </div>
                ) : (
                  <div class="mt-2 flex flex-wrap gap-1.5">
                    {(() => {
                      const directSales = s.sales_list ?? [];
                      const linkedBrandSales = suppliers.filter(
                        (x) => x.type === 'sales_brand' && (x.distributor_ids ?? []).includes(s.id)
                      );
                      const seenNames = new Set(linkedBrandSales.map((b) => b.name.trim().toLowerCase()));
                      const uniqueDirect = directSales.filter((d) => !seenNames.has(d.name.trim().toLowerCase()));
                      if (uniqueDirect.length === 0 && linkedBrandSales.length === 0) {
                        return (
                          <span class="text-[10px] font-semibold text-stone-500 bg-stone-100 px-2 py-0.5 rounded-lg">
                            Distributor Langsung (Tanpa Sales)
                          </span>
                        );
                      }
                      return (
                        <>
                          {uniqueDirect.map((rep) => (
                            <span
                              key={rep.id}
                              class="text-[11px] font-semibold bg-teal-50 text-teal-800 border border-teal-200 px-2 py-0.5 rounded-lg"
                            >
                              Sales: {rep.name}{rep.phone ? ` (${rep.phone})` : ''}
                            </span>
                          ))}
                          {linkedBrandSales.map((bs) => {
                            const isMultiPt = (bs.distributor_ids?.length ?? 0) > 1;
                            return (
                              <span
                                key={bs.id}
                                class={`text-[11px] font-semibold px-2 py-0.5 rounded-lg border ${
                                  isMultiPt
                                    ? 'bg-purple-50 text-purple-800 border-purple-200'
                                    : 'bg-teal-50 text-teal-800 border-teal-200'
                                }`}
                              >
                                {isMultiPt ? 'Sales Brand' : 'Sales'}: {bs.name}{bs.phone ? ` (${bs.phone})` : ''}
                              </span>
                            );
                          })}
                        </>
                      );
                    })()}
                  </div>
                )}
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
            class="bg-white rounded-t-3xl sm:rounded-2xl w-full max-w-[460px] max-h-[90vh] overflow-y-auto p-5 space-y-3 shadow-2xl"
          >
            <div class="flex items-center justify-between">
              <h3 class="font-bold text-base text-stone-900">
                {supType === 'sales_brand'
                  ? (editing ? 'Edit Sales' : 'Tambah Sales')
                  : (editing ? 'Edit Distributor / PT' : 'Tambah Distributor / PT')}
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
              <label class="block text-xs font-bold text-stone-700 mb-1">
                {supType === 'sales_brand' ? 'Nama Sales *' : 'Nama Distributor / PT *'}
              </label>
              <input
                type="text"
                required
                value={name}
                onInput={(e) => setName((e.target as HTMLInputElement).value)}
                placeholder={supType === 'sales_brand' ? 'Contoh: Bpk Budi' : 'Contoh: PT Prambanan Kencana'}
                class={`w-full min-h-[42px] px-3 rounded-xl border text-sm ${
                  duplicateSupplier ? 'border-rose-400 bg-rose-50/40' : 'border-stone-200'
                }`}
              />
              {duplicateSupplier && (
                <div class="mt-1.5 rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700">
                  Nama "{duplicateSupplier.name}" sudah terdaftar! Gunakan nama lain agar tidak duplikat.
                </div>
              )}
            </div>
            <div>
              <label class="block text-xs font-bold text-stone-700 mb-1">
                {supType === 'sales_brand' ? 'No. HP / WhatsApp Sales (Opsional)' : 'No. HP / WhatsApp Utama (Opsional)'}
              </label>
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
                placeholder={supType === 'sales_brand' ? 'Alamat / area sales...' : 'Alamat distributor / kantor...'}
                class="w-full min-h-[42px] px-3 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            {supType === 'distributor' ? (
              <div class="border-t border-stone-100 pt-3 space-y-2">
                <div class="flex items-center justify-between">
                  <label class="block text-xs font-bold text-stone-700">Daftar Sales (Opsional)</label>
                  <span class="text-[10px] text-stone-400">Kosongkan jika distributor langsung</span>
                </div>
                {suppliers.some((x) => x.type === 'sales_brand') && (
                  <div class="space-y-1">
                    <div class="text-[11px] font-semibold text-stone-500">Pilih dari Daftar Sales:</div>
                    <div class="flex flex-wrap gap-1.5">
                      {suppliers
                        .filter((x) => x.type === 'sales_brand')
                        .map((bs) => {
                          const checked = linkedSalesIds.includes(bs.id);
                          return (
                            <button
                              key={bs.id}
                              type="button"
                              onClick={() =>
                                setLinkedSalesIds((prev) =>
                                  checked ? prev.filter((id) => id !== bs.id) : [...prev, bs.id]
                                )
                              }
                              class={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer transition ${
                                checked
                                  ? 'bg-purple-700 text-white border-purple-700'
                                  : 'bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100'
                              }`}
                            >
                              {checked ? '✓ ' : ''}{bs.name}{bs.brand ? ` (${bs.brand})` : ''}
                            </button>
                          );
                        })}
                    </div>
                  </div>
                )}
                {salesList.length > 0 && (
                  <div class="space-y-1.5">
                    {salesList.map((rep) => (
                      <div
                        key={rep.id}
                        class="flex items-center justify-between gap-2 bg-teal-50 border border-teal-200 rounded-xl px-3 py-1.5 text-xs"
                      >
                        <div class="min-w-0">
                          <span class="font-bold text-teal-900">{rep.name}</span>
                          {rep.phone && <span class="text-teal-700 font-mono ml-1.5">({rep.phone})</span>}
                        </div>
                        <button
                          type="button"
                          onClick={() => setSalesList((prev) => prev.filter((x) => x.id !== rep.id))}
                          class="text-rose-600 font-bold text-xs px-1.5 cursor-pointer"
                        >
                          Hapus
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <div class="grid grid-cols-12 gap-1.5">
                  <input
                    type="text"
                    value={newSalesName}
                    onInput={(e) => setNewSalesName((e.target as HTMLInputElement).value)}
                    placeholder="Nama sales..."
                    class="col-span-5 min-h-[38px] px-2.5 rounded-xl border border-stone-200 text-xs"
                  />
                  <input
                    type="tel"
                    value={newSalesPhone}
                    onInput={(e) => setNewSalesPhone((e.target as HTMLInputElement).value)}
                    placeholder="No. HP sales..."
                    class="col-span-5 min-h-[38px] px-2.5 rounded-xl border border-stone-200 text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={handleAddSalesRep}
                    class="col-span-2 min-h-[38px] rounded-xl bg-teal-700 text-white text-xs font-bold cursor-pointer"
                  >
                    + Add
                  </button>
                </div>
              </div>
            ) : (
              <div class="border-t border-stone-100 pt-3 space-y-2">
                <div class="flex items-center justify-between">
                  <label class="block text-xs font-bold text-stone-700">PT / Distributor yang Diikuti</label>
                  <span class="text-[10px] text-stone-400">Pilih PT dari Atur Distributor</span>
                </div>
                <div class="flex flex-wrap gap-1.5">
                  {suppliers
                    .filter((x) => x.type !== 'sales_brand' && x.id !== editing?.id)
                    .map((pt) => {
                      const checked = distributorIds.includes(pt.id);
                      return (
                        <button
                          key={pt.id}
                          type="button"
                          onClick={() =>
                            setDistributorIds((prev) =>
                              checked ? prev.filter((id) => id !== pt.id) : [...prev, pt.id]
                            )
                          }
                          class={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer transition ${
                            checked
                              ? 'bg-amber-700 text-white border-amber-700'
                              : 'bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100'
                          }`}
                        >
                          {checked ? '✓ ' : ''}{pt.name}
                        </button>
                      );
                    })}
                </div>
              </div>
            )}
            <button
              type="submit"
              disabled={!!duplicateSupplier}
              class={`w-full min-h-[46px] rounded-xl text-white text-sm font-bold ${
                duplicateSupplier
                  ? 'bg-stone-300 cursor-not-allowed'
                  : 'bg-amber-700 hover:bg-amber-800 cursor-pointer'
              }`}
            >
              Simpan Supplier
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
