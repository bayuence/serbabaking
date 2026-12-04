import { Icon } from '../components/Icon';

export function KelolaJualanOnlinePage() {
  return (
    <div class="space-y-4 pb-6">
      <div class="bg-white rounded-2xl border border-stone-100 shadow-[0_1px_3px_rgba(0,0,0,0.05)] p-6 text-center space-y-3">
        <div class="w-12 h-12 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center mx-auto">
          <Icon name="chart" className="w-6 h-6" />
        </div>
        <div class="space-y-1">
          <span class="inline-block text-[10px] font-bold uppercase tracking-wider bg-amber-100 text-amber-800 px-2.5 py-0.5 rounded-full">
            Project Lanjutan
          </span>
          <h2 class="text-base font-extrabold text-stone-900">Kelola Jualan Online</h2>
          <p class="text-xs text-stone-500 max-w-xs mx-auto leading-relaxed">
            Halaman ini disiapkan untuk pengelolaan orderan online (Shopee, Tokopedia, TikTok Shop, WhatsApp), potong stok otomatis, dan rekap omzet penjualan online.
          </p>
        </div>
      </div>
    </div>
  );
}
