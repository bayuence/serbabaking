import { getSupabasePresensi } from './supabase-presensi';

export interface KaryawanPresensi {
  id: string;
  name: string;
  dob: string;
  role: string;
  photo?: string | null;
  divisionId?: string | null;
  divisionName?: string | null;
}

/**
 * Normalisasi format tanggal lahir ke format standar YYYY-MM-DD
 */
export function normalisasiTanggalLahir(input: string): string {
  const clean = input.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;

  const parts = clean.split(/[-/]/);
  if (parts.length === 3) {
    if (parts[0].length === 2 && parts[2].length === 4) {
      return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
    }
  }
  return clean;
}

/**
 * 1. Ambil daftar semua karyawan aktif untuk autocomplete/saran nama saat mengetik
 */
export async function muatDaftarKaryawan(): Promise<KaryawanPresensi[]> {
  try {
    const supabase = getSupabasePresensi();
    const { data, error } = await supabase
      .from('User')
      .select('id, name, dob, role, photo, divisionId, Division:divisionId(id, name)')
      .order('name', { ascending: true });

    if (error || !data) return [];
    return (data as unknown as Array<KaryawanPresensi & { Division?: { id: string; name: string } | Array<{ id: string; name: string }> | null }>).map((k) => {
      const div = Array.isArray(k.Division) ? k.Division[0] : k.Division;
      return {
        ...k,
        divisionName: div?.name || k.role || 'Operasional',
      };
    });
  } catch (err) {
    console.warn('Gagal koneksi Presensi:', err);
    return [];
  }
}

/**
 * 2. Verifikasi Nama & Tanggal Lahir (Passwordless DOB Auth)
 */
export async function verifikasiKaryawan(
  nama: string,
  tanggalLahir: string
): Promise<{ sukses: boolean; user?: KaryawanPresensi; pesan?: string }> {
  try {
    const namaBersih = nama.trim();
    const dobBersih = normalisasiTanggalLahir(tanggalLahir);

    if (!namaBersih || !dobBersih) {
      return { sukses: false, pesan: 'Nama dan tanggal lahir wajib diisi.' };
    }

    const supabase = getSupabasePresensi();

    // Query nama karyawan dan relasi Division
    const { data, error } = await supabase
      .from('User')
      .select('id, name, dob, role, photo, divisionId, Division:divisionId(id, name)')
      .ilike('name', namaBersih);

    if (error) {
      return { sukses: false, pesan: `Gagal verifikasi: ${error.message}` };
    }

    if (!data || data.length === 0) {
      return { sukses: false, pesan: `Karyawan dengan nama "${namaBersih}" tidak ditemukan.` };
    }

    // Cocokkan Tanggal Lahir
    const match = data.find((k: { dob: string }) => k.dob === dobBersih) as
      | (KaryawanPresensi & { Division?: { id: string; name: string } | null })
      | undefined;

    if (!match) {
      return { sukses: false, pesan: 'Tanggal lahir tidak sesuai.' };
    }

    return {
      sukses: true,
      user: {
        id: match.id,
        name: match.name,
        dob: match.dob,
        role: match.role || 'Karyawan',
        photo: match.photo || null,
        divisionId: match.divisionId || null,
        divisionName: match.Division?.name || 'Operasional',
      },
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { sukses: false, pesan: `Kesalahan jaringan: ${message}` };
  }
}
