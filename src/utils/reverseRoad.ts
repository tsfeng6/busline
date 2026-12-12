import { distanceMeters, type Point } from './localTransit';
import type { EditorDraft } from './routeEditClient';
import type { LatLngPoint } from './routeDrawingGraph';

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

// Only for a new reverse draft without published platform evidence.
export function applyReverseRoad(draft: EditorDraft, road: Point[]): boolean {
  const graph = draft.workspace?.graph;
  const stops = graph?.nodes.filter(n => n.isStop) ?? [];
  if (!graph || !draft.workspace?.reversePending || stops.length < 2 || road.length < 2 ||
    !stops.every(n => n.reverseChoices?.length === 0)) return false;
  const original = draft.line.path;
  if (road.some(([lng,lat]) => !Number.isFinite(lng) || !Number.isFinite(lat))) return false;
  const ratio = length(road) / length(original);
  if (!(ratio >= .8 && ratio <= 1.25)) return false;
  const path: Point[] = [];
  const nodes = [];
  const edges = [];
  let previous = -1, previousBase = 0, opposite = false;
  let lastBase = original[0];
  for (const stop of stops) {
    const p = point(stop);
    const base = project(original, p, previousBase);
    const hit = project(road, p, Math.max(0, previous));
    if (base.distance > 45 || hit.distance > 55 || hit.position <= previous) return false;
    if (previous < 0 && length([...road.slice(0, Math.ceil(hit.position)), hit.xy]) > 60) return false;
    const [x,y] = tangent(original, base.position);
    const [u,v] = tangent(road, hit.position);
    const [dx,dy] = vector(base.xy, hit.xy);
    const right = dx*y - dy*x;
    if (x*u + y*v < .8 || right < -4 || Math.abs(dx*x + dy*y) > 20) return false;

    const node = { ...stop, ...location(hit.xy), roadSuggested: right >= 4 && x*u + y*v > .96 };
    if (node.roadSuggested) opposite = true;
    if (previous >= 0) {
      const segment = [path[path.length-1], ...road.slice(Math.floor(previous)+1, Math.ceil(hit.position)), hit.xy];
      const baseSegment = [lastBase,
        ...original.slice(Math.floor(previousBase)+1, Math.ceil(base.position)), base.xy];
      const expected = length(baseSegment);
      if (Math.abs(length(segment)-expected) > 60 + expected*.25) return false;
      // Reject unrelated parallel streets and shortcuts between widely spaced stops.
      if (segment.length * baseSegment.length > 2_000_000) return false;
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
  draft.line.via_stops = nodes.map(n => ({ name: n.name, location: location(point(n)) }));
  return true;
}
