type StoredObject = {
  body?: ReadableStream;
  httpEtag: string;
  size: number;
  writeHttpMetadata(headers: Headers): void;
};
type CityDataBucket = {
  get(key: string): Promise<StoredObject | null>;
  head(key: string): Promise<StoredObject | null>;
};
type PagesContext = {
  request: Request;
  env: { CITY_DATA?: CityDataBucket };
  waitUntil(task: Promise<unknown>): void;
};
type Release = { release: string; previous?: string };
const releaseKey = 'active.json';
const releaseName = /^[a-f0-9]{40}-[a-z0-9-]{1,70}$/;
const immutableKey = /(?:\/bvpk\/[a-f0-9]{64}\.bvpk$|^tiles\/transit-v1\/\d+\/\d+\/\d+-[a-f0-9]{16}\.pack$|^planner-v1\/[^/]+\/[a-f0-9]{20}\/)/;
const error = (status: number, message: string) => new Response(message, {
  status, headers: { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' },
});

function objectPath(url: URL) {
  const prefix = '/city-data/v1/';
  if (!url.pathname.startsWith(prefix)) return null;
  try {
    const segments = url.pathname.slice(prefix.length).split('/').map(decodeURIComponent);
    if (!segments.every(segment => segment && segment !== '.' && segment !== '..' && !/[\\/\u0000-\u001f]/.test(segment))) return null;
    const path = segments.join('/');
    return /\.(json|gz|bvpk|pack|png)$/.test(path) ? path : null;
  } catch { return null; }
}

export async function onRequest(context: PagesContext) {
  const { request, env } = context;
  const head = request.method === 'HEAD';
  if (!head && request.method !== 'GET') return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  const url = new URL(request.url);
  const path = objectPath(url);
  if (!path) return error(404, '线路数据文件不存在。');
  const bucket = env.CITY_DATA;
  if (!bucket) return error(503, '线路数据存储尚未配置。');
  const cache = (globalThis.caches as (CacheStorage & { default?: Cache }) | undefined)?.default;
  const cacheUrl = (key: string) => new Request(new URL('/__busline-r2-cache/' + key, url));
  try {
    const pointer = cacheUrl('active-' + releaseKey);
    let releaseResponse = await cache?.match(pointer);
    if (!releaseResponse) {
      const object = await bucket.get(releaseKey);
      if (!object?.body) return error(503, '线路数据尚未发布。');
      releaseResponse = new Response(object.body, { headers: { 'Cache-Control': 'public, max-age=10' } });
      if (cache) context.waitUntil(cache.put(pointer, releaseResponse.clone()).catch(() => {}));
    }
    const release = await releaseResponse.json() as Release;
    if (!releaseName.test(release.release)) return error(503, '线路数据版本无效。');
    const immutable = immutableKey.test(path);
    const get = head ? bucket.head.bind(bucket) : bucket.get.bind(bucket);
    const revisions = [release.release];
    if (immutable && release.previous && releaseName.test(release.previous)) revisions.push(release.previous);
    for (const revision of revisions) {
      const key = cacheUrl(revision + '/' + path.split('/').map(encodeURIComponent).join('/'));
      const cached = !head ? await cache?.match(key) : undefined;
      let response: Response;
      if (cached) response = cached;
      else {
        const object = await get('releases/' + revision + '/city-data/v1/' + path);
        if (!object) continue;
        const headers = new Headers();
        object.writeHttpMetadata(headers);
        if (path.endsWith('.gz')) {
          headers.set('Content-Type', 'application/gzip');
          headers.delete('Content-Encoding');
        }
        if (!headers.has('Content-Type')) headers.set('Content-Type', path.endsWith('.json') ? 'application/json'
          : path.endsWith('.png') ? 'image/png' : 'application/octet-stream');
        headers.set('ETag', object.httpEtag);
        headers.set('Content-Length', String(object.size));
        headers.set('Cache-Control', 'public, max-age=86400');
        response = new Response(head ? null : object.body, { headers });
        if (!head && cache) context.waitUntil(cache.put(key, response.clone()).catch(() => {}));
      }
      const headers = new Headers(response.headers);
      headers.set('Cache-Control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache');
      const conditions = request.headers.get('If-None-Match')?.split(',').map(tag => tag.trim().replace(/^W\//, ''));
      if (conditions?.some(tag => tag === '*' || tag === headers.get('ETag'))) {
        headers.delete('Content-Length');
        return new Response(null, { status: 304, headers });
      }
      return new Response(response.body, { headers });
    }
    return error(404, '线路数据文件不存在。');
  } catch {
    return error(503, '暂时无法读取线路数据。');
  }
}
