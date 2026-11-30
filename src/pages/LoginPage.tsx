import { useEffect, useRef, useState } from 'preact/hooks';
import {
  muatDaftarKaryawan,
  verifikasiKaryawan,
  type KaryawanPresensi,
} from '../lib/presensi-auth';
import { mapRoleToPeran, simpanSesi, type UserSession } from '../lib/sesi';

interface LoginPageProps {
  onLogin: (session: UserSession) => void;
}

const BULAN_OPTIONS = [
  { value: '01', label: 'Januari' },
  { value: '02', label: 'Februari' },
  { value: '03', label: 'Maret' },
  { value: '04', label: 'April' },
  { value: '05', label: 'Mei' },
  { value: '06', label: 'Juni' },
  { value: '07', label: 'Juli' },
  { value: '08', label: 'Agustus' },
  { value: '09', label: 'September' },
  { value: '10', label: 'Oktober' },
  { value: '11', label: 'November' },
  { value: '12', label: 'Desember' },
];

export function LoginPage({ onLogin }: LoginPageProps) {
  const [karyawanList, setKaryawanList] = useState<KaryawanPresensi[]>([]);
  const [loadingList, setLoadingList] = useState(true);

  const [nama, setNama] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [selectedKaryawan, setSelectedKaryawan] = useState<KaryawanPresensi | null>(null);

  const [tanggal, setTanggal] = useState('');
  const [bulan, setBulan] = useState('01');
  const [tahun, setTahun] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const namaInputRef = useRef<HTMLInputElement>(null);
  const tanggalRef = useRef<HTMLInputElement>(null);
  const bulanRef = useRef<HTMLSelectElement>(null);
  const tahunRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    muatDaftarKaryawan().then((list) => {
      if (!active) return;
      setKaryawanList(list);
      setLoadingList(false);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Scroll active item into view
  useEffect(() => {
    if (!dropdownOpen || !listRef.current) return;
    const activeEl = listRef.current.querySelectorAll('[data-item]')[activeIndex] as HTMLElement | undefined;
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, dropdownOpen]);

  const filteredKaryawan = nama.trim()
    ? karyawanList
        .filter((k) => k.name.toLowerCase().includes(nama.trim().toLowerCase()))
        .slice(0, 8)
    : karyawanList.slice(0, 8);

  const pilihKaryawan = (k: KaryawanPresensi) => {
    setNama(k.name);
    setSelectedKaryawan(k);
    setDropdownOpen(false);
    setActiveIndex(0);
    setError('');
    setTimeout(() => tanggalRef.current?.focus(), 50);
  };

  const handleNamaKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && dropdownOpen && filteredKaryawan.length > 0) {
      e.preventDefault();
      const target = filteredKaryawan[activeIndex] ?? filteredKaryawan[0];
      if (target) pilihKaryawan(target);
      return;
    }
    if (!dropdownOpen) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % filteredKaryawan.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + filteredKaryawan.length) % filteredKaryawan.length);
    } else if (e.key === 'Escape') {
      setDropdownOpen(false);
    }
  };

  const handleTanggalInput = (val: string) => {
    const digits = val.replace(/\D/g, '').slice(0, 2);
    setTanggal(digits);
    if (digits.length === 2) {
      bulanRef.current?.focus();
    }
  };

  const handleBulanChange = (val: string) => {
    setBulan(val);
    setTimeout(() => tahunRef.current?.focus(), 0);
  };

  const handleTahunInput = (val: string) => {
    const digits = val.replace(/\D/g, '').slice(0, 4);
    setTahun(digits);
  };

  const handleSubmit = async (e: Event) => {
    e.preventDefault();
    setError('');

    if (!nama.trim()) {
      setError('Nama karyawan wajib diisi.');
      return;
    }
    if (!tanggal || !bulan || tahun.length !== 4) {
      setError('Lengkapi tanggal, bulan, dan tahun lahir (4 digit).');
      return;
    }

    const dobIso = `${tahun}-${bulan}-${tanggal.padStart(2, '0')}`;
    setSubmitting(true);

    const hasil = await verifikasiKaryawan(nama, dobIso);
    setSubmitting(false);

    if (!hasil.sukses || !hasil.user) {
      setError(hasil.pesan || 'Login gagal. Periksa kembali nama dan tanggal lahir.');
      return;
    }

    const roleOriginal = hasil.user.role || 'Karyawan';
    const session: UserSession = {
      id: hasil.user.id,
      presensiUserId: hasil.user.id,
      nama: hasil.user.name,
      peran: mapRoleToPeran(roleOriginal),
      roleOriginal,
      divisi: hasil.user.divisionName || 'Operasional',
      foto: hasil.user.photo || null,
      waktuLogin: new Date().toISOString(),
    };

    simpanSesi(session);
    onLogin(session);
  };

  const avatarInitials = (name: string) =>
    name.split(' ').slice(0, 2).map((w) => w[0]).join('').toUpperCase();

  return (
    <div class="min-h-[100dvh] max-w-[440px] mx-auto flex flex-col bg-white relative overflow-hidden">
      {/* Top gradient blob background */}
      <div
        class="absolute inset-x-0 top-0 h-80 pointer-events-none"
        style={{
          background: 'linear-gradient(160deg, #92400e 0%, #b45309 55%, #d97706 100%)',
          borderBottomLeftRadius: '40px',
          borderBottomRightRadius: '40px',
        }}
      />

      {/* Content */}
      <div class="relative flex flex-col flex-1 px-5 pt-[calc(3rem+env(safe-area-inset-top))] pb-8 gap-0">

        {/* Logo + Brand */}
        <div class="flex flex-col items-center gap-3 mb-8">
          <div
            class="w-20 h-20 rounded-3xl flex items-center justify-center shadow-lg"
            style={{ background: 'rgba(255,255,255,0.18)', backdropFilter: 'blur(12px)', border: '1.5px solid rgba(255,255,255,0.3)' }}
          >
            {/* Wheat icon */}
            <svg viewBox="0 0 48 48" class="w-11 h-11" fill="none">
              <path d="M24 4 C24 4 24 44 24 44" stroke="white" stroke-width="2.5" stroke-linecap="round"/>
              <ellipse cx="24" cy="12" rx="6" ry="4" fill="white" opacity="0.9" transform="rotate(-20 24 12)"/>
              <ellipse cx="24" cy="12" rx="6" ry="4" fill="white" opacity="0.9" transform="rotate(20 24 12)"/>
              <ellipse cx="24" cy="20" rx="6" ry="4" fill="white" opacity="0.8" transform="rotate(-25 24 20)"/>
              <ellipse cx="24" cy="20" rx="6" ry="4" fill="white" opacity="0.8" transform="rotate(25 24 20)"/>
              <ellipse cx="24" cy="28" rx="6" ry="4" fill="white" opacity="0.7" transform="rotate(-20 24 28)"/>
              <ellipse cx="24" cy="28" rx="6" ry="4" fill="white" opacity="0.7" transform="rotate(20 24 28)"/>
            </svg>
          </div>
          <div class="text-center">
            <h1 class="text-2xl font-extrabold text-white tracking-tight leading-tight">Serba Baking</h1>
            <p class="text-sm text-amber-100/90 font-medium mt-0.5">Mitarasa</p>
          </div>
        </div>

        {/* Login Card */}
        <div
          class="rounded-3xl bg-white shadow-2xl px-6 py-7 flex flex-col gap-6"
          style={{ boxShadow: '0 20px 60px rgba(0,0,0,0.13)' }}
        >
          <div>
            <h2 class="text-xl font-bold text-stone-900">Selamat Datang</h2>
            <p class="text-sm text-stone-500 mt-0.5">Masuk dengan akun karyawan Presensi SSO</p>
          </div>

          {/* Error */}
          {error && (
            <div class="flex items-start gap-2.5 px-4 py-3 rounded-2xl bg-rose-50 border border-rose-200">
              <svg class="w-5 h-5 text-rose-600 shrink-0 mt-0.5" viewBox="0 0 20 20" fill="currentColor">
                <path fill-rule="evenodd" d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 5a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 0110 5zm0 9a1 1 0 100-2 1 1 0 000 2z" clip-rule="evenodd"/>
              </svg>
              <span class="text-sm font-medium text-rose-700 leading-snug">{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} class="flex flex-col gap-5">
            {/* Nama Karyawan */}
            <div class="relative" ref={dropdownRef}>
              <label class="block text-xs font-bold text-stone-500 uppercase tracking-widest mb-2">
                Nama Karyawan
              </label>

              {/* Input with selected avatar preview */}
              <div class="relative">
                {selectedKaryawan && nama === selectedKaryawan.name ? (
                  <div class="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
                    {selectedKaryawan.photo ? (
                      <img
                        src={selectedKaryawan.photo}
                        class="w-8 h-8 rounded-full object-cover border-2 border-amber-200"
                        alt=""
                      />
                    ) : (
                      <div class="w-8 h-8 rounded-full bg-amber-100 text-amber-800 font-bold text-xs flex items-center justify-center">
                        {avatarInitials(selectedKaryawan.name)}
                      </div>
                    )}
                  </div>
                ) : (
                  <span class="absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none">
                    <svg class="w-5 h-5 text-stone-400" viewBox="0 0 20 20" fill="currentColor">
                      <path d="M10 9a3 3 0 100-6 3 3 0 000 6zm-7 9a7 7 0 1114 0H3z"/>
                    </svg>
                  </span>
                )}
                <input
                  ref={namaInputRef}
                  type="text"
                  value={nama}
                  onFocus={() => { setDropdownOpen(true); setActiveIndex(0); }}
                  onKeyDown={handleNamaKeyDown}
                  onInput={(e) => {
                    const val = (e.target as HTMLInputElement).value;
                    setNama(val);
                    setSelectedKaryawan(null);
                    setDropdownOpen(true);
                    setActiveIndex(0);
                    setError('');
                  }}
                  placeholder={loadingList ? 'Memuat...' : 'Ketik nama Anda...'}
                  autoComplete="off"
                  class="w-full h-[54px] rounded-2xl border border-stone-200 bg-stone-50 text-base font-semibold text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-100 focus:bg-white transition"
                  style={{ paddingLeft: selectedKaryawan && nama === selectedKaryawan.name ? '48px' : '44px', paddingRight: '14px' }}
                />
              </div>

              {/* Dropdown */}
              {dropdownOpen && filteredKaryawan.length > 0 && (
                <div
                  ref={listRef}
                  class="absolute z-40 left-0 right-0 mt-2 bg-white border border-stone-200 rounded-2xl shadow-2xl max-h-56 overflow-y-auto"
                  style={{ boxShadow: '0 12px 40px rgba(0,0,0,0.15)' }}
                >
                  {filteredKaryawan.map((k, idx) => (
                    <button
                      key={k.id}
                      type="button"
                      data-item
                      onClick={() => pilihKaryawan(k)}
                      class={`w-full h-[56px] px-4 text-left flex items-center gap-3 transition ${
                        idx === activeIndex
                          ? 'bg-amber-50 border-l-2 border-amber-500'
                          : 'hover:bg-stone-50'
                      } ${idx < filteredKaryawan.length - 1 ? 'border-b border-stone-100' : ''}`}
                    >
                      {k.photo ? (
                        <img
                          src={k.photo}
                          alt={k.name}
                          class="w-9 h-9 rounded-full object-cover border border-stone-200 shrink-0"
                        />
                      ) : (
                        <div class="w-9 h-9 rounded-full bg-amber-100 text-amber-800 font-bold text-xs flex items-center justify-center shrink-0">
                          {avatarInitials(k.name)}
                        </div>
                      )}
                      <div class="min-w-0 flex-1">
                        <div class="font-semibold text-sm text-stone-900 truncate">{k.name}</div>
                        <div class="text-xs text-stone-400">{k.role || 'Karyawan'}</div>
                      </div>
                      {idx === activeIndex && (
                        <span class="text-[10px] text-amber-600 font-bold bg-amber-100 px-1.5 py-0.5 rounded-lg shrink-0">
                          Enter
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}

              {!loadingList && karyawanList.length === 0 && (
                <p class="mt-1.5 text-xs text-amber-600 font-medium">
                  Tidak ada koneksi. Ketik nama lengkap secara manual.
                </p>
              )}
            </div>

            {/* Tanggal Lahir */}
            <div>
              <label class="block text-xs font-bold text-stone-500 uppercase tracking-widest mb-2">
                Tanggal Lahir
              </label>
              <div class="grid grid-cols-12 gap-2">
                {/* Tanggal */}
                <div class="col-span-3 flex flex-col gap-1">
                  <input
                    ref={tanggalRef}
                    type="text"
                    inputMode="numeric"
                    maxLength={2}
                    value={tanggal}
                    onInput={(e) => handleTanggalInput((e.target as HTMLInputElement).value)}
                    placeholder="DD"
                    aria-label="Tanggal"
                    class="w-full h-[54px] rounded-2xl border border-stone-200 bg-stone-50 text-center text-lg font-bold text-stone-900 placeholder:text-stone-300 focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-100 focus:bg-white transition"
                  />
                  <span class="text-[10px] text-stone-400 text-center font-semibold uppercase tracking-wide">Tanggal</span>
                </div>

                {/* Bulan */}
                <div class="col-span-5 flex flex-col gap-1">
                  <select
                    ref={bulanRef}
                    value={bulan}
                    onChange={(e) => handleBulanChange((e.target as HTMLSelectElement).value)}
                    aria-label="Bulan"
                    class="w-full h-[54px] px-2 rounded-2xl border border-stone-200 bg-stone-50 text-sm font-semibold text-stone-900 focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-100 focus:bg-white transition appearance-none"
                    style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='%236b7280'%3E%3Cpath fill-rule='evenodd' d='M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z' clip-rule='evenodd'/%3E%3C/svg%3E\")", backgroundRepeat: 'no-repeat', backgroundPosition: 'right 8px center', backgroundSize: '16px' }}
                  >
                    {BULAN_OPTIONS.map((b) => (
                      <option key={b.value} value={b.value}>{b.label}</option>
                    ))}
                  </select>
                  <span class="text-[10px] text-stone-400 text-center font-semibold uppercase tracking-wide">Bulan</span>
                </div>

                {/* Tahun */}
                <div class="col-span-4 flex flex-col gap-1">
                  <input
                    ref={tahunRef}
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    value={tahun}
                    onInput={(e) => handleTahunInput((e.target as HTMLInputElement).value)}
                    placeholder="YYYY"
                    aria-label="Tahun"
                    class="w-full h-[54px] rounded-2xl border border-stone-200 bg-stone-50 text-center text-base font-bold text-stone-900 placeholder:text-stone-300 focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-100 focus:bg-white transition"
                  />
                  <span class="text-[10px] text-stone-400 text-center font-semibold uppercase tracking-wide">Tahun</span>
                </div>
              </div>
            </div>

            {/* Submit */}
            <button
              type="submit"
              disabled={submitting}
              class="w-full h-[56px] rounded-2xl font-bold text-base text-white transition active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed mt-1"
              style={{
                background: submitting
                  ? '#a8a29e'
                  : 'linear-gradient(135deg, #92400e 0%, #b45309 100%)',
                boxShadow: submitting ? 'none' : '0 4px 20px rgba(180,83,9,0.35)',
              }}
            >
              {submitting ? (
                <span class="flex items-center justify-center gap-2">
                  <svg class="animate-spin w-5 h-5" viewBox="0 0 24 24" fill="none">
                    <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
                    <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z"/>
                  </svg>
                  Memverifikasi...
                </span>
              ) : (
                'Masuk'
              )}
            </button>
          </form>
        </div>

        {/* Footer */}
        <p class="text-center text-xs text-white/60 mt-6 font-medium">
          Serba Baking Mitarasa &mdash; Sistem Inventori Karyawan
        </p>
      </div>
    </div>
  );
}
