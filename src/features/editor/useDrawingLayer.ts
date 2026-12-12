import { useEffect, type RefObject } from 'react';
import { canConnectNodes, drawingTerminalTailEdges, type DrawnEdge, type DrawnNode } from '../../utils/routeDrawingGraph';
import type { DrawingSubMode } from './drawingState';

type DrawingOverlay = { on(event: 'click', handler: () => void): void };
export type DrawingGroup = { clearOverlays(): void; addOverlays(overlays: DrawingOverlay[]): void };
type DrawingSdk = {
  OverlayGroup: new () => DrawingGroup;
  Polyline: new (options: Record<string, unknown>) => DrawingOverlay;
  Marker: new (options: Record<string, unknown>) => DrawingOverlay;
  Pixel: new (x: number, y: number) => object;
};

type DrawingLayerOptions = {
  drawingGroupRef: RefObject<DrawingGroup | null>;
  mapInstance: { add(group: DrawingGroup): void } | null;
  editorPage: boolean;
  isDrawingMode: boolean;
  reviewing: boolean;
  editorLineStatus: 'normal' | 'suspended' | 'deleted';
  drawingSubMode: DrawingSubMode;
  drawnPoints: DrawnNode[];
  drawnEdges: DrawnEdge[];
  selectedPointIdx: number | null;
  selectedEdgeId: string | null;
  cutStartIdx: number | null;
  isRoutingRef: RefObject<boolean>;
  stationMoveId: RefObject<string | undefined>;
  suppressStationMoveClick: RefObject<number>;
  setSelectedEdgeId: (id: string) => void;
  setSelectedPointIdx: (index: number | null) => void;
  resolvePlatform: (index: number, choice: import('../../utils/reverseDirection').PlatformChoice) => void;
  handleDrawingNodeClick: (index: number) => void;
};

export function useDrawingLayer({
  drawingGroupRef, mapInstance, editorPage, isDrawingMode, reviewing, editorLineStatus, drawingSubMode, drawnPoints, drawnEdges,
  selectedPointIdx, selectedEdgeId, cutStartIdx, isRoutingRef, stationMoveId, suppressStationMoveClick,
  setSelectedEdgeId, setSelectedPointIdx, handleDrawingNodeClick, resolvePlatform,
}: DrawingLayerOptions) {
  useEffect(() => {
    const map = mapInstance;
    if (!map) return;
    const AMap = (window as Window & { AMap?: DrawingSdk }).AMap;
    if (!AMap) return;

    if (!drawingGroupRef.current) {
      drawingGroupRef.current = new AMap.OverlayGroup();
      map.add(drawingGroupRef.current);
    }

    drawingGroupRef.current.clearOverlays();

    if (!isDrawingMode || reviewing || editorLineStatus === 'deleted') {
      return;
    }

    const isCutMode = drawingSubMode === 'cut';
    const invalidTails = editorPage ? drawingTerminalTailEdges(drawnPoints, drawnEdges) : new Set<string>();
    const polylines: DrawingOverlay[] = [];
    drawnEdges.forEach(edge => {
      if (!edge.path.length) return;
      const selected = drawingSubMode === 'select' && selectedEdgeId === edge.id;
      const poly = new AMap.Polyline({
        path: edge.path.map(p => [p.lng, p.lat]),
        strokeColor: invalidTails.has(edge.id) ? '#dc2626' : selected ? '#d97706' : editorLineStatus === 'suspended' ? '#94a3b8' : '#3b82f6',
        strokeWeight: selected ? 7 : 4,
        strokeOpacity: 0.82,
        lineJoin: 'round',
        lineCap: 'round',
        isOutline: true,
        outlineColor: '#ffffff',
        borderWeight: 1,
        zIndex: selected ? 82 : 80
      });
      if (drawingSubMode === 'select') {
        poly.on('click', () => {
          if (isRoutingRef.current || stationMoveId.current || Date.now() < suppressStationMoveClick.current) return;
          setSelectedEdgeId(edge.id);
          setSelectedPointIdx(null);
        });
      }
      polylines.push(poly);
    });

    const activeStartId = selectedPointIdx !== null ? drawnPoints[selectedPointIdx]?.id ?? null : null;
    const markers: DrawingOverlay[] = [];
    drawnPoints.forEach((pt, idx) => {
      const isSelected = selectedPointIdx === idx;
      const isCutPicked = isCutMode && cutStartIdx === idx;
      const connectable = !isCutMode && drawingSubMode !== 'select' && canConnectNodes({ nodes: drawnPoints, edges: drawnEdges, startNodeId: activeStartId }, activeStartId, pt.id);

      if (pt.isStop) {
        if (isSelected) pt.reverseChoices?.forEach((choice, i) => {
          const candidate = new AMap.Marker({
            position: [choice.location.lng, choice.location.lat], anchor: 'center', bubble: false, zIndex: 120,
            content: `<button class="rounded-full border-2 border-white bg-amber-600 text-xs font-bold text-white shadow-md" style="width:24px;height:24px">${i + 1}</button>`,
          });
          candidate.on('click', () => resolvePlatform(idx, choice));
          markers.push(candidate);
        });
        const nameLabel = (pt.name || '未命名站点').replace(/&/g, '&amp;').replace(/</g, '&lt;');
        const marker = new AMap.Marker({
          position: [pt.lng, pt.lat],
          anchor: 'center',
          offset: new AMap.Pixel(0, 0),
          content: `
            <div data-drawing-point="${idx}" class="relative flex items-center justify-center cursor-pointer ${drawingSubMode === 'select' ? 'editor-stop-hold-target' : ''}" style="width: ${isCutPicked || isSelected ? 15 : 12}px; height: ${isCutPicked || isSelected ? 15 : 12}px;">
              <div class="absolute bottom-full mb-1.5 left-1/2 transform -translate-x-1/2 px-2 py-0.5 ${isCutPicked ? 'bg-red-600 border-red-400' : isSelected ? 'bg-blue-600 border-blue-400' : pt.reverseChoices ? pt.roadSuggested || pt.reverseChoices.length ? 'bg-amber-600 border-amber-400' : 'bg-red-600 border-red-400' : 'bg-emerald-600 border-emerald-500'} text-white font-bold text-[9px] rounded-lg shadow-xl whitespace-nowrap border z-10">
                ${nameLabel}
              </div>
              <div class="w-full h-full rounded-full ${isCutPicked ? 'bg-red-500 border-white ring-4 ring-red-400/60' : isSelected ? 'bg-blue-500 border-white ring-4 ring-blue-400/55' : connectable ? 'bg-emerald-500 border-white ring-3 ring-amber-400/70' : 'bg-emerald-500 border-white'} border-2 shadow-lg flex items-center justify-center">
                <div class="w-1.5 h-1.5 rounded-full bg-white"></div>
              </div>
            </div>
          `,
          zIndex: isCutPicked || isSelected ? 105 : 95
        });

        marker.on('click', () => {
          handleDrawingNodeClick(idx);
        });

        markers.push(marker);
      } else {
        const marker = new AMap.Marker({
          position: [pt.lng, pt.lat],
          anchor: 'center',
          offset: new AMap.Pixel(0, 0),
          content: `
            <div data-drawing-point="${idx}" class="w-3.5 h-3.5 rounded-full ${pt.wasMovedStop || isCutPicked ? 'bg-red-600 ring-4 ring-red-400/60 scale-115' : isSelected ? 'bg-blue-600 ring-4 ring-blue-400/60 scale-115' : connectable ? 'bg-amber-500 ring-3 ring-amber-300/70' : 'bg-blue-500'} border-2 border-white shadow-md flex items-center justify-center cursor-pointer">
              <div class="w-1 h-1 rounded-full bg-white"></div>
            </div>
          `,
          zIndex: isCutPicked || isSelected ? 102 : 90
        });

        marker.on('click', () => {
          handleDrawingNodeClick(idx);
        });

        markers.push(marker);
      }
    });

    drawingGroupRef.current.addOverlays([...polylines, ...markers]);

  }, [
    drawnPoints, drawnEdges, isDrawingMode, selectedPointIdx, selectedEdgeId, cutStartIdx, mapInstance, reviewing,
    editorPage, editorLineStatus, drawingSubMode, handleDrawingNodeClick, isRoutingRef, stationMoveId,
    resolvePlatform, suppressStationMoveClick, setSelectedEdgeId, setSelectedPointIdx, drawingGroupRef,
  ]);
}
