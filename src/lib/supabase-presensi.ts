export async function queryPresensiBridge<T = Record<string, unknown>>(
  sql: string,
  params: unknown[] = []
): Promise<{ rows: T[]; error?: string }> {
  const isLocal =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
  const endpoint = isLocal
    ? 'https://serbabaking.donattour.com/api/index.php'
    : '/api/index.php';

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      action: 'presensi_query',
      sql,
      params,
    }),
  });

  const json = await res.json().catch(() => null);
  if (!res.ok || json?.error) {
    return {
      rows: [],
      error: json?.error?.message || json?.message || `HTTP ${res.status}`,
    };
  }
  return { rows: (json?.data ?? []) as T[] };
}
