import { plannerLineExcluded, type PlannerPoint } from './busPlanner';
import { distanceMeters, type Point } from './localTransit';
import { MAX_PLANNER_PACK_BYTES, PLANNER_ROUTES_PER_PACK, PLANNER_STOP_ZOOM, PLANNER_TILES_BASE, plannerTilePoint, plannerTilesNear,
  type PlannerIndex, type PlannerRouteRow, type PlannerStopTileRow, type PlannerTileRide } from './plannerTileData';
import { gunzipSync } from 'fflate';

const transferRadius = 800;
const endpointRadius = 2_000;
const defaultMaxPacks = 800;
const defaultMaxFetchedBytes = 40 * 1024 * 1024;
const defaultMaxDecodedBytes = 128 * 1024 * 1024;
const defaultMaxExpansions = 16_000;
const defaultMaxLabels = 240_000;
const bucketSize = .01;

export interface PlannerSearchOptions {
  readJson?: <T>(path: string) => Promise<T>;
  maxPacks?: number;
  maxExpansions?: number;
  maxLabels?: number;
  batchSize?: number;
  heuristicWeight?: number;
  allowLongBridge?: boolean;
}

type Label = { point: Point; walking: number; cost: number; priority: number; previous?: Label; ride?: PlannerTileRide };
type Frontier = { goal: Point; reverse: boolean; labels: Map<string, Label[]>; queued: Label[];
  boarded: Map<string, { cost: number; walking: number }[]> };
type Boarding = { city: string; route: number; sequence: number; label: Label };

function pushLabel(queue: Label[], label: Label) {
  let index = queue.length;
  queue.push(label);
  while (index) {
    const parent = (index - 1) >> 1;
    if (queue[parent].priority <= label.priority) break;
    queue[index] = queue[parent];
    index = parent;
  }
  queue[index] = label;
}

function takeLabel(queue: Label[]) {
  const first = queue[0], tail = queue.pop()!;
  if (!queue.length) return first;
  let index = 0;
  while (index * 2 + 1 < queue.length) {
    let child = index * 2 + 1;
    if (child + 1 < queue.length && queue[child + 1].priority < queue[child].priority) child++;
    if (queue[child].priority >= tail.priority) break;
    queue[index] = queue[child];
    index = child;
  }
  queue[index] = tail;
  return first;
}

function popLabels(frontier: Frontier, count: number) {
  const batch: Label[] = [];
  while (frontier.queued.length && batch.length < count) {
    const label = takeLabel(frontier.queued);
    if (frontier.labels.get(plannerTilePoint(label.point))?.includes(label)) batch.push(label);
  }
  return batch;
}

function keepLabel<T extends { cost: number; walking: number }>(items: Map<string, T[]>, key: string, label: T, singleObjective = false) {
  const previous = items.get(key);
  if (!previous) {
    items.set(key, [label]);
    return true;
  }
  if (singleObjective) {
    const best = previous[0];
    if (best.cost <= label.cost && (best.cost < label.cost || best.walking <= label.walking)) return false;
    previous[0] = label;
    return true;
  }
  if (previous.some(other => other.cost <= label.cost && other.walking <= label.walking)) return false;
  items.set(key, [...previous.filter(other => label.cost > other.cost || label.walking > other.walking), label]);
  return true;
}

function visits(label: Label) {
  const rides: PlannerTileRide[] = [];
  for (let node: Label | undefined = label; node; node = node.previous) {
    if (node.ride) rides.push(node.ride);
  }
  return rides;
}

export async function searchPlannerTiles(
  base: string, from: PlannerPoint, to: PlannerPoint, walkingLimit: number, excluded: readonly string[],
  signal: AbortSignal, transport: typeof fetch = (url, init) => globalThis.fetch(url, init),
  options: PlannerSearchOptions = {},
): Promise<PlannerTileRide[] | null> {
  const maxPacks = options.maxPacks ?? defaultMaxPacks;
  const maxExpansions = options.maxExpansions ?? defaultMaxExpansions;
  const maxLabels = options.maxLabels ?? defaultMaxLabels;
  const batchSize = options.batchSize ?? 16;
  const straightMeters = distanceMeters(from.location, to.location);
  const allowLongBridge = Boolean(options.allowLongBridge);
  const singleObjective = allowLongBridge || straightMeters > 150_000;
  const activeTransferRadius = allowLongBridge ? 2_500 : transferRadius;
  const walkCostWeight = allowLongBridge ? 3.5 : 1;
  const heuristicWeight = options.heuristicWeight ?? (
    allowLongBridge ? 0.36 : straightMeters > 500_000 ? 0.42 : straightMeters > 150_000 ? 0.38 : 0.32
  );
  const root = options.readJson ? null : new URL(PLANNER_TILES_BASE + '/', base);
  let packsRead = 0, bytesRead = 0, decodedBytes = 0, active = 0;
  const waiting: (() => void)[] = [];
  const read = async <T,>(path: string): Promise<T> => {
    if (options.readJson) {
      if (signal.aborted) throw signal.reason;
      if (++packsRead > maxPacks) throw Error('规划瓦片搜索已达到预载预算。');
      return options.readJson<T>(path);
    }
    if (active < 12) active++;
    else await new Promise<void>(resolve => waiting.push(resolve));
    try {
      if (signal.aborted) throw signal.reason;
      if (++packsRead > maxPacks) throw Error('规划瓦片搜索已达到预载预算。');
      const response = await transport(new URL(path, root!), { signal, cache: path.endsWith('.gz') ? 'force-cache' : 'no-cache', redirect: 'error' });
      if (!response.ok || Number(response.headers.get('Content-Length')) > MAX_PLANNER_PACK_BYTES) throw Error('规划索引暂不可用。');
      if (!path.endsWith('.gz')) return await response.json();
      const bytes = new Uint8Array(await response.arrayBuffer());
      bytesRead += bytes.byteLength;
      if (bytesRead > defaultMaxFetchedBytes || bytes.length < 18) throw Error('规划瓦片超出预载预算或无效。');
      const size = new DataView(bytes.buffer).getUint32(bytes.length - 4, true);
      decodedBytes += size;
      if (size > MAX_PLANNER_PACK_BYTES || decodedBytes > defaultMaxDecodedBytes) throw Error('规划瓦片解码超出预算。');
      return JSON.parse(new TextDecoder().decode(gunzipSync(bytes, { out: new Uint8Array(size) })));
    } finally {
      const resume = waiting.shift();
      if (resume) resume();
      else active--;
    }
  };
  const index = await read<PlannerIndex>('index.json');
  if (index?.version !== 1 || !index.cities || !index.tiles) throw Error('规划索引无效。');

  const roots = new Map<string, string>();
  for (const [city, revision] of Object.entries(index.cities)) {
    if (/^[\p{L}\p{N}· -]{1,60}$/u.test(city) && /^[a-f0-9]{20}$/.test(revision)) roots.set(city, `${encodeURIComponent(city)}/${revision}`);
  }
  type TileEntry = { city: string; row: PlannerStopTileRow };
  const tileCache = new Map<string, Promise<Map<string, TileEntry[]>>>();
  const bucket = (lng: number, lat: number) => `${Math.floor(lng / bucketSize)}/${Math.floor(lat / bucketSize)}`;
  const loadTile = (key: string) => {
    let task = tileCache.get(key);
    if (!task) {
      const cities = Array.isArray(index.tiles[key]) ? index.tiles[key] : [];
      task = Promise.all(cities.map(async city => {
        const prefix = roots.get(city);
        if (!prefix) throw Error('规划瓦片城市无效。');
        return { city, rows: await read<PlannerStopTileRow[]>(`${prefix}/stops/${key}.gz`) };
      })).then(contributions => {
        const buckets = new Map<string, TileEntry[]>();
        for (const { city, rows } of contributions) for (const row of rows) {
          const key = bucket(row[0], row[1]);
          const entries = buckets.get(key);
          if (entries) entries.push({ city, row });
          else buckets.set(key, [{ city, row }]);
        }
        return buckets;
      });
      tileCache.set(key, task);
    }
    return task;
  };
  const routeCache = new Map<string, Promise<(PlannerRouteRow | null)[]>>();
  const loadRoute = async (city: string, route: number) => {
    const group = Math.floor(route / PLANNER_ROUTES_PER_PACK);
    const key = city + '/' + group;
    let task = routeCache.get(key);
    if (!task) {
      const prefix = roots.get(city);
      if (!prefix || !Number.isSafeInteger(route) || route < 0 || route >= 10_000) throw Error('规划线路索引无效。');
      task = read<(PlannerRouteRow | null)[]>(`${prefix}/routes/${group}.gz`);
      routeCache.set(key, task);
    }
    return (await task)[route % PLANNER_ROUTES_PER_PACK];
  };
  const makeFrontier = (point: Point, goal: Point, reverse: boolean): Frontier => {
    const seed = { point, walking: 0, cost: 0, priority: 0 };
    return { goal, reverse, labels: new Map([[plannerTilePoint(point), [seed]]]), queued: [seed], boarded: new Map() };
  };
  const forward = makeFrontier(from.location, to.location, false), reverse = makeFrontier(to.location, from.location, true);
  let best: { cost: number; leader: Label; follower: Label } | undefined;
  let labelsAdded = 0;
  let minForwardDist = straightMeters;
  let minReverseDist = straightMeters;
  let closestForward: Label = forward.queued[0];
  let closestReverse: Label = reverse.queued[0];
  let stagnantExpansions = 0;

  // Precompute tile centers for fast cross-gap bridging in allowLongBridge mode
  const tileCenter = (key: string): Point => {
    const [xs, ys] = key.split('/');
    const n = 2 ** PLANNER_STOP_ZOOM;
    const lng = ((Number(xs) + 0.5) / n) * 360 - 180;
    const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * (Number(ys) + 0.5)) / n)));
    return [lng, (latRad * 180) / Math.PI];
  };
  const populatedTiles = allowLongBridge
    ? Object.keys(index.tiles).filter(k => Array.isArray(index.tiles[k]) && index.tiles[k].length > 0).map(key => ({ key, center: tileCenter(key) }))
    : [];
  const bridgedAnchors = new Set<string>();

  const bridgeFrontier = async (side: Frontier, other: Frontier, anchor: Label): Promise<boolean> => {
    const anchorKey = `${side.reverse ? 'R' : 'F'}:${plannerTilePoint(anchor.point)}`;
    if (bridgedAnchors.has(anchorKey)) return false;
    bridgedAnchors.add(anchorKey);
    const remainingWalk = walkingLimit - anchor.walking;
    if (remainingWalk <= transferRadius) return false;

    // 1. Check if anchor can bridge directly to the closest label on the opposite frontier (within 30km)
    const oppositeAnchor = side.reverse ? closestForward : closestReverse;
    const directGap = distanceMeters(anchor.point, oppositeAnchor.point);
    if ((anchor.ride || oppositeAnchor.ride) && directGap <= Math.min(remainingWalk, 30_000) && anchor.walking + oppositeAnchor.walking + directGap <= walkingLimit) {
      const cost = anchor.cost + oppositeAnchor.cost + directGap * 3.5;
      if (!best || cost < best.cost) {
        best = { cost, leader: side.reverse ? oppositeAnchor : anchor, follower: side.reverse ? anchor : oppositeAnchor };
        return true;
      }
    }

    // 2. Find nearest populated tiles strictly closer to side.goal than anchor,
    //    trying smallest gaps first (3km -> 8km -> 20km -> 45km -> 120km -> 200km)
    //    so real suburban buses are always preferred over long walking shortcuts.
    const anchorDist = distanceMeters(anchor.point, side.goal);
    const findCandidates = (cap: number) => {
      const maxBridge = Math.min(remainingWalk, cap);
      const minProgress = Math.min(1_200, cap * 0.25);
      const list: { key: string; gap: number; score: number }[] = [];
      for (const tile of populatedTiles) {
        const tileToGoal = distanceMeters(tile.center, side.goal);
        if (tileToGoal >= anchorDist - minProgress) continue;
        const gap = distanceMeters(anchor.point, tile.center);
        if (gap > maxBridge + 10_000) continue;
        list.push({ key: tile.key, gap, score: gap * 4.0 + tileToGoal * 0.35 });
      }
      list.sort((a, b) => a.score - b.score);
      return { list, maxBridge };
    };
    const tiers = [3_000, 8_000, 20_000, 45_000, 120_000, 200_000];
    let stops: { point: Point; gap: number; goalDist: number }[] = [];
    for (const tier of tiers) {
      const { list: candidates, maxBridge } = findCandidates(tier);
      if (!candidates.length) continue;
      const chosenTiles = candidates.slice(0, 6);
      const loaded = await Promise.all(chosenTiles.map(c => loadTile(c.key)));
      const minStopProgress = Math.min(800, maxBridge * 0.2);
      const foundStops: { point: Point; gap: number; goalDist: number }[] = [];
      for (const tileMap of loaded) {
        for (const entries of tileMap.values()) {
          for (const { row: [lng, lat] } of entries) {
            const point: Point = [lng, lat];
            const goalDist = distanceMeters(point, side.goal);
            if (goalDist >= anchorDist - minStopProgress) continue;
            const gap = distanceMeters(anchor.point, point);
            if (gap <= transferRadius || gap > maxBridge) continue;
            foundStops.push({ point, gap, goalDist });
          }
        }
      }
      if (foundStops.length) {
        stops = foundStops;
        break;
      }
    }
    if (!stops.length) return false;
    stops.sort((a, b) => (a.gap * 4.0 + a.goalDist * 0.35) - (b.gap * 4.0 + b.goalDist * 0.35));
    let injected = 0;
    const seenBuckets = new Set<string>();
    // Prune stale queue nodes that are far behind the current frontier so bridged cities expand quickly
    // without needing artificial priority inversion over nearby real buses.
    if (side.queued.length > 200) {
      const kept = side.queued.filter(item => distanceMeters(item.point, side.goal) <= anchorDist + 60_000);
      side.queued.length = 0;
      for (const item of kept) pushLabel(side.queued, item);
    }
    const topPriority = side.queued.length ? side.queued[0].priority : anchor.priority;
    for (const s of stops) {
      const bKey = bucket(s.point[0], s.point[1]);
      if (seenBuckets.has(bKey)) continue;
      seenBuckets.add(bKey);
      const bridgeCost = anchor.cost + s.gap * 3.5 + 450;
      const bridgeNode: Label = {
        point: s.point,
        walking: anchor.walking + s.gap,
        cost: bridgeCost,
        priority: Math.min(bridgeCost + s.goalDist * heuristicWeight, topPriority - 1 + injected * 0.01),
        previous: anchor,
      };
      if (keepLabel(side.labels, plannerTilePoint(s.point), bridgeNode, true)) {
        pushLabel(side.queued, bridgeNode);
        if (side.reverse) {
          if (s.goalDist < minReverseDist) { minReverseDist = s.goalDist; closestReverse = bridgeNode; }
        } else {
          if (s.goalDist < minForwardDist) { minForwardDist = s.goalDist; closestForward = bridgeNode; }
        }
        injected++;
        if (injected >= 6) break;
      }
    }
    return injected > 0;
  };
  const meet = (side: Frontier, label: Label, other: Label, gap: number) => {
    if ((!label.ride && !other.ride) || gap > (label.ride && other.ride ? activeTransferRadius : endpointRadius)
      || label.walking + other.walking + gap > walkingLimit) return;
    const cost = label.cost + other.cost + gap * walkCostWeight;
    if (!best || cost < best.cost) best = { cost, leader: side.reverse ? other : label, follower: side.reverse ? label : other };
  };
  const expand = async (side: Frontier, other: Frontier, batch: Label[]) => {
    const boardings = await Promise.all(batch.map(async label => {
      const radius = Math.min(label.ride ? activeTransferRadius : endpointRadius, walkingLimit - label.walking);
      const tiles = await Promise.all(plannerTilesNear(label.point, radius).map(loadTile));
      const result: Boarding[] = [];
      const [lng0, lat0] = label.point;
      const dy = radius / 110_000;
      const dx = dy / Math.max(.1, Math.cos((Math.abs(lat0) + dy) * Math.PI / 180));
      const buckets: string[] = [];
      for (let x = Math.floor((lng0 - dx) / bucketSize); x <= Math.floor((lng0 + dx) / bucketSize); x++) {
        for (let y = Math.floor((lat0 - dy) / bucketSize); y <= Math.floor((lat0 + dy) / bucketSize); y++) buckets.push(`${x}/${y}`);
      }
      for (const tile of tiles) for (const key of buckets) for (const { city, row: [lng, lat, routes] } of tile.get(key) ?? []) {
        const point: Point = [lng, lat];
        const gap = distanceMeters(label.point, point);
        if (gap > radius) continue;
        for (const match of other.labels.get(plannerTilePoint(point)) ?? []) meet(side, label, match, gap);
        for (const [route, sequence] of routes) {
          const boarding = { ...label, cost: label.cost + gap * walkCostWeight + 450, walking: label.walking + gap };
          if (keepLabel(side.boarded, `${city}/${route}/${sequence}`, boarding, singleObjective)) result.push({ city, route, sequence, label: boarding });
        }
      }
      return result;
    }));
    if (best || signal.aborted) return;
    await Promise.all(boardings.flat().map(async ({ city, route, sequence, label }) => {
      const row = await loadRoute(city, route);
      if (!row) throw Error('规划线路缺少站序。');
      const [line, id, stops, geometry] = row;
      if (plannerLineExcluded(line, excluded)) return;
      const boarding = stops[sequence];
      if (!boarding) throw Error('规划线路站序无效。');
      let [lng, lat] = boarding;
      let cost = label.cost;
      const direction = side.reverse ? -1 : 1;
      for (let at = sequence + direction; at >= 0 && at < stops.length; at += direction) {
        const stop = stops[at], point: Point = [stop[0], stop[1]];
        cost += distanceMeters([lng, lat], point) * .22;
        [lng, lat] = point;
        const ride = side.reverse
          ? { city, route, from: at, to: sequence, line, id, board: stop, alight: boarding, geometry }
          : { city, route, from: sequence, to: at, line, id, board: boarding, alight: stop, geometry };
        const distToGoal = distanceMeters(point, side.goal);
        const next = { point, walking: label.walking, cost, priority: cost + distToGoal * heuristicWeight,
          ride, previous: label };
        if (side.reverse) {
          if (distToGoal + 1_000 < minReverseDist) { minReverseDist = distToGoal; closestReverse = next; stagnantExpansions = 0; }
        } else {
          if (distToGoal + 1_000 < minForwardDist) { minForwardDist = distToGoal; closestForward = next; stagnantExpansions = 0; }
        }
        const key = plannerTilePoint(point);
        if (keepLabel(side.labels, key, next, singleObjective)) {
          if (++labelsAdded > maxLabels) throw Error('规划换乘候选超出预载预算。');
          pushLabel(side.queued, next);
          for (const match of other.labels.get(key) ?? []) meet(side, next, match, 0);
          const endpoints = other.labels.get(plannerTilePoint(side.goal)) ?? [];
          for (const match of endpoints) if (!match.ride) meet(side, next, match, distanceMeters(point, side.goal));
        }
      }
    }));
  };

  let bridgeAttempts = 0;
  for (let expanded = 0; expanded < maxExpansions && !signal.aborted;) {
    const a = popLabels(forward, batchSize), b = popLabels(reverse, batchSize);
    if (!a.length && !b.length) {
      if (allowLongBridge && bridgeAttempts < 80) {
        bridgeAttempts++;
        const okF = await bridgeFrontier(forward, reverse, closestForward);
        const okR = best ? false : await bridgeFrontier(reverse, forward, closestReverse);
        if (best && !signal.aborted) return [...visits(best.leader).reverse(), ...visits(best.follower)];
        if (okF || okR) { stagnantExpansions = 0; continue; }
      }
      break;
    }
    await Promise.all([expand(forward, reverse, a), expand(reverse, forward, b)]);
    if (best && !signal.aborted) return [...visits(best.leader).reverse(), ...visits(best.follower)];
    const stepCount = a.length + b.length;
    expanded += stepCount;
    if (singleObjective) {
      stagnantExpansions += stepCount;
      if (allowLongBridge && stagnantExpansions > 900 && bridgeAttempts < 80) {
        bridgeAttempts++;
        const okF = await bridgeFrontier(forward, reverse, closestForward);
        const okR = best ? false : await bridgeFrontier(reverse, forward, closestReverse);
        if (best && !signal.aborted) return [...visits(best.leader).reverse(), ...visits(best.follower)];
        if (okF || okR) { stagnantExpansions = 0; continue; }
      }
      if (stagnantExpansions > 2_500) break;
    }
  }
  return null;
}
