/** Account upstreams are configuration, not input from an HTTP request. */
export function accountBackendUrl(value: string | undefined, allowLocal: boolean) {
  const url = value?.replace(/\/$/, '') ?? '';
  if (/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url)) return url;
  if (allowLocal && url === 'http://127.0.0.1:8790') return url;
  return undefined;
}
