import type { BusLine } from '../../types';
import type { AMapNamespace } from '../../types/amap';
import { serializeDrawingGraph, type LatLngPoint, type DrawnEdge } from '../../utils/routeDrawingGraph';

type RoadResult = { routes?: { steps?: { path?: LatLngPoint[] }[] }[] };
type Segment = (from: LatLngPoint, to: LatLngPoint) => Promise<LatLngPoint[]>;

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
    name, location: { lng: Number(location.lng.toFixed(6)), lat: Number(location.lat.toFixed(6)) },
  }));
  return structuredClone({
    id, name, city, routeNote, stime, etime, scheduleDescription, departures, serviceCalendar, suspended,
    path: [], stops: [], via_stops, start_stop: via_stops[0]?.name, end_stop: via_stops.at(-1)?.name,
  });
}

export async function redrawRoad(line: BusLine, search: Segment, signal: AbortSignal,
  progress: (label: string) => void, cache = new Map<number, LatLngPoint[]>()) {
  const stops = line.via_stops ?? [];
  if (stops.length < 2) throw Error('请至少添加两个站点。');
  const nodes = stops.map(({ name, location }, i) => ({
    id: String(i), name, lng: location.lng, lat: location.lat, isStop: true,
  }));
  const edges: DrawnEdge[] = [];
  const loop = line.path.length > 2 && line.path[0].every((v, i) => v === line.path.at(-1)![i])
    && (nodes[0].lng !== nodes.at(-1)!.lng || nodes[0].lat !== nodes.at(-1)!.lat);
  const count = nodes.length - 1 + Number(loop);
  for (let i = 0; i < count; i++) {
    signal.throwIfAborted();
    const a = nodes[i], b = nodes[(i + 1) % nodes.length];
    const label = `${a.name} → ${b.name}`;
    progress(`规划中 ${i + 1}/${count} · ${label}`);
    let path = cache.get(i);
    if (!path) {
      try {
        path = await search(a, b);
        if (path.length < 2 || path.some(p => !Number.isFinite(p?.lng) || !Number.isFinite(p?.lat))) throw Error();
      } catch {
        throw Error(`${label} 规划失败，请重试或返回检查站点。`);
      }
      signal.throwIfAborted();
      cache.set(i, path);
    }
    edges.push({ id: 'edge' + i, fromId: a.id, toId: b.id, path });
  }
  const result = serializeDrawingGraph({ nodes, edges, startNodeId: nodes[0].id }, nodes, true);
  if ('error' in result) throw Error(result.error);
  const path = result.polyline.map(({ lng, lat }): [number, number] => [lng, lat]);
  if (path.length > 50000) throw Error('规划路径过长，请返回检查。');
  return { ...line, path, via_stops: result.stops };
}
