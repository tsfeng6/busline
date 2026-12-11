import type { RefObject } from 'react';
import type { BusLine } from '../../types';
import type { PlannerPoint } from '../../utils/busPlanner';
import { TRANSIT_STOP_RADIUS } from '../../utils/cityOverview';
import { lazyStopMarker } from '../../utils/lazyStopMarker';
import type { Point } from '../../utils/localTransit';
import { getLatLng, projectMapPointToSegment, squaredMapDistance } from '../../utils/mapGeometry';
import { getOperatingHours } from '../../utils/operatingHours';
import type { LatLngPoint } from '../../utils/routeDrawingGraph';
import { orientPublishedRoute } from '../../utils/routeDirectionOrder';

type HighlightLine = BusLine & { buslineOnly?: boolean };
type HighlightStop = { name: string; location: LatLngPoint };
type HighlightStopDetails = { name: string; address?: string; lines: string[]; city: string };
type HighlightPolyline = { on(event: 'click', callback: (event: { lnglat: { getLng(): number; getLat(): number } }) => void): void };
type HighlightSdk = {
  Polyline: new (options: Record<string, unknown>) => HighlightPolyline;
  GeometryUtil?: { distance(a: Point, b: Point): number };
};
type HighlightMap = { setFitView(overlay: HighlightPolyline | HighlightPolyline[], immediately?: boolean, padding?: number[]): void };
type HighlightGroup = { addOverlay(overlay: HighlightPolyline): void; removeOverlay(overlay: HighlightPolyline): void };

type HighlightOptions = {
  currentCity: string;
  lineThickness: 'thick' | 'thin';
  lineGroupRef: RefObject<HighlightGroup | null>;
  markerGroupRef: RefObject<object | null>;
  activeBusLinePolylineRef: RefObject<HighlightPolyline | null>;
  allMapStopsRef: RefObject<Map<string, HighlightStop & { lines: string[]; city: string }>>;
  stopCountCacheRef: RefObject<Map<string, number>>;
  activeRawMarkersRef: RefObject<ReturnType<typeof lazyStopMarker>[]>;
  isMinigameActiveRef: RefObject<boolean>;
  plannerMapModeRef: RefObject<boolean>;
  getRandomPastelColor: () => string;
  getStopColor: (count: number, color: string) => string;
  handlePlannerMapClick: (point: Point, map: HighlightMap) => boolean;
  selectPlannerStop: (station: PlannerPoint, lines: readonly string[]) => boolean;
  syncStopMarkersToMap: (map: HighlightMap, sdk: HighlightSdk) => void;
  loadStopDetails: (name: string, location: Point, city: string, published?: BusLine) => Promise<HighlightStopDetails | null>;
  loadingDetails: () => string;
  onCache: (line: BusLine, path: Point[]) => void;
  onDisplayed: (name: string, clear: boolean) => void;
  onActivate: (line: HighlightLine) => void;
  onSegment: (point: Point, city: string, name: string) => void;
  onStop: (stop: HighlightStopDetails, point?: Point) => void;
};

export function createRouteHighlight({
  currentCity, lineThickness, lineGroupRef, markerGroupRef, activeBusLinePolylineRef, allMapStopsRef,
  stopCountCacheRef, activeRawMarkersRef, isMinigameActiveRef, plannerMapModeRef, getRandomPastelColor, getStopColor,
  handlePlannerMapClick, selectPlannerStop, syncStopMarkersToMap, loadStopDetails, loadingDetails, onCache,
  onDisplayed, onActivate, onSegment, onStop,
}: HighlightOptions) {
  return (line: HighlightLine, AMap: HighlightSdk, map: HighlightMap, clear = true, showMarkers = true, shouldFitView = true, color?: string) => {
    const lineCity = line.city || currentCity;
    const normalizedPath = line.path.map((p: Point | LatLngPoint): Point => Array.isArray(p) ? p : [p.lng, p.lat]);
    if (!line.isUserSubmitted) line = orientPublishedRoute({ ...line, path: normalizedPath });
    const path = line.isUserSubmitted ? normalizedPath : line.path;
    if (!line.isUserSubmitted) {
      line = { ...line, city: (typeof line.city === 'string' && line.city.trim()) || currentCity, ...getOperatingHours(line) };
      onCache(line, path);
    }
    onDisplayed(line.name, clear);
    let polylineObj: HighlightPolyline | null = null;

    const displayPaths = [path];

    if (lineGroupRef.current) {
      if (clear) {
        // If there was an active single line polyline, remove it first
        if (activeBusLinePolylineRef.current) {
          lineGroupRef.current.removeOverlay(activeBusLinePolylineRef.current);
          activeBusLinePolylineRef.current = null;
        }
      }

      let polyline: HighlightPolyline | null = null;
      if (displayPaths.length > 0) {
        polyline = new AMap.Polyline({
          path: displayPaths,
          strokeColor: line.suspended ? '#94a3b8' : (color ?? (line.isUserSubmitted ? '#BA55D3' : (clear ? '#EA580C' : getRandomPastelColor()))),
          strokeWeight: lineThickness === 'thin' ? 2.5 : 5,
          strokeOpacity: clear ? 0.95 : 0.8,
          lineJoin: 'round',
          lineCap: 'round',
          isOutline: true,
          outlineColor: '#ffffff',
          borderWeight: lineThickness === 'thin' ? 0.5 : 1.5,
          zIndex: 55
        });
        polylineObj = polyline;
        if (clear) {
          onActivate(line);
          activeBusLinePolylineRef.current = polyline;
          polyline.on('click', e => {
            const clickLngLat: Point = [e.lnglat.getLng(), e.lnglat.getLat()];
            if (handlePlannerMapClick(clickLngLat as Point, map)) return;


            const GeometryUtil = (window as Window & { AMap?: HighlightSdk }).AMap?.GeometryUtil;
            if (!GeometryUtil) return;

            // Map stops to path indices
            const stopIndices = (line.via_stops as HighlightStop[] || []).map(stop => {
              let minDist = Infinity;
              let minIdx = 0;
              for (let i = 0; i < path.length; i++) {
                const d = GeometryUtil.distance(
                  [stop.location.lng, stop.location.lat],
                  path[i]
                );
                if (d < minDist) {
                  minDist = d;
                  minIdx = i;
                }
              }
              return minIdx;
            });

            // Ensure stopIndices are strictly monotonically increasing to avoid overlapping
            for (let i = 1; i < stopIndices.length; i++) {
              if (stopIndices[i] <= stopIndices[i - 1]) {
                stopIndices[i] = stopIndices[i - 1] + 1;
              }
            }

            // Find the exact snapped projection on the polyline segments
            let bestProjected = clickLngLat as [number, number];
            let bestDistSq = Infinity;
            let bestSegIdx = 0;

            for (let i = 0; i < path.length - 1; i++) {
              const segStart = path[i];
              const segEnd = path[i+1];
              const proj = projectMapPointToSegment(clickLngLat as [number, number], segStart as [number, number], segEnd as [number, number]);
              const dSq = squaredMapDistance(clickLngLat as [number, number], proj);
              if (dSq < bestDistSq) {
                bestDistSq = dSq;
                bestProjected = proj;
                bestSegIdx = i;
              }
            }

            const clickMinIdx = bestSegIdx;

            // Find surrounding stops
            let prevStopIdx = 0;
            for (let i = 0; i < stopIndices.length - 1; i++) {
              if (clickMinIdx >= stopIndices[i] && clickMinIdx <= stopIndices[i+1]) {
                prevStopIdx = i;
                break;
              }
            }
            if (clickMinIdx > stopIndices[stopIndices.length - 1]) prevStopIdx = stopIndices.length - 2;

            let nextStopIdx = prevStopIdx + 1;
            if (nextStopIdx >= line.via_stops.length) nextStopIdx = line.via_stops.length - 1;

            onSegment(bestProjected, lineCity, `${line.via_stops[prevStopIdx].name} - ${line.via_stops[nextStopIdx].name}`);
          });
        }
        lineGroupRef.current.addOverlay(polyline);
      } else {
        if (clear) {
          onActivate(line);
          activeBusLinePolylineRef.current = null;
        }
      }
    }

    if (markerGroupRef.current && showMarkers) {
      if (clear) {
        allMapStopsRef.current.clear();
      }
      const markers = (line.via_stops as HighlightStop[] || []).map(stop => {
        const count = stopCountCacheRef.current.get(`${stop.location.lng},${stop.location.lat}`) || 0;
        const stopKey = `${stop.location.lng},${stop.location.lat}`;
        allMapStopsRef.current.set(stopKey, {
          name: stop.name,
          location: stop.location,
          lines: [line.name],
          city: lineCity
        });

        const marker = lazyStopMarker(AMap, {
          center: [stop.location.lng, stop.location.lat],
          radius: TRANSIT_STOP_RADIUS,
          fillColor: getStopColor(count, '#3b82f6'),
          strokeColor: '#fff',
          strokeWeight: 1.5,
          bubble: false,
          zIndex: 60,
          cursor: 'pointer',
          extData: { key: `${stop.location.lng},${stop.location.lat}`, type: 'busLineStop' }
        });
        marker.on('click', async () => {
          if (isMinigameActiveRef.current) return;
          const stopLatLng = getLatLng(stop.location);
          if (selectPlannerStop({ city: lineCity, name: stop.name, location: stopLatLng }, [line.name]) || handlePlannerMapClick(stopLatLng, map)) return;

          onStop({ name: stop.name, address: loadingDetails(), lines: [], city: lineCity }, stopLatLng);

          // Fetch full details to show all lines
          const details = await loadStopDetails(stop.name, stopLatLng, lineCity, line.buslineOnly ? line : undefined);
          if (plannerMapModeRef.current) return;
          if (details) {
            onStop({ ...details, city: lineCity });
          } else {
             onStop({
               name: stop.name,
               address: '',
               lines: [line.name.split('(')[0]], // Fallback to current line if data missing
               city: lineCity
             });
          }
        });
        return marker;
      });
      activeRawMarkersRef.current = markers;
      syncStopMarkersToMap(map, AMap);
    }
    if (shouldFitView && polylineObj) {
      if (window.innerWidth < 768) map.setFitView([polylineObj], false, [44, 24, 240, 24]);
      else map.setFitView(polylineObj);
    }

  };
}
