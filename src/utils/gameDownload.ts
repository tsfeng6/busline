// Only immutable, digest-verified game payloads. Cache 200 copies of ranges
// under distinct keys because Cache Storage rejects partial responses.
const chunk = 1024 * 1024;
const cacheName = 'busline-game-parts-v1';
export async function downloadGameFile(path: string, size: number, transport: typeof fetch,
  timeout: number, mirror = '', fresh = false) {
  if (!Number.isSafeInteger(size) || size < 1 || size > 128 * chunk) throw Error('线路文件大小无效');
  const bytes = new Uint8Array(size);
  let cache: Cache | undefined;
  try { cache = await caches.open(cacheName); } catch { /* Private browsing */ }
  const sources = [path];
  if (/^https:\/\/[a-z0-9.-]+$/i.test(mirror)) sources.push(mirror + '/' + path.replace(/^\.?\//, ''));
  let preferred = 0;
  for (let start = 0; start < size; start += chunk) {
    const end = Math.min(size, start + chunk) - 1;
    const key = path + '?part=' + start + '-' + end;
    if (cache && !fresh) {
      try {
        const hit = await cache.match(key);
        if (hit) {
          const data = await hit.arrayBuffer();
          if (data.byteLength === end - start + 1) {
            bytes.set(new Uint8Array(data), start);
            continue;
          }
        }
      } catch { /* Read through */ }
    }
    for (let attempt = 0; ; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeout);
      const index = (preferred + attempt) % sources.length;
      try {
        const response = await transport(sources[index], {
          headers: { Range: 'bytes=' + start + '-' + end }, signal: controller.signal,
          credentials: 'omit', redirect: 'error', cache: 'no-store',
        });
        const whole = response.status === 200;
        if (!whole && (response.status !== 206 ||
            response.headers.get('Content-Range') !== 'bytes ' + start + '-' + end + '/' + size)) {
          controller.abort();
          throw Error('线路分片响应无效');
        }
        const part = new Uint8Array(await response.arrayBuffer());
        if (part.length !== (whole ? size : end - start + 1)) throw Error('线路分片不完整');
        if (whole) return part;
        bytes.set(part, start);
        preferred = index;
        try { await cache?.put(key, new Response(part)); } catch { cache = undefined; }
        break;
      } catch (error) {
        if (attempt >= 2) throw error;
      } finally { clearTimeout(timer); }
    }
  }
  try {
    const keys = await cache?.keys();
    if (keys && keys.length > 96) await Promise.all(keys.slice(0, -96).map(k => cache?.delete(k)));
  } catch { /* Cache eviction is optional */ }
  return bytes;
}
