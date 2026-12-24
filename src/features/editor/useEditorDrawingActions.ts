import { platformStopName } from '../../utils/stopIdentity';
import React, { useCallback, useEffect, useRef, type MutableRefObject } from 'react';
import type { ViewportTransitSelection } from '../../components/ViewportTransitLayer';
import { CITY_DETAIL_ZOOM } from '../../utils/cityOverview';
import { getLatLng } from '../../utils/mapGeometry';
import { choosePlatform, type PlatformChoice } from '../../utils/reverseDirection';
import { normalizeStopType, type StopType } from '../../utils/cityDatasetV2';
import { resolveStopName } from '../../utils/hailStop';
import {
  canConnectNodes,
  clearStopAtNode,
  cutBetweenNodes,
  insertStopOnDrawingEdge,
  nodeDegree,
  pickDrawingEdge,
  removeNodeAndIncidentEdges,
  swapDrawingStopNames,
  type DrawingEdgePosition,
  type DrawnEdge,
  type DrawnNode,
} from '../../utils/routeDrawingGraph';
import { bindDrawingPointerEvents, drawingNodeAt, TOUCH_NODE_RADIUS } from './drawingPointer';
import type { DrawingHistoryEntry, DrawingMenuSelection, DrawingSubMode } from './drawingState';
import { pickStation, type MapPick } from './EditorMapPick';
import { useDrawingLayer, type DrawingGroup } from './useDrawingLayer';
import { useStationMove } from './useStationMove';

export interface UseEditorDrawingActionsOptions {
  editorPage: boolean;
  reviewing: boolean;
  isDrawingMode: boolean;
  editorLineStatus: 'normal' | 'suspended' | 'deleted';
  editorLineStatusRef: MutableRefObject<'normal' | 'suspended' | 'deleted'>;
  drawingSubMode: DrawingSubMode;
  drawingSubModeRef: MutableRefObject<DrawingSubMode>;
  setDrawingSubMode: React.Dispatch<React.SetStateAction<DrawingSubMode>>;
  mapInstance: any;
  mapRef: MutableRefObject<any>;
  containerRef: MutableRefObject<HTMLDivElement | null>;
  isRoutingRef: MutableRefObject<boolean>;
  viewportSelectionRef: MutableRefObject<ViewportTransitSelection | null>;
  pickEditorRef: MutableRefObject<(point: [number, number]) => void>;
  drawingGroupRef: MutableRefObject<DrawingGroup | null>;
  drawnPoints: DrawnNode[];
  setDrawnPoints: React.Dispatch<React.SetStateAction<DrawnNode[]>>;
  drawnPointsRef: MutableRefObject<DrawnNode[]>;
  drawnEdges: DrawnEdge[];
  setDrawnEdges: React.Dispatch<React.SetStateAction<DrawnEdge[]>>;
  drawnEdgesRef: MutableRefObject<DrawnEdge[]>;
  selectedPointIdx: number | null;
  setSelectedPointIdx: React.Dispatch<React.SetStateAction<number | null>>;
  selectedPointIdxRef: MutableRefObject<number | null>;
  selectedEdgeId: string | null;
  setSelectedEdgeId: React.Dispatch<React.SetStateAction<string | null>>;
  cutStartIdx: number | null;
  setCutStartIdx: React.Dispatch<React.SetStateAction<number | null>>;
  cutStartIdxRef: MutableRefObject<number | null>;
  setUndoStack: React.Dispatch<React.SetStateAction<DrawingHistoryEntry[]>>;
  setRedoStack: React.Dispatch<React.SetStateAction<DrawingHistoryEntry[]>>;
  handleUndo: () => void;
  handleRedo: () => void;
  setDrawingMenu: React.Dispatch<React.SetStateAction<DrawingMenuSelection | undefined>>;
  closeDrawingMenu: () => void;
  setEditorPick: React.Dispatch<React.SetStateAction<MapPick | undefined>>;
  stationInsertion: DrawingEdgePosition | undefined;
  setStationInsertion: React.Dispatch<React.SetStateAction<DrawingEdgePosition | undefined>>;
  namingStopIdx: number | null;
  setNamingStopIdx: React.Dispatch<React.SetStateAction<number | null>>;
  namingValue: string;
  setNamingValue: React.Dispatch<React.SetStateAction<string>>;
  namingStopType: StopType;
  setNamingStopType: React.Dispatch<React.SetStateAction<StopType>>;
  namingTimedNote: string;
  setNamingTimedNote: React.Dispatch<React.SetStateAction<string>>;
  editorSubmitting: boolean;
  showSubmitModal: boolean;
  showSettings: boolean;
  showExitConfirm: boolean;
  setLoading: (loading: boolean) => void;
  showDrawingHint: (message: string) => void;
}

export function useEditorDrawingActions(options: UseEditorDrawingActionsOptions) {
  const {
    editorPage,
    reviewing,
    isDrawingMode,
    editorLineStatus,
    editorLineStatusRef,
    drawingSubMode,
    drawingSubModeRef,
    setDrawingSubMode,
    mapInstance,
    mapRef,
    containerRef,
    isRoutingRef,
    viewportSelectionRef,
    pickEditorRef,
    drawingGroupRef,
    drawnPoints,
    setDrawnPoints,
    drawnPointsRef,
    drawnEdges,
    setDrawnEdges,
    drawnEdgesRef,
    selectedPointIdx,
    setSelectedPointIdx,
    selectedPointIdxRef,
    selectedEdgeId,
    setSelectedEdgeId,
    cutStartIdx,
    setCutStartIdx,
    cutStartIdxRef,
    setUndoStack,
    setRedoStack,
    handleUndo,
    handleRedo,
    setDrawingMenu,
    closeDrawingMenu,
    setEditorPick,
    stationInsertion,
    setStationInsertion,
    namingStopIdx,
    setNamingStopIdx,
    namingValue,
    setNamingValue,
    namingStopType,
    setNamingStopType,
    namingTimedNote,
    setNamingTimedNote,
    editorSubmitting,
    showSubmitModal,
    showSettings,
    showExitConfirm,
    setLoading,
    showDrawingHint,
  } = options;

  const routeBetweenCoords = useCallback(
    (
      fromCoord: { lng: number; lat: number },
      toCoord: { lng: number; lat: number },
      mode: 'snap' | 'straight',
      onDone: (path: { lng: number; lat: number }[] | null) => void,
    ) => {
      const AMap = window.AMap;
      if (!AMap) { onDone(null); return; }
      if (mode === 'straight') {
        onDone([
          { lng: fromCoord.lng, lat: fromCoord.lat },
          { lng: toCoord.lng, lat: toCoord.lat },
        ]);
        return;
      }
      if (!AMap.Driving) { onDone(null); return; }
      isRoutingRef.current = true;
      setLoading(true);
      const driving = new AMap.Driving({
        policy: AMap.DrivingPolicy.LEAST_TIME,
        map: null,
      });
      driving.search(
        new AMap.LngLat(fromCoord.lng, fromCoord.lat),
        new AMap.LngLat(toCoord.lng, toCoord.lat),
        (status: string, result: any) => {
          isRoutingRef.current = false;
          setLoading(false);
          if (status === 'complete' && result.routes && result.routes[0]) {
            const coords: { lng: number; lat: number }[] = [];
            result.routes[0].steps.forEach((step: any) => {
              step.path.forEach((p: any) => {
                const last = coords[coords.length - 1];
                if (!last || last.lng !== p.lng || last.lat !== p.lat) {
                  coords.push({ lng: p.lng, lat: p.lat });
                }
              });
            });
            onDone(coords.length > 0 ? coords : null);
          } else {
            onDone(null);
          }
        },
      );
    },
    [],
  );

  const connectExistingNodes = useCallback(
    (fromIdx: number, toIdx: number) => {
      if (isRoutingRef.current) return;
      const points = drawnPointsRef.current;
      const edges = drawnEdgesRef.current;
      const fromNode = points[fromIdx];
      const toNode = points[toIdx];
      if (!fromNode || !toNode) return;
      if (!canConnectNodes({ nodes: points, edges, startNodeId: fromNode.id }, fromNode.id, toNode.id)) {
        return;
      }
      const mode: 'snap' | 'straight' = drawingSubModeRef.current === 'straight' ? 'straight' : 'snap';
      routeBetweenCoords(fromNode, toNode, mode, coords => {
        if (!coords || !coords.length) {
          showDrawingHint('该路段无法通行或未找到可行路线，可切换直线模式连接');
          return;
        }
        const snapPoints = drawnPointsRef.current;
        const snapEdges = drawnEdgesRef.current;
        const currFrom = snapPoints[fromIdx];
        const currTo = snapPoints[toIdx];
        if (!currFrom || !currTo) return;
        if (!canConnectNodes({ nodes: snapPoints, edges: snapEdges, startNodeId: currFrom.id }, currFrom.id, currTo.id)) {
          return;
        }
        const path = [...coords];
        if (path[0].lng !== currFrom.lng || path[0].lat !== currFrom.lat) {
          path.unshift({ lng: currFrom.lng, lat: currFrom.lat });
        }
        const lastP = path[path.length - 1];
        if (lastP.lng !== currTo.lng || lastP.lat !== currTo.lat) {
          path.push({ lng: currTo.lng, lat: currTo.lat });
        }
        const newEdge: DrawnEdge = {
          id: 'edge_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
          fromId: currFrom.id,
          toId: currTo.id,
          path,
        };
        setUndoStack(u => [...u, { points: snapPoints, edges: snapEdges, selectedIdx: selectedPointIdxRef.current }]);
        setRedoStack([]);
        setDrawnEdges(curr => [...curr, newEdge]);
        setSelectedPointIdx(toIdx);
      });
    },
    [routeBetweenCoords, showDrawingHint],
  );

  const findDrawingEdge = useCallback((map: any, pixel: { x: number; y: number }) =>
    pickDrawingEdge(drawnEdgesRef.current, pixel, point => map.lngLatToContainer([point.lng, point.lat])), []);

  const {
    stationMoveId,
    stationHold,
    suppressStationMoveClick,
    beginStationMove,
    cancelStationMove,
    startStationHold,
    trackStationPointer,
    finishStationHold,
    handleStationPlacementClick,
    handleStationCaptureLost,
    handleStationPointerLeave,
    stationMoveOverlay,
    isMovingStation,
  } = useStationMove({
    enabled: editorPage && isDrawingMode && !reviewing && editorLineStatus !== 'deleted' && drawingSubMode === 'select',
    mapInstance,
    mapRef,
    containerRef,
    isRoutingRef,
    drawnPointsRef,
    drawnEdgesRef,
    selectedPointIdxRef,
    viewportSelectionRef,
    setUndoStack,
    setRedoStack,
    setDrawnPoints,
    setDrawnEdges,
    setSelectedEdgeId,
    setSelectedPointIdx,
    setDrawingSubMode,
    showDrawingHint,
  });

  const handleDrawingNodeClick = useCallback(
    (idx: number) => {
      if (
        isRoutingRef.current
        || editorLineStatusRef.current === 'deleted'
        || stationMoveId.current
        || Date.now() < suppressStationMoveClick.current
      ) return;
      const points = drawnPointsRef.current;
      const edges = drawnEdgesRef.current;
      const targetNode = points[idx];
      if (!targetNode) return;

      if (drawingSubModeRef.current === 'cut') {
        const firstIdx = cutStartIdxRef.current;
        if (firstIdx === null) { setCutStartIdx(idx); return; }
        if (firstIdx === idx) { setCutStartIdx(null); return; }
        const firstNode = points[firstIdx];
        if (!firstNode) { setCutStartIdx(idx); return; }
        const currStart = selectedPointIdxRef.current !== null ? points[selectedPointIdxRef.current]?.id ?? null : null;
        const { graph: nextGraph, cut } = cutBetweenNodes(
          { nodes: points, edges, startNodeId: currStart },
          firstNode.id,
          targetNode.id,
        );
        setCutStartIdx(null);
        if (!cut) {
          showDrawingHint('这两个节点之间没有相连的线路');
          return;
        }
        setUndoStack(u => [...u, { points, edges, selectedIdx: selectedPointIdxRef.current }]);
        setRedoStack([]);
        setDrawnPoints(nextGraph.nodes);
        setDrawnEdges(nextGraph.edges);
        const nextIdx = nextGraph.nodes.findIndex(n => n.id === firstNode.id);
        setSelectedPointIdx(nextIdx >= 0 ? nextIdx : (nextGraph.nodes.length > 0 ? 0 : null));
        return;
      }

      const fromIdx = selectedPointIdxRef.current;
      if (fromIdx === idx) return;

      if (drawingSubModeRef.current === 'select') {
        setSelectedEdgeId(null);
        setSelectedPointIdx(idx);
        return;
      }

      // Snap / Straight mode: do NOT switch start point on click; only auto-connect if valid
      const fromNode = fromIdx !== null ? points[fromIdx] : null;
      if (!fromNode) {
        showDrawingHint('请先通过「选择」选定一个端点作为开始点');
        return;
      }
      if (nodeDegree(edges, fromNode.id) >= 2) {
        showDrawingHint('当前开始点已连接两条线段，不能产生支线');
        return;
      }
      if (nodeDegree(edges, targetNode.id) >= 2) {
        showDrawingHint('该节点已连接两条线段，不能产生支线');
        return;
      }
      if (canConnectNodes({ nodes: points, edges, startNodeId: fromNode.id }, fromNode.id, targetNode.id)) {
        connectExistingNodes(fromIdx!, idx);
      }
    },
    [connectExistingNodes, showDrawingHint],
  );

  const handleCloseLoop = useCallback(() => {
    const points = drawnPointsRef.current;
    const edges = drawnEdgesRef.current;
    if (points.length < 3) return;
    const endpoints = points
      .map((n, idx) => ({ n, idx, deg: nodeDegree(edges, n.id) }))
      .filter(item => item.deg === 1);
    if (endpoints.length !== 2) {
      showDrawingHint(endpoints.length === 0 ? '线路已经是闭合的' : '请先确保线路仅有两个端点后再闭合');
      return;
    }
    const startIdx = selectedPointIdxRef.current;
    const fromItem = endpoints.find(e => e.idx === startIdx) ?? endpoints[1];
    const toItem = endpoints.find(e => e.idx !== fromItem.idx)!;
    connectExistingNodes(fromItem.idx, toItem.idx);
  }, [connectExistingNodes, showDrawingHint]);

  const openDrawingContextMenu = (event: MouseEvent, surface: HTMLDivElement) => {
    const map = mapRef.current;
    if (!editorPage || reviewing || !map || isRoutingRef.current) return false;
    const editable = isDrawingMode && editorLineStatus !== 'deleted';
    if (stationHold.current || stationMoveId.current) {
      event.preventDefault();
      event.stopPropagation();
      if (!stationHold.current) cancelStationMove();
      return true;
    }
    const bounds = surface.getBoundingClientRect();
    const pixel = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    const target = event.target instanceof Element ? event.target.closest('[data-drawing-point]') : null;
    const layer = viewportSelectionRef.current;
    const pick = layer && pickStation(layer, pixel, p => map.lngLatToContainer(p), true);
    const node = editable
      ? drawingNodeAt(
        drawnPointsRef.current,
        target?.getAttribute('data-drawing-point') ?? null,
        pixel,
        point => map.lngLatToContainer([point.lng, point.lat]),
      )
      : undefined;
    const edge = editable && !node ? findDrawingEdge(map, pixel) : undefined;
    if (!pick && !node && !edge) return false;
    event.preventDefault();
    event.stopPropagation();
    const location = {
      x: Math.max(8, Math.min(event.clientX, window.innerWidth - 170)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - (node?.isStop ? 160 : 100))),
    };
    const edit = () => {
      setEditorPick(undefined);
      if (edge) setDrawingMenu({ ...location, edge });
      else if (node) setDrawingMenu({ ...location, nodeId: node.id });
    };
    if (pick) {
      closeDrawingMenu();
      setEditorPick({ ...pick, edit: node || edge ? edit : undefined });
    } else {
      edit();
    }
    return true;
  };

  // Handle near misses before the map converts a tap into a new snapped stop.
  const touchHandledUntil = useRef(0);
  const drawingPointerActions = {
    touchTap: (event: PointerEvent, surface: HTMLDivElement) => {
      const map = mapRef.current;
      if (!map || stationMoveId.current || Date.now() < suppressStationMoveClick.current) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('button, input, a, [role="button"]')) return;
      const bounds = surface.getBoundingClientRect();
      const points = drawnPointsRef.current;
      const node = drawingNodeAt(points, target?.closest('[data-drawing-point]')?.getAttribute('data-drawing-point') ?? null,
        { x: event.clientX - bounds.left, y: event.clientY - bounds.top },
        point => map.lngLatToContainer([point.lng, point.lat]), TOUCH_NODE_RADIUS);
      if (!node) return;
      handleDrawingNodeClick(points.indexOf(node));
      // Ignore both the SDK click and the browser's compatibility click for this tap only.
      touchHandledUntil.current = Date.now() + 500;
      suppressStationMoveClick.current = touchHandledUntil.current;
    },
    openMenu: openDrawingContextMenu,
    press: (event: PointerEvent, surface: HTMLDivElement) => {
      if (suppressStationMoveClick.current === touchHandledUntil.current) suppressStationMoveClick.current = 0;
      startStationHold(event, surface);
    },
    move: trackStationPointer,
    release: finishStationHold,
    cancel: cancelStationMove,
    lost: handleStationCaptureLost,
    leave: handleStationPointerLeave,
    click: handleStationPlacementClick,
  };
  const drawingPointerActionsRef = useRef(drawingPointerActions);
  drawingPointerActionsRef.current = drawingPointerActions;

  useEffect(() => {
    const surface = containerRef.current;
    if (!surface || !editorPage || !mapInstance || reviewing) return;
    if (!isDrawingMode || editorLineStatus === 'deleted') {
      const inspect = (event: MouseEvent) => {
        if (event.composedPath().includes(surface)) drawingPointerActionsRef.current.openMenu(event, surface);
      };
      window.addEventListener('contextmenu', inspect, true);
      return () => window.removeEventListener('contextmenu', inspect, true);
    }
    return bindDrawingPointerEvents(window, surface, {
      openMenu: (...args) => drawingPointerActionsRef.current.openMenu(...args),
      touchTap: (...args) => drawingPointerActionsRef.current.touchTap(...args),
      press: (...args) => drawingPointerActionsRef.current.press(...args),
      move: event => drawingPointerActionsRef.current.move(event),
      release: event => drawingPointerActionsRef.current.release(event),
      cancel: () => drawingPointerActionsRef.current.cancel(),
      lost: event => drawingPointerActionsRef.current.lost(event),
      leave: () => drawingPointerActionsRef.current.leave(),
      click: event => drawingPointerActionsRef.current.click(event),
    });
  }, [editorPage, mapInstance, isDrawingMode, reviewing, editorLineStatus]);

  const handleDrawingMapClick = useCallback((e: any) => {
    const AMap = window.AMap;
    if (
      !AMap
      || editorLineStatusRef.current === 'deleted'
      || stationMoveId.current
      || Date.now() < suppressStationMoveClick.current
    ) return;

    if (drawingSubModeRef.current === 'cut') return;
    if (drawingSubModeRef.current === 'select') {
      const map = mapRef.current;
      if (!map || !e.lnglat || isRoutingRef.current) return;
      const pixel = map.lngLatToContainer(e.lnglat);
      const edge = findDrawingEdge(map, pixel);
      setSelectedEdgeId(edge?.edgeId ?? null);
      if (edge) { setSelectedPointIdx(null); setEditorPick(undefined); }
      else pickEditorRef.current(getLatLng(e.lnglat));
      return;
    }

    if (isRoutingRef.current) {
      console.log('路由搜索中，忽略重复点击');
      return;
    }

    let snappedStop: { name: string; lng: number; lat: number } | null = null;
    const map = mapRef.current;
    const layer = viewportSelectionRef.current;
    if (map && layer && map.getZoom() >= CITY_DETAIL_ZOOM) {
      const pixel = map.lngLatToContainer([e.lnglat.lng, e.lnglat.lat]);
      let nearest = 14;
      for (const stop of layer.stops()) {
        const stopName = stop?.name?.trim?.();
        if (!stopName) continue;
        const [stopLng, stopLat] = getLatLng(stop.location);
        const where = map.lngLatToContainer([stopLng, stopLat]);
        const distance = Math.hypot(pixel.x - where.x, pixel.y - where.y);
        if (distance < nearest) {
          nearest = distance;
          snappedStop = { name: platformStopName(stopName), lng: stopLng, lat: stopLat };
        }
      }
    }

    const clickedLngLat = snappedStop
      ? { lng: snappedStop.lng, lat: snappedStop.lat }
      : { lng: e.lnglat.lng, lat: e.lnglat.lat };
    const currentPoints = drawnPointsRef.current;
    const currentEdges = drawnEdgesRef.current;

    if (currentPoints.length === 0) {
      const firstPt: DrawnNode = {
        id: 'pt_' + Date.now(),
        lng: clickedLngLat.lng,
        lat: clickedLngLat.lat,
        name: snappedStop ? snappedStop.name : '站点1',
        isStop: true,
      };
      setUndoStack(u => [...u, { points: currentPoints, edges: currentEdges, selectedIdx: selectedPointIdxRef.current }]);
      setRedoStack([]);
      setDrawnPoints([firstPt]);
      setDrawnEdges([]);
      setSelectedPointIdx(0);
      return;
    }

    const fromIdx = selectedPointIdxRef.current;
    const fromNode = fromIdx !== null ? currentPoints[fromIdx] : null;
    if (!fromNode || fromIdx === null) {
      showDrawingHint('请先点击一个端点作为开始点');
      return;
    }

    if (nodeDegree(currentEdges, fromNode.id) >= 2) {
      showDrawingHint('当前开始点已连接两条线段，不能产生支线；请先点击端点或切断线段');
      return;
    }

    const mode: 'snap' | 'straight' = drawingSubModeRef.current === 'straight' ? 'straight' : 'snap';
    routeBetweenCoords(fromNode, clickedLngLat, mode, coords => {
      if (!coords || !coords.length) {
        showDrawingHint('该路段无法通行或未找到可行路线，可切换直线模式');
        return;
      }
      const snapPoints = drawnPointsRef.current;
      const snapEdges = drawnEdgesRef.current;
      const currFrom = snapPoints[fromIdx];
      if (!currFrom || nodeDegree(snapEdges, currFrom.id) >= 2) {
        showDrawingHint('当前开始点已连接两条线段，不能产生支线');
        return;
      }

      const path = [...coords];
      const snappedStart = path[0];
      const snappedEnd = path[path.length - 1];

      if (currFrom.isStop && (currFrom.lng !== snappedStart.lng || currFrom.lat !== snappedStart.lat)) {
        path.unshift({ lng: currFrom.lng, lat: currFrom.lat });
      }
      if (snappedStop && (snappedStop.lng !== snappedEnd.lng || snappedStop.lat !== snappedEnd.lat)) {
        path.push({ lng: snappedStop.lng, lat: snappedStop.lat });
      }

      const endCoord = snappedStop || mode === 'straight' ? clickedLngLat : snappedEnd;

      const newNode: DrawnNode = {
        id: 'pt_' + Date.now(),
        lng: endCoord.lng,
        lat: endCoord.lat,
        name: snappedStop ? snappedStop.name : '',
        isStop: Boolean(snappedStop),
      };
      const newEdge: DrawnEdge = {
        id: 'edge_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        fromId: currFrom.id,
        toId: newNode.id,
        path,
      };

      setUndoStack(u => [...u, { points: snapPoints, edges: snapEdges, selectedIdx: selectedPointIdxRef.current }]);
      setRedoStack([]);
      setDrawnPoints(curr => {
        const updated = [...curr];
        if (updated[fromIdx] && !updated[fromIdx].isStop && mode === 'snap') {
          updated[fromIdx] = {
            ...updated[fromIdx],
            lng: snappedStart.lng,
            lat: snappedStart.lat,
          };
        }
        return [...updated, newNode];
      });
      setDrawnEdges(curr => [...curr, newEdge]);
      setSelectedPointIdx(snapPoints.length);
    });
  }, [findDrawingEdge, routeBetweenCoords, showDrawingHint]);

  const swapEditorStops = (first: string, second: string) => {
    if (isRoutingRef.current) return;
    const next = swapDrawingStopNames(drawnPoints, first, second);
    if (next === drawnPoints) return;
    setUndoStack(stack => [...stack, { points: drawnPoints, edges: drawnEdges, selectedIdx: selectedPointIdx }]);
    setRedoStack([]);
    setDrawnPoints(next);
    showDrawingHint('已互换两站站名');
  };

  const handleAddStopAtSelected = () => {
    if (selectedPointIdx === null) return;
    const pt = drawnPoints[selectedPointIdx];
    setNamingStopIdx(selectedPointIdx);
    if (pt.isStop && pt.name) {
      setNamingValue(pt.name);
      setNamingStopType(normalizeStopType(pt.stopType) ?? 'standard');
      setNamingTimedNote(pt.timedNote ?? '');
    } else {
      const currentStopCount = drawnPointsRef.current.filter(p => p.isStop).length;
      setNamingValue(`站点${currentStopCount + 1}`);
      setNamingStopType('standard');
      setNamingTimedNote('');
    }
  };

  const handleSaveStopName = () => {
    if (namingStopIdx === null && !stationInsertion) return;
    const value = resolveStopName(namingValue, namingStopType);
    if (!value) {
      alert('站点名称不能为空！');
      return;
    }
    const cleanStopType = namingStopType !== 'standard' ? namingStopType : undefined;
    const cleanTimedNote = namingStopType === 'timed' && namingTimedNote.trim()
      ? namingTimedNote.trim().slice(0, 60)
      : undefined;

    if (stationInsertion) {
      const graph = {
        nodes: drawnPoints,
        edges: drawnEdges,
        startNodeId: selectedPointIdx === null ? null : drawnPoints[selectedPointIdx]?.id ?? null,
      };
      const next = insertStopOnDrawingEdge(graph, stationInsertion, {
        id: crypto.randomUUID(),
        name: value,
        stopType: cleanStopType,
        timedNote: cleanTimedNote,
      });
      if (next === graph) {
        showDrawingHint('该位置已是站点，或线段已变化。');
      } else {
        setUndoStack(u => [...u, { points: drawnPoints, edges: drawnEdges, selectedIdx: selectedPointIdx }]);
        setRedoStack([]);
        setDrawnPoints(next.nodes);
        setDrawnEdges(next.edges);
        setSelectedPointIdx(graph.startNodeId === null ? null : next.nodes.findIndex(node => node.id === graph.startNodeId));
        setSelectedEdgeId(null);
        setCutStartIdx(null);
      }
      setStationInsertion(undefined);
      setNamingValue('');
      setNamingStopType('standard');
      setNamingTimedNote('');
      return;
    }

    setUndoStack(u => [...u, { points: drawnPoints, edges: drawnEdges, selectedIdx: selectedPointIdx }]);
    setRedoStack([]);
    setDrawnPoints(prev => prev.map((pt, idx) => (idx === namingStopIdx ? {
      ...pt,
      isStop: true,
      name: value,
      stopType: cleanStopType,
      timedNote: cleanTimedNote,
    } : pt)));
    setNamingStopIdx(null);
    setNamingValue('');
    setNamingStopType('standard');
    setNamingTimedNote('');
  };

  const handleClearStopAtIndex = (targetIdx: number) => {
    const target = drawnPoints[targetIdx];
    if (!target || !target.isStop) return;
    setUndoStack(u => [...u, { points: drawnPoints, edges: drawnEdges, selectedIdx: selectedPointIdx }]);
    setRedoStack([]);
    const next = clearStopAtNode(
      {
        nodes: drawnPoints,
        edges: drawnEdges,
        startNodeId: selectedPointIdx !== null ? drawnPoints[selectedPointIdx]?.id ?? null : null,
      },
      target.id,
    );
    setDrawnPoints(next.nodes);
    if (namingStopIdx === targetIdx) {
      setNamingStopIdx(null);
      setNamingValue('');
    }
    showDrawingHint(`已删除站点「${target.name || '未命名站点'}」（保留节点与连线）`);
  };

  const handleDeletePointAtIndex = (targetIdx: number) => {
    if (isRoutingRef.current) return;
    const target = drawnPoints[targetIdx];
    if (!target) return;
    setUndoStack(u => [...u, { points: drawnPoints, edges: drawnEdges, selectedIdx: selectedPointIdx }]);
    setRedoStack([]);
    const { graph: next, nextSelectedId } = removeNodeAndIncidentEdges(
      {
        nodes: drawnPoints,
        edges: drawnEdges,
        startNodeId: selectedPointIdx !== null ? drawnPoints[selectedPointIdx]?.id ?? null : null,
      },
      target.id,
    );
    setDrawnPoints(next.nodes);
    setSelectedEdgeId(null);
    setCutStartIdx(null);
    setDrawnEdges(next.edges);
    const nextIdx = nextSelectedId ? next.nodes.findIndex(n => n.id === nextSelectedId) : -1;
    setSelectedPointIdx(nextIdx >= 0 ? nextIdx : null);
    if (namingStopIdx !== null) {
      setNamingStopIdx(null);
      setNamingValue('');
    }
    showDrawingHint(target.isStop ? `已删除点「${target.name || '未命名站点'}」及其相连线段` : '已删除选中节点及其相连线段');
  };

  const handleDeleteDrawingEdge = (edgeId: string) => {
    if (isRoutingRef.current || !drawnEdges.some(edge => edge.id === edgeId)) return;
    setUndoStack(u => [...u, { points: drawnPoints, edges: drawnEdges, selectedIdx: selectedPointIdx }]);
    setRedoStack([]);
    setDrawnEdges(edges => edges.filter(edge => edge.id !== edgeId));
    setSelectedEdgeId(null);
    setCutStartIdx(null);
    showDrawingHint('已删除线段，两端节点保留');
  };

  useEffect(() => {
    if (!editorPage || !isDrawingMode || reviewing || editorLineStatus === 'deleted') return;
    const onDrawingKey = (event: KeyboardEvent) => {
      const practice = document.querySelector('[data-drawing-practice]');
      if (practice && !practice.contains(containerRef.current)) return;
      if (
        event.defaultPrevented
        || event.isComposing
        || event.altKey
        || isRoutingRef.current
        || editorSubmitting
        || showSubmitModal
        || showSettings
        || showExitConfirm
        || namingStopIdx !== null
        || stationInsertion
        || document.querySelector('dialog[open]')
        || (event.target instanceof HTMLElement && (
          event.target.isContentEditable
          || event.target.closest('input, textarea, select, [role="textbox"]')
        ))
      ) return;
      if (event.key === 'Escape' && (stationMoveId.current || stationHold.current)) {
        event.preventDefault();
        cancelStationMove();
        return;
      }
      const key = event.key.toLowerCase();
      if (event.ctrlKey || event.metaKey) {
        if (key === 'z' && !event.shiftKey) { event.preventDefault(); handleUndo(); }
        else if (key === 'y' || (key === 'z' && event.shiftKey)) { event.preventDefault(); handleRedo(); }
      } else if (event.shiftKey && /^Key[A-Z]$/.test(event.code)) {
        if (event.repeat || stationMoveId.current || stationHold.current) return;
        const button = (practice ?? document).querySelector<HTMLButtonElement>(
          `.editor-tool-row button[aria-keyshortcuts="Shift+${event.code.slice(3)}"]`,
        );
        if (!button || button.disabled) return;
        event.preventDefault();
        closeDrawingMenu();
        button.click();
      } else if (key === 'delete' && drawingSubMode === 'select' && !stationMoveId.current) {
        if (selectedEdgeId) { event.preventDefault(); handleDeleteDrawingEdge(selectedEdgeId); }
        else if (selectedPointIdx !== null) { event.preventDefault(); handleDeletePointAtIndex(selectedPointIdx); }
      }
    };
    window.addEventListener('keydown', onDrawingKey);
    return () => window.removeEventListener('keydown', onDrawingKey);
  });

  const resolvePlatform = (index: number, choice?: PlatformChoice) => {
    const node = drawnPoints[index];
    if (!node?.reverseChoices || isRoutingRef.current || stationMoveId.current) return;
    const graph = choosePlatform({ nodes: drawnPoints, edges: drawnEdges, startNodeId: null }, node.id, choice);
    setUndoStack(stack => [...stack, { points: drawnPoints, edges: drawnEdges, selectedIdx: selectedPointIdx }]);
    setRedoStack([]);
    setDrawnPoints(graph.nodes);
    setDrawnEdges(graph.edges);
    suppressStationMoveClick.current = Date.now() + 300;
  };

  useDrawingLayer({
    resolvePlatform,
    drawingGroupRef,
    mapInstance,
    editorPage,
    isDrawingMode,
    reviewing,
    editorLineStatus,
    drawingSubMode,
    drawnPoints,
    drawnEdges,
    selectedPointIdx,
    selectedEdgeId,
    cutStartIdx,
    isRoutingRef,
    stationMoveId,
    suppressStationMoveClick,
    setSelectedEdgeId,
    setSelectedPointIdx,
    handleDrawingNodeClick,
  });

  return {
    beginStationMove,
    cancelStationMove,
    stationMoveOverlay,
    isMovingStation,
    handleCloseLoop,
    handleDrawingMapClick,
    swapEditorStops,
    handleAddStopAtSelected,
    handleSaveStopName,
    handleClearStopAtIndex,
    handleDeletePointAtIndex,
    handleDeleteDrawingEdge,
    resolvePlatform,
  };
}
