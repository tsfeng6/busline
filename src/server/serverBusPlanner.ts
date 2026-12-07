import { readFile, stat } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { PlannerPoint } from '../utils/busPlanner';
import { searchPlannerTiles } from '../utils/lazyBusPlanner';
import { distanceMeters } from '../utils/localTransit';
import { PLANNER_TILES_BASE, type PlannerTileRide } from '../utils/plannerTileData';
import { NationalBackboneGraph } from './nationalBackboneGraph';

class LruCache<V> {
  private map = new Map<string, V>();
  constructor(private readonly maxEntries: number) {}
  get(key: string): V | undefined {
    const value = this.map.get(key);
    if (value !== undefined) {
      this.map.delete(key);
      this.map.set(key, value);
    }
    return value;
  }
  set(key: string, value: V) {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, value);
    if (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
  }
}

export class ServerBusPlanner {
  private readonly plannerDir: string;
  private readonly backbone: NationalBackboneGraph;
  private indexCache: { mtimeMs: number; data: unknown } | null = null;
  private readonly packCache = new LruCache<unknown>(800);
  private activeSearches = 0;
  private readonly maxConcurrentSearches = 2;

  constructor(dataRoot: string) {
    this.plannerDir = resolve(join(dataRoot, 'current', PLANNER_TILES_BASE));
    this.backbone = new NationalBackboneGraph(dataRoot);
    this.backbone.warmUp();
  }

  private async readPlannerJson<T>(relativePath: string): Promise<T> {
    if (relativePath === 'index.json') {
      const fullPath = join(this.plannerDir, 'index.json');
      const info = await stat(fullPath);
      if (this.indexCache && this.indexCache.mtimeMs === info.mtimeMs) {
        return this.indexCache.data as T;
      }
      const data = JSON.parse(await readFile(fullPath, 'utf8'));
      this.indexCache = { mtimeMs: info.mtimeMs, data };
      return data as T;
    }

    const cached = this.packCache.get(relativePath);
    if (cached !== undefined) return cached as T;

    // Decode URI-encoded city names used in tile URLs (e.g. %E5%8C%97%E4%BA%AC/rev/stops/x/y.gz)
    const decodedPath = relativePath.split('/').map(segment => decodeURIComponent(segment)).join(sep);
    const fullPath = resolve(this.plannerDir, decodedPath);
    if (!fullPath.startsWith(this.plannerDir + sep)) {
      throw Error('规划瓦片路径无效。');
    }

    const raw = await readFile(fullPath);
    const text = relativePath.endsWith('.gz') ? gunzipSync(raw).toString('utf8') : raw.toString('utf8');
    const parsed = JSON.parse(text);
    this.packCache.set(relativePath, parsed);
    return parsed as T;
  }

  async plan(
    from: PlannerPoint,
    to: PlannerPoint,
    walkingLimit: number,
    excluded: readonly string[],
    allowLongBridge = false,
    timeoutMs = 15_000,
  ): Promise<{ rides: PlannerTileRide[] | null; elapsedMs: number }> {
    if (this.activeSearches >= this.maxConcurrentSearches) {
      throw Object.assign(Error('规划服务繁忙，请稍后再试。'), { status: 503 });
    }
    this.activeSearches += 1;
    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(Error('服务端规划超时。')), timeoutMs);
    try {
      const straightMeters = distanceMeters(from.location, to.location);
      if (allowLongBridge || straightMeters >= 300_000) {
        const backboneRides = await this.backbone
          .plan(from, to, walkingLimit, excluded, <T,>(path: string) => this.readPlannerJson<T>(path))
          .catch(() => null);
        if (backboneRides?.length) {
          return { rides: backboneRides, elapsedMs: Date.now() - started };
        }
      }
      const rides = await searchPlannerTiles(
        'http://local-planner/',
        from,
        to,
        walkingLimit,
        excluded,
        controller.signal,
        undefined,
        {
          readJson: <T,>(path: string) => this.readPlannerJson<T>(path),
          maxPacks: 3_000,
          maxExpansions: 60_000,
          maxLabels: 600_000,
          batchSize: 32,
          allowLongBridge,
        },
      );
      return { rides, elapsedMs: Date.now() - started };
    } finally {
      clearTimeout(timer);
      this.activeSearches -= 1;
    }
  }
}
