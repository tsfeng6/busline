import { readFile, stat } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { PlannerPoint } from '../utils/busPlanner';
import { searchPlannerTiles } from '../utils/lazyBusPlanner';
import { distanceMeters, type Point } from '../utils/localTransit';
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

  private async stitchLocalGaps(
    from: PlannerPoint,
    to: PlannerPoint,
    rides: PlannerTileRide[],
    excluded: readonly string[],
    parentSignal: AbortSignal,
  ): Promise<PlannerTileRide[]> {
    // Identify every gap > 800m and <= 12km (start->first, ride[i]->ride[i+1], last->end)
    // and run a fast local stop-level tile search to replace urban walks with real local buses.
    type GapSlot = { slotIndex: number; a: Point; b: Point; gap: number };
    const gaps: GapSlot[] = [];
    const checkGap = (slotIndex: number, a: Point, b: Point) => {
      const gap = distanceMeters(a, b);
      if (gap > 500 && gap <= 12_000) gaps.push({ slotIndex, a, b, gap });
    };
    checkGap(0, from.location, [rides[0].board[0], rides[0].board[1]]);
    for (let i = 1; i < rides.length; i++) {
      checkGap(i, [rides[i - 1].alight[0], rides[i - 1].alight[1]], [rides[i].board[0], rides[i].board[1]]);
    }
    checkGap(rides.length, [rides[rides.length - 1].alight[0], rides[rides.length - 1].alight[1]], to.location);
    if (!gaps.length) return rides;

    const patches = new Map<number, PlannerTileRide[]>();
    // Process up to 3 gaps concurrently with generous per-gap budget so dense cities (e.g. Shanghai cross-river) never time out
    for (let offset = 0; offset < gaps.length && !parentSignal.aborted; offset += 3) {
      const batch = gaps.slice(offset, offset + 3);
      await Promise.all(batch.map(async ({ slotIndex, a, b, gap }) => {
        const microController = new AbortController();
        const onParentAbort = () => microController.abort();
        parentSignal.addEventListener('abort', onParentAbort, { once: true });
        const microTimer = setTimeout(() => microController.abort(), 1_800);
        try {
          const microOpts = {
            readJson: <T,>(path: string) => this.readPlannerJson<T>(path),
            maxPacks: 140,
            maxExpansions: 2_000,
            maxLabels: 48_000,
            batchSize: 20,
            heuristicWeight: 0.34,
            allowLongBridge: false,
          };
          const tightBudget = Math.min(500, Math.max(250, Math.round(gap * 0.4)));
          let bridge = await searchPlannerTiles(
            'http://local-planner/',
            { city: '', name: '换乘起点', location: a },
            { city: '', name: '换乘终点', location: b },
            tightBudget,
            excluded,
            microController.signal,
            undefined,
            microOpts,
          );
          if ((!bridge || !bridge.length) && gap > 1_200 && !microController.signal.aborted) {
            const relaxedBudget = Math.min(Math.round(gap * 0.65), 1_600);
            bridge = await searchPlannerTiles(
              'http://local-planner/',
              { city: '', name: '换乘起点', location: a },
              { city: '', name: '换乘终点', location: b },
              relaxedBudget,
              excluded,
              microController.signal,
              undefined,
              microOpts,
            );
          }
          if (bridge && bridge.length > 0 && bridge.length <= 4) {
            // Confirm the stitched micro-plan actually reduces walking significantly without a huge detour
            let newWalk = distanceMeters(a, [bridge[0].board[0], bridge[0].board[1]]);
            let bridgeRideMeters = 0;
            for (let k = 0; k < bridge.length; k++) {
              bridgeRideMeters += distanceMeters(
                [bridge[k].board[0], bridge[k].board[1]],
                [bridge[k].alight[0], bridge[k].alight[1]],
              );
              if (k > 0) {
                newWalk += distanceMeters(
                  [bridge[k - 1].alight[0], bridge[k - 1].alight[1]],
                  [bridge[k].board[0], bridge[k].board[1]],
                );
              }
            }
            newWalk += distanceMeters([bridge[bridge.length - 1].alight[0], bridge[bridge.length - 1].alight[1]], b);
            const maxBridgeRide = Math.max(gap * 4.5, gap + 5_000);
            if (newWalk + 400 < gap && newWalk <= gap * 0.5 && bridgeRideMeters <= maxBridgeRide) {
              patches.set(slotIndex, bridge);
            }
          }
        } catch { /* keep original transfer walk if local micro-search fails */ }
        finally {
          clearTimeout(microTimer);
          parentSignal.removeEventListener('abort', onParentAbort);
        }
      }));
    }

    if (!patches.size) return rides;
    const stitched: PlannerTileRide[] = [];
    for (let i = 0; i < rides.length; i++) {
      const before = patches.get(i);
      if (before) stitched.push(...before);
      stitched.push(rides[i]);
    }
    const after = patches.get(rides.length);
    if (after) stitched.push(...after);
    return stitched;
  }

  private prunePointlessRides(from: PlannerPoint, to: PlannerPoint, rides: PlannerTileRide[]): PlannerTileRide[] {
    // Drop any intermediate ride sandwiched between two walking legs (>400m each) where bypassing
    // the ride does not meaningfully increase walking (eliminates pointless short U-loops like 江阴39路).
    const result = [...rides];
    let changed = true;
    while (changed && result.length > 1) {
      changed = false;
      // Merge consecutive rides on the exact same directed route (eliminates loop-route extra laps
      // such as riding [5->9] then [0->8] when [5->8] reaches the transfer stop directly).
      for (let i = 0; i < result.length - 1; i++) {
        const a = result[i], b = result[i + 1];
        if (a.city === b.city && a.route === b.route) {
          if (a.from < b.to) {
            result[i] = { ...a, to: b.to, alight: b.alight };
            result.splice(i + 1, 1);
            changed = true;
            break;
          } else if (a.from === b.to) {
            result.splice(i, 2);
            changed = true;
            break;
          }
        }
      }
      if (changed) continue;
      for (let i = 0; i < result.length; i++) {
        const prevPt: Point = i === 0 ? from.location : [result[i - 1].alight[0], result[i - 1].alight[1]];
        const nextPt: Point = i === result.length - 1 ? to.location : [result[i + 1].board[0], result[i + 1].board[1]];
        const walkBefore = distanceMeters(prevPt, [result[i].board[0], result[i].board[1]]);
        const walkAfter = distanceMeters([result[i].alight[0], result[i].alight[1]], nextPt);
        if (walkBefore > 400 && walkAfter > 400) {
          const directWalk = distanceMeters(prevPt, nextPt);
          if (directWalk <= walkBefore + walkAfter + 250) {
            result.splice(i, 1);
            changed = true;
            break;
          }
        }
      }
      // Also collapse any short round-trip loop (rides[i+1..j-1]) where rides[i].alight is already within 400m of rides[j].board
      if (!changed && result.length > 2) {
        outer: for (let i = 0; i < result.length - 2; i++) {
          const pa: Point = [result[i].alight[0], result[i].alight[1]];
          const maxJ = Math.min(result.length - 1, i + 4);
          for (let j = maxJ; j >= i + 2; j--) {
            const pb: Point = [result[j].board[0], result[j].board[1]];
            if (distanceMeters(pa, pb) <= 400) {
              result.splice(i + 1, j - i - 1);
              changed = true;
              break outer;
            }
          }
        }
      }
    }
    // Trim redundant leading rides if a later ride already boards right at the origin
    if (result.length > 1) {
      const startWalk = distanceMeters(from.location, [result[0].board[0], result[0].board[1]]);
      for (let i = Math.min(result.length - 1, 4); i >= 1; i--) {
        const d = distanceMeters(from.location, [result[i].board[0], result[i].board[1]]);
        if (d <= 350 && d <= startWalk + 100) {
          result.splice(0, i);
          break;
        }
      }
    }
    // Trim redundant trailing rides if an earlier ride already alights right at the destination
    if (result.length > 1) {
      const endWalk = distanceMeters([result[result.length - 1].alight[0], result[result.length - 1].alight[1]], to.location);
      for (let i = Math.max(0, result.length - 5); i < result.length - 1; i++) {
        const d = distanceMeters([result[i].alight[0], result[i].alight[1]], to.location);
        if (d <= 300 && d <= endWalk + 100) {
          result.length = i + 1;
          break;
        }
      }
    }
    return result;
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
          const stitched = await this.stitchLocalGaps(from, to, backboneRides, excluded, controller.signal);
          const cleaned = this.prunePointlessRides(from, to, stitched);
          let finalWalk = distanceMeters(from.location, [cleaned[0].board[0], cleaned[0].board[1]]);
          for (let i = 1; i < cleaned.length; i++) {
            finalWalk += distanceMeters([cleaned[i - 1].alight[0], cleaned[i - 1].alight[1]], [cleaned[i].board[0], cleaned[i].board[1]]);
          }
          finalWalk += distanceMeters([cleaned[cleaned.length - 1].alight[0], cleaned[cleaned.length - 1].alight[1]], to.location);
          if (finalWalk <= walkingLimit) {
            return { rides: cleaned, elapsedMs: Date.now() - started };
          }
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
