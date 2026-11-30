import { useEffect, useState } from 'preact/hooks';
import { ensureSeedData } from './lib/seed';
import { getSesi, hapusSesi, sessionToUser, type UserSession } from './lib/sesi';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage, type NavTab } from './pages/DashboardPage';
import { KasirPage } from './pages/KasirPage';
import { MasukPage } from './pages/MasukPage';
import { BarangPage } from './pages/BarangPage';
import { StokPage } from './pages/StokPage';
import { OpnamePage } from './pages/OpnamePage';
import { LaporanPage } from './pages/LaporanPage';
import { Icon, type IconName } from './components/Icon';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: IconName }> = [
  { id: 'dashboard', label: 'Beranda', icon: 'dashboard' },
  { id: 'kasir', label: 'Kasir', icon: 'cashier' },
  { id: 'masuk', label: 'Masuk', icon: 'inbox' },
  { id: 'barang', label: 'Barang', icon: 'package' },
  { id: 'stok', label: 'Stok', icon: 'layers' },
  { id: 'audit', label: 'Audit', icon: 'check' },
  { id: 'laporan', label: 'Laporan', icon: 'chart' },
];

const PAGE_TITLES: Record<NavTab, string> = {
  dashboard: 'Serba Baking Mitarasa',
  kasir: 'Kasir Penjualan',
  masuk: 'Barang Masuk',
  barang: 'Data Barang',
  stok: 'Stok & Kartu Stok',
  audit: 'Audit Stok',
  laporan: 'Laporan Penjualan',
};

export function App() {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<UserSession | null>(null);
  const [tab, setTab] = useState<NavTab>('dashboard');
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
      const saved = getSesi();
      if (saved) {
        setSession(saved);
      }
      setReady(true);
    }
    init();
  }, []);

  if (!ready) {
    return (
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

  return (
    <div className="min-h-[100dvh] max-w-[440px] mx-auto bg-[#F4F5F7] sm:shadow-2xl sm:border-x sm:border-stone-200/80 relative flex flex-col">
      {/* Modern Mobile Top App Bar */}
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-stone-100 px-4 h-14 flex items-center justify-between gap-2 no-print">
        <div className="flex items-center gap-2.5 min-w-0">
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

      {/* Main Content */}
      <main className="flex-1 px-4 py-4 pb-24">
        {tab === 'dashboard' && (
          <DashboardPage user={user} online={online} onNavigate={setTab} />
        )}
        {tab === 'kasir' && <KasirPage user={user} />}
        {tab === 'masuk' && <MasukPage user={user} />}
        {tab === 'barang' && <BarangPage user={user} />}
        {tab === 'stok' && <StokPage user={user} />}
        {tab === 'audit' && <OpnamePage user={user} />}
        {tab === 'laporan' && <LaporanPage user={user} />}
      </main>

      {/* Modern Mobile Bottom Tab Bar */}
      <nav className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[440px] z-30 bg-white/95 backdrop-blur-md border-t border-stone-100 grid grid-cols-7 pb-[env(safe-area-inset-bottom)] no-print shadow-[0_-4px_20px_rgba(0,0,0,0.05)]">
        {NAV_ITEMS.map((item) => {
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
    </div>
  );
}
