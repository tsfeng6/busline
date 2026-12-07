import type { BusLine } from '../types';
import type { CityDataset } from './cityDataset';
import { lineBaseIdentity, matchesLineQuery } from './lineIdentity';
import { distanceMeters, type Point, type PublishedCity } from './localTransit';

const stationCache = new Map<string, { time: number; lines: string[] }>();
const cleanName = (name: string) => name.replace(/\(.*?\)|（.*?）/g, '').replace(/公交站/g, '').trim();

/** Cross-check POI address labels against the transit station dataset. */
export async function discoverStationLines(AMap: any, city: string, stops: any[], cancelled: () => boolean): Promise<string[]> {
  const unique = new Map<string, any>();
  for (const stop of stops) {
    if (!stop.name || !stop.location) continue;
    const key = `${cleanName(stop.name)}:${Number(stop.location.lng).toFixed(3)},${Number(stop.location.lat).toFixed(3)}`;
    if (!unique.has(key)) unique.set(key, stop);
  }
  const lines = new Set<string>();
  const entries = Array.from(unique.entries());
  for (let i = 0; i < entries.length && !cancelled(); i += 3) {
    await Promise.all(entries.slice(i, i + 3).map(async ([key, stop]) => {
      const cacheKey = `${city}:${key}`;
      const cached = stationCache.get(cacheKey);
      if (cached && Date.now() - cached.time < 300000) {
        cached.lines.forEach(name => lines.add(name));
        return;
      }
      const found = await new Promise<string[]>(resolve => {
        let settled = false;
        const finish = (names: string[]) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(names);
        };
        const timer = setTimeout(() => finish([]), 6000);
        try {
          new AMap.StationSearch({ city, pageSize: 50, pageIndex: 1 }).search(cleanName(stop.name), (status: string, result: any) => {
            if (cancelled() || status !== 'complete') { finish([]); return; }
            const names = new Set<string>();
            for (const station of result?.stationInfo || []) {
              if (!station.location || cleanName(station.name || '') !== cleanName(stop.name)) continue;
              const dx = (station.location.lng - stop.location.lng) * Math.cos(stop.location.lat * Math.PI / 180);
              const dy = station.location.lat - stop.location.lat;
              if (dx * dx + dy * dy > 0.003 ** 2) continue;
              for (const line of station.buslines || []) if (line.name) names.add(line.name);
            }
            finish([...names]);
          });
        } catch { finish([]); }
      });
      if (!cancelled() && found.length) {
        stationCache.set(cacheKey, { time: Date.now(), lines: found });
        found.forEach(name => lines.add(name));
      }
    }));
  }
  return cancelled() ? [] : [...lines];
}

/** Index the entire segment, including its endpoints, rather than its midpoint. */
export function segmentGridKeys(a: [number, number], b: [number, number], scale = 1000): string[] {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) * scale * 2));
  const keys = new Set<string>();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    keys.add(`${Math.floor((a[0] + (b[0] - a[0]) * t) * scale)},${Math.floor((a[1] + (b[1] - a[1]) * t) * scale)}`);
  }
  return [...keys];
}

export type StationCoverageDepth = 0 | 1 | 2;

type SavedStation = { name: string; location: Point };
type SavedRoute = { key: string; line: BusLine; stops: SavedStation[] };

const transferRadius = 100;

function stationKey(name: string) {
  return name.normalize('NFKC').replace(/\([^)]*\)/g, '').replace(/\s+/g, '').replace(/(?:公交车站|公交站)$/, '');
}

function indexSavedCity(data: CityDataset) {
  const stations = new Map<string, { location: Point; route: SavedRoute }[]>();
  const add = (stop: SavedStation, route: SavedRoute) => {
    const key = stationKey(stop.name);
    if (!key) return;
    const entries = stations.get(key) ?? [];
    entries.push({ location: stop.location, route });
    stations.set(key, entries);
  };
  const routesWithoutStops = new Map<string, SavedRoute[]>();

  for (const line of data.lines) {
    const stops: SavedStation[] = (line.via_stops ?? []).flatMap(stop => {
      const location: Point = Array.isArray(stop.location) ? stop.location : [stop.location?.lng, stop.location?.lat];
      return stop.name && location.every(Number.isFinite) ? [{ name: stop.name, location }] : [];
    });
    // Keep distinct directions and stop patterns, including across city borders.
    // A route without a stop sequence uses its saved direction identity instead.
    const key = JSON.stringify([line.name, stops.length > 0 ? stops.map(stop => [stationKey(stop.name), ...stop.location])
      : [data.city, line.id, line.path[0], line.path.at(-1)]]);
    const route = { key, line, stops };
    if (stops.length) stops.forEach(stop => add(stop, route));
    else {
      const identity = lineBaseIdentity(line.name);
      const entries = routesWithoutStops.get(identity) ?? [];
      entries.push(route);
      routesWithoutStops.set(identity, entries);
    }
  }

  if (routesWithoutStops.size) {
    for (const stop of data.stops) {
      for (const label of stop.address.split(/[;；]/)) {
        for (const route of routesWithoutStops.get(lineBaseIdentity(label)) ?? []) {
          if (matchesLineQuery(label, route.line.name)) add({ name: stop.name, location: [stop.location.lng, stop.location.lat] }, route);
        }
      }
    }
  }
  return stations;
}

/** Expand all saved directions one transfer layer at a time. City snapshot
 * bounds include any cross-boundary portions of their published routes. */
export async function expandSavedStationCoverage(
  origin: SavedStation & { city: string },
  depth: StationCoverageDepth,
  catalog: readonly Pick<PublishedCity, 'city' | 'bounds'>[],
  readCity: (city: string) => Promise<CityDataset | null>,
  cancelled: () => boolean,
  onLayer: (lines: BusLine[], depth: StationCoverageDepth) => Promise<void>,
) {
  const indexes = new Map<string, ReturnType<typeof indexSavedCity>>();
  const attempted = new Set<string>();
  const routes = new Set<string>();
  const visited = new Set<string>();
  let frontier: SavedStation[] = [origin];
  let unavailable = false;

  for (let layer = 0; layer <= depth && frontier.length && !cancelled(); layer++) {
    const cities = new Map<string, string>();
    const include = (city: string) => {
      const key = city.trim().replace(/市$/, '');
      if (key && key !== '全国' && !attempted.has(key)) cities.set(key, city);
    };
    if (layer === 0) include(origin.city);
    for (const { city, bounds: [west, south, east, north] } of catalog) {
      if (attempted.has(city.trim().replace(/市$/, ''))) continue;
      if (frontier.some(({ location: [lng, lat] }) => {
        if (lat < south - .001 || lat > north + .001) return false;
        const longitudePad = .001 / Math.max(.1, Math.cos(lat * Math.PI / 180));
        return lng >= west - longitudePad && lng <= east + longitudePad;
      })) include(city);
    }
    const pending = [...cities];
    for (let offset = 0; offset < pending.length && !cancelled(); offset += 2) {
      const batch = pending.slice(offset, offset + 2);
      const results = await Promise.all(batch.map(async ([key, city]) => ({
        key, data: await readCity(city).catch(() => null),
      })));
      if (cancelled()) break;
      for (const { key, data } of results) {
        attempted.add(key);
        if (data) indexes.set(key, indexSavedCity(data));
        else unavailable = true;
      }
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    if (cancelled()) break;

    const lines: BusLine[] = [], next: SavedStation[] = [];
    let yieldAt = performance.now() + 16;
    for (const stop of frontier) {
      if (performance.now() >= yieldAt) {
        await new Promise(resolve => setTimeout(resolve, 0));
        if (cancelled()) break;
        yieldAt = performance.now() + 16;
      }
      const name = stationKey(stop.name);
      for (const index of indexes.values()) {
        for (const { location, route } of index.get(name) ?? []) {
          if (routes.has(route.key) || distanceMeters(stop.location, location) > transferRadius) continue;
          routes.add(route.key);
          lines.push(route.line);
          if (layer === depth) continue;
          for (const station of route.stops) {
            const key = JSON.stringify([stationKey(station.name), ...station.location]);
            if (visited.has(key)) continue;
            visited.add(key);
            next.push(station);
          }
        }
      }
    }
    if (cancelled()) break;
    await onLayer(lines, layer as StationCoverageDepth);
    frontier = next;
  }

  return { count: routes.size, unavailable };
}

export type CoverageReachableStop = {
  key: string;
  name: string;
  location: Point;
  depth: StationCoverageDepth;
};

export type CoveragePathLeg = {
  line: BusLine;
  fromStop: SavedStation;
  toStop: SavedStation;
  stopsCount: number;
  path: Point[];
};

function stopPoint(stop: any): Point | null {
  const loc = stop?.location;
  const pt: Point = Array.isArray(loc) ? [Number(loc[0]), Number(loc[1])] : [Number(loc?.lng), Number(loc?.lat)];
  return Number.isFinite(pt[0]) && Number.isFinite(pt[1]) ? pt : null;
}

function lineStops(line: BusLine): SavedStation[] {
  const out: SavedStation[] = [];
  for (const stop of line.via_stops ?? []) {
    const pt = stopPoint(stop);
    if (stop?.name && pt) out.push({ name: stop.name, location: pt });
  }
  return out;
}

function sliceRoutePath(path: Point[], from: Point, to: Point): Point[] {
  if (!path || path.length < 2) return [from, to];
  let iFrom = 0, dFrom = Infinity;
  let iTo = path.length - 1, dTo = Infinity;
  for (let i = 0; i < path.length; i++) {
    const df = distanceMeters(path[i], from);
    if (df < dFrom) { dFrom = df; iFrom = i; }
    const dt = distanceMeters(path[i], to);
    if (dt < dTo) { dTo = dt; iTo = i; }
  }
  const segment = iFrom <= iTo ? path.slice(iFrom, iTo + 1) : path.slice(iTo, iFrom + 1).reverse();
  return segment.length >= 2 ? segment : [from, to];
}

export function extractCoverageStops(
  lines: BusLine[],
  depth: StationCoverageDepth,
  seen: Map<string, CoverageReachableStop>,
): CoverageReachableStop[] {
  const added: CoverageReachableStop[] = [];
  for (const line of lines) {
    for (const stop of lineStops(line)) {
      const nameKey = stationKey(stop.name);
      if (!nameKey) continue;
      // Deduplicate stops with same name within ~100m grid
      const gridKey = `${nameKey}:${Math.round(stop.location[0] * 1000)},${Math.round(stop.location[1] * 1000)}`;
      if (seen.has(gridKey)) continue;
      const entry: CoverageReachableStop = { key: gridKey, name: stop.name, location: stop.location, depth };
      seen.set(gridKey, entry);
      added.push(entry);
    }
  }
  return added;
}

export function findCoveragePath(
  origin: SavedStation,
  target: SavedStation,
  layers: BusLine[][],
): CoveragePathLeg[] | null {
  const originKey = stationKey(origin.name);
  const targetKey = stationKey(target.name);
  if (!originKey || !targetKey) return null;
  if (originKey === targetKey && distanceMeters(origin.location, target.location) <= 150) return [];

  const maxLayer = Math.max(0, layers.length - 1);
  type IndexedLine = { key: string; line: BusLine; stops: SavedStation[] };
  const allIndexed: IndexedLine[] = [];
  const seenLines = new Set<string>();
  for (const list of layers) {
    for (const line of list ?? []) {
      const stops = lineStops(line);
      if (stops.length < 2) continue;
      const lineKey = `${line.id || ''}|${line.name}|${stops.length}`;
      if (seenLines.has(lineKey)) continue;
      seenLines.add(lineKey);
      allIndexed.push({ key: lineKey, line, stops });
    }
  }

  const stationToLines = new Map<string, { item: IndexedLine; stopIndex: number }[]>();
  for (const item of allIndexed) {
    item.stops.forEach((stop, stopIndex) => {
      const k = stationKey(stop.name);
      if (!k) return;
      const arr = stationToLines.get(k) ?? [];
      arr.push({ item, stopIndex });
      stationToLines.set(k, arr);
    });
  }

  const runBfs = (allowBackward: boolean): CoveragePathLeg[] | null => {
    type Node = {
      stop: SavedStation;
      legs: CoveragePathLeg[];
      totalStops: number;
    };

    let frontier: Node[] = [{ stop: origin, legs: [], totalStops: 0 }];
    let bestResult: { legs: CoveragePathLeg[]; totalStops: number } | null = null;
    const visitedStation = new Set<string>([`${originKey}:${Math.round(origin.location[0] * 1000)},${Math.round(origin.location[1] * 1000)}`]);
    const expandedLines = new Set<string>();

    for (let layer = 0; layer <= maxLayer && frontier.length; layer++) {
      const nextFrontier: Node[] = [];
      for (const node of frontier) {
        const k = stationKey(node.stop.name);
        const candidates = stationToLines.get(k) ?? [];
        for (const { item, stopIndex } of candidates) {
          const boardStop = item.stops[stopIndex];
          if (distanceMeters(node.stop.location, boardStop.location) > 180) continue;

          const indices: number[] = [];
          for (let j = stopIndex + 1; j < item.stops.length; j++) indices.push(j);
          if (allowBackward) {
            for (let j = stopIndex - 1; j >= 0; j--) indices.push(j);
          }

          for (const j of indices) {
            const alightStop = item.stops[j];
            const isTarget = stationKey(alightStop.name) === targetKey && distanceMeters(alightStop.location, target.location) <= 220;
            if (!isTarget) continue;
            const stopsCount = Math.abs(j - stopIndex);
            const totalStops = node.totalStops + stopsCount;
            if (!bestResult || totalStops < bestResult.totalStops) {
              bestResult = {
                legs: [
                  ...node.legs,
                  {
                    line: item.line,
                    fromStop: boardStop,
                    toStop: alightStop,
                    stopsCount,
                    path: sliceRoutePath(item.line.path, boardStop.location, alightStop.location),
                  },
                ],
                totalStops,
              };
            }
          }

          if (bestResult || layer === maxLayer) continue;
          const expandKey = `${layer}:${item.key}:${stopIndex}`;
          if (expandedLines.has(expandKey)) continue;
          expandedLines.add(expandKey);

          for (const j of indices) {
            const alightStop = item.stops[j];
            const sk = `${stationKey(alightStop.name)}:${Math.round(alightStop.location[0] * 1000)},${Math.round(alightStop.location[1] * 1000)}`;
            if (visitedStation.has(sk)) continue;
            visitedStation.add(sk);
            const stopsCount = Math.abs(j - stopIndex);
            nextFrontier.push({
              stop: alightStop,
              totalStops: node.totalStops + stopsCount,
              legs: [
                ...node.legs,
                {
                  line: item.line,
                  fromStop: boardStop,
                  toStop: alightStop,
                  stopsCount,
                  path: sliceRoutePath(item.line.path, boardStop.location, alightStop.location),
                },
              ],
            });
          }
        }
      }
      if (bestResult) return bestResult.legs;
      frontier = nextFrontier;
    }
    return null;
  };

  return runBfs(false) ?? runBfs(true);
}
