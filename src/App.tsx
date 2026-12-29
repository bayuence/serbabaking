import { useEffect, useState } from 'preact/hooks';
import { ensureSeedData } from './lib/seed';
import { fullSync, publishUser, subscribeRealtime } from './lib/sync';
import { getSesi, hapusSesi, sessionToUser, type UserSession } from './lib/sesi';
import { isOwner } from './stores/auth';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage, type NavTab } from './pages/DashboardPage';
import { KeluarPage } from './pages/KeluarPage';
import { MasukPage } from './pages/MasukPage';
import { BarangPage } from './pages/BarangPage';
import { RiwayatPage } from './pages/RiwayatPage';
import { OpnamePage } from './pages/OpnamePage';
import { LaporanPage } from './pages/LaporanPage';
import { MasterDataPage } from './pages/MasterDataPage';
import { RiwayatKasirPage } from './pages/RiwayatKasirPage';
import { KelolaMasukPage } from './pages/KelolaMasukPage';
import { KelolaKeluarPage } from './pages/KelolaKeluarPage';
import { KelolaJualanOnlinePage } from './pages/KelolaJualanOnlinePage';
import { KelolaOutletPage } from './pages/KelolaOutletPage';
import { KelolaQrisPage } from './pages/KelolaQrisPage';
import { KelolaStrukPage } from './pages/KelolaStrukPage';
import { connectBluetoothPrinter, getConnectedPrinterName } from './lib/receipt-printer';
import { KehilanganPage } from './pages/KehilanganPage';
import { MasterBarangPage } from './pages/gudang/MasterBarangPage';
import { LogMutasiPage } from './pages/gudang/LogMutasiPage';
import { StokGudangPage } from './pages/gudang/StokGudangPage';
import { BarangNonSupplierPage } from './pages/gudang/BarangNonSupplierPage';
import { SupplierPage } from './pages/gudang/SupplierPage';
import { BarangSupplierPage } from './pages/gudang/BarangSupplierPage';
import { Icon, type IconName } from './components/Icon';

const FOOTER_NAV: Array<{ id: NavTab; label: string; icon: IconName }> = [
  { id: 'dashboard', label: 'Beranda', icon: 'dashboard' },
  { id: 'keluar', label: 'Keluar', icon: 'minus' },
  { id: 'masuk', label: 'Masuk', icon: 'inbox' },
  { id: 'barang', label: 'Barang', icon: 'package' },
  { id: 'riwayat', label: 'Riwayat', icon: 'layers' },
];

const OPERATIONAL_NAV: Array<{ id: NavTab; fullLabel: string; icon: IconName }> = [
  { id: 'dashboard', fullLabel: 'Beranda', icon: 'dashboard' },
  { id: 'keluar', fullLabel: 'Barang Keluar', icon: 'minus' },
  { id: 'riwayat-kasir', fullLabel: 'Riwayat Kasir', icon: 'printer' },
  { id: 'masuk', fullLabel: 'Barang Masuk', icon: 'inbox' },
  { id: 'barang', fullLabel: 'Barang & Stok', icon: 'package' },
  { id: 'kehilangan', fullLabel: 'Catatan Kehilangan', icon: 'alert' },
  { id: 'riwayat', fullLabel: 'Riwayat Aktivitas', icon: 'layers' },
];

const GUDANG_SUBMENU: Array<{ id: NavTab; fullLabel: string }> = [
  { id: 'gudang-master', fullLabel: 'Master Barang' },
  { id: 'gudang-mutasi', fullLabel: 'Log Mutasi' },
  { id: 'gudang-stok', fullLabel: 'Stok Gudang & Display' },
  { id: 'gudang-non-supplier', fullLabel: 'Barang Non Supplier' },
];

const SUPPLIER_SUBMENU: Array<{ id: NavTab; fullLabel: string }> = [
  { id: 'gudang-supplier', fullLabel: 'Kelola Supplier' },
  { id: 'supplier-barang', fullLabel: 'Barang Supplier' },
];

const ADMIN_NAV: Array<{ id: NavTab; fullLabel: string; icon: IconName }> = [
  { id: 'admin-masuk', fullLabel: 'Edit Barang Masuk', icon: 'inbox' },
  { id: 'admin-keluar', fullLabel: 'Kelola Barang Keluar', icon: 'minus' },
  { id: 'admin-riwayat-kasir', fullLabel: 'Kelola Riwayat Kasir', icon: 'printer' },
  { id: 'admin-online', fullLabel: 'Kelola Jualan Online', icon: 'chart' },
  { id: 'admin-outlet', fullLabel: 'Kelola Outlet', icon: 'package' },
  { id: 'admin-qris', fullLabel: 'Atur QRIS', icon: 'barcode' },
  { id: 'admin-struk', fullLabel: 'Kelola Struk', icon: 'printer' },
  { id: 'audit', fullLabel: 'Audit Stok (Opname)', icon: 'check' },
  { id: 'master', fullLabel: 'Kelola Kategori & Satuan', icon: 'layers' },
];

const PAGE_TITLES: Record<NavTab, string> = {
  dashboard: 'Serba Baking Mitarasa',
  keluar: 'Barang Keluar',
  kasir: 'Barang Keluar',
  'riwayat-kasir': 'Riwayat Kasir',
  masuk: 'Barang Masuk',
  barang: 'Barang & Stok',
  kehilangan: 'Catatan Kehilangan',
  riwayat: 'Riwayat Aktivitas',
  'admin-barang': 'Master Barang',
  'gudang-master': 'Master Barang',
  'gudang-mutasi': 'Log Mutasi',
  'gudang-stok': 'Stok Gudang & Display',
  'gudang-non-supplier': 'Barang Non Supplier',
  'gudang-supplier': 'Kelola Supplier',
  'supplier-barang': 'Barang Supplier',
  'admin-masuk': 'Edit Barang Masuk',
  'admin-keluar': 'Kelola Barang Keluar',
  'admin-online': 'Kelola Jualan Online',
  'admin-outlet': 'Kelola Outlet',
  'admin-qris': 'Atur QRIS',
  'admin-struk': 'Kelola Struk',
  'admin-kasir': 'Kelola Barang Keluar',
  'admin-riwayat-kasir': 'Kelola Riwayat Kasir',
  audit: 'Audit Stok',
  laporan: 'Laporan Penjualan',
  master: 'Kategori & Satuan',
};

function resolveUrlParams() {
  if (typeof window === 'undefined') {
    return { isEmbed: false, urlTab: null as NavTab | null, ssoName: '', ssoRole: '' };
  }
  const sp = new URLSearchParams(window.location.search);
  const isEmbed = sp.get('embed') === '1';
  const rawTab = sp.get('tab');
  const mappedTab =
    rawTab === 'opname'
      ? 'audit'
      : rawTab === 'admin-master'
      ? 'master'
      : rawTab;
  const urlTab = mappedTab && mappedTab in PAGE_TITLES ? (mappedTab as NavTab) : null;
  const ssoName = (sp.get('sso_name') || '').trim();
  const ssoRole = (sp.get('sso_role') || '').trim();
  return { isEmbed, urlTab, ssoName, ssoRole };
}

export function App() {
  const { isEmbed, urlTab, ssoName, ssoRole } = resolveUrlParams();
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<UserSession | null>(null);
  const [tab, setTabState] = useState<NavTab>(() => {
    if (urlTab) return urlTab;
    const saved = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('serbabaking_active_tab') : null;
    return (saved && saved in PAGE_TITLES ? saved : 'dashboard') as NavTab;
  });
  const setTab = (next: NavTab) => {
    setTabState(next);
    if (typeof sessionStorage !== 'undefined') sessionStorage.setItem('serbabaking_active_tab', next);
  };
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [printerName, setPrinterName] = useState(() => getConnectedPrinterName());
  const [syncProblem, setSyncProblem] = useState<{ error: boolean; skipped: number } | null>(null);

  useEffect(() => {
    const onPrinter = () => setPrinterName(getConnectedPrinterName());
    window.addEventListener('serbabaking:printer-changed', onPrinter);
    return () => window.removeEventListener('serbabaking:printer-changed', onPrinter);
  }, []);

  useEffect(() => {
    const onStatus = (e: Event) => {
      const d = (e as CustomEvent).detail as { error: boolean; skipped: number };
      setSyncProblem(d.error || d.skipped > 0 ? { error: d.error, skipped: d.skipped } : null);
    };
    window.addEventListener('serbabaking:sync-status', onStatus);
    return () => window.removeEventListener('serbabaking:sync-status', onStatus);
  }, []);
  const [online, setOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    async function init() {
      await ensureSeedData();
      if (isEmbed) {
        const namaSso = ssoName || 'Admin Kantor';
        const isAdminSso = !ssoRole || /admin|owner|pemilik/i.test(ssoRole);
        setSession({
          id: 'sso-' + namaSso.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
          presensiUserId: 'sso-' + namaSso.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
          nama: namaSso,
          peran: isAdminSso ? 'admin' : 'karyawan',
          roleOriginal: ssoRole || 'Admin',
          divisi: 'Kantor',
          waktuLogin: new Date().toISOString(),
        });
        if (urlTab) setTabState(urlTab);
      } else {
        const saved = getSesi();
        if (saved) {
          setSession(saved);
        }
      }
      setReady(true);
    }
    init();
  }, []);

  // Auto-sync berkala & Realtime WebSocket Supabase instan
  useEffect(() => {
    if (!ready || !online) return;
    fullSync().catch(() => {});

    // Aktifkan websocket realtime listener -> langsung refresh UI saat ada perubahan
    const unsubscribe = subscribeRealtime(() => {
      window.dispatchEvent(new CustomEvent('serbabaking:synced'));
    });

    const timer = window.setInterval(() => {
      if (navigator.onLine) fullSync().catch(() => {});
    }, 30000);

    const onVisible = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        fullSync().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      unsubscribe();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [ready, online]);

  // Publikasikan nama pengguna yang login agar terbaca di semua perangkat
  useEffect(() => {
    if (!session || !online) return;
    const u = sessionToUser(session);
    publishUser({ id: u.id, name: u.name, role: u.role }).catch(() => {});
  }, [session, online]);

  if (!ready) {    return (
      <div className="min-h-[100dvh] max-w-[440px] mx-auto bg-[#F4F5F7] flex items-center justify-center text-stone-500 text-sm font-medium">
        Menyiapkan aplikasi...
      </div>
    );
  }

  if (!session) {
    return (
      <LoginPage
        onLogin={(s) => {
          setSession(s);
          setTab('dashboard');
        }}
      />
    );
  }

  const user = sessionToUser(session);
  const owner = isOwner(user);

  const selectTab = (next: NavTab) => {
    setTab(next);
    setDrawerOpen(false);
  };

  return (
    <div
      className={
        isEmbed
          ? 'min-h-[100dvh] w-full max-w-4xl mx-auto bg-[#F4F5F7] relative flex flex-col'
          : 'min-h-[100dvh] max-w-[440px] mx-auto bg-[#F4F5F7] sm:shadow-2xl sm:border-x sm:border-stone-200/80 relative flex flex-col'
      }
    >
      {/* Modern Mobile Top App Bar */}
      {!isEmbed && (
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-stone-100 px-4 pt-[env(safe-area-inset-top)] min-h-[calc(3.5rem+env(safe-area-inset-top))] flex items-center justify-between gap-2 no-print">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="w-9 h-9 rounded-xl bg-stone-100 hover:bg-stone-200 active:scale-95 text-stone-700 flex items-center justify-center cursor-pointer transition shrink-0"
            aria-label="Buka menu"
          >
            <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
          {session.foto ? (
            <img
              src={session.foto}
              alt={session.nama}
              className="w-9 h-9 rounded-full object-cover border border-stone-200 shrink-0"
            />
          ) : (
            <div className="w-9 h-9 rounded-full bg-amber-100 text-amber-800 font-bold text-xs flex items-center justify-center shrink-0">
              {session.nama.slice(0, 2).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <h1 className="font-bold text-[15px] text-stone-900 tracking-tight truncate leading-tight">
              {PAGE_TITLES[tab]}
            </h1>
            <p className="text-[11px] text-stone-500 truncate leading-tight">
              {session.nama} | {session.roleOriginal}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-semibold ${
              online ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                online ? 'bg-emerald-500' : 'bg-amber-500'
              }`}
            />
            <span>{online ? 'Online' : 'Offline'}</span>
          </span>

          <button
            type="button"
            onClick={() => {
              connectBluetoothPrinter()
                .then((name) => setPrinterName(name))
                .catch((err) => alert((err as Error)?.message || 'Gagal menyambungkan printer Bluetooth.'));
            }}
            className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition active:scale-95 ${
              printerName
                ? 'bg-emerald-100 text-emerald-700 border border-emerald-300'
                : 'bg-stone-100 hover:bg-stone-200 text-stone-600'
            }`}
            title={printerName ? `Printer terhubung: ${printerName}` : 'Sambungkan Printer Struk Bluetooth'}
            aria-label="Sambungkan Printer Struk Bluetooth"
          >
            <Icon name="printer" className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              hapusSesi();
              setSession(null);
            }}
            className="w-9 h-9 rounded-full bg-stone-100 hover:bg-stone-200 active:scale-95 text-stone-600 flex items-center justify-center cursor-pointer transition"
            title="Keluar"
            aria-label="Keluar"
          >
            <Icon name="logout" className="w-4 h-4" />
          </button>
        </div>
      </header>
      )}

      {syncProblem && (
        <div className="mx-4 mt-3 rounded-2xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-900 no-print">
          {syncProblem.error
            ? 'Sinkron ke server belum berhasil. Data tetap aman di perangkat ini dan dicoba lagi otomatis.'
            : `${syncProblem.skipped} data tidak bisa dikirim ke server (sudah dicatat). Hubungi admin.`}
        </div>
      )}

      {/* Main Content */}
      <main className={isEmbed ? 'flex-1 px-4 py-4' : 'flex-1 px-4 py-4 pb-24'}>
        {tab === 'dashboard' && (
          <DashboardPage user={user} online={online} onNavigate={setTab} />
        )}
        {(tab === 'keluar' || tab === 'kasir') && <KeluarPage user={user} />}
        {tab === 'riwayat-kasir' && <RiwayatKasirPage user={user} />}
        {tab === 'masuk' && <MasukPage user={user} />}
        {tab === 'barang' && <BarangPage user={user} />}
        {tab === 'kehilangan' && <KehilanganPage user={user} />}
        {tab === 'riwayat' && <RiwayatPage />}
        {tab === 'admin-barang' && owner && <MasterBarangPage user={user} />}
        {tab === 'gudang-master' && owner && <MasterBarangPage user={user} />}
        {tab === 'gudang-mutasi' && owner && <LogMutasiPage />}
        {tab === 'gudang-stok' && owner && <StokGudangPage />}
        {tab === 'gudang-non-supplier' && owner && <BarangNonSupplierPage user={user} />}
        {tab === 'gudang-supplier' && owner && <SupplierPage user={user} />}
        {tab === 'supplier-barang' && owner && <BarangSupplierPage />}
        {tab === 'admin-masuk' && owner && <KelolaMasukPage user={user} />}
        {(tab === 'admin-keluar' || tab === 'admin-kasir') && owner && <KelolaKeluarPage user={user} />}
        {tab === 'admin-riwayat-kasir' && owner && <RiwayatKasirPage user={user} adminMode />}
        {tab === 'admin-online' && owner && <KelolaJualanOnlinePage />}
        {tab === 'admin-outlet' && owner && <KelolaOutletPage />}
        {tab === 'admin-qris' && owner && <KelolaQrisPage />}
        {tab === 'admin-struk' && owner && <KelolaStrukPage />}
        {tab === 'audit' && owner && <OpnamePage user={user} />}
        {tab === 'laporan' && owner && <LaporanPage user={user} />}
        {tab === 'master' && owner && <MasterDataPage />}
      </main>

      {/* Sidebar Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-center bg-stone-900/50 backdrop-blur-[1px]" onClick={() => setDrawerOpen(false)}>
          <div className="w-full max-w-[440px] flex">
            <aside
              className="w-72 max-w-[82%] bg-white h-full shadow-2xl flex flex-col justify-between p-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="space-y-5 overflow-y-auto flex-1 pr-1 pb-4">
                {/* User Info */}
                <div className="flex items-center justify-between pb-3 border-b border-stone-100">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-amber-100 text-amber-800 font-bold text-sm flex items-center justify-center shrink-0">
                      {session.nama.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-stone-900 truncate">{session.nama}</div>
                      <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full ${owner ? 'bg-amber-100 text-amber-800' : 'bg-stone-100 text-stone-600'}`}>
                        {owner ? 'Admin / Pemilik' : 'Karyawan'}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDrawerOpen(false)}
                    className="w-8 h-8 rounded-full bg-stone-100 flex items-center justify-center text-stone-500 cursor-pointer"
                  >
                    <Icon name="close" className="w-4 h-4" />
                  </button>
                </div>

                {/* Menu Operasional */}
                <div className="space-y-1">
                  <div className="px-2 text-[11px] font-bold text-stone-400 uppercase tracking-wider">
                    Menu Operasional
                  </div>
                  {OPERATIONAL_NAV.map((item) => {
                    const active = tab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => selectTab(item.id)}
                        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold cursor-pointer transition ${
                          active ? 'bg-amber-50 text-amber-800' : 'text-stone-700 hover:bg-stone-50'
                        }`}
                      >
                        <Icon name={item.icon} className="w-5 h-5 shrink-0" />
                        <span>{item.fullLabel}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Menu Admin (khusus Admin/Pemilik) */}
                {owner && (
                  <div className="space-y-1 pt-2 border-t border-stone-100">
                    <div className="px-2 text-[11px] font-bold text-amber-700 uppercase tracking-wider">
                      Menu Admin
                    </div>

                    {/* Main Menu: Gudang + 3 Submenu sesuai Sheet */}
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-3 px-3 py-2 text-sm font-bold text-stone-800">
                        <Icon name="package" className="w-5 h-5 shrink-0 text-amber-700" />
                        <span>Gudang</span>
                      </div>
                      <div className="ml-5 pl-3 border-l-2 border-amber-200/80 space-y-0.5">
                        {GUDANG_SUBMENU.map((sub) => {
                          const active = tab === sub.id || (sub.id === 'gudang-master' && tab === 'admin-barang');
                          return (
                            <button
                              key={sub.id}
                              type="button"
                              onClick={() => selectTab(sub.id)}
                              className={`w-full text-left px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer transition ${
                                active ? 'bg-amber-50 text-amber-800' : 'text-stone-600 hover:bg-stone-50'
                              }`}
                            >
                              {sub.fullLabel}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Main Menu: Supplier + 2 Submenu */}
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-3 px-3 py-2 text-sm font-bold text-stone-800">
                        <Icon name="inbox" className="w-5 h-5 shrink-0 text-amber-700" />
                        <span>Supplier</span>
                      </div>
                      <div className="ml-5 pl-3 border-l-2 border-amber-200/80 space-y-0.5">
                        {SUPPLIER_SUBMENU.map((sub) => {
                          const active = tab === sub.id;
                          return (
                            <button
                              key={sub.id}
                              type="button"
                              onClick={() => selectTab(sub.id)}
                              className={`w-full text-left px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer transition ${
                                active ? 'bg-amber-50 text-amber-800' : 'text-stone-600 hover:bg-stone-50'
                              }`}
                            >
                              {sub.fullLabel}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {ADMIN_NAV.map((item) => {
                      const active = tab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => selectTab(item.id)}
                          className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold cursor-pointer transition ${
                            active ? 'bg-amber-50 text-amber-800' : 'text-stone-700 hover:bg-stone-50'
                          }`}
                        >
                          <Icon name={item.icon} className="w-5 h-5 shrink-0" />
                          <span>{item.fullLabel}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  hapusSesi();
                  setSession(null);
                }}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-sm font-bold cursor-pointer"
              >
                <Icon name="logout" className="w-4 h-4" />
                <span>Keluar Akun</span>
              </button>
            </aside>
          </div>
        </div>
      )}

      {/* Modern Mobile Bottom Tab Bar (Operasional Harian) */}
      {!isEmbed && (
      <nav className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[440px] z-30 bg-white/95 backdrop-blur-md border-t border-stone-100 grid grid-cols-5 pb-[env(safe-area-inset-bottom)] no-print shadow-[0_-4px_20px_rgba(0,0,0,0.05)]">
        {FOOTER_NAV.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className="py-2 flex flex-col items-center justify-center gap-1 cursor-pointer transition active:scale-95"
            >
              <span
                className={`px-3 py-1 rounded-full transition ${
                  active ? 'bg-amber-100 text-amber-800' : 'text-stone-400'
                }`}
              >
                <Icon name={item.icon} className="w-5 h-5" />
              </span>
              <span
                className={`text-[10px] font-semibold leading-none ${
                  active ? 'text-amber-800' : 'text-stone-500'
                }`}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>
      )}
    </div>
  );
}
