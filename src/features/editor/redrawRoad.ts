import type { BusLine } from '../../types';
import type { AMapNamespace } from '../../types/amap';
import { distanceMeters, type Point } from '../../utils/localTransit';
import { projectMapPointToSegment, squaredMapDistance } from '../../utils/mapGeometry';
import type { LatLngPoint } from '../../utils/routeDrawingGraph';

type RoadResult = { info?: string; routes?: { steps?: { path?: LatLngPoint[] }[] }[] };
export type Segment = (from: LatLngPoint, to: LatLngPoint, waypoints?: LatLngPoint[]) => Promise<LatLngPoint[]>;

export interface RedrawRoadOptions {
  /** Minimum delay between consecutive AMap Driving requests (ms) to respect QPS limits. */
  paceMs?: number;
  /** Number of automatic retries per request on transient Driving failures. */
  retries?: number;
  /** Retry base backoff delay (ms). */
  retryDelayMs?: number;
  /** Called as each planned chunk completes so the preview UI can render live progress. */
  onSegment?: (path: Point[]) => void;
  /** Target maximum number of guide segments along the original route. */
  maxSegments?: number;
  /** Target spacing in meters between guide points along the original route. */
  targetSpacingMeters?: number;
  /** Maximum intermediate waypoints per Driving.search call (AMap supports up to 16; default 12). */
  maxWaypointsPerCall?: number;
}

const roundCoord = (value: number, digits = 5) => Number(value.toFixed(digits));

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (ms <= 0) return resolve();
    if (signal.aborted) return reject(signal.reason ?? Error('Aborted'));
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason ?? Error('Aborted'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });

export function roadSearch(sdk: AMapNamespace): Segment {
  if (!sdk.Driving) throw Error('道路规划未加载，请刷新页面后重试。');
  const DrivingCtor = sdk.Driving;
  return (from, to, waypoints) => new Promise((resolve, reject) => {
    const driving = new DrivingCtor({ policy: sdk.DrivingPolicy.LEAST_TIME, map: null });
    const timer = setTimeout(() => reject(Error('规划超时')), 8000);
    const origin = new sdk.LngLat(from.lng, from.lat);
    const dest = new sdk.LngLat(to.lng, to.lat);
    const onDone = (status: string, result: unknown) => {
      clearTimeout(timer);
      const parsed = result as RoadResult | undefined;
      const steps = parsed?.routes?.[0]?.steps;
      if (status !== 'complete' || !Array.isArray(steps)) {
        const info = typeof parsed?.info === 'string' ? parsed.info : status;
        return reject(Error(`规划失败(${info})`));
      }
      resolve(steps.flatMap(step => step.path ?? []));
    };
    if (waypoints && waypoints.length > 0) {
      driving.search(origin, dest, { waypoints: waypoints.map(p => new sdk.LngLat(p.lng, p.lat)) }, onDone);
    } else {
      driving.search(origin, dest, onDone);
    }
  });
}

// Copy only public service information and stop positions into the new drawing.
export function newDrawing(line: BusLine, id: string): BusLine {
  const { name, city, routeNote, busCategory, stopMode, stime, etime, scheduleDescription, departures, serviceCalendar, suspended } = line;
  const via_stops = (line.via_stops ?? []).map(({ name, location }) => ({
    name, location: { lng: roundCoord(location.lng, 5), lat: roundCoord(location.lat, 5) },
  }));
  return structuredClone({
    id, name, city, routeNote, busCategory, stopMode, stime, etime, scheduleDescription, departures, serviceCalendar, suspended,
    path: [], stops: [], via_stops, start_stop: via_stops[0]?.name, end_stop: via_stops.at(-1)?.name,
  });
}

/**
 * Sample guide points at an adaptive distance interval along the original route path.
 * Always preserves the start and end points and keeps total guide points dense yet bounded.
 */
export function sampleRouteGuidePoints(
  path: readonly Point[],
  options: { targetSpacingMeters?: number; maxSegments?: number } = {},
): LatLngPoint[] {
  const valid = path.filter(
    (p): p is Point => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]),
  );
  if (valid.length < 2) return valid.map(([lng, lat]) => ({ lng: roundCoord(lng, 5), lat: roundCoord(lat, 5) }));

  const cumulative: number[] = [0];
  for (let i = 1; i < valid.length; i++) {
    cumulative.push(cumulative[i - 1] + distanceMeters(valid[i - 1], valid[i]));
  }
  const totalLength = cumulative[cumulative.length - 1];
  if (totalLength < 20) {
    return [
      { lng: roundCoord(valid[0][0], 5), lat: roundCoord(valid[0][1], 5) },
      { lng: roundCoord(valid[valid.length - 1][0], 5), lat: roundCoord(valid[valid.length - 1][1], 5) },
    ];
  }

  const maxSegments = Math.max(2, options.maxSegments ?? 48);
  const baseSpacing = Math.max(250, options.targetSpacingMeters ?? 800);
  const spacing = Math.max(baseSpacing, totalLength / maxSegments);
  const segmentCount = Math.max(1, Math.min(maxSegments, Math.round(totalLength / spacing)));
  const stepDist = totalLength / segmentCount;

  const guides: LatLngPoint[] = [];
  const pushGuide = (lng: number, lat: number) => {
    const pt = { lng: roundCoord(lng, 5), lat: roundCoord(lat, 5) };
    const prev = guides[guides.length - 1];
    if (!prev || prev.lng !== pt.lng || prev.lat !== pt.lat) guides.push(pt);
  };

  pushGuide(valid[0][0], valid[0][1]);
  let segIdx = 0;
  for (let k = 1; k < segmentCount; k++) {
    const targetDist = k * stepDist;
    while (segIdx < valid.length - 2 && cumulative[segIdx + 1] < targetDist) segIdx++;
    const d0 = cumulative[segIdx];
    const d1 = cumulative[segIdx + 1];
    const span = d1 - d0;
    const t = span > 1e-6 ? Math.max(0, Math.min(1, (targetDist - d0) / span)) : 0;
    const lng = valid[segIdx][0] + (valid[segIdx + 1][0] - valid[segIdx][0]) * t;
    const lat = valid[segIdx][1] + (valid[segIdx + 1][1] - valid[segIdx][1]) * t;
    pushGuide(lng, lat);
  }
  const last = valid[valid.length - 1];
  pushGuide(last[0], last[1]);
  return guides;
}

/**
 * Re-project original stations monotonically onto the newly planned road polyline
 * with human-click coordinate precision (5 decimal places, ~1.1m).
 */
export function projectStopsOntoPath(
  stops: ReadonlyArray<{ name: string; location: LatLngPoint }>,
  plannedPath: readonly Point[],
): Array<{ name: string; location: LatLngPoint }> {
  if (!stops.length) return [];
  if (plannedPath.length < 2) {
    return stops.map(({ name, location }) => ({
      name,
      location: { lng: roundCoord(location.lng, 5), lat: roundCoord(location.lat, 5) },
    }));
  }

  const cumulative: number[] = [0];
  for (let i = 1; i < plannedPath.length; i++) {
    cumulative.push(cumulative[i - 1] + distanceMeters(plannedPath[i - 1], plannedPath[i]));
  }

  let cursorDist = 0;
  return stops.map((stop, stopIdx) => {
    const target: Point = [stop.location.lng, stop.location.lat];
    const lookbackDist = Math.max(0, cursorDist - 120);

    const findBest = (minDist: number) => {
      let bestPoint: Point = plannedPath[0];
      let bestMeters = Infinity;
      let bestAlong = minDist;
      for (let i = 0; i < plannedPath.length - 1; i++) {
        if (cumulative[i + 1] < minDist) continue;
        const a = plannedPath[i];
        const b = plannedPath[i + 1];
        const projPoint = projectMapPointToSegment(target, a, b);
        const l2 = squaredMapDistance(a, b);
        const t = l2 > 0
          ? Math.max(0, Math.min(1, ((projPoint[0] - a[0]) * (b[0] - a[0]) + (projPoint[1] - a[1]) * (b[1] - a[1])) / l2))
          : 0;
        const segLen = cumulative[i + 1] - cumulative[i];
        const along = cumulative[i] + segLen * t;
        if (along < minDist) continue;
        const d = distanceMeters(target, projPoint);
        if (d < bestMeters) {
          bestMeters = d;
          bestPoint = projPoint;
          bestAlong = along;
        }
      }
      return { point: bestPoint, meters: bestMeters, along: bestAlong };
    };

    let match = findBest(stopIdx === 0 ? 0 : lookbackDist);
    if (match.meters > 600 && lookbackDist > 0) {
      const globalMatch = findBest(0);
      if (globalMatch.meters + 50 < match.meters) match = globalMatch;
    }

    cursorDist = Math.max(cursorDist, match.along);
    return {
      name: stop.name,
      location: {
        lng: roundCoord(match.point[0], 5),
        lat: roundCoord(match.point[1], 5),
      },
    };
  });
}

function appendSegment(target: Point[], segment: readonly LatLngPoint[]) {
  for (const pt of segment) {
    if (!Number.isFinite(pt?.lng) || !Number.isFinite(pt?.lat)) continue;
    const lng = roundCoord(pt.lng, 6);
    const lat = roundCoord(pt.lat, 6);
    const prev = target[target.length - 1];
    if (!prev || prev[0] !== lng || prev[1] !== lat) target.push([lng, lat]);
  }
}

const FATAL_AMAP_ERRORS = /DAILY_QUERY_OVER_LIMIT|INVALID_USER_KEY|USERKEY_PLAT_NOMATCH|INSUFFICIENT_PRIVILEGES|INVALID_USER_SCODE|USER_DAILY_QUERY_OVER_LIMIT/i;

class FatalRoadError extends Error {}

async function searchWithRetry(
  search: Segment,
  from: LatLngPoint,
  to: LatLngPoint,
  waypoints: LatLngPoint[] | undefined,
  signal: AbortSignal,
  retries: number,
  retryDelayMs: number,
): Promise<{ path: LatLngPoint[] | null; lastError?: string }> {
  let lastError: string | undefined;
  for (let attempt = 0; attempt <= retries; attempt++) {
    signal.throwIfAborted();
    try {
      const path = await search(from, to, waypoints?.length ? waypoints : undefined);
      if (path.length >= 2 && path.every(p => Number.isFinite(p?.lng) && Number.isFinite(p?.lat))) {
        return { path };
      }
      lastError = '返回路径为空';
    } catch (err) {
      if (signal.aborted) throw signal.reason ?? Error('Aborted');
      lastError = err instanceof Error ? err.message : String(err);
      if (FATAL_AMAP_ERRORS.test(lastError)) {
        throw new FatalRoadError(`高德 Key 配额或权限异常（${lastError}），如开启了自定义 Key 请关闭后刷新页面。`);
      }
    }
    if (attempt < retries) {
      await sleep(retryDelayMs * (attempt + 1), signal);
    }
  }
  return { path: null, lastError };
}

export async function redrawRoad(
  line: BusLine,
  search: Segment,
  signal: AbortSignal,
  progress: (label: string) => void,
  cache = new Map<string, LatLngPoint[]>(),
  options: RedrawRoadOptions = {},
): Promise<BusLine> {
  const stops = line.via_stops ?? [];
  if (stops.length < 2) throw Error('请至少添加两个站点。');

  const retries = options.retries ?? 2;
  const retryDelayMs = options.retryDelayMs ?? 700;
  const paceMs = options.paceMs ?? 0;
  const maxWaypointsPerCall = Math.max(0, Math.min(10, options.maxWaypointsPerCall ?? 5));

  // Step 1: Sample guide points at appropriate intervals along the original path.
  const sourcePath: Point[] = line.path.length >= 2
    ? line.path
    : stops.map(s => [s.location.lng, s.location.lat] as Point);
  const guides = sampleRouteGuidePoints(sourcePath, {
    targetSpacingMeters: options.targetSpacingMeters,
    maxSegments: options.maxSegments,
  });
  if (guides.length < 2) throw Error('原线路轨迹点不足，无法重新规划。');

  // Step 2: Plan road geometry using batched waypoints (up to 5 waypoints per call),
  // immediately bisecting any failed chunk (without wasting retries on large chunks)
  // and streaming each completed piece live to the preview map.
  const plannedPath: Point[] = [];
  let requestCount = 0;

  const planRange = async (pts: LatLngPoint[], labelPrefix: string): Promise<LatLngPoint[]> => {
    signal.throwIfAborted();
    const key = pts.map(p => `${p.lng},${p.lat}`).join('|');
    const cached = cache.get(key);
    if (cached) {
      options.onSegment?.(cached.map(p => [roundCoord(p.lng, 6), roundCoord(p.lat, 6)]));
      return cached;
    }

    if (paceMs > 0 && requestCount > 0) await sleep(paceMs, signal);
    requestCount++;

    const from = pts[0];
    const to = pts[pts.length - 1];
    const waypoints = pts.length > 2 ? pts.slice(1, -1) : undefined;
    // Multi-waypoint chunks fail fast (0 retries) and bisect immediately; atomic pairs retry with backoff.
    const effectiveRetries = pts.length > 2 ? 0 : retries;
    const { path: found, lastError } = await searchWithRetry(search, from, to, waypoints, signal, effectiveRetries, retryDelayMs);
    if (found) {
      cache.set(key, found);
      options.onSegment?.(found.map(p => [roundCoord(p.lng, 6), roundCoord(p.lat, 6)]));
      return found;
    }

    if (pts.length > 2) {
      progress(`${labelPrefix}（正在细化分段…）`);
      const mid = Math.floor(pts.length / 2);
      const left = await planRange(pts.slice(0, mid + 1), labelPrefix);
      const right = await planRange(pts.slice(mid), labelPrefix);
      const merged = [...left, ...right.slice(1)];
      cache.set(key, merged);
      return merged;
    }

    throw Error(`部分路段道路规划失败${lastError ? `（${lastError}）` : ''}，请点击重试。`);
  };

  // Partition guides into overlapping chunks of size <= maxWaypointsPerCall + 2.
  const chunkSpan = maxWaypointsPerCall + 1;
  const chunks: LatLngPoint[][] = [];
  for (let start = 0; start < guides.length - 1; start += chunkSpan) {
    const end = Math.min(guides.length - 1, start + chunkSpan);
    chunks.push(guides.slice(start, end + 1));
  }

  for (let i = 0; i < chunks.length; i++) {
    const label = `沿途采点规划中 ${i + 1}/${chunks.length}`;
    progress(label);
    const seg = await planRange(chunks[i], label);
    appendSegment(plannedPath, seg);
  }

  if (plannedPath.length < 2) throw Error('规划路径无效，请重试。');
  if (plannedPath.length > 50000) throw Error('规划路径过长，请返回检查。');

  // Step 3: Re-project original stops onto the newly planned road with natural 5-decimal click precision.
  progress('正在将原站点模拟落点到新线路…');
  const via_stops = projectStopsOntoPath(stops, plannedPath);

  return {
    ...line,
    path: plannedPath,
    via_stops,
    start_stop: via_stops[0]?.name,
    end_stop: via_stops.at(-1)?.name,
  };
}
