import { cityContentHash, cityContentBytes } from '../../scripts/city-storage-files';
import { readNodeCityBvpkPart } from '../../scripts/city-bvpk-files';
import { migrateCityV1ToV2, packCityV2Snapshot } from '../../scripts/city-v2-migrate-lib';
import { readNodeCityV2Br } from './nodeCityV2';
import { cityBvpkManifest, resolveCityStorage } from '../utils/cityBvpk';
import { CITY_V2_BR_STORAGE, isCityV2BrManifest } from '../utils/cityDatasetV2';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { cityDataKey, cityDatasetExpiresAt, normalizeCityDataset, usableCityDataset, type CityDataset, type CitySnapshotMeta } from '../utils/cityDataset';

type Config = { repo: string; branch: string; token: string; enabled: boolean };
type Transport = typeof fetch;
const config = (): Config => ({ repo: process.env.CITY_DATA_GITHUB_REPO || 'tsfeng6/busline',
  branch: process.env.CITY_DATA_GITHUB_BRANCH || 'busline-data', token: process.env.CITY_DATA_GITHUB_TOKEN || '',
  enabled: process.env.CITY_DATA_ENABLED === 'true' });
const apiError = (status: number, message: string) => Object.assign(new Error(message), { status });
const routePath = (city: string) => `city-data/v2/${cityDataKey(city)}`;
const encodePath = (value: string) => value.split('/').map(encodeURIComponent).join('/');

/** Run `fn` over `items` with bounded concurrency, preserving result order. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

type PublishedSnapshot = { saved: boolean; promoted: boolean; unchanged: boolean; id?: string };
type PreparedSnapshot = {
  city: string;
  prefix: string;
  hash: string;
  id: string;
  capturedAt: string;
  lineDirections: number;
  stops: number;
  retrievalComplete: boolean;
  packed: () => Promise<ReturnType<typeof packCityV2Snapshot>>;
};
type SnapshotFile = { path: string; content: string | Buffer };
type SnapshotPlan = { result: PublishedSnapshot; files: SnapshotFile[] };

function v2ContentHash(data: CityDataset): string {
  const v2 = migrateCityV1ToV2({ ...data, capturedAt: '2026-01-01T00:00:00.000Z' });
  const canonical = {
    city: v2.city,
    retrievalComplete: v2.retrievalComplete,
    filtered: v2.filtered,
    stations: v2.stations.map(s => ({ name: s.name, stopType: s.stopType, timedNote: s.timedNote })),
    platforms: v2.platforms.map(p => ({ location: p.location, stopType: p.stopType, timedNote: p.timedNote })),
    routes: v2.routes.map(r => ({
      name: r.name,
      busCategory: r.busCategory,
      stopMode: r.stopMode,
      routeNote: r.routeNote,
      directions: r.directions.map(d => ({
        role: d.role,
        path: d.path,
        stopRefs: d.stopRefs.length,
        schedule: d.schedule,
        directionNote: d.directionNote,
        suspended: d.suspended,
        source: d.source,
      })),
    })),
  };
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

export function prepareCitySnapshot(input: unknown): PreparedSnapshot {
  let data: CityDataset;
  try { data = normalizeCityDataset(input); } catch (error: any) { throw apiError(400, error.message); }
  cityContentBytes(data);
  if (data.filtered) throw apiError(400, '开启线路过滤时不能发布全市共享快照。');
  const capturedAt = Date.parse(data.capturedAt);
  if (capturedAt > Date.now() + 300000 || capturedAt < Date.now() - 86400000) throw apiError(400, '请提交最近完成的城市检索。');
  const prefix = routePath(data.city);
  const hash = v2ContentHash(data);
  const id = `${data.capturedAt.replace(/[:.]/g, '-')}-${hash.slice(0, 12)}`;
  let source: CityDataset | undefined = data;
  let packed: Promise<ReturnType<typeof packCityV2Snapshot>> | undefined;
  const pack = () => {
    if (source) {
      packed = Promise.resolve(packCityV2Snapshot(source, prefix, id, 6));
      source = undefined;
    }
    return packed!;
  };
  return { city: data.city, prefix, hash, id, capturedAt: data.capturedAt, lineDirections: data.lines.length,
    stops: data.stops.length, retrievalComplete: data.retrievalComplete, packed: pack };
}

export async function planCitySnapshot(data: PreparedSnapshot, read: (path: string) => Promise<any>, partBytes: (path: string) => Promise<Uint8Array>): Promise<SnapshotPlan> {
  const { prefix, hash, id } = data;
  const [oldFile, records] = await Promise.all([
    read(`${prefix}/latest.json`), read(`${prefix}/history.json`),
  ]);
  const history: CitySnapshotMeta[] = Array.isArray(records) ? records : [];
  const oldManifestId = isCityV2BrManifest(oldFile) ? oldFile.snapshotId : cityBvpkManifest(oldFile)?.snapshotId;
  const old = oldFile ? await resolveCityStorage(oldFile, name => read(`${prefix}/${name}`),
    descriptor => readNodeCityBvpkPart(descriptor, name => partBytes(`${prefix}/${name}`)),
    { readV2Br: manifest => readNodeCityV2Br(manifest, name => partBytes(`${prefix}/${name}`)) }) : null;
  const oldTime = old?.capturedAt;
  const oldHash = old ? v2ContentHash(normalizeCityDataset(old)) : '';
  const skip = (unchanged: boolean, id?: string): SnapshotPlan =>
    ({ result: { saved: false, promoted: false, unchanged, id }, files: [] });
  if (hash === oldHash && Date.parse(data.capturedAt) <= Date.parse(oldTime || '')) return skip(true, oldManifestId);
  if (history.some(item => item.id === id && item.hash === hash)) return skip(false, id);
  const promoted = !oldTime || Date.parse(data.capturedAt) >= Date.parse(oldTime);
  const meta: CitySnapshotMeta = { id, city: data.city, capturedAt: data.capturedAt, hash,
    lineDirections: data.lineDirections, stops: data.stops, retrievalComplete: data.retrievalComplete, promoted };
  const retained = [meta, ...history.filter(item => item.id !== id)]
    .sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt)).slice(0, 5);
  if (!retained.some(item => item.id === id)) return skip(false);
  if (await read(`${prefix}/history/${id}.json`)) throw apiError(409, '存档版本已存在，请使用新的检索时间。');
  const packed = await data.packed();
  const pointer = JSON.stringify(packed.manifest);
  return { result: { saved: true, promoted, unchanged: false, id }, files: [
    { path: `${prefix}/history/${id}.json`, content: pointer },
    { path: `${prefix}/history.json`, content: JSON.stringify(retained) },
    ...(promoted ? [
      { path: `${prefix}/latest.json`, content: pointer },
      { path: `${prefix}/meta.json`, content: JSON.stringify({ schemaVersion: 2, storage: CITY_V2_BR_STORAGE, city: data.city,
        capturedAt: data.capturedAt, expiresAt: cityDatasetExpiresAt(data), retrievalComplete: data.retrievalComplete,
        filtered: false, lineDirections: data.lineDirections, stops: data.stops, snapshotId: id }) },
    ] : []),
    ...packed.files,
  ] };
}


/** Atomic snapshot commits, optimistic ref updates and bounded conflict retries. */
export class GithubCityStore {
  constructor(private settings: Config, private transport: Transport = fetch) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(settings.repo) || !/^[\w/-]+$/.test(settings.branch) || settings.branch.includes('..')) throw apiError(503, '共享数据仓库配置无效。');
  }
  private async api(path: string, method = 'GET', body?: unknown, raw: boolean | 'bytes' = false): Promise<any> {
    const response = await this.transport(`https://api.github.com/repos/${this.settings.repo}${path}`, {
      method, headers: { Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
        Authorization: `Bearer ${this.settings.token}`, 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw apiError(response.status, response.status === 404 ? '共享数据不存在。' : `共享仓库请求失败（${response.status}）。`);
    return raw === 'bytes' ? new Uint8Array(await response.arrayBuffer()) : response.json();
  }
  private async file(path: string, ref = this.settings.branch): Promise<any | null> {
    try { return await this.api(`/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`, 'GET', undefined, true); }
    catch (error: any) { if (error.status === 404) return null; throw error; }
  }
  private resolve(value: unknown, prefix: string, ref = this.settings.branch) {
    return resolveCityStorage(value, part => this.file(`${prefix}/${part}`, ref), descriptor =>
      readNodeCityBvpkPart(descriptor, part => this.api(
        `/contents/${encodePath(`${prefix}/${part}`)}?ref=${encodeURIComponent(ref)}`, 'GET', undefined, 'bytes',
      )), {
        readV2Br: manifest => readNodeCityV2Br(manifest, part => this.api(
          `/contents/${encodePath(`${prefix}/${part}`)}?ref=${encodeURIComponent(ref)}`, 'GET', undefined, 'bytes',
        )),
      });
  }
  async latest(city: string): Promise<CityDataset | null> {
    const result = await this.file(`${routePath(city)}/latest.json`);
    return result ? normalizeCityDataset(await this.resolve(result, routePath(city))) : null;
  }
  async history(city: string): Promise<CitySnapshotMeta[]> {
    return (await this.file(`${routePath(city)}/history.json`)) || [];
  }
  async historical(city: string, id: string): Promise<CityDataset | null> {
    if (!/^[\dTZ-]+-[a-f0-9]{12}$/.test(id)) throw apiError(400, '快照版本无效。');
    const result = await this.file(`${routePath(city)}/history/${id}.json`);
    return result ? normalizeCityDataset(await this.resolve(result, routePath(city))) : null;
  }
  private async head(): Promise<any> {
    try { return await this.api(`/git/ref/heads/${encodePath(this.settings.branch)}`); }
    catch (error: any) {
      if (error.status !== 404) throw error;
      const repo = await this.api('');
      const base = await this.api(`/git/ref/heads/${encodePath(repo.default_branch)}`);
      try { await this.api('/git/refs', 'POST', { ref: `refs/heads/${this.settings.branch}`, sha: base.object.sha }); }
      catch (creation: any) { if (creation.status !== 422) throw creation; }
      return this.api(`/git/ref/heads/${encodePath(this.settings.branch)}`);
    }
  }
  prepare(input: unknown): PreparedSnapshot {
    return prepareCitySnapshot(input);
  }

  private plan(data: PreparedSnapshot, ref: string): Promise<SnapshotPlan> {
    return planCitySnapshot(data, path => this.file(path, ref), path =>
      this.api(`/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`, 'GET', undefined, 'bytes'));
  }

  async publishPreparedBatch(snapshots: PreparedSnapshot[]): Promise<PromiseSettledResult<PublishedSnapshot>[]> {
    if (!snapshots.length) return [];
    if (new Set(snapshots.map(item => item.prefix)).size !== snapshots.length) throw apiError(400, '同一批次不能重复提交同一个城市。');
    for (let attempt = 0; attempt < 3; attempt++) {
      const head = await this.head();
      const ref: string = head.object.sha;
      const commit = await this.api(`/git/commits/${ref}`);
      const plans = await Promise.allSettled(snapshots.map(item => this.plan(item, ref)));
      const files = plans.flatMap((plan, cityIndex) => plan.status === 'fulfilled'
        ? plan.value.files.map(file => ({ file, cityIndex })) : []);
      const results: PromiseSettledResult<PublishedSnapshot>[] = plans.map(plan => plan.status === 'rejected'
        ? plan : { status: 'fulfilled', value: plan.value.result });
      const entries = await mapLimit(files, 8, async ({ file, cityIndex }) => {
        try {
          const blob = await this.api('/git/blobs', 'POST', typeof file.content === 'string'
            ? { content: file.content, encoding: 'utf-8' }
            : { content: file.content.toString('base64'), encoding: 'base64' });
          return { cityIndex, entry: { path: file.path, mode: '100644', type: 'blob', sha: blob.sha } };
        } catch (reason) {
          results[cityIndex] = { status: 'rejected', reason };
          return null;
        }
      });
      const treeEntries = entries.flatMap(item => item && results[item.cityIndex].status === 'fulfilled' ? [item.entry] : []);
      if (!treeEntries.length) return results;
      const tree = await this.api('/git/trees', 'POST', { base_tree: commit.tree.sha, tree: treeEntries });
      const message = snapshots.length === 1 ? `data: ${snapshots[0].city} snapshot ${snapshots[0].id}`
        : `data: update city snapshots (${results.filter(item => item.status === 'fulfilled' && item.value.saved).length} cities)`;
      const next = await this.api('/git/commits', 'POST', { message, tree: tree.sha, parents: [ref] });
      try {
        await this.api(`/git/refs/heads/${encodePath(this.settings.branch)}`, 'PATCH', { sha: next.sha, force: false });
        return results;
      } catch (error: any) {
        if (![409, 422].includes(error.status) || attempt === 2) throw error;
      }
    }
    throw apiError(409, '共享数据正在更新，请稍后再试。');
  }

  async publish(input: unknown) {
    const [result] = await this.publishPreparedBatch([this.prepare(input)]);
    if (result.status === 'rejected') throw result.reason;
    return result.value;
  }

}

const activeWrites = new Map<string, Promise<any>>();
const reads = new Map<string, { expires: number; value: any; bytes: number }>();
const MAX_READ_BYTES = 32 * 1024 * 1024;
const readTasks = new Map<string, Promise<any>>();
const refreshLeases = new Map<string, { token: string; expiresAt: number }>();
const leaseRequests = new Map<string, Promise<any>>();
const refreshBackoff = new Map<string, number>();
const authenticated = (password: string) => {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected || expected === 'buslineadmin' || expected.length < 12) return false;
  const left = Buffer.from(password || ''), right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
};

export async function handleCityDataRequest(method: string, pathname: string, body?: any, password = '', refreshToken = '') {
  try {
    const settings = config();
    if (!settings.enabled || !settings.token) return { status: 503, body: { error: '共享城市数据尚未配置。' } };
    const parts = pathname.replace(/^\/api\/city-data\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
    const city = parts[0];
    try { cityDataKey(city); } catch { throw apiError(400, '城市名称无效。'); }
    const store = new GithubCityStore(settings);
    const leaseKey = `${settings.repo}:${settings.branch}:${cityDataKey(city)}`;
    if (method === 'DELETE' && parts.length === 2 && parts[1] === 'refresh') {
      const lease = refreshLeases.get(leaseKey);
      if (!lease || !/^[a-f0-9]{64}$/.test(refreshToken) || !timingSafeEqual(Buffer.from(refreshToken), Buffer.from(lease.token))) return { status: 401, body: { error: '更新凭据无效。' } };
      refreshLeases.delete(leaseKey);
      return { status: 200, body: { released: true } };
    }
    if (method === 'POST' && parts.length === 2 && parts[1] === 'refresh') {
      for (const [key, lease] of refreshLeases) if (lease.expiresAt <= Date.now()) refreshLeases.delete(key);
      for (const [key, expiry] of refreshBackoff) if (expiry <= Date.now()) refreshBackoff.delete(key);
      if (activeWrites.has(leaseKey) || refreshLeases.has(leaseKey) || leaseRequests.has(leaseKey) || (refreshBackoff.get(leaseKey) || 0) > Date.now()) return { status: 409, body: { error: '该城市正在更新或刚刚尝试更新，请稍后再试。' } };
      if (refreshLeases.size + leaseRequests.size >= 100) return { status: 503, body: { error: '当前更新任务较多，请稍后再试。' } };
      const task = (async () => {
        const latest = await store.latest(city);
        if (latest && usableCityDataset(latest)) {
          refreshBackoff.set(leaseKey, Date.now() + 60000);
          return { status: 409, body: { error: '该城市数据仍在两个月有效期内，无需重新检索。' } };
        }
        const lease = { token: randomBytes(32).toString('hex'), expiresAt: Date.now() + 30 * 60000 };
        refreshLeases.set(leaseKey, lease);
        return { status: 200, body: lease };
      })();
      leaseRequests.set(leaseKey, task);
      try { return await task; } finally { leaseRequests.delete(leaseKey); }
    }
    if (method === 'GET' && (parts.length === 1 || parts[1] === 'history')) {
      const key = `${settings.repo}:${settings.branch}:${parts.join('/')}`;
      const cached = reads.get(key);
      if (cached && cached.expires > Date.now()) return { status: 200, body: cached.value };
      let task = readTasks.get(key);
      if (!task) {
        task = (parts.length === 1 ? store.latest(city) : parts[2] ? store.historical(city, parts[2]) : store.history(city));
        readTasks.set(key, task);
      }
      let value: any;
      try { value = await task; } finally { if (readTasks.get(key) === task) readTasks.delete(key); }
      if (!value) return { status: 404, body: { error: '尚无该城市共享数据。' } };
      const bytes = Buffer.byteLength(JSON.stringify(value), 'utf8');
      for (const [cacheKey, entry] of reads) if (entry.expires <= Date.now()) reads.delete(cacheKey);
      if (bytes <= MAX_READ_BYTES) {
        let total = [...reads.values()].reduce((sum, entry) => sum + entry.bytes, 0);
        for (const [cacheKey, entry] of reads) {
          if (total + bytes <= MAX_READ_BYTES && reads.size < 100) break;
          reads.delete(cacheKey); total -= entry.bytes;
        }
        reads.set(key, { value, bytes, expires: Date.now() + 60000 });
      }
      return { status: 200, body: value };
    }
    if (method !== 'POST' || parts.length !== 1) return { status: 405, body: { error: '不支持的请求。' } };
    const lease = refreshLeases.get(leaseKey);
    const validLease = lease && lease.expiresAt > Date.now() && /^[a-f0-9]{64}$/.test(refreshToken)
      && timingSafeEqual(Buffer.from(refreshToken), Buffer.from(lease.token));
    if (!validLease && !authenticated(password)) return { status: 401, body: { error: '需要先取得该城市的检索更新凭据。' } };
    try { cityDataKey(body?.city); } catch { throw apiError(400, '城市快照无效。'); }
    if (cityDataKey(body?.city) !== cityDataKey(city)) throw apiError(400, '城市与快照不一致。');
    cityContentBytes(body);
    const key = `${settings.repo}:${settings.branch}:${cityDataKey(city)}`;
    if (activeWrites.has(key)) return { status: 409, body: { error: '该城市正在保存，请稍后再试。' } };
    const task = store.publish(body);
    activeWrites.set(key, task);
    try {
      const result = await task;
      refreshLeases.delete(leaseKey);
      refreshBackoff.set(leaseKey, Date.now() + 5 * 60000);
      for (const cacheKey of reads.keys()) if (cacheKey.startsWith(`${settings.repo}:${settings.branch}:`)) reads.delete(cacheKey);
      return { status: 200, body: result };
    } finally { activeWrites.delete(key); }
  } catch (error: any) {
    const status = [400, 401, 404, 409, 413, 503].includes(error.status) ? error.status : 502;
    return { status, body: { error: status === 502 ? '共享仓库暂时不可用，请稍后重试。' : error.message } };
  }
}
