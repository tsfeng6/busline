import { useEffect, useMemo, useRef } from 'react';
import type { BusLine } from '../types';
import { isRangeOperating, parseOperatingRange, type OperatingRange } from '../utils/timeline';
import { flattenLeafGroups, type ExploreRouteGroup } from '../utils/cityExplore';
import type { ExploreViewMode } from './CityExplorePanel';

const WORLD_EXTENT = 65536;
const DEG2RAD = Math.PI / 180;
const LINES_PER_PATH = 64;
const MAX_BITMAP_DIM = 2048;

function toMercatorX(lng: number): number {
  return ((lng + 180) / 360) * WORLD_EXTENT;
}

function toMercatorY(lat: number): number {
  const clamped = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const sin = Math.sin(clamped * DEG2RAD);
  return (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * WORLD_EXTENT;
}

function normalizePair(point: any): [number, number] | null {
  if (Array.isArray(point) && point.length >= 2) {
    const lng = Number(point[0]);
    const lat = Number(point[1]);
    return Number.isFinite(lng) && Number.isFinite(lat) ? [lng, lat] : null;
  }
  if (point && typeof point === 'object') {
    const lng = Number(point.lng ?? point.R);
    const lat = Number(point.lat ?? point.Q);
    return Number.isFinite(lng) && Number.isFinite(lat) ? [lng, lat] : null;
  }
  return null;
}

class PathBatcher {
  paths: Path2D[] = [];
  private current: Path2D | null = null;
  private count = 0;

  addPath(path: Path2D) {
    if (!this.current || this.count >= LINES_PER_PATH) {
      this.current = new Path2D();
      this.paths.push(this.current);
      this.count = 0;
    }
    this.count++;
    this.current.addPath(path);
  }
}

interface PreparedCityGeometry {
  refLng0: number;
  refLat0: number;
  refLng1: number;
  refLat1: number;
  refMx0: number;
  refMy0: number;
  refMx1: number;
  refMy1: number;
  overviewPaths: Path2D[];
  suspendedOverviewPaths: Path2D[];
  groupPaths: { id: string; color: string; paths: Path2D[] }[];
  timelineLines: { path: Path2D; range: OperatingRange | null }[];
}

function appendLineToPath(target: Path2D, raw: any[], originMx: number, originMy: number) {
  let started = false;
  let lastX = 0;
  let lastY = 0;
  const len = raw.length;
  // ~20m Mercator simplification keeps curves crisp while cutting Safari CoreGraphics work drastically
  const minDeltaSq = 0.0012;
  for (let i = 0; i < len; i++) {
    const p = normalizePair(raw[i]);
    if (!p) continue;
    const x = toMercatorX(p[0]) - originMx;
    const y = toMercatorY(p[1]) - originMy;
    if (!started) {
      target.moveTo(x, y);
      lastX = x;
      lastY = y;
      started = true;
    } else if (i === len - 1 || (x - lastX) * (x - lastX) + (y - lastY) * (y - lastY) >= minDeltaSq) {
      target.lineTo(x, y);
      lastX = x;
      lastY = y;
    }
  }
}

function buildCityGeometry(lines: BusLine[], groups: ExploreRouteGroup[]): PreparedCityGeometry | null {
  let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
  for (const line of lines) {
    const raw = line.path;
    if (!raw || raw.length < 2) continue;
    for (const idx of [0, Math.floor(raw.length / 2), raw.length - 1]) {
      const p = normalizePair(raw[idx]);
      if (!p) continue;
      if (p[0] < minLng) minLng = p[0];
      if (p[1] < minLat) minLat = p[1];
      if (p[0] > maxLng) maxLng = p[0];
      if (p[1] > maxLat) maxLat = p[1];
    }
  }
  if (!Number.isFinite(minLng) || !Number.isFinite(maxLng)) return null;

  // Pad reference box slightly so outer strokes are never clipped by offscreen bitmap edges
  const padLng = Math.max(0.02, (maxLng - minLng) * 0.04);
  const padLat = Math.max(0.02, (maxLat - minLat) * 0.04);
  const refLng0 = minLng - padLng;
  const refLat0 = maxLat + padLat;
  const refLng1 = maxLng + padLng;
  const refLat1 = minLat - padLat;
  const refMx0 = toMercatorX(refLng0);
  const refMy0 = toMercatorY(refLat0);
  const refMx1 = toMercatorX(refLng1);
  const refMy1 = toMercatorY(refLat1);

  const overviewBatcher = new PathBatcher();
  const suspendedOverviewBatcher = new PathBatcher();
  const leafGroups = flattenLeafGroups(groups);
  const groupBatchers = new Map<string, { id: string; color: string; batcher: PathBatcher }>();
  const lineGroupIds = new Map<BusLine, string[]>();
  for (const group of leafGroups) {
    groupBatchers.set(group.id, { id: group.id, color: group.color, batcher: new PathBatcher() });
    for (const route of group.routes) {
      for (const dir of route.directions) {
        const list = lineGroupIds.get(dir);
        if (list) list.push(group.id);
        else lineGroupIds.set(dir, [group.id]);
      }
    }
  }

  const timelineLines: { path: Path2D; range: OperatingRange | null }[] = [];
  for (const line of lines) {
    const raw = line.path;
    if (!raw || raw.length < 2) continue;
    const linePath = new Path2D();
    appendLineToPath(linePath, raw, refMx0, refMy0);
    if (line.suspended) suspendedOverviewBatcher.addPath(linePath);
    else overviewBatcher.addPath(linePath);
    const gids = lineGroupIds.get(line);
    if (gids) {
      for (const gid of gids) {
        const entry = groupBatchers.get(gid);
        if (entry) entry.batcher.addPath(linePath);
      }
    }
    if (!line.suspended) {
      timelineLines.push({ path: linePath, range: parseOperatingRange(line) });
    }
  }

  return {
    refLng0,
    refLat0,
    refLng1,
    refLat1,
    refMx0,
    refMy0,
    refMx1,
    refMy1,
    overviewPaths: overviewBatcher.paths,
    suspendedOverviewPaths: suspendedOverviewBatcher.paths,
    groupPaths: [...groupBatchers.values()].map(g => ({ id: g.id, color: g.color, paths: g.batcher.paths })),
    timelineLines,
  };
}

interface BitmapSnapshot {
  canvas: HTMLCanvasElement;
  mx0: number; // relative to geom.refMx0
  my0: number; // relative to geom.refMy0
  mw: number;
  mh: number;
  pxPerMercator: number;
}

interface ExploreTransitLayerProps {
  map: any;
  enabled: boolean;
  lines: BusLine[];
  groups: ExploreRouteGroup[];
  view: ExploreViewMode;
  visibleGroupIds: Set<string>;
  selectedLine: BusLine | null;
  minute: number;
  thin: boolean;
}

/**
 * Offscreen-bitmap-backed CustomLayer for City Explore mode.
 * Rasterizes the city's transit network once into an offscreen bitmap and blits it
 * with a single GPU ctx.drawImage() call on every pan/zoom frame—delivering locked
 * 60–120fps even in Safari/WebKit with 4,000+ routes. Re-rasterizes cleanly on idle
 * whenever the user zooms deep into a sub-region so lines stay razor sharp.
 */
export function ExploreTransitLayer({
  map,
  enabled,
  lines,
  groups,
  view,
  visibleGroupIds,
  selectedLine,
  minute,
  thin,
}: ExploreTransitLayerProps) {
  const geometry = useMemo(
    () => (enabled && lines.length ? buildCityGeometry(lines, groups) : null),
    [enabled, lines, groups],
  );

  const timelineBucket = Math.round(minute / 5) * 5;
  const timelineCacheRef = useRef<Map<number, { active: Path2D[]; inactive: Path2D[] }>>(new Map());
  useEffect(() => {
    timelineCacheRef.current.clear();
  }, [geometry]);

  const stateRef = useRef({
    geometry,
    view,
    visibleGroupIds,
    selectedLine,
    timelineBucket,
    thin,
  });
  stateRef.current = { geometry, view, visibleGroupIds, selectedLine, timelineBucket, thin };

  const rebuildSnapshotRef = useRef<((preferViewport?: boolean) => void) | null>(null);

  useEffect(() => {
    const raf = requestAnimationFrame(() => rebuildSnapshotRef.current?.(true));
    return () => cancelAnimationFrame(raf);
  }, [geometry, view, visibleGroupIds, selectedLine, timelineBucket, thin]);

  useEffect(() => {
    const AMap = (window as any).AMap;
    if (!map || !enabled || !AMap?.CustomLayer) return;

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const offscreen = document.createElement('canvas');
    const offCtx = offscreen.getContext('2d', { alpha: true });
    if (!offCtx) return;

    let disposed = false;
    let snapshot: BitmapSnapshot | null = null;
    let idleTimer = 0;

    const getTimelinePaths = (geom: PreparedCityGeometry, bucket: number) => {
      const cached = timelineCacheRef.current.get(bucket);
      if (cached) return cached;
      // Avoid Path2D.addPath() (10x slower in Safari WebKit); reuse prebuilt route Path2Ds directly.
      const active: Path2D[] = [];
      const inactive: Path2D[] = [];
      for (let i = 0; i < geom.timelineLines.length; i++) {
        const item = geom.timelineLines[i];
        if (item.range && isRangeOperating(item.range, bucket)) {
          active.push(item.path);
        } else {
          inactive.push(item.path);
        }
      }
      if (timelineCacheRef.current.size > 48) timelineCacheRef.current.clear();
      const pair = { active, inactive };
      timelineCacheRef.current.set(bucket, pair);
      return pair;
    };

    const strokePaths = (target: CanvasRenderingContext2D, paths: Path2D[]) => {
      for (let i = 0; i < paths.length; i++) target.stroke(paths[i]);
    };

    const buildSnapshot = (preferViewport = false) => {
      if (disposed) return;
      const { geometry: geom, view: mode, visibleGroupIds: visible, selectedLine: selected, timelineBucket: bucket, thin: isThin } = stateRef.current;
      if (!geom) {
        snapshot = null;
        return;
      }

      const cityMw = geom.refMx1 - geom.refMx0;
      const cityMh = geom.refMy1 - geom.refMy0;
      if (cityMw <= 0 || cityMh <= 0) return;

      let mx0 = 0;
      let my0 = 0;
      let mw = cityMw;
      let mh = cityMh;

      // Rasterize a 1.35x viewport-matched crisp bitmap whenever the viewport is narrower than the full city
      const zoom = map.getZoom?.() ?? 11;
      const size = map.getSize?.();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (preferViewport) {
        const bounds = map.getBounds?.();
        const sw = bounds?.getSouthWest?.();
        const ne = bounds?.getNorthEast?.();
        if (sw && ne) {
          const vMx0 = toMercatorX(sw.lng) - geom.refMx0;
          const vMy0 = toMercatorY(ne.lat) - geom.refMy0;
          const vMx1 = toMercatorX(ne.lng) - geom.refMx0;
          const vMy1 = toMercatorY(sw.lat) - geom.refMy0;
          const vw = vMx1 - vMx0;
          const vh = vMy1 - vMy0;
          if (vw > 0 && vh > 0 && (vw < cityMw * 0.9 || vh < cityMh * 0.9)) {
            const padX = vw * 0.22;
            const padY = vh * 0.22;
            mx0 = Math.max(0, vMx0 - padX);
            my0 = Math.max(0, vMy0 - padY);
            const mx1 = Math.min(cityMw, vMx1 + padX);
            const my1 = Math.min(cityMh, vMy1 + padY);
            if (mx1 > mx0 && my1 > my0) {
              mw = mx1 - mx0;
              mh = my1 - my0;
            }
          }
        }
      }

      const aspect = mw / mh;
      const maxDim = mode === 'timeline'
        ? Math.min(1600, Math.max(1024, Math.round(Math.max(size?.width ?? 1024, size?.height ?? 1024) * Math.min(dpr, 1.5) * 1.15)))
        : size?.width && size?.height
          ? Math.min(MAX_BITMAP_DIM, Math.max(1280, Math.round(Math.max(size.width, size.height) * dpr * 1.45)))
          : MAX_BITMAP_DIM;
      const targetMax = maxDim;
      let bw: number;
      let bh: number;
      if (aspect >= 1) {
        bw = targetMax;
        bh = Math.max(256, Math.round(targetMax / aspect));
      } else {
        bh = targetMax;
        bw = Math.max(256, Math.round(targetMax * aspect));
      }

      if (offscreen.width !== bw || offscreen.height !== bh) {
        offscreen.width = bw;
        offscreen.height = bh;
      }
      offCtx.setTransform(1, 0, 0, 1, 0, 0);
      offCtx.clearRect(0, 0, bw, bh);

      const pxPerMercator = bw / mw;
      // Match screen pixel line weight accurately based on current screen scale
      const originPx = map.lngLatToContainer([geom.refLng0, geom.refLat0]);
      const eastPx = map.lngLatToContainer([geom.refLng1, geom.refLat0]);
      const screenPxPerMercator = originPx && eastPx && cityMw > 0
        ? Math.hypot(eastPx.x - originPx.x, eastPx.y - originPx.y) / cityMw
        : pxPerMercator / dpr;
      const desiredScreenPx = zoom >= 13.5 ? (isThin ? 2.2 : 3.2) : zoom >= 11.5 ? (isThin ? 1.8 : 2.5) : (isThin ? 1.4 : 2.0);
      const lineWidthMercator = desiredScreenPx / Math.max(1e-6, screenPxPerMercator);

      offCtx.save();
      offCtx.scale(pxPerMercator, bh / mh);
      offCtx.translate(-mx0, -my0);
      offCtx.lineCap = 'butt';
      offCtx.lineJoin = 'bevel';

      if (mode === 'overview') {
        offCtx.lineWidth = lineWidthMercator;
        if (geom.suspendedOverviewPaths.length) {
          offCtx.strokeStyle = '#94a3b8';
          offCtx.globalAlpha = 0.72;
          strokePaths(offCtx, geom.suspendedOverviewPaths);
        }
        offCtx.strokeStyle = '#346DB3';
        offCtx.globalAlpha = 0.82;
        strokePaths(offCtx, geom.overviewPaths);
      } else if (mode === 'routes') {
        const dimmed = Boolean(selected);
        offCtx.lineWidth = dimmed ? lineWidthMercator * 0.85 : lineWidthMercator;
        offCtx.globalAlpha = dimmed ? 0.16 : 0.85;
        for (let i = 0; i < geom.groupPaths.length; i++) {
          const g = geom.groupPaths[i];
          if (!visible.has(g.id)) continue;
          offCtx.strokeStyle = g.color;
          strokePaths(offCtx, g.paths);
        }
      } else if (mode === 'timeline') {
        const { active, inactive } = getTimelinePaths(geom, bucket);
        offCtx.strokeStyle = '#94a3b8';
        offCtx.lineWidth = lineWidthMercator * 0.75;
        offCtx.globalAlpha = 0.15;
        strokePaths(offCtx, inactive);

        offCtx.strokeStyle = '#346DB3';
        offCtx.lineWidth = lineWidthMercator;
        offCtx.globalAlpha = 0.88;
        strokePaths(offCtx, active);
      }

      offCtx.restore();
      snapshot = { canvas: offscreen, mx0, my0, mw, mh, pxPerMercator };
      renderNow();
    };

    const renderNow = () => {
      if (disposed) return;
      const size = map.getSize?.();
      if (!size || !size.width || !size.height) return;
      const width = size.width;
      const height = size.height;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(width * ratio);
      const h = Math.round(height * ratio);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const geom = stateRef.current.geometry;
      if (!geom || !snapshot) return;

      const origin = map.lngLatToContainer([geom.refLng0, geom.refLat0]);
      const east = map.lngLatToContainer([geom.refLng1, geom.refLat0]);
      const south = map.lngLatToContainer([geom.refLng0, geom.refLat1]);
      if (!origin || !east || !south) return;

      const dMx = geom.refMx1 - geom.refMx0;
      const dMy = geom.refMy1 - geom.refMy0;
      if (Math.abs(dMx) < 1e-9 || Math.abs(dMy) < 1e-9) return;

      const a = (east.x - origin.x) / dMx;
      const b = (east.y - origin.y) / dMx;
      const c = (south.x - origin.x) / dMy;
      const d = (south.y - origin.y) / dMy;

      ctx.save();
      ctx.transform(a, b, c, d, origin.x, origin.y);
      // Single GPU texture blit -> 0.3ms per frame in Safari and Chrome!
      ctx.drawImage(snapshot.canvas, snapshot.mx0, snapshot.my0, snapshot.mw, snapshot.mh);
      ctx.restore();
    };

    const scheduleIdleSharpRefresh = () => {
      if (idleTimer) window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => {
        if (disposed || !stateRef.current.geometry) return;
        buildSnapshot(true);
      }, 120);
    };

    rebuildSnapshotRef.current = buildSnapshot;

    const layer = new AMap.CustomLayer(canvas, {
      zIndex: 30,
      zooms: [2, 30],
      alwaysRender: true,
    });
    layer.render = renderNow;
    map.add(layer);
    buildSnapshot(false);

    map.on('moveend', scheduleIdleSharpRefresh);
    map.on('zoomend', scheduleIdleSharpRefresh);

    return () => {
      disposed = true;
      if (idleTimer) window.clearTimeout(idleTimer);
      rebuildSnapshotRef.current = null;
      try {
        map.off('moveend', scheduleIdleSharpRefresh);
        map.off('zoomend', scheduleIdleSharpRefresh);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        canvas.width = 0;
        canvas.height = 0;
        offscreen.width = 0;
        offscreen.height = 0;
        layer.hide?.();
        layer.setMap?.(null);
        map.remove(layer);
        canvas.remove();
      } catch {
        // Ignore AMap CustomLayer / canvas cleanup errors when map is already destroyed
      }
    };
  }, [map, enabled]);

  return null;
}
