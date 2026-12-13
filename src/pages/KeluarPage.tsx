import { useEffect, useState } from 'preact/hooks';
import { db } from '../lib/db';
import { getAllProductStocks, recordOutgoing } from '../lib/ledger';
import { fullSync, fetchBarcodeFromServer } from '../lib/sync';
import { findByBarcode, lookupVariants } from '../lib/barcode';
import { muatDaftarKaryawan, type KaryawanPresensi } from '../lib/presensi-auth';
import { formatDateTimeFull, formatQty } from '../lib/format';
import type {
  Product,
  ProductBarcode,
  ProductUnit,
  StockMovement,
  Unit,
  User,
} from '../types/models';
import { Icon } from '../components/Icon';
import { Scanner } from '../components/Scanner';
import { KasirPage } from './KasirPage';

interface KeluarPageProps {
  user: User;
}

interface OutgoingLine {
  product: Product;
  unitId: string;
  unitName: string;
  factorToBase: number;
  qty: number;
  availableBase: number;
}

function playBeep(type: 'success' | 'error') {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type === 'success' ? 'sine' : 'sawtooth';
    osc.frequency.value = type === 'success' ? 880 : 220;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (type === 'success' ? 0.09 : 0.22));
  } catch {
    // Abaikan jika audio diblokir browser
  }
}

function getLocalTodayStr(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getLocalNowTimeStr(): string {
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function KeluarPage({ user }: KeluarPageProps) {
  const [products, setProducts] = useState<Product[]>([]);
  const [barcodes, setBarcodes] = useState<ProductBarcode[]>([]);
  const [productUnits, setProductUnits] = useState<ProductUnit[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [stockMap, setStockMap] = useState<Record<string, number>>({});
  const [users, setUsers] = useState<User[]>([]);
  const [historyMovs, setHistoryMovs] = useState<StockMovement[]>([]);

  // Karyawan & Divisi dari Presensi
  const [karyawanList, setKaryawanList] = useState<KaryawanPresensi[]>([]);
  const [takerName, setTakerName] = useState('');
  const [showKaryawanList, setShowKaryawanList] = useState(false);
  const [onlineStores, setOnlineStores] = useState<Array<{ id: string; name: string; active: boolean }>>([]);
  const [selectedOnlineStore, setSelectedOnlineStore] = useState('');
  const [divisionName, setDivisionName] = useState('');

  // Waktu pengambilan: Hari ini (auto) atau Tanggal lain (susulan)
  const [timeMode, setTimeMode] = useState<'today' | 'custom'>('today');
  const [customDate, setCustomDate] = useState(getLocalTodayStr());
  const [customTime, setCustomTime] = useState(getLocalNowTimeStr());
  const [note, setNote] = useState('');

  // Mode paling atas: Pengeluaran Gudang vs Penjualan Online (pengembangan nanti)
  const [keluarMode, setKeluarMode] = useState<'gudang' | 'online'>('gudang');

  // Keranjang barang keluar
  const [cart, setCart] = useState<OutgoingLine[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const loadData = async () => {
    await db.users.put(user);
    const [p, b, pu, u, s, us, movs] = await Promise.all([
      db.products.filter((x) => x.active).toArray(),
      db.product_barcodes.toArray(),
      db.product_units.toArray(),
      db.units.toArray(),
      getAllProductStocks(),
      db.users.toArray(),
      db.stock_movements.toArray(),
    ]);
    setProducts(p);
    setBarcodes(b);
    setProductUnits(pu);
    setUnits(u);
    setStockMap(s);
    setUsers(us);

    const outgoing = movs
      .filter((m) => m.ref_type === 'keluar' || (m.type === 'out' && m.qty_base < 0))
      .sort((a, bMov) => new Date(bMov.created_at).getTime() - new Date(a.created_at).getTime());
    setHistoryMovs(outgoing);

    // Muat daftar toko online aktif dari pengaturan Kelola Jualan Online
    const storeSetting = await db.settings.get('online_stores');
    let parsedStores: Array<{ id: string; name: string; active: boolean }> = [
      { id: 'store-shopee', name: 'Shopee', active: true },
      { id: 'store-tokopedia', name: 'Tokopedia', active: true },
      { id: 'store-tiktok', name: 'TikTok Shop', active: true },
      { id: 'store-whatsapp', name: 'WhatsApp', active: true },
    ];
    if (storeSetting?.value) {
      try {
        const arr = JSON.parse(storeSetting.value);
        if (Array.isArray(arr)) parsedStores = arr;
      } catch {
        // pakai default
      }
    }
    const activeStores = parsedStores.filter((st) => st.active);
    setOnlineStores(activeStores);
    setSelectedOnlineStore((prev) =>
      prev && activeStores.some((st) => st.name === prev) ? prev : (activeStores[0]?.name ?? '')
    );
  };

  useEffect(() => {
    loadData();
    muatDaftarKaryawan().then((list) => setKaryawanList(list)).catch(() => {});
    const onSynced = () => { loadData(); };
    window.addEventListener('serbabaking:synced', onSynced);
    return () => window.removeEventListener('serbabaking:synced', onSynced);
  }, []);

  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(null), 3500);
    return () => clearTimeout(t);
  }, [feedback]);

  const unitMap = new Map(units.map((u) => [u.id, u]));
  const productMap = new Map(products.map((p) => [p.id, p]));
  const userMap = new Map(users.map((u) => [u.id, u]));
  userMap.set(user.id, user);

  const uniqueDivisions = Array.from(
    new Set(
      karyawanList
        .map((k) => k.divisionName?.trim())
        .filter((d): d is string => !!d)
    )
  ).sort();

  const handleTakerInput = (val: string) => {
    setTakerName(val);
    const match = karyawanList.find(
      (k) => k.name.toLowerCase() === val.trim().toLowerCase()
    );
    if (match?.divisionName) {
      setDivisionName(match.divisionName);
    }
  };

  const addToCart = (product: Product, unitId: string, factorToBase: number) => {
    const unitName = unitMap.get(unitId)?.name ?? 'pcs';
    const availableBase = stockMap[product.id] ?? 0;

    setCart((prev) => {
      const idx = prev.findIndex((c) => c.product.id === product.id && c.unitId === unitId);
      const existingBase = prev
        .filter((c) => c.product.id === product.id)
        .reduce((s, c) => s + c.qty * c.factorToBase, 0);

      if (existingBase + factorToBase > availableBase) {
        playBeep('error');
        setFeedback({
          type: 'error',
          message: `Stok "${product.name}" tidak cukup (sisa ${formatQty(availableBase)}).`,
        });
        return prev;
      }

      playBeep('success');
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: next[idx].qty + 1 };
        return next;
      }
      return [...prev, { product, unitId, unitName, factorToBase, qty: 1, availableBase }];
    });
  };

  const handleScan = async (rawCode: string) => {
    const code = rawCode.trim();
    if (!code) return;

    let match = await findByBarcode(code);
    if (!match) {
      if (await fetchBarcodeFromServer(lookupVariants(code))) match = await findByBarcode(code);
    }
    if (match) {
      const prod = match.product;
      const bc = match.barcode;
      const unitId = match.unitId;
      {
        const pu = await db.product_units
          .where('product_id').equals(prod.id)
          .filter((u) => u.unit_id === unitId)
          .first();
        const factor = unitId === prod.base_unit_id ? 1 : pu?.factor_to_base ?? bc.qty_per_scan ?? 1;
        addToCart(prod, unitId, factor);
        setScanning(false);
        return;
      }
    }

    const bySku = products.find((p) => p.sku.toLowerCase() === code.toLowerCase());
    if (bySku) {
      addToCart(bySku, bySku.base_unit_id, 1);
      setScanning(false);
      return;
    }

    playBeep('error');
    setFeedback({ type: 'error', message: `Barcode "${code}" belum terdaftar.` });
  };

  const updateQty = (index: number, delta: number) => {
    setCart((prev) => {
      const target = prev[index];
      if (!target) return prev;
      const newQty = target.qty + delta;
      if (newQty <= 0) return prev.filter((_, i) => i !== index);
      const otherBase = prev
        .filter((c, i) => i !== index && c.product.id === target.product.id)
        .reduce((s, c) => s + c.qty * c.factorToBase, 0);
      if (otherBase + newQty * target.factorToBase > target.availableBase) {
        setFeedback({ type: 'error', message: `Stok "${target.product.name}" tidak mencukupi.` });
        return prev;
      }
      const next = [...prev];
      next[index] = { ...target, qty: newQty };
      return next;
    });
  };

  const handleSubmit = async (e: Event) => {
    e.preventDefault();
    if (cart.length === 0) return;
    if (!takerName.trim()) {
      setFeedback({ type: 'error', message: 'Pilih atau ketik nama karyawan yang mengambil barang.' });
      return;
    }
    const effectiveDivision =
      keluarMode === 'online' ? `Online: ${selectedOnlineStore}` : divisionName.trim();
    if (keluarMode === 'online' && !selectedOnlineStore) {
      setFeedback({ type: 'error', message: 'Pilih toko online terlebih dahulu.' });
      return;
    }
    if (keluarMode === 'gudang' && !divisionName.trim()) {
      setFeedback({ type: 'error', message: 'Pilih atau isi nama divisi.' });
      return;
    }

    let takenAtIso: string | undefined;
    if (timeMode === 'today') {
      takenAtIso = new Date().toISOString();
    } else {
      if (!customDate) {
        setFeedback({ type: 'error', message: 'Pilih tanggal pengambilan terlebih dahulu.' });
        return;
      }
      const hhmm = customTime || '08:00';
      const parsed = new Date(`${customDate}T${hhmm}:00`);
      if (isNaN(parsed.getTime())) {
        setFeedback({ type: 'error', message: 'Format tanggal/jam tidak valid.' });
        return;
      }
      if (parsed.getTime() > Date.now() + 60_000) {
        setFeedback({ type: 'error', message: 'Waktu pengambilan tidak boleh melebihi waktu sekarang.' });
        return;
      }
      takenAtIso = parsed.toISOString();
    }

    setSaving(true);
    try {
      await recordOutgoing({
        takerName: takerName.trim(),
        divisionName: effectiveDivision,
        takenAt: takenAtIso,
        note: note.trim(),
        userId: user.id,
        items: cart.map((c) => ({
          productId: c.product.id,
          unitId: c.unitId,
          qty: c.qty,
        })),
      });
      await loadData();
      if (navigator.onLine) {
        fullSync({ push: true }).catch(() => {});
      }
      playBeep('success');
      setFeedback({
        type: 'success',
        message: `Barang keluar untuk ${takerName.trim()} (${effectiveDivision}) berhasil dicatat.`,
      });
      setCart([]);
      setNote('');
    } catch (err: unknown) {
      playBeep('error');
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal menyimpan barang keluar.',
      });
    } finally {
      setSaving(false);
    }
  };

  const q = searchQuery.trim().toLowerCase();
  const searchResults = q
    ? products
        .filter((p) => {
          const matchText =
            p.name.toLowerCase().includes(q) ||
            p.sku.toLowerCase().includes(q) ||
            (p.brand ?? '').toLowerCase().includes(q);
          const matchBarcode = barcodes.some(
            (b) => b.product_id === p.id && b.barcode.toLowerCase().includes(q)
          );
          return matchText || matchBarcode;
        })
        .slice(0, 8)
    : [];

  return (
    <div class="space-y-4 pb-8">
      {/* Feedback Toast */}
      {feedback && (
        <div
          class={`rounded-2xl px-4 py-3 text-sm font-semibold flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border border-rose-200 text-rose-800'
          }`}
        >
          <Icon name={feedback.type === 'success' ? 'check' : 'alert'} className="w-4 h-4 shrink-0" />
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Menu Pilihan Paling Atas: Pengeluaran Gudang vs Penjualan Online */}
      <div class="grid grid-cols-2 gap-2 bg-white p-1.5 rounded-2xl border border-stone-200 shadow-sm">
        <button
          type="button"
          onClick={() => setKeluarMode('gudang')}
          class={`min-h-[42px] rounded-xl text-xs font-bold transition cursor-pointer ${
            keluarMode === 'gudang'
              ? 'bg-amber-700 text-white shadow-sm'
              : 'text-stone-600 hover:bg-stone-50'
          }`}
        >
          <span>Kasir Toko</span>
        </button>
        <button
          type="button"
          onClick={() => setKeluarMode('online')}
          class={`min-h-[42px] rounded-xl text-xs font-bold transition cursor-pointer flex items-center justify-center gap-1.5 ${
            keluarMode === 'online'
              ? 'bg-amber-700 text-white shadow-sm'
              : 'text-stone-600 hover:bg-stone-50'
          }`}
        >
          <span>Penjualan Online</span>
        </button>
      </div>

      {keluarMode === 'gudang' ? (
        <KasirPage user={user} />
      ) : (
        <>
      {/* Form Pengambil, Toko Online, Waktu, Cari/Scan & Daftar Barang Keluar */}
      <form onSubmit={handleSubmit} class="bg-white rounded-2xl border border-stone-100 shadow-[0_1px_3px_rgba(0,0,0,0.05)] p-4 space-y-3.5">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div class="relative">
            <div class="flex items-center justify-between mb-1">
              <label class="block text-xs font-bold text-stone-600">
                Diambil Oleh (Karyawan) <span class="text-rose-500">*</span>
              </label>
              <button
                type="button"
                onClick={() => { handleTakerInput(user.name); setShowKaryawanList(false); }}
                class="text-[11px] font-bold text-amber-800 hover:underline cursor-pointer"
              >
                Pakai Akun Saya
              </button>
            </div>
            <div class="relative">
              <input
                type="text"
                value={takerName}
                onFocus={() => setShowKaryawanList(true)}
                onClick={() => setShowKaryawanList(true)}
                onBlur={() => setTimeout(() => setShowKaryawanList(false), 180)}
                onInput={(e) => {
                  handleTakerInput((e.target as HTMLInputElement).value);
                  setShowKaryawanList(true);
                }}
                placeholder="Ketik / pilih nama karyawan..."
                autoComplete="off"
                class="w-full min-h-[42px] pl-3 pr-9 rounded-xl bg-stone-50 border border-stone-200 text-sm font-semibold text-stone-900 focus:bg-white focus:outline-none focus:border-amber-600"
              />
              <button
                type="button"
                tabIndex={-1}
                aria-label="Buka daftar karyawan"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setShowKaryawanList((v) => !v);
                }}
                class="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 p-1 cursor-pointer"
              >
                <svg class="w-4 h-4" viewBox="0 0 20 20" fill="currentColor">
                  <path fill-rule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clip-rule="evenodd" />
                </svg>
              </button>
            </div>
            {showKaryawanList && karyawanList.length > 0 && (
              <div class="absolute left-0 right-0 z-30 mt-1.5 max-h-56 overflow-y-auto overflow-x-hidden no-scrollbar rounded-2xl bg-white border border-stone-200/90 shadow-xl p-1.5 space-y-0.5">
                {karyawanList
                  .filter((k) => {
                    const q = takerName.trim().toLowerCase();
                    if (!q) return true;
                    return k.name.toLowerCase().includes(q) || (k.divisionName ?? '').toLowerCase().includes(q);
                  })
                  .map((k) => (
                    <button
                      key={k.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleTakerInput(k.name);
                        setShowKaryawanList(false);
                      }}
                      class="w-full min-w-0 text-left px-3 py-2.5 rounded-xl hover:bg-amber-50 active:bg-amber-100 flex items-center justify-between gap-2 cursor-pointer transition"
                    >
                      <span class="text-sm font-semibold text-stone-900 truncate">{k.name}</span>
                      {k.divisionName && (
                        <span class="text-[11px] font-medium text-stone-500 bg-stone-100 px-2 py-0.5 rounded-full shrink-0 max-w-[45%] truncate">
                          {k.divisionName}
                        </span>
                      )}
                    </button>
                  ))}
              </div>
            )}
          </div>

          {keluarMode === 'online' ? (
            <div>
              <label class="block text-xs font-bold text-stone-600 mb-1">
                Toko Online <span class="text-rose-500">*</span>
              </label>
              {onlineStores.length === 0 ? (
                <div class="min-h-[42px] px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-800 flex items-center">
                  Belum ada toko online aktif. Atur di menu Kelola Jualan Online.
                </div>
              ) : (
                <select
                  value={selectedOnlineStore}
                  onChange={(e) => setSelectedOnlineStore((e.target as HTMLSelectElement).value)}
                  class="w-full min-h-[42px] px-3 rounded-xl bg-stone-50 border border-stone-200 text-sm font-semibold text-stone-900 focus:bg-white focus:outline-none focus:border-amber-600"
                >
                  {onlineStores.map((s) => (
                    <option key={s.id} value={s.name}>{s.name}</option>
                  ))}
                </select>
              )}
            </div>
          ) : (
            <div>
              <label class="block text-xs font-bold text-stone-600 mb-1">
                Divisi <span class="text-rose-500">*</span>
              </label>
              <input
                type="text"
                list="keluar-divisi-list"
                value={divisionName}
                onInput={(e) => setDivisionName((e.target as HTMLInputElement).value)}
                placeholder="Otomatis dari karyawan / ketik divisi..."
                class="w-full min-h-[42px] px-3 rounded-xl bg-stone-50 border border-stone-200 text-sm font-semibold text-stone-900 focus:bg-white focus:outline-none focus:border-amber-600"
              />
              <datalist id="keluar-divisi-list">
                {uniqueDivisions.map((d) => (
                  <option key={d} value={d} />
                ))}
              </datalist>
            </div>
          )}
        </div>

        {/* Pilihan Waktu: Hari Ini (Auto) vs Tanggal Lain (Susulan) */}
        <div class="space-y-2">
          <label class="block text-xs font-bold text-stone-600">Waktu Pengambilan</label>
          <div class="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setTimeMode('today')}
              class={`min-h-[40px] rounded-xl text-xs font-bold border transition cursor-pointer ${
                timeMode === 'today'
                  ? 'bg-emerald-700 border-emerald-700 text-white shadow-sm'
                  : 'bg-white border-stone-200 text-stone-700'
              }`}
            >
              Hari Ini (Jam Auto)
            </button>
            <button
              type="button"
              onClick={() => setTimeMode('custom')}
              class={`min-h-[40px] rounded-xl text-xs font-bold border transition cursor-pointer ${
                timeMode === 'custom'
                  ? 'bg-amber-700 border-amber-700 text-white shadow-sm'
                  : 'bg-white border-stone-200 text-stone-700'
              }`}
            >
              Tanggal Lain (Susulan)
            </button>
          </div>

          {timeMode === 'custom' && (
            <div class="grid grid-cols-2 gap-2.5 pt-1">
              <div>
                <label class="block text-[11px] font-semibold text-stone-500 mb-1">Tanggal Ambil</label>
                <input
                  type="date"
                  value={customDate}
                  onInput={(e) => setCustomDate((e.target as HTMLInputElement).value)}
                  class="w-full min-h-[40px] px-3 rounded-xl bg-stone-50 border border-stone-200 text-xs font-semibold text-stone-900"
                />
              </div>
              <div>
                <label class="block text-[11px] font-semibold text-stone-500 mb-1">Jam Ambil</label>
                <input
                  type="time"
                  value={customTime}
                  onInput={(e) => setCustomTime((e.target as HTMLInputElement).value)}
                  class="w-full min-h-[40px] px-3 rounded-xl bg-stone-50 border border-stone-200 text-xs font-semibold text-stone-900"
                />
              </div>
            </div>
          )}
        </div>

        {/* Cari & Scan Barcode Barang — di dalam kotak tepat di atas Daftar Barang Keluar */}
        <div class="space-y-2 pt-2 border-t border-stone-100">
          <label class="block text-xs font-bold text-stone-600">Tambah Barang Keluar</label>
          <div class="relative">
            <div class="flex items-center gap-2">
              <div class="relative flex-1">
                <span class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400">
                  <Icon name="search" className="w-4 h-4" />
                </span>
                <input
                  type="search"
                  value={searchQuery}
                  onInput={(e) => setSearchQuery((e.target as HTMLInputElement).value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && searchQuery.trim()) {
                      e.preventDefault();
                      handleScan(searchQuery.trim());
                      setSearchQuery('');
                    }
                  }}
                  placeholder="Cari nama barang, SKU, atau ketik barcode..."
                  class="w-full min-h-[48px] pl-10 pr-3 rounded-2xl bg-stone-50 border border-stone-200 text-sm font-medium text-stone-900 placeholder:text-stone-400 focus:bg-white focus:outline-none focus:border-amber-600"
                />
              </div>
              <button
                type="button"
                onClick={() => setScanning((v) => !v)}
                aria-label="Scan Barcode"
                title="Scan Barcode"
                class={`w-[50px] h-[48px] rounded-2xl flex items-center justify-center shrink-0 cursor-pointer transition active:scale-95 shadow-sm ${
                  scanning ? 'bg-rose-600 text-white' : 'text-white'
                }`}
                style={scanning ? undefined : { background: 'linear-gradient(135deg,#92400e,#b45309)' }}
              >
                <Icon name={scanning ? 'close' : 'barcode'} className="w-6 h-6" />
              </button>
            </div>

            {searchResults.length > 0 && (
              <div class="absolute z-30 left-0 right-0 mt-1.5 bg-white border border-stone-200 rounded-2xl shadow-xl divide-y divide-stone-100 max-h-72 overflow-y-auto">
                {searchResults.map((p) => {
                  const baseUnitName = unitMap.get(p.base_unit_id)?.name ?? 'pcs';
                  const pStock = stockMap[p.id] ?? 0;
                  const bulkUnit = productUnits.find((pu) => pu.product_id === p.id && pu.factor_to_base > 1);
                  const bulkUnitName = bulkUnit ? (unitMap.get(bulkUnit.unit_id)?.name ?? 'dus') : '';

                  return (
                    <div key={p.id} class="px-4 py-3 space-y-2">
                      <div class="flex items-center justify-between gap-2">
                        <div class="min-w-0">
                          <div class="text-sm font-semibold text-stone-900 truncate">{p.name}</div>
                          <div class="text-[11px] text-stone-500">
                            Stok: <strong>{formatQty(pStock)} {baseUnitName}</strong>
                            {bulkUnit && bulkUnit.factor_to_base > 1 && ` (${Math.floor(pStock / bulkUnit.factor_to_base)} ${bulkUnitName})`}
                          </div>
                        </div>
                      </div>
                      <div class="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => { addToCart(p, p.base_unit_id, 1); setSearchQuery(''); }}
                          class="px-3 py-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 border border-teal-200 text-xs font-bold text-teal-800 cursor-pointer active:scale-95 transition"
                        >
                          + 1 {baseUnitName}
                        </button>
                        {bulkUnit && bulkUnit.factor_to_base > 1 && (
                          <button
                            type="button"
                            onClick={() => { addToCart(p, bulkUnit.unit_id, bulkUnit.factor_to_base); setSearchQuery(''); }}
                            class="px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-xs font-bold text-amber-800 cursor-pointer active:scale-95 transition"
                          >
                            + 1 {bulkUnitName} (isi {bulkUnit.factor_to_base})
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {scanning && (
            <div class="rounded-2xl border border-stone-200 bg-stone-50 p-2.5">
              <Scanner autoStartCamera onScan={handleScan} placeholder="Scan barcode barang yang keluar..." />
            </div>
          )}
        </div>

        {/* Daftar Barang Keluar */}
        <div class="space-y-2 pt-1 border-t border-stone-100">
          <div class="flex items-center justify-between">
            <span class="text-xs font-bold text-stone-700">Daftar Barang Keluar ({cart.length})</span>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={() => setCart([])}
                class="text-[11px] font-semibold text-rose-600 cursor-pointer"
              >
                Kosongkan
              </button>
            )}
          </div>

          {cart.length === 0 ? (
            <div class="rounded-xl bg-stone-50 border border-dashed border-stone-200 py-5 text-center text-xs text-stone-400">
              Scan barcode atau cari barang di atas untuk menambahkan barang keluar.
            </div>
          ) : (
            <div class="space-y-2">
              {cart.map((c, idx) => (
                <div
                  key={`${c.product.id}-${c.unitId}`}
                  class="rounded-xl bg-stone-50 border border-stone-200 px-3 py-2.5 flex items-center justify-between gap-2"
                >
                  <div class="min-w-0 flex-1">
                    <div class="font-bold text-xs text-stone-900 truncate">{c.product.name}</div>
                    <div class="text-[11px] text-stone-500">
                      {c.unitName}
                      {c.factorToBase > 1 ? ` (= ${formatQty(c.qty * c.factorToBase)} satuan dasar)` : ''}
                    </div>
                  </div>
                  <div class="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => updateQty(idx, -1)}
                      class="w-8 h-8 rounded-lg bg-white border border-stone-200 font-bold text-stone-700 cursor-pointer"
                    >
                      -
                    </button>
                    <span class="w-8 text-center text-xs font-extrabold text-stone-900">{c.qty}</span>
                    <button
                      type="button"
                      onClick={() => updateQty(idx, 1)}
                      class="w-8 h-8 rounded-lg bg-amber-100 text-amber-900 font-bold cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <input
          type="text"
          value={note}
          onInput={(e) => setNote((e.target as HTMLInputElement).value)}
          placeholder="Keterangan tambahan (opsional)..."
          class="w-full min-h-[40px] px-3 rounded-xl bg-stone-50 border border-stone-200 text-xs"
        />

        <button
          type="submit"
          disabled={saving || cart.length === 0}
          class="w-full min-h-[48px] rounded-2xl font-bold text-sm text-white disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer active:scale-[0.99] transition"
          style={{ background: 'linear-gradient(135deg,#92400e,#b45309)' }}
        >
          {saving ? 'Menyimpan...' : 'Catat Barang Keluar'}
        </button>
      </form>

      {/* Riwayat Barang Keluar Terbaru */}
      <div class="space-y-2">
        <h2 class="text-sm font-bold text-stone-800 px-1">
          Riwayat Barang Keluar ({historyMovs.length})
        </h2>
        {historyMovs.length === 0 ? (
          <div class="bg-white rounded-2xl border border-stone-100 p-6 text-center text-xs text-stone-400">
            Belum ada riwayat barang keluar.
          </div>
        ) : (
          <div class="space-y-2.5">
            {historyMovs.slice(0, 50).map((m) => {
              const prod = productMap.get(m.product_id);
              const baseUnitName = prod ? (unitMap.get(prod.base_unit_id)?.name ?? 'pcs') : 'pcs';
              const actor = userMap.get(m.created_by)?.name ?? 'Petugas';
              return (
                <div
                  key={m.id}
                  class="bg-white rounded-2xl border border-stone-100 shadow-[0_1px_3px_rgba(0,0,0,0.05)] p-3.5 space-y-1"
                >
                  <div class="flex items-start justify-between gap-2">
                    <div class="min-w-0">
                      <span class="inline-block text-[10px] font-bold uppercase tracking-wide bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full mb-1">
                        Keluar
                      </span>
                      <div class="font-bold text-sm text-stone-900 truncate">
                        {prod?.name ?? 'Produk'}
                      </div>
                      <div class="text-[11px] text-stone-400">
                        {formatDateTimeFull(m.created_at)} &bull; Dicatat: <strong class="text-stone-600">{actor}</strong>
                      </div>
                    </div>
                    <div class="text-right shrink-0">
                      <div class="text-sm font-extrabold text-rose-700">
                        {formatQty(m.qty_base)} {baseUnitName}
                      </div>
                    </div>
                  </div>
                  {m.reason && (
                    <div class="text-xs text-stone-600 bg-stone-50 rounded-xl px-3 py-1.5">
                      {m.reason}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      </>
      )}
    </div>
  );
}
