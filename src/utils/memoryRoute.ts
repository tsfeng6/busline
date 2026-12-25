import type { BusLine } from '../types';
import { fullContestRouteName } from './contestRouteName';
import { createUrbanCheck } from './contestQuestions';
import { distanceMeters, type Point } from './localTransit';

import { serializeDrawingGraph, type DrawingGraph } from './routeDrawingGraph';

export type MemorySketch = { path: Point[]; stops: Point[]; error?: string };

export function readMemorySketch(graph: DrawingGraph): MemorySketch {
  const data = serializeDrawingGraph(graph);
  if ('error' in data) return { path: [], stops: [], error: data.error };
  return {
    path: data.polyline.map(p => [p.lng,p.lat]),
    stops: data.stops.map(({location:p}) => [p.lng,p.lat]),
  };
}
export type MemoryRoute = { name: string; path: Point[]; stops: { name: string; point: Point }[] };
export const roundSeconds = 15 * 60;
export function remainingSeconds(deadline: number, now: number) {
  return Math.max(0, Math.min(roundSeconds, Math.ceil((deadline - now) / 1000)));
}
export const maxSketchPoints = 1000;

function valid(point: Point) {
  return point && Number.isFinite(point[0]) && Number.isFinite(point[1]) &&
    Math.abs(point[0]) <= 180 && Math.abs(point[1]) <= 90;
}

// Sample a line first, so routes with more variants do not get extra chances.
export function memoryPool(lines: BusLine[], polygons: Point[][][]) {
  const urban = createUrbanCheck(polygons);
  const pool = new Map<string, BusLine[]>();
  for (const line of lines) {
    const name = fullContestRouteName(line.name);
    const stops = line.via_stops;
    if (!/^\d+路?$/.test(name.normalize('NFKC')) || line.suspended || !stops || stops.length < 2 ||
        stops.length > maxSketchPoints || line.path?.length < 2 || !line.path?.every(valid) ||
        !stops.every(s => s?.name && valid([s.location?.lng, s.location?.lat]))) continue;
    let meters = 0;
    for (let i = 1; i < line.path.length && meters < 40000; i++) {
      meters += distanceMeters(line.path[i - 1], line.path[i]);
    }
    if (meters <= 8000 || meters >= 40000) continue;
    if (!stops.every(({location}) => urban([location.lng, location.lat]))) continue;
    const group = pool.get(name) ?? [];
    group.push(line);
    pool.set(name, group);
  }
  return pool;
}

export function drawMemoryRoute(pool: ReturnType<typeof memoryPool>, previous?: string): MemoryRoute {
  const names = [...pool.keys()].filter(name => pool.size === 1 || name !== previous);
  if (!names.length) throw Error('该城市暂无可供绘制的线路，请换一个城市。');
  const name = names[Math.floor(Math.random() * names.length)];
  const choices = pool.get(name)!;
  const line = choices[Math.floor(Math.random() * choices.length)];
  return { name, path: line.path, stops: line.via_stops!.map(stop => ({
    name: stop.name, point: [stop.location.lng, stop.location.lat],
  })) };
}

// Compare points at equal fractions of the distance travelled, not vertex indices.
function samples(path: Point[], distance = distanceMeters) {
  const lengths = [0];
  for (let i = 1; i < path.length; i++) lengths.push(lengths[i-1] + distance(path[i-1], path[i]));
  const total = lengths.at(-1)!;
  let j = 1;
  return Array.from({length: 201}, (_, i): Point => {
    const target = total * i / 200;
    while (j < path.length - 1 && lengths[j] < target) j++;
    const t = (target - lengths[j-1]) / (lengths[j] - lengths[j-1] || 1);
    const a = path[j-1], b = path[j];
    return [a[0] + (b[0]-a[0])*t, a[1] + (b[1]-a[1])*t];
  });
}

export function gradeMemoryRoute(route: MemoryRoute, {path:points, stops}: MemorySketch) {
  if (points.length < 2 || !points.some(p => distanceMeters(p, points[0]) > 1)) {
    return { pathScore: 0, stopScore: 0, total: 0, matched: 0 };
  }
  const answer = samples(route.path);
  const drawn = samples(points);
  const similarity = drawn.reduce((sum, p, i) => {
    const offset = Math.max(0, distanceMeters(p, answer[i]) - 30);
    return sum + 1 / (1 + (offset / 180) ** 2);
  }, 0) / answer.length;
  // Weighted longest common subsequence. Each visit matches at most once,
  // including a second visit to the same place on a loop.
  const scores = new Float64Array(route.stops.length + 1);
  const counts = new Uint16Array(scores.length);
  for (const stop of stops) {
    let diagonal = 0, count = 0;
    for (let j = 1; j < scores.length; j++) {
      const old = scores[j], oldCount = counts[j];
      const meters = distanceMeters(stop, route.stops[j-1].point);
      const weight = Math.min(1, (300 - meters) / 200);
      if (scores[j-1] > old) {
        scores[j] = scores[j-1];
        counts[j] = counts[j-1];
      }
      if (weight > 0 && diagonal + weight > scores[j]) {
        scores[j] = diagonal + weight;
        counts[j] = count + 1;
      }
      diagonal = old;
      count = oldCount;
    }
  }
  const pathScore = Math.round(60 * similarity);
  const stopScore = Math.round(80 * scores.at(-1)! / (route.stops.length + stops.length));
  return { pathScore, stopScore, total: pathScore + stopScore, matched: counts.at(-1)! };
}

const planarDistance = (a:Point,b:Point) => Math.hypot(a[0]-b[0],a[1]-b[1]);

// Keep north up and preserve proportions. Both paths share a unit square for review.
function unitShape(points: Point[], targets = points) {
  let left=Infinity, top=Infinity, right=-Infinity, bottom=-Infinity;
  for (const [x,y] of points) {
    left=Math.min(left,x); top=Math.min(top,y);
    right=Math.max(right,x); bottom=Math.max(bottom,y);
  }
  const size=Math.max(right-left,bottom-top);
  if (!(size>0)) return [];
  return targets.map(([x,y]):Point=>[.5+(x-(left+right)/2)/size,.5+(y-(top+bottom)/2)/size]);
}

const METERS_PER_DEGREE = (Math.PI * 6_371_000) / 180;
const SCALE_STEPS = [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000];

function projectRoute(path: Point[], targets?: Point[]) {
  const [lng,lat]=path[0];
  const scale=Math.cos(lat*Math.PI/180);
  const project=([x,y]:Point):Point=>[(x-lng)*scale,lat-y];
  return unitShape(path.map(project), targets?.map(project));
}

export function freehandExtentMeters(path: Point[]) {
  if (!path.length) return 0;
  const [lng,lat]=path[0];
  const scale=Math.cos(lat*Math.PI/180);
  let left=Infinity, top=Infinity, right=-Infinity, bottom=-Infinity;
  for (const [x,y] of path) {
    const px=(x-lng)*scale, py=lat-y;
    left=Math.min(left,px); top=Math.min(top,py);
    right=Math.max(right,px); bottom=Math.max(bottom,py);
  }
  const size=Math.max(right-left,bottom-top);
  return size>0 ? size*METERS_PER_DEGREE : 0;
}

export function freehandScaleBar(extentMeters: number, extentPx: number, maxPx = 112) {
  if (!(extentMeters>0) || !(extentPx>0) || !(maxPx>0)) return null;
  const maxMeters=(extentMeters/extentPx)*maxPx;
  let meters=SCALE_STEPS[0];
  for (const step of SCALE_STEPS) {
    if (step<=maxMeters) meters=step;
    else break;
  }
  const width=Math.round((meters/extentMeters)*extentPx);
  if (!(width>=16)) return null;
  return { meters, width, label: meters>=1000 ? `${meters/1000} km` : `${meters} m` };
}

// Locate the actual stops in the same north-up frame as the answer. A platform
// can be a few metres outside the road geometry, so keep hints inside the board.
export function freehandEndpoints({path,stops}:MemoryRoute): Point[] {
  const ends=projectRoute(path,[stops[0].point,stops[stops.length-1].point]);
  const clamp=(value:number)=>Math.max(0,Math.min(1,value));
  return ends.map(([x,y])=>[clamp(x),clamp(y)]);
}

export function gradeFreehand(path:Point[], ink:Point[]) {
  const answer=projectRoute(path);
  const drawn=unitShape(ink);
  if (!drawn.length || !answer.length) return {total:0,answer,drawn};
  const a=samples(answer,planarDistance), b=samples(drawn,planarDistance);
  // Match in travel order, allowing either endpoint as the starting point.
  const similarity=(reverse:boolean)=>a.reduce((sum,p,i)=>{
    const d=planarDistance(p,b[reverse ? b.length-1-i : i]);
    return sum + 1/(1+(d/.14)**2);
  },0)/a.length;
  return {total:Math.round(100*Math.max(similarity(false),similarity(true))),answer,drawn};
}
