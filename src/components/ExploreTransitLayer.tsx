import { useEffect, useMemo, useRef } from 'react';
import type { BusLine } from '../types';
import { isLineOperating } from '../utils/timeline';
import { flattenLeafGroups, type ExploreRouteGroup } from '../utils/cityExplore';
import type { ExploreViewMode } from './CityExplorePanel';

const WORLD_EXTENT = 65536;
const DEG2RAD = Math.PI / 180;
// Keep each Path2D modest so Chrome/macOS Skia never drops oversized single paths
const LINES_PER_PATH = 64;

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

  nextTarget(): Path2D {
    if (!this.current || this.count >= LINES_PER_PATH) {
      this.current = new Path2D();
      this.paths.push(this.current);
      this.count = 0;
    }
    this.count++;
    return this.current;
  }

  addPath(path: Path2D) {
    this.nextTarget().addPath(path);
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
  groupPaths: { id: string; color: string; paths: Path2D[] }[];
  timelineLines: { line: BusLine; path: Path2D; hasSchedule: boolean }[];
}

function appendLineToPath(target: Path2D, raw: any[], originMx: number, originMy: number) {
  let started = false;
  let lastX = 0;
  let lastY = 0;
  const len = raw.length;
  const minDeltaSq = 0.000225;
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

  const refLng0 = minLng;
  const refLat0 = maxLat;
  const refLng1 = Math.abs(maxLng - minLng) > 0.05 ? maxLng : minLng + 0.1;
  const refLat1 = Math.abs(maxLat - minLat) > 0.05 ? minLat : maxLat - 0.1;
  const refMx0 = toMercatorX(refLng0);
  const refMy0 = toMercatorY(refLat0);
  const refMx1 = toMercatorX(refLng1);
  const refMy1 = toMercatorY(refLat1);

  const overviewBatcher = new PathBatcher();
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

  const timelineLines: { line: BusLine; path: Path2D; hasSchedule: boolean }[] = [];
  for (const line of lines) {
    const raw = line.path;
    if (!raw || raw.length < 2) continue;
    const linePath = new Path2D();
    appendLineToPath(linePath, raw, refMx0, refMy0);
    overviewBatcher.addPath(linePath);
    const gids = lineGroupIds.get(line);
    if (gids) {
      for (const gid of gids) {
        const entry = groupBatchers.get(gid);
        if (entry) entry.batcher.addPath(linePath);
      }
    }
    timelineLines.push({ line, path: linePath, hasSchedule: isLineOperating(line, 0) !== null });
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
    groupPaths: [...groupBatchers.values()].map(g => ({ id: g.id, color: g.color, paths: g.batcher.paths })),
    timelineLines,
  };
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

  const repaintRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    repaintRef.current?.();
  }, [geometry, view, visibleGroupIds, selectedLine, timelineBucket, thin]);

  useEffect(() => {
    const AMap = (window as any).AMap;
    if (!map || !enabled || !AMap?.CustomLayer) return;

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let disposed = false;

    const getTimelinePaths = (geom: PreparedCityGeometry, bucket: number) => {
      const cached = timelineCacheRef.current.get(bucket);
      if (cached) return cached;
      const activeBatcher = new PathBatcher();
      const inactiveBatcher = new PathBatcher();
      for (let i = 0; i < geom.timelineLines.length; i++) {
        const item = geom.timelineLines[i];
        if (item.hasSchedule && isLineOperating(item.line, bucket) === true) {
          activeBatcher.addPath(item.path);
        } else {
          inactiveBatcher.addPath(item.path);
        }
      }
      if (timelineCacheRef.current.size > 48) timelineCacheRef.current.clear();
      const pair = { active: activeBatcher.paths, inactive: inactiveBatcher.paths };
      timelineCacheRef.current.set(bucket, pair);
      return pair;
    };

    const strokePaths = (paths: Path2D[]) => {
      for (let i = 0; i < paths.length; i++) ctx.stroke(paths[i]);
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

      const { geometry: geom, view: mode, visibleGroupIds: visible, selectedLine: selected, timelineBucket: bucket, thin: isThin } = stateRef.current;
      if (!geom) return;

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
      const scale = Math.hypot(a, b);
      if (!Number.isFinite(scale) || scale <= 0) return;

      const zoom = map.getZoom?.() ?? 11;
      const screenWidth = zoom >= 13.5 ? (isThin ? 2.2 : 3.2) : zoom >= 11.5 ? (isThin ? 1.6 : 2.3) : (isThin ? 1.1 : 1.6);

      ctx.save();
      ctx.transform(a, b, c, d, origin.x, origin.y);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (mode === 'overview') {
        ctx.strokeStyle = '#346DB3';
        ctx.lineWidth = screenWidth / scale;
        ctx.globalAlpha = 0.8;
        strokePaths(geom.overviewPaths);
      } else if (mode === 'routes') {
        const dimmed = Boolean(selected);
        ctx.lineWidth = (dimmed ? Math.max(1.2, screenWidth * 0.85) : screenWidth) / scale;
        ctx.globalAlpha = dimmed ? 0.16 : 0.84;
        for (let i = 0; i < geom.groupPaths.length; i++) {
          const g = geom.groupPaths[i];
          if (!visible.has(g.id)) continue;
          ctx.strokeStyle = g.color;
          strokePaths(g.paths);
        }
      } else if (mode === 'timeline') {
        const { active, inactive } = getTimelinePaths(geom, bucket);
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = Math.max(1, screenWidth * 0.75) / scale;
        ctx.globalAlpha = 0.14;
        strokePaths(inactive);

        ctx.strokeStyle = '#346DB3';
        ctx.lineWidth = screenWidth / scale;
        ctx.globalAlpha = 0.88;
        strokePaths(active);
      }

      ctx.restore();
    };

    repaintRef.current = renderNow;

    const layer = new AMap.CustomLayer(canvas, {
      zIndex: 30,
      zooms: [2, 30],
      alwaysRender: true,
    });
    layer.render = renderNow;
    map.add(layer);
    renderNow();

    return () => {
      disposed = true;
      repaintRef.current = null;
      try {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        canvas.width = 0;
        canvas.height = 0;
        layer.hide?.();
        layer.setMap?.(null);
        map.remove(layer);
        canvas.remove();
      } catch {}
    };
  }, [map, enabled]);

  return null;
}
