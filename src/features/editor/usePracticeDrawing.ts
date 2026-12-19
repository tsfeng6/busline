import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { AMapMap } from '../../types/amap';
import type { DrawnNode, DrawnEdge, DrawingEdgePosition } from '../../utils/routeDrawingGraph';
import type { StopType } from '../../utils/cityDatasetV2';
import type { DrawingSubMode } from './drawingState';
import type { DrawingGroup } from './useDrawingLayer';
import { useDrawingHistory } from './useDrawingHistory';
import { useDrawingContextMenu } from './useDrawingContextMenu';
import { useEditorDrawingActions } from './useEditorDrawingActions';

function useCurrent<T>(value: T) {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

// Share editing operations, but never mount the workspace storage or submission hooks.
export function usePracticeDrawing(map: AMapMap, containerRef: RefObject<HTMLDivElement | null>) {
  const [points, setPoints] = useState<DrawnNode[]>([]);
  const [edges, setEdges] = useState<DrawnEdge[]>([]);
  const [mode, setMode] = useState<DrawingSubMode>('straight');
  const [selected, setSelected] = useState<number | null>(null);
  const [edge, setEdge] = useState<string | null>(null);
  const [cut, setCut] = useState<number | null>(null);
  const [insertion, setInsertion] = useState<DrawingEdgePosition>();
  const [naming, setNaming] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [type, setType] = useState<StopType>('standard');
  const [note, setNote] = useState('');
  const [hint, setHint] = useState('');
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState(false);
  const routing = useRef(false);
  const menu = useDrawingContextMenu();
  const [historyAction, setHistoryAction] = useState('');
  const history = useDrawingHistory({
    isBlocked: () => routing.current,
    readCurrent: () => ({ points, edges, selectedIdx: selected }),
    restore: entry => {
      setPoints(entry.points); setEdges(entry.edges); setSelected(entry.selectedIdx);
      setCut(null); setEdge(null); setHint('');
    },
  });
  function undo() {
    if (!history.undoStack.length || routing.current) return;
    history.handleUndo();
    setHistoryAction('undo');
  }
  function redo() {
    if (!history.redoStack.length || routing.current) return;
    history.handleRedo();
    setHistoryAction('redo');
  }
  const showHint = useCallback((message: string) => setHint(message), []);
  useEffect(() => {
    if (!hint) return;
    const timer = window.setTimeout(() => setHint(''), 3400);
    return () => clearTimeout(timer);
  }, [hint]);
  const drawingGroupRef = useRef<DrawingGroup | null>(null);
  const actions = useEditorDrawingActions({
    editorPage: true, reviewing: false, isDrawingMode: true,
    editorLineStatus: 'normal', editorLineStatusRef: useRef('normal' as const),
    drawingSubMode: mode, drawingSubModeRef: useCurrent(mode), setDrawingSubMode: setMode,
    mapInstance: map, mapRef: useRef(map), containerRef, isRoutingRef: routing,
    viewportSelectionRef: useRef(null), pickEditorRef: useRef(() => {}), drawingGroupRef,
    drawnPoints: points, setDrawnPoints: setPoints, drawnPointsRef: useCurrent(points),
    drawnEdges: edges, setDrawnEdges: setEdges, drawnEdgesRef: useCurrent(edges),
    selectedPointIdx: selected, setSelectedPointIdx: setSelected, selectedPointIdxRef: useCurrent(selected),
    selectedEdgeId: edge, setSelectedEdgeId: setEdge, cutStartIdx: cut, setCutStartIdx: setCut, cutStartIdxRef: useCurrent(cut),
    setUndoStack: history.setUndoStack, setRedoStack: history.setRedoStack, handleUndo: undo, handleRedo: redo,
    setDrawingMenu: menu.setDrawingMenu, closeDrawingMenu: menu.closeDrawingMenu, setEditorPick: () => {},
    stationInsertion: insertion, setStationInsertion: setInsertion, namingStopIdx: naming, setNamingStopIdx: setNaming,
    namingValue: name, setNamingValue: setName, namingStopType: type, setNamingStopType: setType,
    namingTimedNote: note, setNamingTimedNote: setNote, editorSubmitting: false, showSubmitModal: info,
    showSettings: false, showExitConfirm: false, setLoading: setBusy, showDrawingHint: showHint,
  });
  useEffect(() => {
    const group = drawingGroupRef.current;
    return () => {
      if (group) { group.clearOverlays(); map.remove(group); }
      drawingGroupRef.current = null;
    };
  }, [map]);
  const click = actions.handleDrawingMapClick;
  useEffect(() => {
    if (info || naming !== null || insertion) return;
    map.on('click', click);
    return () => map.off('click', click);
  }, [map, click, info, naming, insertion]);
  useEffect(() => { if (mode !== 'cut') setCut(null); }, [mode]);

  function rename(index: number) {
    const point = points[index];
    setSelected(index); setEdge(null); setNaming(index);
    setName(point.name); setType(point.stopType ?? 'standard'); setNote(point.timedNote ?? '');
  }
  return {
    points, edges, mode, setMode, selected, setSelected, edge, setEdge, cut, busy, hint, info, setInfo,
    menu, actions, historyAction, undo, redo, canUndo: !!history.undoStack.length, canRedo: !!history.redoStack.length,
    rename, naming, insertion, setInsertion,
    namingProps: {
      namingValue: name, setNamingValue: setName, stopType: type, setStopType: setType, timedNote: note, setTimedNote: setNote,
      onCancel: () => { setNaming(null); setInsertion(undefined); setName(''); setType('standard'); setNote(''); },
      handleSaveStopName: actions.handleSaveStopName,
    },
  };
}
