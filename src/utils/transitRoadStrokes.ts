import { isRailRoute } from './lineIdentity';
import { TRANSIT_TILE_EXTENT, tileLngLat, type TileRoute, type TransitTile } from './transitTiles';

type Point = { x: number; y: number };
type Segment = { a: Point; b: Point; dx: number; dy: number; length: number; path: number };
type Match = Point & { path: number; distance: number; offset: number };
type Sample = Point & { distance: number; vertex: boolean; narrow?: Match; wide?: Match };

const narrowDistance = 8;
const wideDistance = 10;
const stepMeters = 9;
const maxSamples = 60000;
const maxChecks = 1500000;
const angleCosine = Math.cos(12 * Math.PI / 180);

function onTileEdge(point: Point) {
  return point.x === 0 || point.x === TRANSIT_TILE_EXTENT || point.y === 0 || point.y === TRANSIT_TILE_EXTENT;
}

function sameTileEdge(a: Point, b: Point) {
  return (a.x === b.x && (a.x === 0 || a.x === TRANSIT_TILE_EXTENT))
    || (a.y === b.y && (a.y === 0 || a.y === TRANSIT_TILE_EXTENT));
}

/** Display-only geometry for close, sustained overlaps. The original tile routes
 * remain available for station data, detailed overlays and route planning. */
export function mergeTransitRoadStrokes(routes: TileRoute[], tile: TransitTile) {
  const merged = new Map<TileRoute, Float32Array[]>();
  if (routes.length < 2 || tile.z < 13) return merged;

  const [, latitude] = tileLngLat([tile.x + .5, tile.y + .5], tile.z);
  const units = TRANSIT_TILE_EXTENT * 2 ** tile.z / (40075017 * Math.cos(latitude * Math.PI / 180));
  const radius = wideDistance * units;
  const step = stepMeters * units;
  const cellSize = 32 * units;
  const stride = Math.ceil(TRANSIT_TILE_EXTENT / cellSize) + 4;
  const cell = (x: number, y: number) => (x + 2) + (y + 2) * stride;
  const grid = new Map<number, Segment[]>();
  let samples = 0, checks = 0, nextPath = 0;

  function indexPath(points: Float32Array, path: number) {
    for (let i = 2; i < points.length; i += 2) {
      const a = { x: points[i - 2], y: points[i - 1] }, b = { x: points[i], y: points[i + 1] };
      const dx = b.x - a.x, dy = b.y - a.y;
      const length = Math.hypot(dx, dy);
      if (!length) continue;
      const segment = { a, b, dx, dy, length, path };
      // Subdivide for indexing only, avoiding a large bounding box for long diagonals.
      const sections = Math.ceil(length / cellSize);
      const occupied = new Set<number>();
      for (let j = 0; j < sections; j++) {
        const x1 = a.x + dx * j / sections, y1 = a.y + dy * j / sections;
        const x2 = a.x + dx * (j + 1) / sections, y2 = a.y + dy * (j + 1) / sections;
        for (let x = Math.floor(Math.min(x1, x2) / cellSize); x <= Math.floor(Math.max(x1, x2) / cellSize); x++) {
          for (let y = Math.floor(Math.min(y1, y2) / cellSize); y <= Math.floor(Math.max(y1, y2) / cellSize); y++) {
            occupied.add(cell(x, y));
          }
        }
      }
      for (const key of occupied) {
        const bucket = grid.get(key);
        if (bucket) bucket.push(segment);
        else grid.set(key, [segment]);
      }
    }
  }

  function findMatches(point: Point, ux: number, uy: number) {
    let narrow: Match | undefined, wide: Match | undefined;
    const boundary = onTileEdge(point);
    for (let x = Math.floor((point.x - radius) / cellSize); x <= Math.floor((point.x + radius) / cellSize); x++) {
      for (let y = Math.floor((point.y - radius) / cellSize); y <= Math.floor((point.y + radius) / cellSize); y++) {
        for (const segment of grid.get(cell(x, y)) ?? []) {
          if (++checks > maxChecks) return { narrow, wide };
          const { a, b, dx, dy, length, path } = segment;
          // Parallel segments facing the other way belong to a separate carriageway.
          if ((dx * ux + dy * uy) / length < angleCosine) continue;
          const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length ** 2));
          let px = a.x + dx * t, py = a.y + dy * t;
          if (boundary) {
            const edge = sameTileEdge(point, a) ? a : sameTileEdge(point, b) ? b : undefined;
            if (!edge) continue;
            ({ x: px, y: py } = edge);
          }
          const distance = Math.hypot(px - point.x, py - point.y);
          if (distance > radius) continue;
          const nearer = distance <= narrowDistance * units && (!narrow || distance < narrow.distance);
          // Use a consistent reference when several tracks share the same direction.
          const preferred = !wide || path < wide.path || (path === wide.path && distance < wide.distance);
          if (nearer || preferred) {
            const match = { x: px, y: py, path, distance, offset: ((py - point.y) * ux - (px - point.x) * uy) / units };
            if (nearer) narrow = match;
            if (preferred) wide = match;
          }
        }
      }
    }
    return { narrow, wide };
  }

  function snap(points: Float32Array, separate = false) {
    const trace: Sample[] = [];
    const spanX = points[points.length - 2] - points[0];
    const spanY = points[points.length - 1] - points[1];
    const span = Math.hypot(spanX, spanY);
    let distance = 0;
    for (let i = 2; i < points.length; i += 2) {
      const x = points[i - 2], y = points[i - 1], dx = points[i] - x, dy = points[i + 1] - y;
      const length = Math.hypot(dx, dy);
      if (!length) continue;
      // A normal offset is discontinuous around a corner. Keep junctions intact.
      if (separate && (!span || dx * spanX + dy * spanY < angleCosine * length * span)) return points;
      const sections = Math.ceil(length / step);
      for (let j = trace.length ? 1 : 0; j <= sections; j++) {
        if (++samples > maxSamples || checks >= maxChecks) return points;
        const f = j / sections;
        const point = { x: x + dx * f, y: y + dy * f };
        const ux = dx / length, uy = dy / length;
        const sample: Sample = { ...point, vertex: j === 0 || j === sections, distance: distance + f * length };
        if (separate) {
          const opposite = findMatches(point, -ux, -uy).narrow;
          if (opposite && opposite.distance <= 0.5 * units && opposite.offset >= -0.001) {
            // Screen Y increases southward. Shift right of the shared centre,
            // tapering at tile edges to keep neighbouring tiles connected.
            const shift = 3 * units;
            const fade = Math.min(1, point.x / (3 * step), point.y / (3 * step),
              (TRANSIT_TILE_EXTENT - point.x) / (3 * step), (TRANSIT_TILE_EXTENT - point.y) / (3 * step));
            sample.narrow = { ...opposite, distance: shift,
              x: point.x + fade * ((opposite.x - point.x) / 2 - uy * shift),
              y: point.y + fade * ((opposite.y - point.y) / 2 + ux * shift) };
          }
        } else Object.assign(sample, findMatches(point, ux, uy));
        trace.push(sample);
      }
      distance += length;
    }
    const selected = new Map<number, Match>();
    // Larger offsets need a longer same-direction run and a stable signed offset. This
    // keeps ordinary crossings and paths fanning out at a junction separate.
    for (const [mode, minimum, spread] of [['wide', 90, 9], ['narrow', 20, 10]] as const) {
      if (separate && mode === 'wide') continue;
      let start = 0;
      while (start < trace.length) {
        const first = trace[start][mode];
        if (!first || selected.has(start)) { start++; continue; }
        let end = start + 1, low = first.offset, high = first.offset;
        for (; end < trace.length; end++) {
          const candidate = trace[end][mode];
          if (!candidate || candidate.path !== first.path || selected.has(end)) break;
          const nextLow = Math.min(low, candidate.offset), nextHigh = Math.max(high, candidate.offset);
          if (nextHigh - nextLow > spread) break;
          const previous = trace[end - 1][mode]!;
          const progress = trace[end].distance - trace[end - 1].distance;
          if (Math.hypot(candidate.x - previous.x, candidate.y - previous.y) > progress * 1.7 + units) break;
          low = nextLow;
          high = nextHigh;
        }
        if (trace[end - 1].distance - trace[start].distance >= minimum * units) {
          for (let i = start; i < end; i++) selected.set(i, trace[i][mode]!);
        }
        start = end;
      }
    }
    if (![...selected.values()].some(match => match.distance > .01)) return points;
    // A partial offset can swap sides twice where a shared road meets a
    // divided one. Only split a continuous common centreline, never an island.
    if (separate && (selected.size !== trace.length || distance < 60 * units)) return points;

    // Ramp displacement down before a split or reference change. A hard
    // switch can move the stroke across the road in a single sample.
    const weight = new Float32Array(trace.length).fill(1);
    if (!separate) {
      for (const direction of [1, -1]) {
        let boundary = -1;
        for (let i = direction === 1 ? 0 : trace.length - 1; i >= 0 && i < trace.length; i += direction) {
          const match = selected.get(i);
          if (!match) { boundary = i; continue; }
          const prior = selected.get(i - direction);
          if (prior && (prior.path !== match.path || Math.abs(prior.offset - match.offset) > 2)) boundary = i;
          if (boundary >= 0) {
            const run = Math.abs(trace[i].distance - trace[boundary].distance);
            weight[i] = Math.min(weight[i], run / Math.max(3 * step, 5 * match.distance));
          }
        }
      }
    }
    const result: number[] = [];
    trace.forEach((point, index) => {
      const match = selected.get(index);
      if (match) result.push(point.x + (match.x - point.x) * weight[index],
        point.y + (match.y - point.y) * weight[index]);
      // Stay on the original geometry immediately after a shared segment, even
      // when the next original vertex is hundreds of metres past the split.
      else if (point.vertex || selected.has(index - 1) || selected.has(index + 1)) result.push(point.x, point.y);
    });
    return Float32Array.from(result);
  }

  const ordered = routes.filter(route => !isRailRoute(route.name)).sort((a, b) => {
    const keyA = a.city + '\0' + (a.id || a.name), keyB = b.city + '\0' + (b.id || b.name);
    return keyA < keyB ? -1 : keyA > keyB ? 1 : 0;
  });
  for (const route of ordered) {
    if (samples >= maxSamples || checks >= maxChecks) break;
    // Match against other routes only, so a loop cannot fold onto itself.
    const paths = route.paths.map(points => grid.size ? snap(points) : points);
    paths.forEach(points => indexPath(points, nextPath++));
    if (paths.some((points, index) => points !== route.paths[index])) merged.set(route, paths);
  }
  // Both directions must see the same unshifted index. Discard the entire
  // separation pass if the tile budget runs out, never shift just one side.
  if (tile.z < 15 || samples >= maxSamples || checks >= maxChecks) return merged;
  const separated = new Map(merged);
  for (const route of ordered) {
    const paths = merged.get(route) ?? route.paths;
    const display = paths.map(path => snap(path, true));
    if (samples >= maxSamples || checks >= maxChecks) return merged;
    if (display.some((path, i) => path !== paths[i])) separated.set(route, display);
  }
  return separated;
}
