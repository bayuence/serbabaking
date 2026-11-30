import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let presensiClient: SupabaseClient | null = null;

export function getSupabasePresensi(): SupabaseClient {
  if (!presensiClient) {
    const url =
      import.meta.env.VITE_PRESENSI_SUPABASE_URL ||
      'https://qkzldaagnbrrxuxzrddj.supabase.co';
    const key =
      import.meta.env.VITE_PRESENSI_SUPABASE_ANON_KEY ||
      'sb_publishable_N5pgoJWXW3BSxE5qdnTyYg_RFGNWvt2';
    presensiClient = createClient(url, key);
  }
  return presensiClient;
}
