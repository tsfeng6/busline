import { useEffect, type Dispatch, type RefObject, type SetStateAction } from 'react';
import type { ViewportRoute } from '../../components/ViewportTransitLayer';
import type { BusLine } from '../../types';
import { lazyTimelineRoute } from '../../utils/lazyTimelineRoute';
import type { Point } from '../../utils/localTransit';
import { getLatLng } from '../../utils/mapGeometry';
import { RouteRenderIndex } from '../../utils/routeRenderIndex';
import { isLineOperating, updateTimelineVisibility, type TimelineOverlayEntry } from '../../utils/timeline';

interface MapClick {
  lnglat?: { getLng(): number; getLat(): number };
}

interface TimelineMap {
  on(event: string, handler: (event: MapClick) => void): void;
  off(event: string, handler: (event: MapClick) => void): void;
  getBounds(): {
    getSouthWest(): { lng: number; lat: number };
    getNorthEast(): { lng: number; lat: number };
  } | null;
}

interface VisibilityLayer {
  show(): void;
  hide(): void;
}

interface TimelineMapOptions {
  mapRef: RefObject<TimelineMap | null>;
  mapInstance: TimelineMap | null;
  lineGroupRef: RefObject<VisibilityLayer | null>;
  markerGroupRef: RefObject<VisibilityLayer | null>;
  mapClickHandlerRef: RefObject<((event: MapClick) => void) | null>;
  timelineOverlaysRef: RefObject<TimelineOverlayEntry[]>;
  timelineMinuteRef: RefObject<number>;
  showTimeline: boolean;
  tiledTimeline: boolean;
  timelineLines: BusLine[];
  timelinePlaying: boolean;
  timelineMinute: number;
  lineThickness: string;
  routesAt: (point: Point) => ViewportRoute[];
  selectRoad: (point: Point, names: string[], routes?: ViewportRoute[]) => void;
  pickPlannerStop: (point: Point, map: TimelineMap) => boolean;
  setTimelineMinute: Dispatch<SetStateAction<number>>;
  setTimelinePlaying: Dispatch<SetStateAction<boolean>>;
  setTimelineLines: Dispatch<SetStateAction<BusLine[]>>;
}

function windowMapSdk() {
  return (window as Window & { AMap?: { Polyline: unknown } }).AMap;
}

export function useTimelineMap({
  mapRef, mapInstance, lineGroupRef, markerGroupRef, mapClickHandlerRef, timelineOverlaysRef,
  timelineMinuteRef, showTimeline, tiledTimeline, timelineLines, timelinePlaying, timelineMinute,
  lineThickness, routesAt, selectRoad, pickPlannerStop, setTimelineMinute, setTimelinePlaying, setTimelineLines,
}: TimelineMapOptions) {
  useEffect(() => {
    if (!showTimeline || !mapRef.current || !windowMapSdk()) return;
    const map = mapRef.current;
    lineGroupRef.current?.hide();
    markerGroupRef.current?.hide();
    const oldClick = mapClickHandlerRef.current;
    if (oldClick) map.off('click', oldClick);
    return () => {
      lineGroupRef.current?.show();
      markerGroupRef.current?.show();
      if (oldClick) map.on('click', oldClick);
    };
  }, [showTimeline]);

  useEffect(() => {
    if (!showTimeline || !mapInstance || !windowMapSdk()) return;
    const map = mapInstance;
    const AMap = windowMapSdk();
    if (tiledTimeline) {
      const selectTileRoad = (event: MapClick) => {
        if (!event?.lnglat) return;
        const point = getLatLng(event.lnglat);
        const routes = routesAt(point);
        if (!routes.some(route => isLineOperating(route, timelineMinuteRef.current) === true)) return;
        selectRoad(point, routes.map(route => route.name), routes);
      };
      map.on('click', selectTileRoad);
      return () => { map.off('click', selectTileRoad); };
    }
    const indexedRoutes = timelineLines.filter(line => line.path?.length > 1).map(line => {
      const path = line.path.map(getLatLng);
      return { name: line.name, path, displayPath: path };
    });
    const routeIndex = new RouteRenderIndex(indexedRoutes);
    const linesByName = new Map(timelineLines.map(line => [line.name, line]));
    const selectTimelineRoad = (event?: MapClick) => {
      const lnglat = event?.lnglat;
      if (!lnglat) return;
      const point: [number, number] = [lnglat.getLng(), lnglat.getLat()];
      if (pickPlannerStop(point, map)) return;
      const names = [...new Set(routeIndex.query(point, 0.00018).flatMap(hit => [...hit.lines]))];
      if (!names.length) return;
      selectRoad(point, names);
    };
    const entries = new Map<string, TimelineOverlayEntry & { overlay: ReturnType<typeof lazyTimelineRoute> }>();
    let frame = 0;
    const updateViewport = () => {
      if (frame) cancelAnimationFrame(frame);
      const bounds = map.getBounds();
      if (!bounds) return;
      const sw = bounds.getSouthWest(), ne = bounds.getNorthEast();
      const lngPad = (ne.lng - sw.lng) * .08, latPad = (ne.lat - sw.lat) * .08;
      const paths = routeIndex.visiblePaths({
        minLng: sw.lng - lngPad, maxLng: ne.lng + lngPad,
        minLat: sw.lat - latPad, maxLat: ne.lat + latPad,
      });
      // One SDK object can draw every visible direction with the same hours
      // and color. Keep individual paths in the road index for hit testing.
      const groups = new Map<string, { line: BusLine; segments: [number, number][][] }>();
      for (const [name, segments] of paths) {
        const line = linesByName.get(name)!;
        const key = JSON.stringify([line.stime, line.etime, !!line.isUserSubmitted]);
        const group = groups.get(key);
        if (group) segments.forEach(segment => group.segments.push(segment));
        else groups.set(key, { line, segments });
      }
      for (const [name, entry] of entries) {
        if (groups.has(name)) continue;
        entry.overlay.destroy();
        entries.delete(name);
      }
      const pending = groups.entries();
      const addVisible = () => {
        frame = 0;
        const deadline = performance.now() + 8;
        for (let next = pending.next(); !next.done; next = pending.next()) {
          const [name, { line, segments }] = next.value;
          let entry = entries.get(name);
          if (!entry) {
            const overlay = lazyTimelineRoute(map, AMap, {
              strokeColor: line.suspended ? '#94a3b8' : line.isUserSubmitted ? '#BA55D3' : '#346DB3',
              strokeWeight: lineThickness === 'thin' ? 3 : 6,
              strokeOpacity: 0.9, lineJoin: 'round', lineCap: 'round',
              isOutline: true, outlineColor: '#ffffff',
              borderWeight: lineThickness === 'thin' ? 0.5 : 1.5,
              zIndex: 55, bubble: true,
            }, selectTimelineRoad);
            const visible = isLineOperating(line, timelineMinuteRef.current) === true;
            if (!visible) overlay.hide();
            entry = { line, overlay, visible };
            entries.set(name, entry);
          }
          entry.overlay.setPaths(segments);
          if (performance.now() >= deadline) {
            frame = requestAnimationFrame(addVisible);
            break;
          }
        }
        timelineOverlaysRef.current = [...entries.values()];
      };
      frame = requestAnimationFrame(addVisible);
    };
    const events = ['moveend', 'zoomend', 'resize'];
    events.forEach(event => map.on(event, updateViewport));
    updateViewport();
    return () => {
      cancelAnimationFrame(frame);
      events.forEach(event => map.off(event, updateViewport));
      entries.forEach(entry => entry.overlay.destroy());
      timelineOverlaysRef.current = [];
    };
  }, [showTimeline, tiledTimeline, timelineLines, mapInstance, lineThickness]);

  useEffect(() => {
    if (showTimeline && !tiledTimeline) updateTimelineVisibility(timelineOverlaysRef.current, timelineMinute);
  }, [showTimeline, tiledTimeline, timelineMinute]);

  useEffect(() => {
    if (!showTimeline || !timelinePlaying) return;
    const timer = window.setInterval(() => {
      setTimelineMinute(minute => minute >= 1439 ? 0 : (Math.round(minute * 3) + 1) / 3);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [showTimeline, timelinePlaying]);

  useEffect(() => {
    if (!showTimeline) {
      setTimelinePlaying(false);
      setTimelineLines(previous => previous.length ? [] : previous);
    }
  }, [showTimeline]);
}
