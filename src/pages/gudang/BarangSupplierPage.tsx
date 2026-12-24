import { useEffect, useMemo, useState } from 'preact/hooks';
import { db } from '../../lib/db';
import { fullSync } from '../../lib/sync';
import type { Product, Supplier, Unit } from '../../types/models';
import { formatDateTime, formatQty, formatRupiah } from '../../lib/format';
import { Icon } from '../../components/Icon';

interface SupplierProductRow {
  supplierId: string;
  supplierName: string;
  supplierType: 'distributor' | 'sales_brand';
  distributorIds: string[];
  salesNames: string[];
  product: Product;
  unitName: string;
  totalQtyBase: number;
  receiptCount: number;
  lastBuyPrice: number;
  lastReceivedAt: string;
  currentStock: number;
}

export function BarangSupplierPage() {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [rows, setRows] = useState<SupplierProductRow[]>([]);
  const [selectedPtId, setSelectedPtId] = useState<string>('all');
  const [selectedSalesId, setSelectedSalesId] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadData = async () => {
    setLoading(true);
    const [supList, prodList, unitList, recList, recItems, batches] = await Promise.all([
      db.suppliers.toArray(),
      db.products.toArray(),
      db.units.toArray(),
      db.receipts.toArray(),
      db.receipt_items.toArray(),
      db.stock_batches.toArray(),
    ]);

    const supMap = new Map<string, Supplier>(supList.map((s) => [s.id, s]));
    const prodMap = new Map<string, Product>(prodList.map((p) => [p.id, p]));
    const unitMap = new Map<string, Unit>(unitList.map((u) => [u.id, u]));
    const recMap = new Map(recList.map((r) => [r.id, r]));

    const stockMap: Record<string, number> = {};
    for (const b of batches) {
      stockMap[b.product_id] = (stockMap[b.product_id] || 0) + b.qty_remaining_base;
    }

    const agg = new Map<string, SupplierProductRow>();
    for (const item of recItems) {
      const rec = recMap.get(item.receipt_id);
      if (!rec || !rec.supplier_id) continue;
      const prod = prodMap.get(item.product_id);
      if (!prod) continue;
      const effectiveSupId = prod.supplier_id || rec.supplier_id;
      const sup = supMap.get(effectiveSupId);
      const key = `${effectiveSupId}::${prod.id}`;
      const existing = agg.get(key);
      const qtyBase = Number(item.qty_base) || 0;
      const buyPrice = Number(item.buy_price) || 0;

      const supType = sup?.type ?? 'distributor';
      const linkedSales = sup
        ? supType === 'distributor'
          ? [
              ...(sup.sales_list ?? []).map((r) => r.name),
              ...supList
                .filter((x) => x.type === 'sales_brand' && (x.distributor_ids ?? []).includes(sup.id))
                .map((x) => x.name),
            ]
          : [sup.name]
        : [];
      const uniqueSales = Array.from(new Set(linkedSales.filter(Boolean)));

      if (!existing) {
        agg.set(key, {
          supplierId: effectiveSupId,
          supplierName: sup?.name ?? 'Supplier Tidak Diketahui',
          supplierType: supType,
          distributorIds: sup?.distributor_ids ?? [],
          salesNames: uniqueSales,
          product: prod,
          unitName: unitMap.get(prod.base_unit_id)?.name ?? 'pcs',
          totalQtyBase: qtyBase,
          receiptCount: 1,
          lastBuyPrice: buyPrice,
          lastReceivedAt: rec.received_at,
          currentStock: stockMap[prod.id] ?? 0,
        });
      } else {
        existing.totalQtyBase += qtyBase;
        existing.receiptCount += 1;
        if (rec.received_at >= existing.lastReceivedAt) {
          existing.lastReceivedAt = rec.received_at;
          if (buyPrice > 0) existing.lastBuyPrice = buyPrice;
        }
      }
    }

    // Pastikan barang yang sudah diatur supplier_id / supplier_links di Master Barang / Barang Non Supplier tetap tampil
    for (const prod of prodList) {
      if (!prod.active) continue;
      const links =
        prod.supplier_links && prod.supplier_links.length > 0
          ? prod.supplier_links
          : prod.supplier_id
          ? [{ supplier_id: prod.supplier_id, sales_name: prod.sales_name }]
          : [];
      for (const lnk of links) {
        const key = `${lnk.supplier_id}::${prod.id}`;
        if (agg.has(key)) continue;
        const sup = supMap.get(lnk.supplier_id);
        const supType = sup?.type ?? 'distributor';
        const linkedSales = sup
          ? supType === 'distributor'
            ? [
                ...(sup.sales_list ?? []).map((r) => r.name),
                ...supList
                  .filter((x) => x.type === 'sales_brand' && (x.distributor_ids ?? []).includes(sup.id))
                  .map((x) => x.name),
              ]
            : [sup.name]
          : [];
        agg.set(key, {
          supplierId: lnk.supplier_id,
          supplierName: sup?.name ?? 'Supplier Tidak Diketahui',
          supplierType: supType,
          distributorIds: sup?.distributor_ids ?? [],
          salesNames: Array.from(new Set(linkedSales.filter(Boolean))),
          product: prod,
          unitName: unitMap.get(prod.base_unit_id)?.name ?? 'pcs',
          totalQtyBase: 0,
          receiptCount: 0,
          lastBuyPrice: prod.buy_price_last ?? 0,
          lastReceivedAt: prod.updated_at || prod.created_at,
          currentStock: stockMap[prod.id] ?? 0,
        });
      }
    }

    const sortedRows = Array.from(agg.values()).sort((a, b) =>
      b.lastReceivedAt.localeCompare(a.lastReceivedAt)
    );
    setSuppliers(supList.sort((a, b) => a.name.localeCompare(b.name)));
    setRows(sortedRows);
    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleUpdateProductSupplier = async (
    product: Product,
    supplierId: string,
    salesName: string
  ) => {
    setSavingId(product.id);
    try {
      const links =
        product.supplier_links && product.supplier_links.length > 0
          ? [...product.supplier_links]
          : product.supplier_id
          ? [{ supplier_id: product.supplier_id, sales_name: product.sales_name }]
          : [];
      if (links.length > 0) {
        links[0] = { supplier_id: supplierId, sales_name: salesName || undefined };
      } else if (supplierId) {
        links.push({ supplier_id: supplierId, sales_name: salesName || undefined });
      }
      await db.products.update(product.id, {
        supplier_id: supplierId || undefined,
        sales_name: salesName || undefined,
        supplier_links: links,
        updated_at: new Date().toISOString(),
      });
      await loadData();
      if (navigator.onLine) fullSync({ push: true }).catch(() => {});
    } finally {
      setSavingId(null);
    }
  };

  const handleAddSupplierLink = async (product: Product, supplierId: string) => {
    if (!supplierId) return;
    setSavingId(product.id);
    try {
      const existing =
        product.supplier_links && product.supplier_links.length > 0
          ? [...product.supplier_links]
          : product.supplier_id
          ? [{ supplier_id: product.supplier_id, sales_name: product.sales_name }]
          : [];
      if (!existing.some((x) => x.supplier_id === supplierId)) {
        existing.push({ supplier_id: supplierId });
      }
      await db.products.update(product.id, {
        supplier_id: existing[0]?.supplier_id || undefined,
        sales_name: existing[0]?.sales_name || undefined,
        supplier_links: existing,
        updated_at: new Date().toISOString(),
      });
      await loadData();
      if (navigator.onLine) fullSync({ push: true }).catch(() => {});
    } finally {
      setSavingId(null);
    }
  };

  const handleRemoveSupplierLink = async (product: Product, idx: number) => {
    setSavingId(product.id);
    try {
      const existing =
        product.supplier_links && product.supplier_links.length > 0
          ? [...product.supplier_links]
          : product.supplier_id
          ? [{ supplier_id: product.supplier_id, sales_name: product.sales_name }]
          : [];
      const next = existing.filter((_, i) => i !== idx);
      await db.products.update(product.id, {
        supplier_id: next[0]?.supplier_id || undefined,
        sales_name: next[0]?.sales_name || undefined,
        supplier_links: next,
        updated_at: new Date().toISOString(),
      });
      await loadData();
      if (navigator.onLine) fullSync({ push: true }).catch(() => {});
    } finally {
      setSavingId(null);
    }
  };

  const distributors = useMemo(
    () => suppliers.filter((s) => s.type !== 'sales_brand'),
    [suppliers]
  );

  const availableSales = useMemo(() => {
    const allSales = suppliers.filter((s) => s.type === 'sales_brand');
    if (selectedPtId === 'all') return allSales;
    return allSales.filter((s) => (s.distributor_ids ?? []).includes(selectedPtId));
  }, [suppliers, selectedPtId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const selectedSalesObj = suppliers.find((s) => s.id === selectedSalesId);
    return rows.filter((r) => {
      if (selectedPtId !== 'all') {
        const matchPt =
          r.supplierId === selectedPtId ||
          (r.supplierType === 'sales_brand' && r.distributorIds.includes(selectedPtId));
        if (!matchPt) return false;
      }
      if (selectedSalesId !== 'all' && selectedSalesObj) {
        const matchSales =
          r.supplierId === selectedSalesId ||
          r.salesNames.some((n) => n.toLowerCase() === selectedSalesObj.name.toLowerCase());
        if (!matchSales) return false;
      }
      if (!q) return true;
      return (
        r.product.name.toLowerCase().includes(q) ||
        r.product.sku.toLowerCase().includes(q) ||
        r.supplierName.toLowerCase().includes(q) ||
        r.salesNames.some((n) => n.toLowerCase().includes(q))
      );
    });
  }, [rows, selectedPtId, selectedSalesId, search, suppliers]);

  return (
    <div class="space-y-4 pb-24">
      <div class="bg-white rounded-2xl border border-stone-100 shadow-[0_1px_3px_rgba(0,0,0,0.05)] p-4 space-y-3">
        <div>
          <h2 class="text-base font-extrabold text-stone-900">Barang Supplier</h2>
          <p class="text-xs text-stone-500 mt-0.5">
            Filter berdasarkan Distributor / PT dan Sales untuk melihat daftar barang & harga beli terakhir.
          </p>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label class="block text-[11px] font-bold text-stone-500 mb-1">Distributor / PT</label>
            <select
              value={selectedPtId}
              onChange={(e) => {
                setSelectedPtId((e.target as HTMLSelectElement).value);
                setSelectedSalesId('all');
              }}
              class="w-full min-h-[42px] px-3 rounded-xl border border-stone-200 bg-stone-50 text-xs font-semibold text-stone-800"
            >
              <option value="all">Semua Distributor ({distributors.length})</option>
              {distributors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label class="block text-[11px] font-bold text-stone-500 mb-1">Sales</label>
            <select
              value={selectedSalesId}
              onChange={(e) => setSelectedSalesId((e.target as HTMLSelectElement).value)}
              class="w-full min-h-[42px] px-3 rounded-xl border border-stone-200 bg-stone-50 text-xs font-semibold text-stone-800"
            >
              <option value="all">Semua Sales ({availableSales.length})</option>
              {availableSales.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div class="relative">
          <Icon name="search" className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
            placeholder="Cari nama barang, SKU, distributor, atau sales..."
            class="w-full min-h-[42px] pl-10 pr-3.5 rounded-xl border border-stone-200 bg-stone-50 text-xs text-stone-800"
          />
        </div>
        {!loading && (
          <div class="text-xs font-semibold text-stone-500 pt-0.5">
            Menampilkan <strong class="text-stone-800">{filtered.length}</strong> barang
          </div>
        )}
      </div>

      {loading ? (
        <div class="bg-white rounded-2xl border border-stone-100 p-8 text-center text-sm text-stone-400">
          Memuat data barang supplier...
        </div>
      ) : filtered.length === 0 ? (
        <div class="bg-white rounded-2xl border border-stone-100 p-8 text-center text-sm text-stone-400">
          Belum ada data barang untuk filter yang dipilih.
        </div>
      ) : (
        <div class="space-y-2.5">
          {filtered.map((r) => (
            <div
              key={`${r.supplierId}-${r.product.id}`}
              class="bg-white rounded-2xl border border-stone-100 shadow-[0_1px_3px_rgba(0,0,0,0.05)] p-4 space-y-2"
            >
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0 flex-1">
                  <div class="font-bold text-sm text-stone-900 break-words">{r.product.name}</div>
                  <div class="text-[11px] text-stone-500 mt-0.5">{r.product.sku}</div>
                </div>
                <span class="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 shrink-0">
                  Stok: {formatQty(r.currentStock)} {r.unitName}
                </span>
              </div>

              <div class="flex flex-wrap gap-1.5">
                {(() => {
                  const links =
                    r.product.supplier_links && r.product.supplier_links.length > 0
                      ? r.product.supplier_links
                      : [{ supplier_id: r.product.supplier_id || r.supplierId, sales_name: r.product.sales_name }];
                  return links.map((lnk, idx) => {
                    const sup = suppliers.find((s) => s.id === lnk.supplier_id);
                    const supLabel = sup
                      ? sup.type === 'sales_brand'
                        ? `Sales: ${sup.name}`
                        : `Distributor: ${sup.name}`
                      : `Distributor: ${r.supplierName}`;
                    return (
                      <span
                        key={`${lnk.supplier_id}-${idx}`}
                        class="inline-flex items-center gap-1 text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 rounded-full"
                      >
                        <span>{supLabel}{lnk.sales_name ? ` (${lnk.sales_name})` : ''}</span>
                        {links.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveSupplierLink(r.product, idx)}
                            class="text-rose-600 font-extrabold cursor-pointer ml-0.5"
                            title="Hapus opsi ini"
                          >
                            &times;
                          </button>
                        )}
                      </span>
                    );
                  });
                })()}
              </div>

              {(() => {
                const currentSupId = r.product.supplier_id || r.supplierId;
                const selSup = suppliers.find((s) => s.id === currentSupId);
                const ptSales =
                  selSup && selSup.type !== 'sales_brand'
                    ? Array.from(
                        new Set([
                          ...(selSup.sales_list ?? []).map((x) => `${x.name}${x.phone ? ` (${x.phone})` : ''}`),
                          ...suppliers
                            .filter((x) => x.type === 'sales_brand' && (x.distributor_ids ?? []).includes(selSup.id))
                            .map((x) => `${x.name}${x.phone ? ` (${x.phone})` : ''}`),
                        ])
                      )
                    : [];
                return (
                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    <select
                      disabled={savingId === r.product.id}
                      value={currentSupId}
                      onChange={(e) =>
                        handleUpdateProductSupplier(
                          r.product,
                          (e.target as HTMLSelectElement).value,
                          ''
                        )
                      }
                      class="w-full min-h-[38px] px-2.5 rounded-xl border border-stone-200 bg-stone-50 text-xs font-semibold text-stone-800"
                    >
                      <option value="">— Pilih Distributor / PT —</option>
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.type === 'sales_brand' ? `[Sales] ${s.name}` : `[Distributor] ${s.name}`}
                        </option>
                      ))}
                    </select>
                    {ptSales.length > 0 && (
                      <select
                        disabled={savingId === r.product.id}
                        value={r.product.sales_name ?? ''}
                        onChange={(e) =>
                          handleUpdateProductSupplier(
                            r.product,
                            currentSupId,
                            (e.target as HTMLSelectElement).value
                          )
                        }
                        class="w-full min-h-[38px] px-2.5 rounded-xl border border-teal-200 bg-teal-50/50 text-xs font-semibold text-teal-900"
                      >
                        <option value="">— Langsung Distributor (Tanpa Sales) —</option>
                        {ptSales.map((lbl) => (
                          <option key={lbl} value={lbl}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                    )}
                    <select
                      disabled={savingId === r.product.id}
                      value=""
                      onChange={(e) => {
                        const val = (e.target as HTMLSelectElement).value;
                        if (val) handleAddSupplierLink(r.product, val);
                      }}
                      class="w-full sm:col-span-2 min-h-[36px] px-2.5 rounded-xl border border-dashed border-amber-300 bg-amber-50/40 text-xs font-semibold text-amber-800 cursor-pointer"
                    >
                      <option value="">+ Tambah Distributor / Sales Lagi...</option>
                      {suppliers
                        .filter((s) => s.type !== 'sales_brand')
                        .map((pt) => {
                          const ptSales = suppliers.filter(
                            (x) => x.type === 'sales_brand' && (x.distributor_ids ?? []).includes(pt.id)
                          );
                          return (
                            <optgroup key={pt.id} label={pt.name}>
                              <option value={pt.id}>{pt.name} (Tanpa Sales / Langsung)</option>
                              {ptSales.map((sl) => (
                                <option key={`${pt.id}-${sl.id}`} value={sl.id}>
                                  &nbsp;&nbsp;&#8627; Sales: {sl.name}
                                </option>
                              ))}
                            </optgroup>
                          );
                        })}
                      {(() => {
                        const soloSales = suppliers.filter(
                          (s) => s.type === 'sales_brand' && (s.distributor_ids ?? []).length === 0
                        );
                        if (soloSales.length === 0) return null;
                        return (
                          <optgroup label="Sales Mandiri (Tanpa Perusahaan)">
                            {soloSales.map((sl) => (
                              <option key={sl.id} value={sl.id}>
                                Sales: {sl.name}
                              </option>
                            ))}
                          </optgroup>
                        );
                      })()}
                    </select>
                  </div>
                );
              })()}

              <div class="grid grid-cols-3 gap-2 bg-stone-50 rounded-xl p-2.5 text-xs">
                <div>
                  <div class="text-[10px] text-stone-500">Total Pasok</div>
                  <div class="font-bold text-stone-800 mt-0.5">
                    {formatQty(r.totalQtyBase)} {r.unitName}
                  </div>
                </div>
                <div>
                  <div class="text-[10px] text-stone-500">Harga Beli Terakhir</div>
                  <div class="font-bold text-amber-800 mt-0.5">{formatRupiah(r.lastBuyPrice)}</div>
                </div>
                <div>
                  <div class="text-[10px] text-stone-500">Masuk Terakhir</div>
                  <div class="font-semibold text-stone-700 mt-0.5">{formatDateTime(r.lastReceivedAt)}</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
