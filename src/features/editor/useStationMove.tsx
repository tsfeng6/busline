import { useCallback, useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { drawingNodeAt } from './drawingPointer';
import { createPortal } from 'react-dom';
import type { ViewportTransitSelection } from '../../components/ViewportTransitLayer';
import { findStopMoveDestination, moveStopOnDrawingEdge, nodeDegree, type DrawingPixel, type LatLngPoint, type DrawnNode, type DrawnEdge } from '../../utils/routeDrawingGraph';
import type { DrawingHistoryEntry, DrawingSubMode } from './drawingState';

type StationMoveMap = {
  lngLatToContainer(point: [number, number]): DrawingPixel;
  on(event: string, handler: () => void): void;
  off(event: string, handler: () => void): void;
  setStatus?: (status: { dragEnable: boolean }) => void;
  getStatus?: () => { dragEnable?: boolean };
};

type StateSetter<T> = Dispatch<SetStateAction<T>>;

type StationMoveOptions = {
  enabled: boolean;
  mapInstance: StationMoveMap | null;
  mapRef: RefObject<StationMoveMap | null>;
  containerRef: RefObject<HTMLDivElement | null>;
  isRoutingRef: RefObject<boolean>;
  drawnPointsRef: RefObject<DrawnNode[]>;
  drawnEdgesRef: RefObject<DrawnEdge[]>;
  selectedPointIdxRef: RefObject<number | null>;
  viewportSelectionRef: RefObject<ViewportTransitSelection | null>;
  setUndoStack: StateSetter<DrawingHistoryEntry[]>;
  setRedoStack: StateSetter<DrawingHistoryEntry[]>;
  setDrawnPoints: StateSetter<DrawnNode[]>;
  setDrawnEdges: StateSetter<DrawnEdge[]>;
  setSelectedEdgeId: StateSetter<string | null>;
  setSelectedPointIdx: StateSetter<number | null>;
  setDrawingSubMode: StateSetter<DrawingSubMode>;
  showDrawingHint: (message: string) => void;
};

export function useStationMove({
  enabled, mapInstance, mapRef, containerRef, isRoutingRef, drawnPointsRef, drawnEdgesRef,
  selectedPointIdxRef, viewportSelectionRef, setUndoStack, setRedoStack, setDrawnPoints, setDrawnEdges,
  setSelectedEdgeId, setSelectedPointIdx, setDrawingSubMode, showDrawingHint,
}: StationMoveOptions) {
  const [holdingStation, setHoldingStation] = useState<DrawingPixel>();
  const [movingStation, setMovingStation] = useState<string>();
  const stationMoveMarker = useRef<HTMLDivElement>(null);
  const stationMoveId = useRef<string | undefined>(undefined);
  const stationHold = useRef<{
    pointerId: number; origin: DrawingPixel; timer: number; revealTimer: number; dragging: boolean;
    lockedMap?: StationMoveMap; wasDraggable?: boolean;
  } | undefined>(undefined);
  const suppressStationMoveClick = useRef(0);
  const stationMoveFrame = useRef(0);
  const stationMoveProjection = useRef(new WeakMap<LatLngPoint, DrawingPixel>());
  const resetStationHold = useCallback(() => {
    const hold = stationHold.current;
    stationHold.current = undefined;
    if (hold) {
      window.clearTimeout(hold.timer);
      window.clearTimeout(hold.revealTimer);
      hold.lockedMap?.setStatus?.({ dragEnable: hold.wasDraggable ?? true });
    }
    setHoldingStation(undefined);
  }, []);

  const cancelStationMove = useCallback(() => {
    resetStationHold();
    stationMoveId.current = undefined;
    cancelAnimationFrame(stationMoveFrame.current);
    stationMoveFrame.current = 0;
    setMovingStation(undefined);
  }, [resetStationHold]);

  useEffect(() => {
    if (!enabled) {
      cancelStationMove();
    }
  }, [enabled, cancelStationMove]);

  useEffect(() => {
    if (!mapInstance) return;
    const resetProjection = () => { stationMoveProjection.current = new WeakMap(); };
    for (const event of ['mapmove', 'zoomchange', 'resize']) mapInstance.on(event, resetProjection);
    window.addEventListener('blur', cancelStationMove);
    return () => {
      for (const event of ['mapmove', 'zoomchange', 'resize']) mapInstance.off(event, resetProjection);
      window.removeEventListener('blur', cancelStationMove);
      cancelStationMove();
    };
  }, [mapInstance, cancelStationMove]);

  const beginStationMove = (id: string) => {
    const index = drawnPointsRef.current.findIndex(point => point.id === id && point.isStop);
    if (index < 0 || isRoutingRef.current) return;
    if (!nodeDegree(drawnEdgesRef.current, id)) {
      showDrawingHint('该站点没有连接到线路。');
      return;
    }
    stationMoveId.current = id;
    stationMoveProjection.current = new WeakMap();
    setMovingStation(id);
    setSelectedEdgeId(null);
    setSelectedPointIdx(index);
    setDrawingSubMode('select');
    showDrawingHint('将站点拖到线路上，也可点击线路放置。靠近同名站点可合并。');
  };

  const stationDestinationAt = (x: number, y: number) => {
    const map = mapRef.current;
    const container = containerRef.current;
    const id = stationMoveId.current;
    if (!map || !container || !id) return;
    const bounds = container.getBoundingClientRect();
    const pointer = { x: x - bounds.left, y: y - bounds.top };
    if (pointer.x < 0 || pointer.y < 0 || pointer.x > bounds.width || pointer.y > bounds.height) return;
    const nodes = drawnPointsRef.current;
    const graph = { nodes, edges: drawnEdgesRef.current, startNodeId: id };
    const project = (point: LatLngPoint) => {
      const cache = stationMoveProjection.current;
      let pixel = cache.get(point);
      if (!pixel) {
        const position = map.lngLatToContainer([point.lng, point.lat]);
        pixel = { x: position.x, y: position.y };
        cache.set(point, pixel);
      }
      return pixel;
    };
    const stops = viewportSelectionRef.current?.stops() ?? [];
    const destination = findStopMoveDestination(graph, id, pointer, project, stops);
    if (!destination) return;
    const pixel = project(destination.point);
    return { id, graph, destination, preview: {
      x: bounds.left + pixel.x, y: bounds.top + pixel.y, merge: Boolean(destination.mergeNodeId || destination.stationLocation),
    } };
  };

  const placeMovingStation = (x: number, y: number) => {
    const target = stationDestinationAt(x, y);
    const moved = target && moveStopOnDrawingEdge(target.graph, target.id, target.destination, crypto.randomUUID());
    if (!moved || !target) {
      showDrawingHint('请选线路上的空白处或同名站点。');
      return;
    }
    setUndoStack(stack => [...stack, { points: target.graph.nodes, edges: target.graph.edges, selectedIdx: selectedPointIdxRef.current }]);
    setRedoStack([]);
    setDrawnPoints(moved.graph.nodes);
    setDrawnEdges(moved.graph.edges);
    setSelectedPointIdx(moved.graph.nodes.findIndex(node => node.id === moved.selectedId));
    cancelStationMove();
    showDrawingHint(target.preview.merge ? '已吸附并合并同名站点。' : '站点已移到新位置。');
  };

  const startStationHold = (event: PointerEvent, container: HTMLDivElement) => {
    if (!enabled || event.button !== 0 || !event.isPrimary || stationMoveId.current || isRoutingRef.current) return;
    const target = event.target instanceof Element ? event.target.closest('[data-drawing-point]') : null;
    const map = mapRef.current;
    if (!map) return;
    const bounds = container.getBoundingClientRect();
    const origin = { x: event.clientX, y: event.clientY };
    const point = drawingNodeAt(drawnPointsRef.current, target?.getAttribute('data-drawing-point') ?? null,
      { x: origin.x - bounds.left, y: origin.y - bounds.top }, node => map.lngLatToContainer([node.lng, node.lat]));
    if (!point?.isStop || !nodeDegree(drawnEdgesRef.current, point.id)) return;
    const pointerId = event.pointerId;
    const hold = { pointerId, origin, timer: 0, revealTimer: 0, dragging: false } as NonNullable<typeof stationHold.current>;
    if (map.setStatus) {
      hold.lockedMap = map;
      hold.wasDraggable = map.getStatus?.()?.dragEnable ?? true;
      map.setStatus({ dragEnable: false });
    }
    hold.revealTimer = window.setTimeout(() => {
      if (stationHold.current === hold) setHoldingStation(origin);
    }, 200);
    hold.timer = window.setTimeout(() => {
      if (stationHold.current !== hold) return;
      setHoldingStation(undefined);
      beginStationMove(point.id);
      if (!stationMoveId.current) { resetStationHold(); return; }
      hold.dragging = true;
      try { container.setPointerCapture(pointerId); } catch { /* pointer already released */ }
    }, 720);
    stationHold.current = hold;
  };

  const trackStationPointer = (event: PointerEvent) => {
    const hold = stationHold.current;
    if (hold?.pointerId === event.pointerId && !hold.dragging &&
      Math.hypot(event.clientX - hold.origin.x, event.clientY - hold.origin.y) > 8) resetStationHold();
    if (!stationMoveId.current) return;
    if (hold?.dragging) { event.stopPropagation(); event.preventDefault(); }
    const { clientX, clientY } = event;
    cancelAnimationFrame(stationMoveFrame.current);
    stationMoveFrame.current = requestAnimationFrame(() => {
      stationMoveFrame.current = 0;
      const marker = stationMoveMarker.current;
      if (!marker) return;
      const preview = stationDestinationAt(clientX, clientY)?.preview;
      marker.hidden = !preview;
      if (!preview) return;
      marker.style.left = `${preview.x}px`;
      marker.style.top = `${preview.y}px`;
      marker.dataset.merge = String(preview.merge);
    });
  };

  const finishStationHold = (event: PointerEvent) => {
    const hold = stationHold.current;
    if (!hold || hold.pointerId !== event.pointerId) return;
    resetStationHold();
    if (!hold.dragging) return;
    event.preventDefault();
    event.stopPropagation();
    suppressStationMoveClick.current = Date.now() + 350;
    if (Math.hypot(event.clientX - hold.origin.x, event.clientY - hold.origin.y) > 8) {
      placeMovingStation(event.clientX, event.clientY);
    }
  };

  const handleStationPlacementClick = (event: MouseEvent) => {
    if (!stationMoveId.current && Date.now() >= suppressStationMoveClick.current) return;
    event.preventDefault();
    event.stopPropagation();
    if (Date.now() >= suppressStationMoveClick.current) placeMovingStation(event.clientX, event.clientY);
  };

  const handleStationCaptureLost = (event: PointerEvent) => {
    if (stationHold.current?.pointerId === event.pointerId) cancelStationMove();
  };
  const handleStationPointerLeave = () => {
    if (stationHold.current && !stationHold.current.dragging) resetStationHold();
    if (!stationHold.current?.dragging && stationMoveMarker.current) stationMoveMarker.current.hidden = true;
  };

  const stationMoveOverlay = <>
        {holdingStation && createPortal(
          <svg aria-hidden="true" className="pointer-events-none fixed z-[204] size-9 -translate-x-1/2 -translate-y-1/2"
            style={{ left: holdingStation.x, top: holdingStation.y }} viewBox="0 0 36 36">
            <circle cx="18" cy="18" r="14" fill="none" stroke="white" strokeWidth="4" />
            <circle className="editor-station-hold-progress" cx="18" cy="18" r="14" fill="none" stroke="var(--color-m3-primary)"
              strokeWidth="4" pathLength="1" strokeDasharray="1" strokeLinecap="round" transform="rotate(-90 18 18)" />
          </svg>, document.body)}
        {movingStation && createPortal(
          <div ref={stationMoveMarker} hidden aria-hidden="true"
            className="group pointer-events-none fixed z-[204] -translate-x-1/2 -translate-y-1/2">
            <span className="block size-5 rounded-full border-[3px] border-white bg-m3-primary shadow-lg ring-4 ring-blue-400/60 group-data-[merge=true]:bg-emerald-600 group-data-[merge=true]:ring-emerald-400/60" />
            <span className="absolute bottom-full left-1/2 mb-2 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-emerald-700 px-2 py-1 text-xs font-bold text-white shadow group-data-[merge=true]:block">合并</span>
          </div>, document.body)}
  </>;

  return {
    stationMoveId, stationHold, suppressStationMoveClick, beginStationMove, cancelStationMove,
    startStationHold, trackStationPointer, finishStationHold, handleStationPlacementClick,
    handleStationCaptureLost, handleStationPointerLeave, stationMoveOverlay, isMovingStation: Boolean(movingStation),
  };
}
