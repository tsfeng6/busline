import { useCallback, useEffect, useState, type RefObject } from 'react';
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
}

interface SelectionSdk {
  Marker: new (options: { position: Point; content: string; offset: unknown; zIndex: number }) => SelectionMarker;
  Pixel: new (x: number, y: number) => unknown;
}

interface SelectionPinOptions {
  mapRef: RefObject<SelectionMap | null>;
  selectionMarkerRef: RefObject<SelectionMarker | null>;
  selectionPos: Point | null;
  selectedStop: { lines?: string[] } | null;
  stationLineStats: unknown;
  getStopColor: (count: number, fallback: string) => string;
}

export function useSelectionPin({
  mapRef, selectionMarkerRef, selectionPos, selectedStop, stationLineStats, getStopColor,
}: SelectionPinOptions) {
  const [containerPos, setContainerPos] = useState<{ x: number, y: number } | null>(null);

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

  return containerPos;
}
