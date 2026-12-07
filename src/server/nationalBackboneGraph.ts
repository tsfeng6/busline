import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { plannerLineExcluded, type PlannerPoint } from '../utils/busPlanner';
import { distanceMeters, type Point } from '../utils/localTransit';
import {
  PLANNER_ROUTES_PER_PACK,
  PLANNER_TILES_BASE,
  type PlannerIndex,
  type PlannerRouteRow,
  type PlannerTileRide,
} from '../utils/plannerTileData';

const CELL_DEG = 0.03; // ~3.0 km x 3.3 km
const GRID_OFFSET = 100_000;
const GRID_STRIDE = 200_000;
const BUS_DIST_WEIGHT = 0.22;
const TRANSFER_PENALTY = 1_200;
const ADJACENT_WALK_WEIGHT = 1.25;
const SPARSE_BRIDGE_WEIGHT = 1.85;
const MAX_ADJACENT_WALK_METERS = 4_500;
const MAX_LOCAL_SHORTCUT_WALK_METERS = 7_500;

const FILTERABLE_HINT = /城际|快线|定制|旅游|专线|摆渡|班线|高速|商务|机场|观光|接驳|通勤/;

interface CompactBackboneData {
  version: 4;
  indexMtimeMs: number;
  cities: string[];
  routeNames: string[];
  cellLng: number[];
  cellLat: number[];
  cellGx: number[];
  cellGy: number[];
  // CSR bus edges
  head: number[];
  edgeTo: number[];
  edgeCity: number[];
  edgeRoute: number[];
  edgeName: number[];
  edgeFrom: number[];
  edgeToStop: number[];
  edgeDist: number[];
  // Sparse component-bridge walking edges (undirected pairs stored both ways in CSR)
  bridgeHead: number[];
  bridgeTo: number[];
  bridgeDist: number[];
}

interface LoadedBackbone {
  indexMtimeMs: number;
  cities: string[];
  routeNames: string[];
  numCells: number;
  cellLng: Float32Array;
  cellLat: Float32Array;
  cellGx: Int32Array;
  cellGy: Int32Array;
  cellByKey: Map<number, number>;
  head: Int32Array;
  edgeTo: Int32Array;
  edgeCity: Uint16Array;
  edgeRoute: Uint16Array;
  edgeName: Int32Array;
  edgeFrom: Uint16Array;
  edgeToStop: Uint16Array;
  edgeDist: Int32Array;
  bridgeHead: Int32Array;
  bridgeTo: Int32Array;
  bridgeDist: Int32Array;
}

const packGridKey = (gx: number, gy: number) => (gx + GRID_OFFSET) * GRID_STRIDE + (gy + GRID_OFFSET);

function hydrateBackbone(raw: CompactBackboneData): LoadedBackbone {
  const numCells = raw.cellLng.length;
  const cellLng = Float32Array.from(raw.cellLng);
  const cellLat = Float32Array.from(raw.cellLat);
  const cellGx = Int32Array.from(raw.cellGx);
  const cellGy = Int32Array.from(raw.cellGy);
  const cellByKey = new Map<number, number>();
  for (let i = 0; i < numCells; i++) {
    cellByKey.set(packGridKey(cellGx[i], cellGy[i]), i);
  }
  return {
    indexMtimeMs: raw.indexMtimeMs,
    cities: raw.cities,
    routeNames: raw.routeNames,
    numCells,
    cellLng,
    cellLat,
    cellGx,
    cellGy,
    cellByKey,
    head: Int32Array.from(raw.head),
    edgeTo: Int32Array.from(raw.edgeTo),
    edgeCity: Uint16Array.from(raw.edgeCity),
    edgeRoute: Uint16Array.from(raw.edgeRoute),
    edgeName: Int32Array.from(raw.edgeName),
    edgeFrom: Uint16Array.from(raw.edgeFrom),
    edgeToStop: Uint16Array.from(raw.edgeToStop),
    edgeDist: Int32Array.from(raw.edgeDist),
    bridgeHead: Int32Array.from(raw.bridgeHead),
    bridgeTo: Int32Array.from(raw.bridgeTo),
    bridgeDist: Int32Array.from(raw.bridgeDist),
  };
}

class MinHeap {
  private nodes: number[] = [];
  private scores: number[] = [];
  get size() { return this.nodes.length; }
  push(node: number, score: number) {
    let i = this.nodes.length;
    this.nodes.push(node);
    this.scores.push(score);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.scores[p] <= score) break;
      this.nodes[i] = this.nodes[p];
      this.scores[i] = this.scores[p];
      i = p;
    }
    this.nodes[i] = node;
    this.scores[i] = score;
  }
  pop(): [number, number] {
    const n = this.nodes[0];
    const s = this.scores[0];
    const lastN = this.nodes.pop()!;
    const lastS = this.scores.pop()!;
    if (this.nodes.length > 0) {
      let i = 0;
      const len = this.nodes.length;
      while (true) {
        let c = i * 2 + 1;
        if (c >= len) break;
        if (c + 1 < len && this.scores[c + 1] < this.scores[c]) c++;
        if (this.scores[c] >= lastS) break;
        this.nodes[i] = this.nodes[c];
        this.scores[i] = this.scores[c];
        i = c;
      }
      this.nodes[i] = lastN;
      this.scores[i] = lastS;
    }
    return [n, s];
  }
}

export class NationalBackboneGraph {
  private readonly plannerDir: string;
  private readonly cachePath: string;
  private graph: LoadedBackbone | null = null;
  private loading: Promise<LoadedBackbone> | null = null;

  constructor(private readonly dataRoot: string) {
    this.plannerDir = resolve(join(dataRoot, 'current', PLANNER_TILES_BASE));
    this.cachePath = resolve(join(dataRoot, 'cache', 'national-backbone-v4.json.gz'));
  }

  warmUp() {
    void this.ensureLoaded().catch(() => {});
  }

  private async ensureLoaded(): Promise<LoadedBackbone> {
    const idxStat = await stat(join(this.plannerDir, 'index.json'));
    if (this.graph && this.graph.indexMtimeMs === idxStat.mtimeMs) return this.graph;
    if (this.loading) return this.loading;

    this.loading = (async () => {
      try {
        // Try warm disk cache first
        try {
          const cachedBuf = await readFile(this.cachePath);
          const parsed = JSON.parse(gunzipSync(cachedBuf).toString('utf8')) as CompactBackboneData;
          if (parsed?.version === 4 && parsed.indexMtimeMs === idxStat.mtimeMs && Array.isArray(parsed.cellLng)) {
            this.graph = hydrateBackbone(parsed);
            return this.graph;
          }
        } catch { /* cache miss or stale */ }

        const built = await this.buildFromDisk(idxStat.mtimeMs);
        this.graph = hydrateBackbone(built);
        try {
          await mkdir(join(this.dataRoot, 'cache'), { recursive: true });
          await writeFile(this.cachePath, gzipSync(Buffer.from(JSON.stringify(built))));
        } catch { /* non-fatal cache write error */ }
        return this.graph;
      } finally {
        this.loading = null;
      }
    })();

    return this.loading;
  }

  private async buildFromDisk(indexMtimeMs: number): Promise<CompactBackboneData> {
    const idx = JSON.parse(await readFile(join(this.plannerDir, 'index.json'), 'utf8')) as PlannerIndex;
    const cities = Object.keys(idx.cities).sort();

    const cellByKey = new Map<number, number>();
    const cellGx: number[] = [];
    const cellGy: number[] = [];
    const cellLngSum: number[] = [];
    const cellLatSum: number[] = [];
    const cellCount: number[] = [];

    const getOrCreateCell = (lng: number, lat: number) => {
      const gx = Math.floor(lng / CELL_DEG);
      const gy = Math.floor(lat / CELL_DEG);
      const key = packGridKey(gx, gy);
      let id = cellByKey.get(key);
      if (id === undefined) {
        id = cellGx.length;
        cellByKey.set(key, id);
        cellGx.push(gx);
        cellGy.push(gy);
        cellLngSum.push(lng);
        cellLatSum.push(lat);
        cellCount.push(1);
      } else {
        cellLngSum[id] += lng;
        cellLatSum[id] += lat;
        cellCount[id] += 1;
      }
      return id;
    };

    // Intern base route names (before parenthesis) for fast keyword filtering in Dijkstra
    const routeNameIds = new Map<string, number>();
    const routeNames: string[] = [];
    const internName = (fullName: string) => {
      const base = fullName.split(/[（(]/, 1)[0].trim();
      let id = routeNameIds.get(base);
      if (id === undefined) {
        id = routeNames.length;
        routeNameIds.set(base, id);
        routeNames.push(base);
      }
      return id;
    };

    // Keep best regular bus edge AND (if shorter) best filterable/special bus edge per (u -> v)
    type RawEdge = { to: number; city: number; route: number; nameId: number; from: number; toStop: number; dist: number };
    type EdgeSlot = { regular?: RawEdge; special?: RawEdge };
    const adjMaps: Map<number, EdgeSlot>[] = [];
    const addBusEdge = (u: number, v: number, city: number, route: number, nameId: number, isSpecial: boolean, from: number, toStop: number, dist: number) => {
      if (u === v || from >= toStop || dist <= 0) return;
      while (adjMaps.length <= u) adjMaps.push(new Map());
      const map = adjMaps[u];
      let slot = map.get(v);
      if (!slot) {
        slot = {};
        map.set(v, slot);
      }
      const rounded = Math.round(dist);
      if (isSpecial) {
        if (!slot.special || rounded < slot.special.dist) {
          slot.special = { to: v, city, route, nameId, from, toStop, dist: rounded };
        }
      } else {
        if (!slot.regular || rounded < slot.regular.dist) {
          slot.regular = { to: v, city, route, nameId, from, toStop, dist: rounded };
        }
      }
    };

    for (let cityIdx = 0; cityIdx < cities.length; cityIdx++) {
      const city = cities[cityIdx];
      const rev = idx.cities[city];
      const routesDir = join(this.plannerDir, city, rev, 'routes');
      let files: string[];
      try { files = await readdir(routesDir); } catch { continue; }
      for (const file of files) {
        if (!file.endsWith('.gz')) continue;
        const packNum = Number(file.slice(0, -3));
        if (!Number.isInteger(packNum) || packNum < 0) continue;
        let rows: (PlannerRouteRow | null)[];
        try {
          rows = JSON.parse(gunzipSync(await readFile(join(routesDir, file))).toString('utf8'));
        } catch { continue; }

        for (let i = 0; i < rows.length; i++) {
          const row = rows[i];
          if (!row || !Array.isArray(row[2]) || row[2].length < 2) continue;
          const stops = row[2];
          const routeIdx = packNum * PLANNER_ROUTES_PER_PACK + i;
          const nameId = internName(row[0]);
          const isSpecial = FILTERABLE_HINT.test(routeNames[nameId]);

          // Compute cumulative distance along route
          const cumDist = new Float64Array(stops.length);
          for (let s = 1; s < stops.length; s++) {
            cumDist[s] = cumDist[s - 1] + distanceMeters([stops[s - 1][0], stops[s - 1][1]], [stops[s][0], stops[s][1]]);
          }

          // Track cell transitions along the route
          const seq: { cell: number; firstStop: number; lastStop: number }[] = [];
          for (let s = 0; s < stops.length; s++) {
            const c = getOrCreateCell(stops[s][0], stops[s][1]);
            if (!seq.length || seq[seq.length - 1].cell !== c) {
              seq.push({ cell: c, firstStop: s, lastStop: s });
            } else {
              seq[seq.length - 1].lastStop = s;
            }
          }
          if (seq.length < 2) continue;

          // Add consecutive cell transitions
          for (let k = 0; k < seq.length - 1; k++) {
            const a = seq[k], b = seq[k + 1];
            addBusEdge(a.cell, b.cell, cityIdx, routeIdx, nameId, isSpecial, a.lastStop, b.firstStop, cumDist[b.firstStop] - cumDist[a.lastStop]);
          }
          // Add route-level long-hop shortcuts so express/intercity/suburban buses jump across
          // multiple cells in a single edge instead of paying repeated transfer penalties
          if (seq.length >= 3) {
            const first = seq[0], last = seq[seq.length - 1];
            addBusEdge(first.cell, last.cell, cityIdx, routeIdx, nameId, isSpecial, first.firstStop, last.lastStop, cumDist[last.lastStop] - cumDist[first.firstStop]);
            for (let k = 0; k < seq.length - 2; k += 2) {
              const a = seq[k];
              if (k > 0) addBusEdge(a.cell, last.cell, cityIdx, routeIdx, nameId, isSpecial, a.firstStop, last.lastStop, cumDist[last.lastStop] - cumDist[a.firstStop]);
              const b = seq[Math.min(seq.length - 1, k + 3)];
              addBusEdge(a.cell, b.cell, cityIdx, routeIdx, nameId, isSpecial, a.firstStop, b.lastStop, cumDist[b.lastStop] - cumDist[a.firstStop]);
            }
          }
        }
      }
    }

    const numCells = cellGx.length;
    const cellLng = new Array<number>(numCells);
    const cellLat = new Array<number>(numCells);
    for (let i = 0; i < numCells; i++) {
      cellLng[i] = Number((cellLngSum[i] / cellCount[i]).toFixed(5));
      cellLat[i] = Number((cellLatSum[i] / cellCount[i]).toFixed(5));
    }

    // Build CSR for bus edges
    const head = new Array<number>(numCells + 1).fill(0);
    const edgeTo: number[] = [];
    const edgeCity: number[] = [];
    const edgeRoute: number[] = [];
    const edgeName: number[] = [];
    const edgeFrom: number[] = [];
    const edgeToStop: number[] = [];
    const edgeDist: number[] = [];
    const pushEdge = (e: RawEdge) => {
      edgeTo.push(e.to);
      edgeCity.push(e.city);
      edgeRoute.push(e.route);
      edgeName.push(e.nameId);
      edgeFrom.push(e.from);
      edgeToStop.push(e.toStop);
      edgeDist.push(e.dist);
    };
    for (let u = 0; u < numCells; u++) {
      head[u] = edgeTo.length;
      const map = adjMaps[u];
      if (!map) continue;
      for (const slot of map.values()) {
        if (slot.regular) pushEdge(slot.regular);
        if (slot.special && (!slot.regular || slot.special.dist < slot.regular.dist)) pushEdge(slot.special);
      }
    }
    head[numCells] = edgeTo.length;

    // Union-Find to connect separate components (bus edges + 8-neighbor <= 4.5 km walking)
    const parent = new Int32Array(numCells);
    for (let i = 0; i < numCells; i++) parent[i] = i;
    const find = (x: number) => {
      while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; }
      return x;
    };
    const unite = (a: number, b: number) => {
      const ra = find(a), rb = find(b);
      if (ra !== rb) parent[ra] = rb;
    };
    for (let u = 0; u < numCells; u++) {
      for (let e = head[u]; e < head[u + 1]; e++) unite(u, edgeTo[e]);
      const gx = cellGx[u], gy = cellGy[u];
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          if (!dx && !dy) continue;
          const v = cellByKey.get(packGridKey(gx + dx, gy + dy));
          if (v !== undefined && distanceMeters([cellLng[u], cellLat[u]], [cellLng[v], cellLat[v]]) <= MAX_ADJACENT_WALK_METERS) {
            unite(u, v);
          }
        }
      }
    }

    // Group cells by component and add sparse bridge edges between nearby distinct components (up to 160 km)
    const compCells = new Map<number, number[]>();
    for (let i = 0; i < numCells; i++) {
      const r = find(i);
      const list = compCells.get(r);
      if (list) list.push(i);
      else compCells.set(r, [i]);
    }
    const bridgeAdj: Map<number, number>[] = Array.from({ length: numCells }, () => new Map());
    const addBridge = (u: number, v: number, d: number) => {
      const rd = Math.round(d);
      const prev = bridgeAdj[u].get(v);
      if (prev === undefined || rd < prev) {
        bridgeAdj[u].set(v, rd);
        bridgeAdj[v].set(u, rd);
      }
    };

    // Index cells by coarse 0.5-deg (~55 km) buckets for fast inter-component nearest-neighbor lookup
    const COARSE = 0.5;
    const coarseMap = new Map<number, number[]>();
    const coarseKey = (cx: number, cy: number) => (cx + 1000) * 2000 + (cy + 1000);
    for (let i = 0; i < numCells; i++) {
      const ck = coarseKey(Math.floor(cellLng[i] / COARSE), Math.floor(cellLat[i] / COARSE));
      const list = coarseMap.get(ck);
      if (list) list.push(i);
      else coarseMap.set(ck, [i]);
    }

    for (const [compId, members] of compCells.entries()) {
      // For each component, find best bridge to each nearby other component (within 3 coarse cells ~ 165 km)
      const bestToOther = new Map<number, { u: number; v: number; d: number }>();
      // Sample boundary/all cells (if huge component, sample every k-th cell + all cells in small components)
      const step = members.length > 4000 ? Math.ceil(members.length / 4000) : 1;
      for (let idxM = 0; idxM < members.length; idxM += step) {
        const u = members[idxM];
        const cx = Math.floor(cellLng[u] / COARSE), cy = Math.floor(cellLat[u] / COARSE);
        for (let dx = -2; dx <= 2; dx++) {
          for (let dy = -2; dy <= 2; dy++) {
            const bucket = coarseMap.get(coarseKey(cx + dx, cy + dy));
            if (!bucket) continue;
            for (const v of bucket) {
              const otherComp = find(v);
              if (otherComp === compId) continue;
              const d = distanceMeters([cellLng[u], cellLat[u]], [cellLng[v], cellLat[v]]);
              if (d > 160_000) continue;
              const cur = bestToOther.get(otherComp);
              if (!cur || d < cur.d) bestToOther.set(otherComp, { u, v, d });
            }
          }
        }
      }
      for (const link of bestToOther.values()) {
        addBridge(link.u, link.v, link.d);
      }
    }

    const bridgeHead = new Array<number>(numCells + 1).fill(0);
    const bridgeTo: number[] = [];
    const bridgeDist: number[] = [];
    for (let u = 0; u < numCells; u++) {
      bridgeHead[u] = bridgeTo.length;
      for (const [v, d] of bridgeAdj[u].entries()) {
        bridgeTo.push(v);
        bridgeDist.push(d);
      }
    }
    bridgeHead[numCells] = bridgeTo.length;

    return {
      version: 4,
      indexMtimeMs,
      cities,
      routeNames,
      cellLng,
      cellLat,
      cellGx,
      cellGy,
      head,
      edgeTo,
      edgeCity,
      edgeRoute,
      edgeName,
      edgeFrom,
      edgeToStop,
      edgeDist,
      bridgeHead,
      bridgeTo,
      bridgeDist,
    };
  }

  async plan(
    from: PlannerPoint,
    to: PlannerPoint,
    walkingLimit: number,
    excluded: readonly string[],
    readPlannerJson: <T>(path: string) => Promise<T>,
  ): Promise<PlannerTileRide[] | null> {
    const g = await this.ensureLoaded();
    const { numCells, cellLng, cellLat, cellGx, cellGy, cellByKey } = g;

    const findNearCells = (pt: Point, maxDist: number) => {
      const gx0 = Math.floor(pt[0] / CELL_DEG);
      const gy0 = Math.floor(pt[1] / CELL_DEG);
      const r = Math.max(1, Math.ceil(maxDist / 2_800));
      const found: { cell: number; d: number }[] = [];
      for (let dx = -r; dx <= r; dx++) {
        for (let dy = -r; dy <= r; dy++) {
          const id = cellByKey.get(packGridKey(gx0 + dx, gy0 + dy));
          if (id === undefined) continue;
          const d = distanceMeters(pt, [cellLng[id], cellLat[id]]);
          if (d <= maxDist) found.push({ cell: id, d });
        }
      }
      found.sort((a, b) => a.d - b.d);
      return found.slice(0, 8);
    };

    const startCells = findNearCells(from.location, Math.min(walkingLimit, 15_000));
    const endCells = findNearCells(to.location, Math.min(walkingLimit, 15_000));
    if (!startCells.length || !endCells.length) return null;

    const endDistByCell = new Map<number, number>();
    for (const e of endCells) endDistByCell.set(e.cell, e.d);

    // Precompute excluded route-name bitmask BEFORE Dijkstra so excluded routes are never selected
    let excludedNameFlags: Uint8Array | null = null;
    if (excluded.length > 0) {
      excludedNameFlags = new Uint8Array(g.routeNames.length);
      for (let i = 0; i < g.routeNames.length; i++) {
        if (plannerLineExcluded(g.routeNames[i], excluded)) excludedNameFlags[i] = 1;
      }
    }

    // Global optimal Dijkstra on the compact nationwide backbone graph!
    const dist = new Float64Array(numCells).fill(Infinity);
    const walkUsed = new Float64Array(numCells).fill(Infinity);
    const prevCell = new Int32Array(numCells).fill(-1);
    const prevEdge = new Int32Array(numCells).fill(-1); // >= 0 for bus edge index, -2 for walking edge
    const heap = new MinHeap();

    for (const s of startCells) {
      const c = s.d * ADJACENT_WALK_WEIGHT;
      dist[s.cell] = c;
      walkUsed[s.cell] = s.d;
      heap.push(s.cell, c);
    }

    let bestEndCell = -1;
    let bestEndCost = Infinity;

    while (heap.size > 0) {
      const [u, du] = heap.pop();
      if (du > dist[u]) continue;
      if (du >= bestEndCost) break;

      const endWalk = endDistByCell.get(u);
      if (endWalk !== undefined && walkUsed[u] + endWalk <= walkingLimit) {
        const total = du + endWalk * ADJACENT_WALK_WEIGHT;
        if (total < bestEndCost) {
          bestEndCost = total;
          bestEndCell = u;
        }
      }

      const wu = walkUsed[u];

      // 1. Bus edges
      const eStart = g.head[u], eEnd = g.head[u + 1];
      for (let e = eStart; e < eEnd; e++) {
        if (excludedNameFlags && excludedNameFlags[g.edgeName[e]]) continue;
        const v = g.edgeTo[e];
        const nc = du + g.edgeDist[e] * BUS_DIST_WEIGHT + TRANSFER_PENALTY;
        if (nc < dist[v]) {
          dist[v] = nc;
          walkUsed[v] = wu;
          prevCell[v] = u;
          prevEdge[v] = e;
          heap.push(v, nc);
        }
      }

      // 2. Nearby diamond grid cell walking (|dx|+|dy|<=2, <= 7.5 km) so short mountain/river passes
      //    inside the same connected component (e.g. Chengde -> Pingquan) beat long detours
      const gx = cellGx[u], gy = cellGy[u];
      const uLng = cellLng[u], uLat = cellLat[u];
      for (let dx = -2; dx <= 2; dx++) {
        const maxDy = 2 - Math.abs(dx);
        for (let dy = -maxDy; dy <= maxDy; dy++) {
          if (!dx && !dy) continue;
          const v = cellByKey.get(packGridKey(gx + dx, gy + dy));
          if (v === undefined) continue;
          const w = distanceMeters([uLng, uLat], [cellLng[v], cellLat[v]]);
          if (w > MAX_LOCAL_SHORTCUT_WALK_METERS || wu + w > walkingLimit) continue;
          const nc = du + w * ADJACENT_WALK_WEIGHT;
          if (nc < dist[v]) {
            dist[v] = nc;
            walkUsed[v] = wu + w;
            prevCell[v] = u;
            prevEdge[v] = -2;
            heap.push(v, nc);
          }
        }
      }

      // 3. Sparse component-bridge walking edges (for true rural/mountain gaps)
      const bStart = g.bridgeHead[u], bEnd = g.bridgeHead[u + 1];
      for (let b = bStart; b < bEnd; b++) {
        const v = g.bridgeTo[b];
        const w = g.bridgeDist[b];
        if (wu + w > walkingLimit) continue;
        const nc = du + w * SPARSE_BRIDGE_WEIGHT;
        if (nc < dist[v]) {
          dist[v] = nc;
          walkUsed[v] = wu + w;
          prevCell[v] = u;
          prevEdge[v] = -2;
          heap.push(v, nc);
        }
      }
    }

    if (bestEndCell < 0) return null;

    // Reconstruct bus edges along the optimal path
    const rawEdges: number[] = [];
    for (let cur = bestEndCell; cur >= 0; cur = prevCell[cur]) {
      const e = prevEdge[cur];
      if (e >= 0) rawEdges.push(e);
    }
    rawEdges.reverse();
    if (!rawEdges.length) return null;

    // Load exact PlannerRouteRow for each chosen ride and stitch transfers to exact closest stops
    const idx = await readPlannerJson<PlannerIndex>('index.json');
    const routeRowCache = new Map<string, PlannerRouteRow | null>();
    const loadRouteRow = async (city: string, routeNum: number): Promise<PlannerRouteRow | null> => {
      const key = `${city}/${routeNum}`;
      if (routeRowCache.has(key)) return routeRowCache.get(key)!;
      const rev = idx.cities[city];
      if (!rev) return null;
      const packNum = Math.floor(routeNum / PLANNER_ROUTES_PER_PACK);
      const pack = await readPlannerJson<(PlannerRouteRow | null)[]>(
        `${encodeURIComponent(city)}/${rev}/routes/${packNum}.gz`,
      );
      const row = pack[routeNum % PLANNER_ROUTES_PER_PACK] ?? null;
      routeRowCache.set(key, row);
      return row;
    };

    type StitchedLeg = {
      city: string;
      route: number;
      from: number;
      to: number;
      row: PlannerRouteRow;
    };
    const legs: StitchedLeg[] = [];
    for (const e of rawEdges) {
      const city = g.cities[g.edgeCity[e]];
      const route = g.edgeRoute[e];
      const fromStop = g.edgeFrom[e];
      const toStop = g.edgeToStop[e];
      const row = await loadRouteRow(city, route);
      if (!row) continue;
      // Merge consecutive legs on the same directed route
      const prev = legs[legs.length - 1];
      if (prev && prev.city === city && prev.route === route && toStop > prev.from) {
        prev.to = Math.max(prev.to, toStop);
      } else if (toStop > fromStop) {
        legs.push({ city, route, from: fromStop, to: toStop, row });
      }
    }
    if (!legs.length) return null;

    // Greedy look-ahead collapsing: if leg i's full route passes within 600m of a much later leg j,
    // skip all redundant intermediate cell-hopping legs (i+1 .. j-1)!
    const collapsed: StitchedLeg[] = [];
    for (let i = 0; i < legs.length; ) {
      const cur = legs[i];
      collapsed.push(cur);
      const stopsA = cur.row[2];
      let jumpedTo = -1;
      let jumpA = cur.to, jumpB = 0;
      const maxLook = Math.min(legs.length - 1, i + 16);
      for (let j = maxLook; j >= i + 2; j--) {
        const target = legs[j];
        const stopsB = target.row[2];
        let bestD = 650;
        let bestIa = -1, bestIb = -1;
        for (let ia = cur.from + 1; ia < stopsA.length; ia++) {
          const pa: Point = [stopsA[ia][0], stopsA[ia][1]];
          for (let ib = 0; ib < target.to; ib++) {
            const d = distanceMeters(pa, [stopsB[ib][0], stopsB[ib][1]]);
            if (d < bestD) { bestD = d; bestIa = ia; bestIb = ib; }
          }
        }
        if (bestIa >= 0) {
          jumpedTo = j;
          jumpA = bestIa;
          jumpB = bestIb;
          break;
        }
      }
      if (jumpedTo >= 0) {
        cur.to = jumpA;
        legs[jumpedTo].from = jumpB;
        i = jumpedTo;
      } else {
        i++;
      }
    }
    legs.length = 0;
    legs.push(...collapsed);

    // Snap first boarding stop closest to origin
    {
      const first = legs[0];
      const stops = first.row[2];
      let bestIdx = first.from;
      let bestD = distanceMeters(from.location, [stops[bestIdx][0], stops[bestIdx][1]]);
      for (let i = 0; i < first.to; i++) {
        const d = distanceMeters(from.location, [stops[i][0], stops[i][1]]);
        if (d < bestD) { bestD = d; bestIdx = i; }
      }
      first.from = bestIdx;
    }

    // Snap every consecutive transfer (legs[i] -> legs[i+1]) to the exact closest stop pair!
    for (let i = 0; i < legs.length - 1; i++) {
      const a = legs[i], b = legs[i + 1];
      const stopsA = a.row[2], stopsB = b.row[2];
      let bestA = a.to, bestB = b.from;
      let bestD = distanceMeters([stopsA[bestA][0], stopsA[bestA][1]], [stopsB[bestB][0], stopsB[bestB][1]]);
      // Search full downstream range of A and upstream range of B
      const aStart = a.from + 1;
      const bEnd = b.to - 1;
      for (let ia = aStart; ia < stopsA.length; ia++) {
        const pa: Point = [stopsA[ia][0], stopsA[ia][1]];
        for (let ib = 0; ib <= bEnd; ib++) {
          const d = distanceMeters(pa, [stopsB[ib][0], stopsB[ib][1]]);
          if (d < bestD) {
            bestD = d;
            bestA = ia;
            bestB = ib;
          }
        }
      }
      a.to = bestA;
      b.from = bestB;
    }

    // Snap final alighting stop closest to destination
    {
      const last = legs[legs.length - 1];
      const stops = last.row[2];
      let bestIdx = last.to;
      let bestD = distanceMeters([stops[bestIdx][0], stops[bestIdx][1]], to.location);
      for (let i = last.from + 1; i < stops.length; i++) {
        const d = distanceMeters([stops[i][0], stops[i][1]], to.location);
        if (d < bestD) { bestD = d; bestIdx = i; }
      }
      last.to = bestIdx;
    }

    // Convert to PlannerTileRide[] and verify walking budget
    const rides: PlannerTileRide[] = [];
    for (const leg of legs) {
      if (leg.from >= leg.to) continue;
      const [line, id, stops, geometry] = leg.row;
      rides.push({
        city: leg.city,
        route: leg.route,
        from: leg.from,
        to: leg.to,
        line,
        id,
        board: stops[leg.from],
        alight: stops[leg.to],
        geometry,
      });
    }
    if (!rides.length) return null;

    let totalWalk = distanceMeters(from.location, [rides[0].board[0], rides[0].board[1]]);
    for (let i = 1; i < rides.length; i++) {
      totalWalk += distanceMeters([rides[i - 1].alight[0], rides[i - 1].alight[1]], [rides[i].board[0], rides[i].board[1]]);
    }
    totalWalk += distanceMeters([rides[rides.length - 1].alight[0], rides[rides.length - 1].alight[1]], to.location);
    if (totalWalk > walkingLimit) return null;

    return rides;
  }
}
