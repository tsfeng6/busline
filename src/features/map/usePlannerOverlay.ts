import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { ViewportStop, ViewportTransitSelection } from '../../components/ViewportTransitLayer';
import type { AMapEvent, AMapMap, AMapOverlay } from '../../types/amap';
import { isLocalBusLine, plannerTransferMarkers, type BusPlan, type PlannerMapSelection, type PlannerPoint } from '../../utils/busPlanner';
import type { Point } from '../../utils/localTransit';
import { getLatLng } from '../../utils/mapGeometry';
import { pickPlannerMapSelection } from '../../utils/plannerMapSelection';
import { RouteRenderIndex } from '../../utils/routeRenderIndex';

export interface UsePlannerOverlayOptions {
  mapRef: MutableRefObject<AMapMap | null>;
  viewportSelectionRef: MutableRefObject<ViewportTransitSelection | null>;
  isMinigameActiveRef: MutableRefObject<boolean>;
  searchVersionRef: MutableRefObject<number>;
  onEnterPlannerMode: () => void;
}

export function usePlannerOverlay(options: UsePlannerOverlayOptions) {
  const {
    mapRef,
    viewportSelectionRef,
    isMinigameActiveRef,
    searchVersionRef,
    onEnterPlannerMode,
  } = options;

  const [showBusPlanner, setShowBusPlanner] = useState(false);
  const [plannerPreloading, setPlannerPreloading] = useState(false);
  const [plannerRouteVisible, setPlannerRouteVisible] = useState(false);
  const [plannerMapSelection, setPlannerMapSelection] = useState<PlannerMapSelection | null>(null);
  const plannerOverlaysRef = useRef<AMapOverlay[]>([]);
  const plannerMapModeRef = useRef(false);
  const plannerMapHitRef = useRef<((point: Point) => PlannerMapSelection | null) | null>(null);
  const plannerMapFocusRef = useRef<((selection: PlannerMapSelection | null) => void) | null>(null);
  const plannerSearchVersionRef = useRef(0);
  const plannerStopPickerRef = useRef<((station: PlannerPoint) => void) | null>(null);

  useEffect(() => {
    plannerMapFocusRef.current?.(plannerMapSelection);
  }, [plannerMapSelection]);

  const clearBusPlan = () => {
    if (plannerOverlaysRef.current.length) mapRef.current?.remove(plannerOverlaysRef.current);
    plannerOverlaysRef.current = [];
    plannerMapHitRef.current = null;
    plannerMapFocusRef.current = null;
    setPlannerRouteVisible(false);
    setPlannerMapSelection(null);
  };

  const setPlannerStopPicker = useCallback((handler: ((station: PlannerPoint) => void) | null) => {
    plannerStopPickerRef.current = handler;
  }, []);

  const selectPlannerStop = (station: PlannerPoint, lines: readonly string[]): boolean => {
    const pick = plannerStopPickerRef.current;
    if (!pick) return false;
    if (station.city && station.name && lines.some(isLocalBusLine)) pick(station);
    return true;
  };

  const pickPlannerMapStop = (point: Point, map: AMapMap): boolean => {
    if (!plannerStopPickerRef.current) return false;
    const pixel = map.lngLatToContainer(point);
    let nearest = 11;
    let selected: ViewportStop | undefined;
    for (const stop of viewportSelectionRef.current?.stops() ?? []) {
      if (!stop.city || !stop.lines.some(isLocalBusLine)) continue;
      const target = map.lngLatToContainer(getLatLng(stop.location));
      const distance = Math.hypot(pixel.x - target.x, pixel.y - target.y);
      if (distance < nearest) { nearest = distance; selected = stop; }
    }
    if (selected) {
      selectPlannerStop({ city: selected.city, name: selected.name, location: getLatLng(selected.location) }, selected.lines);
    }
    return true;
  };

  const handlePlannerMapClick = (point: Point, map: AMapMap, fallback?: PlannerMapSelection): boolean => {
    if (!plannerMapModeRef.current) return false;
    const validPoint = point.every(Number.isFinite);
    if (validPoint && pickPlannerMapStop(point, map)) return true;
    if (plannerStopPickerRef.current) return true;
    const selection = (validPoint ? plannerMapHitRef.current?.(point) : null) ?? fallback;
    if (selection) setPlannerMapSelection(selection);
    return true;
  };

  const plannerMapMode = showBusPlanner;
  plannerMapModeRef.current = plannerMapMode;
  useEffect(() => {
    if (!plannerMapMode) return;
    onEnterPlannerMode();
  }, [plannerMapMode]);

  const drawBusPlan = (plan: BusPlan) => {
    const map = mapRef.current;
    const AMap = window.AMap;
    if (!map || !AMap || isMinigameActiveRef.current || plannerSearchVersionRef.current !== searchVersionRef.current) {
      throw new Error('地图状态已改变，请重新规划。');
    }
    if (plannerOverlaysRef.current.length) map.remove(plannerOverlaysRef.current);
    setPlannerMapSelection(null);
    const overlays: AMapOverlay[] = [];
    const markers = plannerTransferMarkers(plan.steps);
    const stepOverlays = new Map<number, { border: AMapOverlay; line: AMapOverlay; walking: boolean }>();
    const markerOverlays: AMapOverlay[] = [];
    let routeIndex: RouteRenderIndex | undefined;
    plannerMapHitRef.current = point => {
      const project = (coord: Point) => map.lngLatToContainer(coord);
      const pixel = project(point);
      const bounds = map.getBounds();
      const { width, height } = map.getSize();
      const southwest = bounds?.getSouthWest();
      const northeast = bounds?.getNorthEast();
      const searchRadius = southwest && northeast && width > 0 && height > 0
        ? 12 * Math.hypot((northeast.lng - southwest.lng) / width, (northeast.lat - southwest.lat) / height)
        : 0.0002;
      routeIndex ??= new RouteRenderIndex(plan.steps.map(({ path }, index) => ({
        name: String(index),
        path,
        displayPath: path,
      })));
      return pickPlannerMapSelection(point, pixel, project, searchRadius, routeIndex, markers);
    };
    plan.steps.forEach((step, index) => {
      if (step.path.length < 2) return;
      const walking = step.mode === 'WALK';
      const opts = {
        path: step.path,
        strokeStyle: 'solid',
        strokeOpacity: 1,
        lineJoin: 'round',
        lineCap: 'round',
        cursor: 'pointer',
        bubble: false,
      };
      const border = new AMap.Polyline({ ...opts, strokeColor: walking ? '#115e59' : '#775419', strokeWeight: walking ? 6 : 9, zIndex: 80 });
      const line = new AMap.Polyline({ ...opts, strokeColor: walking ? '#14b8a6' : '#FFD43B', strokeWeight: walking ? 4 : 7, zIndex: 81 });
      for (const overlay of [border, line]) {
        overlay.on('click', (event: AMapEvent) => {
          if (event?.lnglat) handlePlannerMapClick(getLatLng(event.lnglat), map, { kind: 'step', indices: [index] });
          else if (plannerMapModeRef.current && !plannerStopPickerRef.current) setPlannerMapSelection({ kind: 'step', indices: [index] });
        });
      }
      stepOverlays.set(index, { border, line, walking });
      overlays.push(border, line);
    });
    markers.forEach(({ center }, index) => {
      const marker = new AMap.CircleMarker({
        center,
        radius: 4,
        fillColor: '#dc2626',
        fillOpacity: 1,
        strokeColor: '#fff',
        strokeWeight: 1.5,
        zIndex: 94,
        cursor: 'pointer',
        bubble: false,
      });
      marker.on('click', () => {
        if (!plannerMapModeRef.current || pickPlannerMapStop(center, map)) return;
        setPlannerMapSelection({ kind: 'transfer', index });
      });
      markerOverlays.push(marker);
      overlays.push(marker);
    });
    plannerMapFocusRef.current = selection => {
      const targets: AMapOverlay[] = [];
      stepOverlays.forEach(({ border, line, walking }, index) => {
        const selected = selection?.kind === 'step' && selection.indices.includes(index);
        border.setOptions?.({
          strokeColor: walking ? (selected ? '#134e4a' : '#115e59') : (selected ? '#9a3412' : '#775419'),
          zIndex: selected ? 82 : 80,
        });
        line.setOptions?.({
          strokeColor: walking ? (selected ? '#0d9488' : '#14b8a6') : (selected ? '#f97316' : '#FFD43B'),
          zIndex: selected ? 83 : 81,
        });
        if (selected) targets.push(line);
      });
      markerOverlays.forEach((marker, index) => {
        const selected = selection?.kind === 'transfer' && selection.index === index;
        marker.setOptions?.({
          radius: selected ? 6 : 4,
          strokeColor: selected ? '#c2410c' : '#fff',
          strokeWeight: selected ? 2 : 1.5,
          fillOpacity: selected ? 0.75 : 1,
          zIndex: selected ? 96 : 94,
        });
        if (selected) targets.push(marker);
      });
      if (selection?.fromDetails && targets.length) {
        const padding = window.innerWidth >= 640 ? [90, 80, 440, 36] : [64, Math.round(window.innerHeight * 0.52) + 12, 20, 20];
        map.setFitView(targets, false, padding, 17);
      }
    };
    plannerOverlaysRef.current = overlays;
    setPlannerRouteVisible(Boolean(overlays.length));
    map.add(overlays);
    if (overlays.length) {
      map.setFitView(overlays, false, window.innerWidth >= 640 ? [100, 50, 120, 440] : [76, 28, 180, 28]);
    }
  };

  return {
    showBusPlanner,
    setShowBusPlanner,
    plannerPreloading,
    setPlannerPreloading,
    plannerRouteVisible,
    plannerMapSelection,
    setPlannerMapSelection,
    plannerMapMode,
    plannerMapModeRef,
    plannerSearchVersionRef,
    setPlannerStopPicker,
    selectPlannerStop,
    handlePlannerMapClick,
    clearBusPlan,
    drawBusPlan,
  };
}
