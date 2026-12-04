import { useEffect, useMemo, useRef } from 'react';
import type { BusLine } from '../types';
import { isLineOperating } from '../utils/timeline';
import type { ExploreRouteGroup } from '../utils/cityExplore';
import type { ExploreViewMode } from './CityExplorePanel';

interface PreparedLine {
  line: BusLine;
  groupId: string;
  color: string;
  coords: Float64Array; // flat [lng0, lat0, lng1, lat1, ...]
  count: number;
  minLng: number;
  minLat: number;
  maxLng: number;
  maxLat: number;
  hasSchedule: boolean;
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

function prepareLines(lines: BusLine[], groups: ExploreRouteGroup[]): PreparedLine[] {
  const lineMeta = new Map<BusLine, { groupId: string; color: string }>();
  for (const group of groups) {
    for (const route of group.routes) {
      for (const dir of route.directions) {
        lineMeta.set(dir, { groupId: group.id, color: group.color });
      }
    }
  }
  const result: PreparedLine[] = [];
  for (const line of lines) {
    const raw = line.path;
    if (!raw || raw.length < 2) continue;
    const pairs: number[] = [];
    let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
    for (let i = 0; i < raw.length; i++) {
      const p = normalizePair(raw[i]);
      if (!p) continue;
      const [lng, lat] = p;
      pairs.push(lng, lat);
      if (lng < minLng) minLng = lng;
      if (lat < minLat) minLat = lat;
      if (lng > maxLng) maxLng = lng;
      if (lat > maxLat) maxLat = lat;
    }
    const count = pairs.length / 2;
    if (count < 2) continue;
    const meta = lineMeta.get(line) ?? { groupId: '', color: '#346DB3' };
    result.push({
      line,
      groupId: meta.groupId,
      color: meta.color,
      coords: new Float64Array(pairs),
      count,
      minLng,
      minLat,
      maxLng,
      maxLat,
      hasSchedule: isLineOperating(line, 0) !== null,
    });
  }
  return result;
}

/**
 * High-performance single-Canvas AMap.CustomLayer for City Explore mode.
 * Replaces hundreds/thousands of AMap.Polyline instances with viewport-culled,
 * zoom-decimated batched Canvas strokes so category toggling and 60fps timeline
 * scrubbing stay smooth even for megacities like Beijing.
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
  const prepared = useMemo(() => (enabled ? prepareLines(lines, groups) : []), [enabled, lines, groups]);

  const stateRef = useRef({
    prepared,
    view,
    visibleGroupIds,
    selectedLine,
    minute,
    thin,
  });
  stateRef.current = { prepared, view, visibleGroupIds, selectedLine, minute, thin };

  const repaintRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    repaintRef.current?.();
  }, [prepared, view, visibleGroupIds, selectedLine, minute, thin]);

  useEffect(() => {
    const AMap = (window as any).AMap;
    if (!map || !enabled || !AMap?.CustomLayer) return;

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let frame = 0;
    let disposed = false;

    const drawPolylineBatch = (items: PreparedLine[], step: number) => {
      ctx.beginPath();
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const coords = item.coords;
        const count = item.count;
        const first = map.lngLatToContainer([coords[0], coords[1]]);
        if (!first) continue;
        ctx.moveTo(first.x, first.y);
        for (let idx = step; idx < count - 1; idx += step) {
          const px = map.lngLatToContainer([coords[idx * 2], coords[idx * 2 + 1]]);
          if (px) ctx.lineTo(px.x, px.y);
        }
        const last = map.lngLatToContainer([coords[(count - 1) * 2], coords[(count - 1) * 2 + 1]]);
        if (last) ctx.lineTo(last.x, last.y);
      }
      ctx.stroke();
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

      const { prepared: items, view: mode, visibleGroupIds: visible, selectedLine: selected, minute: curMin, thin: isThin } = stateRef.current;
      if (!items.length) return;

      const bounds = map.getBounds?.();
      const sw = bounds?.getSouthWest?.();
      const ne = bounds?.getNorthEast?.();
      const viewMinLng = sw ? sw.lng - 0.01 : -180;
      const viewMinLat = sw ? sw.lat - 0.01 : -90;
      const viewMaxLng = ne ? ne.lng + 0.01 : 180;
      const viewMaxLat = ne ? ne.lat + 0.01 : 90;

      const zoom = map.getZoom?.() ?? 11;
      // Zoom-adaptive vertex decimation: crisp at every scale while cutting 70%+ vertex work at city zoom
      const step = zoom >= 14.5 ? 1 : zoom >= 12.5 ? 2 : zoom >= 10.8 ? 4 : 7;
      const baseWidth = zoom >= 13.5 ? (isThin ? 2.2 : 3.2) : zoom >= 11.5 ? (isThin ? 1.6 : 2.3) : (isThin ? 1.1 : 1.6);

      // Viewport culling
      const inView: PreparedLine[] = [];
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (it.maxLng < viewMinLng || it.minLng > viewMaxLng || it.maxLat < viewMinLat || it.minLat > viewMaxLat) continue;
        inView.push(it);
      }
      if (!inView.length) return;

      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (mode === 'overview') {
        ctx.strokeStyle = '#346DB3';
        ctx.lineWidth = baseWidth;
        ctx.globalAlpha = 0.78;
        drawPolylineBatch(inView, step);
        return;
      }

      if (mode === 'routes') {
        const byColor = new Map<string, PreparedLine[]>();
        for (let i = 0; i < inView.length; i++) {
          const it = inView[i];
          if (!visible.has(it.groupId)) continue;
          let bucket = byColor.get(it.color);
          if (!bucket) {
            bucket = [];
            byColor.set(it.color, bucket);
          }
          bucket.push(it);
        }
        const dimmed = Boolean(selected);
        ctx.lineWidth = dimmed ? Math.max(1.2, baseWidth * 0.85) : baseWidth;
        ctx.globalAlpha = dimmed ? 0.16 : 0.84;
        for (const [color, bucket] of byColor) {
          ctx.strokeStyle = color;
          drawPolylineBatch(bucket, step);
        }
        return;
      }

      if (mode === 'timeline') {
        const active: PreparedLine[] = [];
        const inactive: PreparedLine[] = [];
        for (let i = 0; i < inView.length; i++) {
          const it = inView[i];
          if (it.hasSchedule && isLineOperating(it.line, curMin) === true) active.push(it);
          else inactive.push(it);
        }
        if (inactive.length) {
          ctx.strokeStyle = '#94a3b8';
          ctx.lineWidth = Math.max(1, baseWidth * 0.75);
          ctx.globalAlpha = 0.14;
          drawPolylineBatch(inactive, step);
        }
        if (active.length) {
          ctx.strokeStyle = '#346DB3';
          ctx.lineWidth = baseWidth;
          ctx.globalAlpha = 0.88;
          drawPolylineBatch(active, step);
        }
      }
    };

    const scheduleRender = () => {
      if (disposed || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        renderNow();
      });
    };

    repaintRef.current = scheduleRender;

    const layer = new AMap.CustomLayer(canvas, {
      zIndex: 30,
      zooms: [2, 30],
      alwaysRender: false,
    });
    layer.render = renderNow;
    map.add(layer);
    scheduleRender();

    const onViewChange = () => scheduleRender();
    map.on('mapmove', onViewChange);
    map.on('zoomchange', onViewChange);
    map.on('resize', onViewChange);

    return () => {
      disposed = true;
      if (frame) cancelAnimationFrame(frame);
      repaintRef.current = null;
      try {
        map.off('mapmove', onViewChange);
        map.off('zoomchange', onViewChange);
        map.off('resize', onViewChange);
        map.remove(layer);
      } catch {}
    };
  }, [map, enabled]);

  return null;
}
