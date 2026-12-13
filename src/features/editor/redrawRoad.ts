import type { BusLine } from '../../types';
import type { AMapNamespace } from '../../types/amap';
import { distanceMeters, type Point } from '../../utils/localTransit';
import { projectMapPointToSegment, squaredMapDistance } from '../../utils/mapGeometry';
import type { LatLngPoint } from '../../utils/routeDrawingGraph';

type RoadResult = { routes?: { steps?: { path?: LatLngPoint[] }[] }[] };
export type Segment = (from: LatLngPoint, to: LatLngPoint) => Promise<LatLngPoint[]>;

export interface RedrawRoadOptions {
  /** Minimum delay between consecutive AMap Driving requests (ms) to avoid QPS throttling. */
  paceMs?: number;
  /** Number of automatic retries per segment on transient Driving failures. */
  retries?: number;
  /** Retry base backoff delay (ms). */
  retryDelayMs?: number;
  /** Called as each planned segment completes so the preview UI can render live progress. */
  onSegment?: (path: Point[]) => void;
  /** Target maximum number of guide segments along the original route. */
  maxSegments?: number;
  /** Target spacing in meters between guide points along the original route. */
  targetSpacingMeters?: number;
}

export interface RedrawRoadResult extends BusLine {
  fallbackSegments?: number;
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
  const driving = new sdk.Driving({ policy: sdk.DrivingPolicy.LEAST_TIME, map: null });
  return (from, to) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('规划超时')), 15000);
    driving.search(new sdk.LngLat(from.lng, from.lat), new sdk.LngLat(to.lng, to.lat), (status, result) => {
      clearTimeout(timer);
      const steps = (result as RoadResult)?.routes?.[0]?.steps;
      if (status !== 'complete' || !Array.isArray(steps)) return reject(Error('规划失败'));
      resolve(steps.flatMap(step => step.path ?? []));
    });
  });
}

// Copy only public service information and stop positions into the new drawing.
export function newDrawing(line: BusLine, id: string): BusLine {
  const { name, city, routeNote, stime, etime, scheduleDescription, departures, serviceCalendar, suspended } = line;
  const via_stops = (line.via_stops ?? []).map(({ name, location }) => ({
    name, location: { lng: roundCoord(location.lng, 5), lat: roundCoord(location.lat, 5) },
  }));
  return structuredClone({
    id, name, city, routeNote, stime, etime, scheduleDescription, departures, serviceCalendar, suspended,
    path: [], stops: [], via_stops, start_stop: via_stops[0]?.name, end_stop: via_stops.at(-1)?.name,
  });
}

/**
 * Sample guide points at an adaptive distance interval along the original route path.
 * Always preserves the start and end points and keeps total segments bounded even for 60km+ suburban lines.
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

  const maxSegments = Math.max(2, options.maxSegments ?? 36);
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
        const t = l2 > 0 ? Math.max(0, Math.min(1, ((projPoint[0] - a[0]) * (b[0] - a[0]) + (projPoint[1] - a[1]) * (b[1] - a[1])) / l2)) : 0;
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
    // If monotonic forward match is unreasonably far (> 600m, e.g. loop or route detour), fall back to global nearest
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

async function searchWithRetry(
  search: Segment,
  from: LatLngPoint,
  to: LatLngPoint,
  signal: AbortSignal,
  retries: number,
  retryDelayMs: number,
): Promise<LatLngPoint[] | null> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    signal.throwIfAborted();
    try {
      const path = await search(from, to);
      if (path.length >= 2 && path.every(p => Number.isFinite(p?.lng) && Number.isFinite(p?.lat))) {
        return path;
      }
    } catch {
      if (signal.aborted) throw signal.reason ?? Error('Aborted');
    }
    if (attempt < retries) {
      await sleep(retryDelayMs * (attempt + 1), signal);
    }
  }
  return null;
}

export async function redrawRoad(
  line: BusLine,
  search: Segment,
  signal: AbortSignal,
  progress: (label: string) => void,
  cache = new Map<string, LatLngPoint[]>(),
  options: RedrawRoadOptions = {},
): Promise<RedrawRoadResult> {
  const stops = line.via_stops ?? [];
  if (stops.length < 2) throw Error('请至少添加两个站点。');

  const retries = options.retries ?? 2;
  const retryDelayMs = options.retryDelayMs ?? 450;
  const paceMs = options.paceMs ?? 0;

  // Step 1: Sample guide points at appropriate intervals along the original path
  // (falling back to stop coordinates if original path is absent).
  const sourcePath: Point[] = line.path.length >= 2
    ? line.path
    : stops.map(s => [s.location.lng, s.location.lat] as Point);
  const guides = sampleRouteGuidePoints(sourcePath, {
    targetSpacingMeters: options.targetSpacingMeters,
    maxSegments: options.maxSegments,
  });
  if (guides.length < 2) throw Error('原线路轨迹点不足，无法重新规划。');

  // Step 2: Plan road geometry segment by segment across the sampled guide points.
  const plannedPath: Point[] = [];
  let succeededSegments = 0;
  let fallbackSegments = 0;
  const totalSteps = guides.length - 1;

  for (let i = 0; i < totalSteps; i++) {
    signal.throwIfAborted();
    const a = guides[i];
    const b = guides[i + 1];
    progress(`沿途采点规划中 ${i + 1}/${totalSteps}`);

    const cacheKey = `${a.lng},${a.lat}->${b.lng},${b.lat}`;
    let seg = cache.get(cacheKey) ?? null;

    if (!seg) {
      if (paceMs > 0 && i > 0) await sleep(paceMs, signal);
      seg = await searchWithRetry(search, a, b, signal, retries, retryDelayMs);
      if (seg) {
        cache.set(cacheKey, seg);
      }
    }

    // If a single guide point lands on an unroutable spot, try bridging to the next guide point.
    if (!seg && i + 2 < guides.length) {
      const c = guides[i + 2];
      const bridgeKey = `${a.lng},${a.lat}->${c.lng},${c.lat}`;
      let bridged = cache.get(bridgeKey) ?? null;
      if (!bridged) {
        if (paceMs > 0) await sleep(paceMs, signal);
        bridged = await searchWithRetry(search, a, c, signal, 1, retryDelayMs);
        if (bridged) cache.set(bridgeKey, bridged);
      }
      if (bridged) {
        seg = bridged;
        i += 1; // Advance past skipped guide point b
      }
    }

    if (seg) {
      succeededSegments++;
      appendSegment(plannedPath, seg);
      options.onSegment?.(seg.map(p => [roundCoord(p.lng, 6), roundCoord(p.lat, 6)]));
    } else {
      fallbackSegments++;
      const straight = [a, b];
      appendSegment(plannedPath, straight);
      options.onSegment?.([[a.lng, a.lat], [b.lng, b.lat]]);
    }
  }

  if (succeededSegments === 0) {
    throw Error('道路规划服务暂时不可用，所有路段均规划失败，请稍后重试。');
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
    fallbackSegments,
  };
}
