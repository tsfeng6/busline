import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { Point } from '../../utils/localTransit';

interface SelectionMap {
  lngLatToContainer(point: Point): { getX(): number; getY(): number };
  on(event: string, handler: () => void): void;
  off(event: string, handler: () => void): void;
  remove(marker: SelectionMarker): void;
}

interface SelectionMarker {
  setMap(map: SelectionMap): void;
  setContent(content: string): void;
  setPosition(point: Point): void;
  on(event: string, handler: (event?: { stopPropagation?: () => void }) => void): void;
}

interface SelectionSdk {
  Marker: new (options: { position: Point; content: string; offset: unknown; zIndex: number }) => SelectionMarker;
  Pixel: new (x: number, y: number) => unknown;
}

type PlatformPin = { key: string; ordinal?: number; selected?: boolean; locations: readonly Point[] };
interface SelectionPinOptions {
  mapRef: RefObject<SelectionMap | null>;
  map?: SelectionMap | null;
  selectionMarkerRef: RefObject<SelectionMarker | null>;
  selectionPos: Point | null;
  selectedStop: { lines?: string[] } | null;
  platforms?: readonly PlatformPin[];
  onSelectPlatform?: (key: string) => void;
  stationLineStats: unknown;
  getStopColor: (count: number, fallback: string) => string;
}

export function useSelectionPin({
  mapRef, map: activeMap, selectionMarkerRef, selectionPos, selectedStop, platforms, onSelectPlatform, stationLineStats, getStopColor,
}: SelectionPinOptions) {
  const [containerPos, setContainerPos] = useState<{ x: number, y: number } | null>(null);
  const platformMarkersRef = useRef<SelectionMarker[]>([]);

  const updatePopupPos = useCallback(() => {
    const map = mapRef.current;
    if (map && selectionPos) {
      const pixel = map.lngLatToContainer(selectionPos);
      setContainerPos({ x: pixel.getX(), y: pixel.getY() });
    }
  }, [selectionPos]);

  useEffect(() => {
    const map = mapRef.current;
    if (map && selectionPos) {
      updatePopupPos();
      map.on('mapmove', updatePopupPos);
      map.on('zoomchange', updatePopupPos);
      return () => {
        map.off('mapmove', updatePopupPos);
        map.off('zoomchange', updatePopupPos);
      };
    }
  }, [selectionPos, updatePopupPos]);

  useEffect(() => {
    const map = mapRef.current;
    const AMap = (window as Window & { AMap?: SelectionSdk }).AMap;
    if (!map || !AMap) return;

    if (selectionPos) {
      let count = 0;
      if (selectedStop && selectedStop.lines) {
        count = selectedStop.lines.length;
      }
      const pinColor = getStopColor(count, '#ef4444');
      const content = `
        <div style="position: relative; width: 40px; height: 40px; display: flex; align-items: flex-end; justify-content: center;">
          <div style="position: absolute; width: 24px; height: 24px; background: ${pinColor}; border-radius: 50% 50% 50% 0; transform: rotate(-45deg); display: flex; align-items: center; justify-content: center; box-shadow: 0 4px 12px ${pinColor}66; border: 2.5px solid white; margin-bottom: 12px;">
            <div style="width: 8px; height: 8px; background: white; border-radius: 50%; transform: rotate(45deg);"></div>
          </div>
          <div style="width: 14px; height: 6px; background: rgba(0,0,0,0.15); border-radius: 50%; filter: blur(2px);"></div>
        </div>
      `;

      if (!selectionMarkerRef.current) {
        selectionMarkerRef.current = new AMap.Marker({
          position: selectionPos,
          content: content,
          offset: new AMap.Pixel(-20, -40),
          zIndex: 100
        });

        selectionMarkerRef.current.setMap(map);
      } else {
        selectionMarkerRef.current.setContent(content);
        selectionMarkerRef.current.setPosition(selectionPos);
      }
    } else {
      if (selectionMarkerRef.current) {
        map.remove(selectionMarkerRef.current);
        selectionMarkerRef.current = null;
      }
    }
  }, [selectionPos, selectedStop, stationLineStats, getStopColor]);

  useEffect(() => {
    const map = activeMap ?? mapRef.current;
    const AMap = (window as Window & { AMap?: SelectionSdk }).AMap;
    const clear = () => {
      for (const marker of platformMarkersRef.current) map?.remove(marker);
      platformMarkersRef.current = [];
    };
    clear();
    if (!map || !AMap || !platforms?.length) return clear;
    for (const platform of platforms.filter(platform => !platform.selected)) {
      const location = platform.locations[0];
      if (!location || !location.every(Number.isFinite)) continue;
      const label = String(platform.ordinal ?? '');
      const marker = new AMap.Marker({
        position: location,
        content: `<div title="站台${label}" style="min-width:34px;height:24px;padding:0 7px;border-radius:999px;background:#fff;border:2px solid #3576bc;color:#1f4e79;font:800 11px/20px system-ui,sans-serif;text-align:center;white-space:nowrap;box-shadow:0 2px 8px rgba(22,39,67,.25);cursor:pointer">站台${label}</div>`,
        offset: new AMap.Pixel(-17, -12),
        zIndex: 99,
      });
      marker.on('click', event => {
        event?.stopPropagation?.();
        onSelectPlatform?.(platform.key);
      });
      marker.setMap(map);
      platformMarkersRef.current.push(marker);
    }
    return clear;
  }, [activeMap, mapRef, onSelectPlatform, platforms]);

  return containerPos;
}
