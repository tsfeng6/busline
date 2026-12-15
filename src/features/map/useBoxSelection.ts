import React, { useEffect, useMemo, useReducer, useState, type MutableRefObject } from 'react';
import type { ViewportTransitSelection } from '../../components/ViewportTransitLayer';
import type { BusLine } from '../../types';
import type { AMapMap, AMapOverlayGroup } from '../../types/amap';
import { TRANSIT_STOP_RADIUS } from '../../utils/cityOverview';
import { isValidBusLineName } from '../../utils/lineIdentity';
import { getLatLng } from '../../utils/mapGeometry';

interface BoxDragState {
  isBoxSelecting: boolean;
  startPos: { x: number; y: number } | null;
  endPos: { x: number; y: number } | null;
}

type BoxDragAction =
  | { type: 'start'; pos: { x: number; y: number } }
  | { type: 'move'; pos: { x: number; y: number } }
  | { type: 'end' };

const initialBoxDragState: BoxDragState = {
  isBoxSelecting: false,
  startPos: null,
  endPos: null,
};

function boxDragReducer(state: BoxDragState, action: BoxDragAction): BoxDragState {
  switch (action.type) {
    case 'start':
      return { isBoxSelecting: true, startPos: action.pos, endPos: action.pos };
    case 'move':
      return state.isBoxSelecting ? { ...state, endPos: action.pos } : state;
    case 'end':
      return initialBoxDragState;
  }
}

export interface UseBoxSelectionOptions {
  mapRef: MutableRefObject<AMapMap | null>;
  mapInstance: AMapMap | null;
  markerGroupRef: MutableRefObject<AMapOverlayGroup | null>;
  allMapStopsRef: MutableRefObject<Map<string, any>>;
  fetchedLinesCache: MutableRefObject<Map<string, BusLine>>;
  stopCountCacheRef: MutableRefObject<Map<string, number>>;
  viewportSelectionRef: MutableRefObject<ViewportTransitSelection | null>;
  showMinigameModal: boolean;
  showUserSubmittedData: boolean;
  approvedUserLines: BusLine[];
  cacheUpdateTick: number;
  stationLineStats: boolean;
  stationLineStatsRef: MutableRefObject<boolean>;
  getStopColor: (count: number, defaultColor: string) => string;
  boxSelectedStops: any[];
  setBoxSelectedStops: React.Dispatch<React.SetStateAction<any[]>>;
}

export function useBoxSelection(options: UseBoxSelectionOptions) {
  const {
    mapRef,
    mapInstance,
    markerGroupRef,
    allMapStopsRef,
    fetchedLinesCache,
    stopCountCacheRef,
    viewportSelectionRef,
    showMinigameModal,
    showUserSubmittedData,
    approvedUserLines,
    cacheUpdateTick,
    stationLineStats,
    stationLineStatsRef,
    getStopColor,
    boxSelectedStops,
    setBoxSelectedStops,
  } = options;

  const [isBoxSelectMode, setIsBoxSelectMode] = useState(false);
  const [drag, dispatchDrag] = useReducer(boxDragReducer, initialBoxDragState);
  const [isBoxPanelCollapsed, setIsBoxPanelCollapsed] = useState(false);

  const boxSelectedLines = useMemo(() => {
    const linesSet = new Set<string>();
    boxSelectedStops.forEach(stop => {
      if (stop.lines) {
        stop.lines.forEach((l: string) => {
          if (isValidBusLineName(l)) {
            if (!showUserSubmittedData) {
              const isUserLine = approvedUserLines.some(ul => ul.name === l)
                || fetchedLinesCache.current?.get(l)?.isUserSubmitted;
              if (isUserLine) return;
            }
            linesSet.add(l);
          }
        });
      }
    });
    return Array.from(linesSet).sort();
  }, [boxSelectedStops, showUserSubmittedData, approvedUserLines]);

  const mergedSelectedStops = useMemo(() => {
    const mapByName = new Map<string, {
      name: string;
      keys: string[];
      lines: Set<string>;
      locations: unknown[];
    }>();

    boxSelectedStops.forEach(stop => {
      const name = stop.name;
      let existing = mapByName.get(name);
      if (!existing) {
        existing = { name, keys: [], lines: new Set<string>(), locations: [] };
        mapByName.set(name, existing);
      }
      existing.keys.push(stop.key);
      if (stop.location) existing.locations.push(stop.location);
      if (stop.lines) {
        stop.lines.forEach((l: string) => {
          if (isValidBusLineName(l)) existing!.lines.add(l);
        });
      }
    });

    return Array.from(mapByName.values()).map(g => ({
      name: g.name,
      key: g.keys[0],
      keys: g.keys,
      lines: Array.from(g.lines),
      location: g.locations[0],
    }));
  }, [boxSelectedStops]);

  const removeBoxStops = (keys: string[]) => {
    const removal = new Set(keys);
    setBoxSelectedStops(previous => previous.filter(stop => !removal.has(stop.key)));
  };

  const handleBoxSelectMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    dispatchDrag({ type: 'start', pos: { x: e.clientX - rect.left, y: e.clientY - rect.top } });
  };

  const handleBoxSelectMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!drag.isBoxSelecting || !drag.startPos) return;
    const rect = e.currentTarget.getBoundingClientRect();
    dispatchDrag({ type: 'move', pos: { x: e.clientX - rect.left, y: e.clientY - rect.top } });
  };

  const handleBoxSelectMouseUp = async (e: React.MouseEvent<HTMLDivElement>) => {
    if (!drag.isBoxSelecting || !drag.startPos || !drag.endPos) {
      dispatchDrag({ type: 'end' });
      return;
    }
    const { startPos } = drag;
    dispatchDrag({ type: 'end' });
    const rect = e.currentTarget.getBoundingClientRect();
    const x1 = startPos.x;
    const y1 = startPos.y;
    const x2 = e.clientX - rect.left;
    const y2 = e.clientY - rect.top;
    const width = Math.abs(x2 - x1);
    const height = Math.abs(y2 - y1);
    const map = mapRef.current;
    if (!map) return;

    const isClick = width < 5 && height < 5;
    const extend = e.ctrlKey || e.metaKey;
    const selected: any[] = [];
    let nearest = 25;
    const consider = (stop: any, center: any) => {
      if (!stop || !center) return;
      const { x, y } = map.lngLatToContainer(center);
      if (isClick) {
        const distance = Math.hypot(x - x1, y - y1);
        if (distance < nearest) {
          nearest = distance;
          selected[0] = stop;
        }
      } else if (x >= Math.min(x1, x2) && x <= Math.max(x1, x2) && y >= Math.min(y1, y2) && y <= Math.max(y1, y2)) {
        selected.push(stop);
      }
    };
    for (const overlay of markerGroupRef.current?.getOverlays() || []) {
      const key = overlay.getExtData?.<{ key?: string }>()?.key;
      const stop = key ? allMapStopsRef.current.get(key) : undefined;
      if (stop) consider({ ...stop, key }, overlay.getCenter?.());
    }
    for (const stop of viewportSelectionRef.current?.stops() || []) consider(stop, getLatLng(stop.location));
    setBoxSelectedStops(previous => {
      if (!extend) return selected;
      const next = new Map(previous.map(stop => [stop.key, stop]));
      for (const stop of selected) {
        if (isClick && next.has(stop.key)) next.delete(stop.key);
        else next.set(stop.key, stop);
      }
      return [...next.values()];
    });
  };

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (isBoxSelectMode) {
      map.setStatus({ dragEnable: false, doubleClickZoom: false });
    } else {
      map.setStatus({ dragEnable: true, doubleClickZoom: true });
    }
  }, [isBoxSelectMode]);

  useEffect(() => {
    if (!markerGroupRef.current) return;
    const overlays = markerGroupRef.current.getOverlays();
    const selectedKeys = new Set(boxSelectedStops.map(s => s.key));
    overlays.forEach(o => {
      const ext = o.getExtData ? o.getExtData<{ key?: string; originalColor?: string }>() : null;
      if (ext && ext.key) {
        const isSelected = selectedKeys.has(ext.key);
        if (isSelected) {
          o.setOptions?.({
            strokeColor: '#B56666',
            strokeWeight: 2,
            radius: TRANSIT_STOP_RADIUS,
            fillColor: '#F5DDDD',
          });
          if (o.setZIndex) o.setZIndex(100);
        } else {
          const count = stopCountCacheRef.current.get(ext.key) || 0;
          const originalColor = stationLineStatsRef.current ? getStopColor(count, '#346DB3') : '#346DB3';
          o.setOptions({
            strokeColor: '#fff',
            strokeWeight: 1.5,
            radius: TRANSIT_STOP_RADIUS,
            fillColor: originalColor,
          });
          if (o.setZIndex) o.setZIndex(60);
        }
      }
    });
  }, [boxSelectedStops, cacheUpdateTick, stationLineStats]);

  useEffect(() => {
    const AMap = window.AMap;
    if (!mapInstance || !AMap || showMinigameModal) return;
    const markers = boxSelectedStops.filter(stop => stop.key.startsWith('tile:')).map(stop => new AMap.CircleMarker({
      center: getLatLng(stop.location),
      radius: TRANSIT_STOP_RADIUS,
      fillColor: '#f5dddd',
      strokeColor: '#b56666',
      strokeWeight: 2,
      zIndex: 101,
      bubble: true,
    }));
    if (markers.length) mapInstance.add(markers);
    return () => { if (markers.length) mapInstance.remove(markers); };
  }, [boxSelectedStops, mapInstance, showMinigameModal]);

  return {
    isBoxSelectMode,
    setIsBoxSelectMode,
    isBoxSelecting: drag.isBoxSelecting,
    boxSelectStartPos: drag.startPos,
    boxSelectEndPos: drag.endPos,
    isBoxPanelCollapsed,
    setIsBoxPanelCollapsed,
    boxSelectedLines,
    mergedSelectedStops,
    removeBoxStops,
    handleBoxSelectMouseDown,
    handleBoxSelectMouseMove,
    handleBoxSelectMouseUp,
  };
}
