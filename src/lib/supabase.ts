import type { SupabaseClient } from '@supabase/supabase-js';
import { createMysqlClient } from './mysql-client';

let _client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (!_client) {
    const isLocal =
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
    const endpoint =
      (import.meta.env.VITE_MYSQL_API_URL as string | undefined) ||
      (isLocal ? 'https://serbabaking.donattour.com/api/index.php' : '/api/index.php');

    _client = createMysqlClient(endpoint) as unknown as SupabaseClient;
  }
  return _client;
}
