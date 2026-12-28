import { useCallback, useEffect, useRef, type RefObject } from 'react';
import type { BusLine } from '../../types';
import type { AMapMap } from '../../types/amap';
import { getLatLng } from '../../utils/mapGeometry';
import { routeEditRequest } from '../../utils/routeEditClient';

export type RouteHoverTarget = {
  city?: string;
  id?: string;
  name: string;
  line?: BusLine;
};

export function useRouteHoverPreview(
  mapInstance: AMapMap | null,
  fetchedLinesCache: RefObject<Map<string, BusLine>>,
) {
  const overlaysRef = useRef<any[]>([]);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const activeKeyRef = useRef<string | null>(null);
  const localCacheRef = useRef(new Map<string, BusLine>());

  const removeOverlays = useCallback(() => {
    const overlays = overlaysRef.current;
    if (!overlays.length) return;
    overlaysRef.current = [];
    if (mapInstance) {
      try {
        mapInstance.remove(overlays);
      } catch {
        for (const o of overlays) {
          try {
            o.setMap?.(null);
          } catch {}
        }
      }
    }
  }, [mapInstance]);

  const drawPreview = useCallback(
    (line: BusLine) => {
      const AMap = window.AMap;
      if (!mapInstance || !AMap?.Polyline || !line.path?.length || line.path.length < 2) return;
      const coords = line.path.map((p) => getLatLng(p)).filter((p): p is [number, number] => Boolean(p));
      if (coords.length < 2) return;
      removeOverlays();
      const casing = new AMap.Polyline({
        path: coords,
        strokeColor: '#ffffff',
        strokeWeight: 9,
        strokeOpacity: 0.92,
        lineJoin: 'round',
        lineCap: 'round',
        zIndex: 42,
        bubble: true,
        clickable: false,
      });
      const stroke = new AMap.Polyline({
        path: coords,
        strokeColor: '#2563EB',
        strokeWeight: 5,
        strokeOpacity: 0.98,
        lineJoin: 'round',
        lineCap: 'round',
        zIndex: 43,
        bubble: true,
        clickable: false,
      });
      const created: any[] = [casing, stroke];
      if (AMap.CircleMarker) {
        const start = coords[0];
        const end = coords[coords.length - 1];
        created.push(
          new AMap.CircleMarker({
            center: start,
            radius: 5,
            fillColor: '#059669',
            fillOpacity: 1,
            strokeColor: '#ffffff',
            strokeWeight: 2,
            zIndex: 44,
            bubble: true,
            clickable: false,
          }),
          new AMap.CircleMarker({
            center: end,
            radius: 5,
            fillColor: '#e11d48',
            fillOpacity: 1,
            strokeColor: '#ffffff',
            strokeWeight: 2,
            zIndex: 44,
            bubble: true,
            clickable: false,
          }),
        );
      }
      overlaysRef.current = created;
      mapInstance.add(created);
    },
    [mapInstance, removeOverlays],
  );

  const clearHoverRoute = useCallback(() => {
    activeKeyRef.current = null;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    abortRef.current?.abort();
    abortRef.current = null;
    removeOverlays();
  }, [removeOverlays]);

  const previewHoverRoute = useCallback(
    (target: RouteHoverTarget) => {
      if (!mapInstance) return;
      const key = `${target.city || ''}\0${target.id || ''}\0${target.name}`;
      if (activeKeyRef.current === key) return;
      clearHoverRoute();
      activeKeyRef.current = key;

      const immediate =
        (target.line?.path?.length && target.line.path.length >= 2 ? target.line : undefined) ||
        localCacheRef.current.get(key) ||
        (fetchedLinesCache.current.get(target.name)?.path?.length ? fetchedLinesCache.current.get(target.name) : undefined);

      if (immediate) {
        drawPreview(immediate);
        return;
      }

      if (!target.city) return;
      timerRef.current = setTimeout(() => {
        if (activeKeyRef.current !== key) return;
        const controller = new AbortController();
        abortRef.current = controller;
        const query = new URLSearchParams({ city: target.city!, name: target.name });
        if (target.id) query.set('id', target.id);
        routeEditRequest<{ line: BusLine }>('/search/line?' + query, undefined, controller.signal)
          .then(({ line }) => {
            if (controller.signal.aborted || activeKeyRef.current !== key) return;
            if (line?.path?.length >= 2) {
              localCacheRef.current.set(key, line);
              if (!fetchedLinesCache.current.has(target.name)) {
                fetchedLinesCache.current.set(target.name, line);
              }
              drawPreview(line);
            }
          })
          .catch(() => {});
      }, 90);
    },
    [clearHoverRoute, drawPreview, fetchedLinesCache, mapInstance],
  );

  useEffect(() => () => clearHoverRoute(), [clearHoverRoute]);

  return { previewHoverRoute, clearHoverRoute };
}
