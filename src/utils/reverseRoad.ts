import { stopTags } from './stopTags';
import type { BusLine } from '../types';
import { stopNameKey } from './stopIdentity';
import { distanceMeters, type Point } from './localTransit';
import type { EditorDraft } from './routeEditClient';
import { serializeDrawingGraph, type LatLngPoint } from './routeDrawingGraph';

type DrivingResult = { routes?: { steps: { path: LatLngPoint[] }[] }[] };
type DrivingSdk = {
  Driving: new (options: { map: null; policy: number }) => {
    search(start: unknown, end: unknown, options: { waypoints: unknown[] },
      done: (status: string, result: DrivingResult) => void): void;
  };
  DrivingPolicy: { LEAST_TIME: number };
  LngLat: new (lng: number, lat: number) => unknown;
};

const point = (p: LatLngPoint): Point => [p.lng, p.lat];
const location = ([lng, lat]: Point) => ({ lng, lat });
const scale = (lat: number) => 111320 * Math.cos(lat * Math.PI / 180);
function vector(a: Point, b: Point): Point {
  return [(b[0] - a[0]) * scale(a[1]), (b[1] - a[1]) * 111320];
}
function length(path: Point[]) {
  let total = 0;
  for (let i = 1; i < path.length; i++) total += distanceMeters(path[i-1], path[i]);
  return total;
}

// Segment index plus fractional progress keeps consecutive stops on a long
// straight segment distinct and lets us slice the returned road exactly.
function project(path: Point[], p: Point, after = 0) {
  let best = Infinity, position = -1;
  let xy = p;
  for (let i = Math.floor(after); i < path.length - 1; i++) {
    const a = path[i], b = path[i+1];
    const [dx, dy] = vector(a, b), [x, y] = vector(a, p);
    const size = dx * dx + dy * dy;
    if (!size) continue;
    const t = Math.min(1, Math.max(0, (dx*x + dy*y) / size));
    if (i + t < after) continue;
    const distance = Math.hypot(x - dx*t, y - dy*t);
    if (distance >= best) continue;
    best = distance;
    position = i + t;
    xy = [a[0] + (b[0]-a[0])*t, a[1] + (b[1]-a[1])*t];
    if (best < 0.01) break;
  }
  return { position, xy, distance: best };
}

function tangent(path: Point[], position: number) {
  let i = Math.min(Math.floor(position), path.length - 2), j = i+1;
  while (i > 0 && distanceMeters(path[i], path[j]) < 12) i--;
  while (j < path.length-1 && distanceMeters(path[i], path[j]) < 12) j++;
  const [dx, dy] = vector(path[i], path[j]);
  const size = Math.hypot(dx, dy) || 1;
  return [dx / size, dy / size];
}

// Offset only the driving query. Never write these hints into the route.
export function roadHints(path: Point[]): Point[] {
  const total = length(path);
  if (!Number.isFinite(total) || total < 40) return [];
  const parts = Math.min(11, Math.ceil(total / 900));
  const hints: Point[] = [];
  let i = 0, travelled = 0;
  for (let k = 0; k <= parts; k++) {
    const at = total*k/parts;
    while (i < path.length - 2 && travelled + distanceMeters(path[i], path[i+1]) < at) {
      travelled += distanceMeters(path[i], path[i+1]);
      i++;
    }
    const a = path[i], b = path[i+1];
    const t = Math.min(1, (at-travelled)/(distanceMeters(a,b) || 1));
    const [east, north] = tangent(path, i);
    hints.push([a[0]+t*(b[0]-a[0])+north*12/scale(a[1]), a[1]+t*(b[1]-a[1])-east*12/111320]);
  }
  return hints;
}

export async function planReverseRoad(sdk: DrivingSdk | undefined, path: Point[]): Promise<Point[]> {
  const hints = roadHints(path);
  if (!sdk?.Driving || !hints.length) return [];
  return new Promise<Point[]>(resolve => {
    const timer = setTimeout(() => resolve([]), 12000);
    const points = hints.map(p => new sdk.LngLat(...p));
    const driving = new sdk.Driving({ map: null, policy: sdk.DrivingPolicy.LEAST_TIME });
    driving.search(points[0], points.at(-1), { waypoints: points.slice(1,-1) }, (status, result) => {
      clearTimeout(timer);
      const road: Point[] = [];
      if (status === 'complete') {
        for (const step of result?.routes?.[0]?.steps ?? []) {
          for (const p of step.path ?? []) {
            if (!Number.isFinite(p.lng) || !Number.isFinite(p.lat)) return resolve([]);
            const last = road.at(-1);
            if (!last || last[0] !== p.lng || last[1] !== p.lat) road.push(point(p));
          }
        }
      }
      resolve(road);
    });
  }).catch(() => []);
}

// A published route may continue beyond both termini. Clip to the matching
// run, then apply the same corridor, direction and detour checks as driving.
export function applyPublishedReverse(draft: EditorDraft, lines: BusLine[]) {
  const stops = draft.line.via_stops ?? [];
  if (stops.length < 2) return false;
  const names = stops.map(s => stopNameKey(s.name));
  for (const line of lines) {
    const via = line.via_stops ?? [];
    if (line.suspended || via.length < stops.length || line.path.length < 2) continue;
    for (let i = 0; i <= via.length - stops.length; i++) {
      if (stopNameKey(via[i].name) !== names[0]) continue;
      const run = via.slice(i, i + stops.length);
      if (!run.every((s, j) => stopNameKey(s.name) === names[j]
        && distanceMeters(point(s.location), point(stops[j].location)) <= 65)) continue;
      const start = project(line.path, point(run[0].location));
      if (start.distance > 20) continue;
      const end = project(line.path, point(run.at(-1).location), start.position);
      if (end.distance > 20 || end.position <= start.position) continue;
      const road = [start.xy, ...line.path.slice(Math.floor(start.position)+1, Math.ceil(end.position)), end.xy];
      if (applyReverseRoad(draft, road, run.map(s => s.location))) return true;
    }
  }
  return false;
}

export function applyReverseRoad(draft: EditorDraft, road: Point[], platforms?: LatLngPoint[]): boolean {
  const graph = draft.workspace?.graph;
  const stops = graph?.nodes.filter(n => n.isStop) ?? [];
  if (!graph || !draft.workspace?.reversePending || stops.length < 2 || road.length < 2 ||
    (platforms && platforms.length !== stops.length) ||
    !stops.every(n => n.reverseChoices || n.matchedPlatform)) return false;
  const original = draft.line.path;
  if (road.some(([lng,lat]) => !Number.isFinite(lng) || !Number.isFinite(lat))) return false;
  const ratio = length(road) / length(original);
  if (!(ratio >= .8 && ratio <= 1.25)) return false;
  const path: Point[] = [];
  const nodes: Array<typeof stops[number] & { lng: number; lat: number; stationLocation?: { lng: number; lat: number }; roadSuggested: boolean }> = [];
  const edges: Array<{ id: string; fromId: string; toId: string; path: { lng: number; lat: number }[] }> = [];
  let previous = -1, previousBase = 0, opposite = false;
  let lastBase = original[0];
  for (const stop of stops) {
    const known: typeof stop | { lng: number; lat: number } | undefined = stop.matchedPlatform ? stop : platforms?.[nodes.length];
    const p = point(known ?? stop);
    const base = project(original, p, previousBase);
    const hit = project(road, p, Math.max(0, previous));
    if (known && hit.distance > 15) return false;
    if (base.distance > 65 || hit.distance > 55 || hit.position <= previous) return false;
    if (previous < 0 && length([...road.slice(0, Math.ceil(hit.position)), hit.xy]) > 60) return false;
    const [x,y] = tangent(original, base.position);
    const [u,v] = tangent(road, hit.position);
    const [dx,dy] = vector(base.xy, hit.xy);
    const right = dx*y - dy*x;
    if (x*u + y*v < .8 || right < -4 || Math.abs(dx*x + dy*y) > 20) return false;

    // Keep an observed platform separate from the road centreline. An SDK
    // projection alone is only a suggestion, never a verified bus stop.
    const node = { ...stop, ...location(hit.xy), stationLocation: known ? location(p) : undefined,
      roadSuggested: right >= 4 && x*u + y*v > .96 };
    if (node.roadSuggested) opposite = true;
    if (previous >= 0) {
      const segment = [path[path.length-1], ...road.slice(Math.floor(previous)+1, Math.ceil(hit.position)), hit.xy];
      const baseSegment = [lastBase,
        ...original.slice(Math.floor(previousBase)+1, Math.ceil(base.position)), base.xy];
      const expected = length(baseSegment);
      if (Math.abs(length(segment)-expected) > 60 + expected*.25) return false;
      if (segment.length * baseSegment.length > 2_000_000) return false;
      // Terminals may share a yard even when the roads between them split.
      // Require sustained, parallel separation inside the segment.
      let separated = 0;
      for (let i = 1; i < segment.length && !opposite; i++) {
        const a = segment[i-1], b = segment[i];
        const mid: Point = [(a[0]+b[0])/2, (a[1]+b[1])/2];
        const ref = project(baseSegment, mid);
        if (ref.distance > 35 || ref.distance < 4) { separated = 0; continue; }
        const [east,north] = tangent(baseSegment, ref.position);
        const [rx,ry] = vector(ref.xy, mid);
        const [sx,sy] = vector(a,b);
        const size = Math.hypot(sx,sy);
        if (rx*north-ry*east >= 4 && sx*east+sy*north > .97*size) separated += size;
        else separated = 0;
        if (separated >= 75) opposite = true;
      }
      // Reject unrelated parallel streets and shortcuts between widely spaced stops.
      for (const [a,b] of [[segment,baseSegment],[baseSegment,segment]]) {
        for (const sample of a) if (project(b,sample).distance > 70) return false;
      }
      edges.push({ id: 'reverse-' + nodes.length, fromId: nodes[nodes.length-1].id, toId: node.id, path: segment.map(location) });
      path.push(...segment.slice(1));
    } else path.push(hit.xy);
    nodes.push(node);
    previous = hit.position;
    lastBase = base.xy;
    previousBase = base.position;
  }
  if (!opposite || previous < road.length - 1 && length([path[path.length-1], ...road.slice(Math.floor(previous)+1)]) > 60) return false;
  draft.workspace.graph = { nodes, edges, startNodeId: nodes.at(-1)!.id };
  draft.line.path = path;
  draft.line.via_stops = nodes.map(n => ({ name: n.name, ...stopTags(n), location: n.stationLocation ?? location(point(n)) }));
  return true;
}

// A single detour can invalidate the full trace. Recover only consecutive
// station pairs, keeping the unverified parts explicit in the draft.
export function recoverReverseSegments(draft: EditorDraft, published: BusLine[], road: Point[]) {
  const graph = draft.workspace?.graph;
  if (!graph || !draft.workspace?.reversePending) return 0;
  const nodes = graph.nodes.filter(n => n.isStop);
  const pair = (a: string, b: string) => JSON.stringify([stopNameKey(a), stopNameKey(b)]);
  const index = new Map<string, Set<BusLine>>();
  for (let i = 1; i < nodes.length; i++) index.set(pair(nodes[i-1].name, nodes[i].name), new Set());
  for (const line of published) {
    if (line.suspended) continue;
    const via = line.via_stops ?? [];
    for (let i = 1; i < via.length; i++) index.get(pair(via[i-1].name, via[i].name))?.add(line);
  }
  const result = structuredClone(graph);
  const updated = new Map(result.nodes.map(n => [n.id, n]));
  const recovered = new Set<string>();
  const moved = new Set<string>();
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i-1], b = nodes[i];
    const edge = result.edges.find(e => e.fromId === a.id && e.toId === b.id);
    if (!edge || edge.path.length < 2) continue;
    const section: EditorDraft = {
      ...draft, line: { ...draft.line, path: edge.path.map(point), via_stops: draft.line.via_stops!.slice(i-1,i+1) },
      workspace: { ...draft.workspace, graph: { nodes: [a,b], edges: [edge], startNodeId: b.id } },
    };
    if (!applyPublishedReverse(section, [...index.get(pair(a.name,b.name))!])) {
      if (road.length < 2) continue;
      const start = project(road, point(a));
      if (start.distance > 55) continue;
      const end = project(road, point(b), start.position);
      if (end.distance > 55 || end.position <= start.position) continue;
      const trace = [start.xy, ...road.slice(Math.floor(start.position)+1, Math.ceil(end.position)), end.xy];
      if (!applyReverseRoad(section, trace)) continue;
    }
    const segment = section.workspace!.graph!;
    const previous = updated.get(a.id)!;
    if (moved.has(a.id) && distanceMeters(point(previous), point(segment.nodes[0])) > 3) continue;
    for (const n of segment.nodes) {
      if (!moved.has(n.id)) Object.assign(updated.get(n.id)!, n);
      moved.add(n.id);
    }
    edge.path = segment.edges[0].path;
    recovered.add(edge.id);
  }
  if (!recovered.size) return 0;
  for (const edge of result.edges) {
    const a = updated.get(edge.fromId)!, b = updated.get(edge.toId)!;
    if (moved.has(a.id)) edge.path[0] = location(point(a));
    if (moved.has(b.id)) edge.path[edge.path.length-1] = location(point(b));
    if (!recovered.has(edge.id) && a.isStop && b.isStop) {
      b.reviewIncomingRoad = true;
      for (const node of [a,b]) node.reverseChoices ??= [];
    }
  }
  const serialized = serializeDrawingGraph(result, graph.nodes, true);
  if (!('polyline' in serialized)) return 0;
  draft.workspace.graph = result;
  draft.line.path = serialized.polyline.map(point);
  draft.line.via_stops = serialized.stops;
  return recovered.size;
}
