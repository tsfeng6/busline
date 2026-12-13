import React, { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { useRouteDirections } from '../../components/useRouteDirections';
import type { ViewportTransitSelection } from '../../components/ViewportTransitLayer';
import type { TransitSource } from '../../data/transitSource';
import { isEditPath } from '../../pages/pagePath';
import type { AMapMap, AMapMarker, AMapOverlay, AMapOverlayGroup } from '../../types/amap';
import type { BusLine } from '../../types';
import type { Contribution } from '../../utils/contributionAgreement';
import { orientPublishedRoute } from '../../utils/routeDirectionOrder';
import {
  drawingRouteEndpoints,
  graphFromBusLine,
  serializeDrawingGraph,
  type DrawingEdgePosition,
  type DrawnEdge,
  type DrawnNode,
} from '../../utils/routeDrawingGraph';
import { routeEditRequest, type EditableLine, type EditorDraft, type RouteDirection } from '../../utils/routeEditClient';
import { reverseDirection } from '../../utils/reverseDirection';
import { applyPublishedReverse, applyReverseRoad, planReverseRoad, recoverReverseSegments } from '../../utils/reverseRoad';
import { stationStopMatches, type StationToRename } from '../../utils/stationRename';
import { stopNameKey } from '../../utils/stopIdentity';
import { createWorkspaceBranch, nextWorkspaceBranchNumber, workspaceBranchBase } from '../../utils/workspaceBranch';
import { useDrawingNotice } from './DrawingNotice';
import type { DrawingSubMode } from './drawingState';
import { pickEditorFeature, type MapPick } from './EditorMapPick';
import type { DraftPreview, EditorTab, RouteComparison } from './RouteEditPanel';
import { submitWorkspace, type WorkspaceGateway } from './submitWorkspace';
import { useDrawingContextMenu } from './useDrawingContextMenu';
import { useDrawingHistory } from './useDrawingHistory';
import type { DrawingGroup } from './useDrawingLayer';
import { useEditorDrawingActions } from './useEditorDrawingActions';
import { useEditorSchedule } from './useEditorSchedule';
import { draftIssue, issuePoint, workspaceIssue } from './workspaceIssue';
import { captureWorkspace, openWorkspace } from './workspaceStorage';
import { additionalDirections, orderedWorkspaceSteps, type StationDraft } from './workspaceSubmission';

export type EditorTargetState = (Omit<EditableLine, 'target' | 'revision'> & {
  target?: string;
  revision?: string;
  base?: string;
  draft?: EditorDraft;
  originalPoints: DrawnNode[];
  originalEdges: DrawnEdge[];
}) | null;

export interface UseEditorSessionOptions {
  transit: TransitSource;
  workspaceGateway: WorkspaceGateway;
  gamePage: boolean;
  gameAccount: { id: string; displayName: string } | null;
  currentCity: string;
  mapRef: MutableRefObject<AMapMap | null>;
  mapInstance: AMapMap | null;
  containerRef: MutableRefObject<HTMLDivElement | null>;
  lineGroupRef: MutableRefObject<AMapOverlayGroup | null>;
  activeBusLinePolylineRef: MutableRefObject<AMapOverlay | null>;
  viewportSelectionRef: MutableRefObject<ViewportTransitSelection | null>;
  drawingGroupRef: MutableRefObject<DrawingGroup | null>;
  editorPage: boolean;
  setEditorPage: React.Dispatch<React.SetStateAction<boolean>>;
  editorPageRef: MutableRefObject<boolean>;
  editorTab: EditorTab;
  setEditorTab: React.Dispatch<React.SetStateAction<EditorTab>>;
  reviewing: boolean;
  isDrawingMode: boolean;
  setIsDrawingMode: React.Dispatch<React.SetStateAction<boolean>>;
  isDrawingModeRef: MutableRefObject<boolean>;
  drawnPoints: DrawnNode[];
  setDrawnPoints: React.Dispatch<React.SetStateAction<DrawnNode[]>>;
  showSettings: boolean;
  openSignIn: () => void;
  setLoading: (loading: boolean) => void;
  selectedStop: any | null;
  selectionPos: [number, number] | null;
  clearMapCardsForEditor: () => void;
  setActiveBusLine: React.Dispatch<React.SetStateAction<any | null>>;
  setIsBoxSelectMode: React.Dispatch<React.SetStateAction<boolean>>;
  setBoxSelectedStops: React.Dispatch<React.SetStateAction<any[]>>;
  setViewportDetailReady: React.Dispatch<React.SetStateAction<boolean>>;
  editorSearchedStop: { name: string; location: [number, number] } | null;
  setEditorSearchedStop: React.Dispatch<React.SetStateAction<{ name: string; location: [number, number] } | null>>;
}

export function useEditorSession(options: UseEditorSessionOptions) {
  const {
    transit,
    workspaceGateway,
    gamePage,
    gameAccount,
    currentCity,
    mapRef,
    mapInstance,
    containerRef,
    lineGroupRef,
    activeBusLinePolylineRef,
    viewportSelectionRef,
    drawingGroupRef,
    editorPage,
    setEditorPage,
    editorPageRef,
    editorTab,
    setEditorTab,
    reviewing,
    isDrawingMode,
    setIsDrawingMode,
    isDrawingModeRef,
    drawnPoints,
    setDrawnPoints,
    showSettings,
    openSignIn,
    setLoading,
    selectedStop,
    selectionPos,
    clearMapCardsForEditor,
    setActiveBusLine,
    setIsBoxSelectMode,
    setBoxSelectedStops,
    setViewportDetailReady,
    editorSearchedStop,
    setEditorSearchedStop,
  } = options;

  const [editorSearch, setEditorSearch] = useState(() => window.location.search);
  const [reviewComparison, setReviewComparison] = useState<RouteComparison | null>(null);
  const [reviewView, setReviewView] = useState<'both' | 'before' | 'after'>('both');

  useEffect(() => {
    editorPageRef.current = editorPage;
    if (!gamePage) document.title = editorPage ? '绘制 · 巴士线路图' : '巴士线路图';
  }, [editorPage, gamePage]);

  const draftPreviewGroupRef = useRef<AMapOverlayGroup | null>(null);
  const draftPreviewFitRef = useRef('');
  const editorSearchedStopMarkerRef = useRef<AMapMarker | null>(null);
  const isRoutingRef = useRef(false);

  const [stationRename, setStationRename] = useState<StationToRename>();
  const [stationDraftToEdit, setStationDraftToEdit] = useState<StationDraft>();
  const [stationEditNotice, setStationEditNotice] = useState('');
  useEffect(() => { setStationEditNotice(''); }, [selectedStop?.name, selectedStop?.city, selectionPos]);

  const [workspaceCollapsed, setWorkspaceCollapsed] = useState(false);
  const [editorPick, setEditorPick] = useState<MapPick>();
  const pickEditorRef = useRef<(point: [number, number]) => void>(() => {});

  const [showExitConfirm, setShowExitConfirm] = useState(false);
  useEffect(() => {
    isDrawingModeRef.current = isDrawingMode && !reviewing;
  }, [isDrawingMode, reviewing]);

  const [editorTarget, setEditorTarget] = useState<EditorTargetState>(null);
  const [editorLineStatus, setEditorLineStatus] = useState<'normal' | 'suspended' | 'deleted'>('normal');
  const [applyToAllDirections, setApplyToAllDirections] = useState(true);
  const editorLineStatusRef = useRef(editorLineStatus);
  editorLineStatusRef.current = editorLineStatus;
  const [editorVersion, setEditorVersion] = useState(0);
  const nextNewLineNumber = useRef(1);
  const restoreEditorInfo = useRef<(() => void) | null>(null);
  const beforeEditorBack = useRef<() => void>(() => {});
  const [editorDrafts, setEditorDrafts] = useState<EditorDraft[]>([]);
  const [stationDrafts, setStationDrafts] = useState<StationDraft[]>([]);
  const [workspaceOrder, setWorkspaceOrder] = useState<string[]>([]);

  useEffect(() => {
    setWorkspaceOrder(order => {
      const next = orderedWorkspaceSteps(editorDrafts, stationDrafts, order).map(step => step.draft.localId);
      return next.length === order.length && next.every((id, index) => id === order[index]) ? order : next;
    });
  }, [editorDrafts, stationDrafts]);

  const [editorLineLoading, setEditorLineLoading] = useState(false);
  const [draftPreviews, setDraftPreviews] = useState<DraftPreview[]>([]);
  useEffect(() => {
    if (!editorPage) setDraftPreviews([]);
  }, [editorPage]);

  useEffect(() => {
    const map = mapInstance;
    const AMap = window.AMap;
    if (!map || !AMap) return;
    if (!draftPreviewGroupRef.current) {
      draftPreviewGroupRef.current = new AMap.OverlayGroup();
      map.add(draftPreviewGroupRef.current);
    }
    draftPreviewGroupRef.current.clearOverlays();
    draftPreviewFitRef.current = '';
    if (!draftPreviews.length) return;
    const overlays: AMapOverlay[] = [];
    const polylines: AMapOverlay[] = [];
    for (const preview of draftPreviews) {
      const path = preview.line.path || [];
      if (path.length < 2) continue;
      const polyline = new AMap.Polyline({
        path,
        strokeColor: preview.color,
        strokeWeight: 6,
        strokeOpacity: 0.95,
        isOutline: true,
        outlineColor: '#ffffff',
        borderWeight: 1.5,
        zIndex: 120,
        lineJoin: 'round',
        lineCap: 'round',
      });
      polylines.push(polyline);
      overlays.push(polyline);
      for (const stop of preview.line.via_stops || []) {
        overlays.push(new AMap.CircleMarker({
          center: [stop.location.lng, stop.location.lat],
          radius: 4,
          fillColor: preview.color,
          fillOpacity: 1,
          strokeColor: '#ffffff',
          strokeWeight: 1.5,
          zIndex: 121,
        }));
      }
    }
    draftPreviewGroupRef.current.addOverlays(overlays);
    const key = draftPreviews.map(preview => preview.id).join('|');
    if (key !== draftPreviewFitRef.current && polylines.length) {
      draftPreviewFitRef.current = key;
      map.setFitView(polylines, false, [60, 60, 160, 60]);
    }
  }, [draftPreviews, mapInstance]);

  const [editorSubmitting, setEditorSubmitting] = useState(false);
  const [editorSubmitNotice, setEditorSubmitNotice] = useState('');
  const openedEditorLine = useRef('');
  const editorSchedule = useEditorSchedule();
  const {
    editorFirst, setEditorFirst, editorLast, setEditorLast, editorScheduleType, setEditorScheduleType,
    editorDepartures, setEditorDepartures, editorDatedSchedule, setEditorDatedSchedule, editorServicePlans,
    setEditorServicePlans, loadEditorSchedule, serviceCalendarDraft, editorCalendar,
    editorScheduleIncomplete, editedSchedule, scheduleChanged,
  } = editorSchedule;

  const [drawnEdges, setDrawnEdges] = useState<DrawnEdge[]>([]);
  const drawnPointsRef = useRef<DrawnNode[]>(drawnPoints);
  const drawnEdgesRef = useRef<DrawnEdge[]>(drawnEdges);
  useEffect(() => { drawnPointsRef.current = drawnPoints; }, [drawnPoints]);
  useEffect(() => { drawnEdgesRef.current = drawnEdges; }, [drawnEdges]);

  const [selectedPointIdx, setSelectedPointIdx] = useState<number | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const { drawingMenu, setDrawingMenu, drawingMenuRef, closeDrawingMenu } = useDrawingContextMenu();
  const [stationInsertion, setStationInsertion] = useState<DrawingEdgePosition>();
  const [editorStopsOpen, setEditorStopsOpen] = useState<boolean>(() =>
    typeof window === 'undefined' ? true : window.innerWidth >= 768,
  );
  const selectedPointIdxRef = useRef<number | null>(selectedPointIdx);
  useEffect(() => { selectedPointIdxRef.current = selectedPointIdx; }, [selectedPointIdx]);

  const [cutStartIdx, setCutStartIdx] = useState<number | null>(null);
  const cutStartIdxRef = useRef<number | null>(cutStartIdx);
  useEffect(() => { cutStartIdxRef.current = cutStartIdx; }, [cutStartIdx]);

  const [drawingHint, setDrawingHint] = useState('');
  const drawingHintTimerRef = useRef<number | null>(null);
  const showDrawingHint = useCallback((message: string) => {
    setDrawingHint(message);
    if (drawingHintTimerRef.current) window.clearTimeout(drawingHintTimerRef.current);
    drawingHintTimerRef.current = window.setTimeout(() => setDrawingHint(''), 3200);
  }, []);

  const [namingStopIdx, setNamingStopIdx] = useState<number | null>(null);
  const [namingValue, setNamingValue] = useState('');

  const [drawingSubMode, setDrawingSubMode] = useState<DrawingSubMode>('snap');
  const drawingSubModeRef = useRef(drawingSubMode);
  useEffect(() => {
    drawingSubModeRef.current = drawingSubMode;
    if (drawingSubMode !== 'cut') setCutStartIdx(null);
    if (drawingSubMode !== 'select') setSelectedEdgeId(null);
  }, [drawingSubMode]);

  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const { showDrawNotice, noticeCountdown, openNoticeManually, closeNotice } =
    useDrawingNotice(isDrawingMode, showSubmitModal);

  const [submitCity, setSubmitCity] = useState('');
  const [submitLineName, setSubmitLineName] = useState('');
  const [submitLineNote, setSubmitLineNote] = useState('');
  const [submitDataSourceText, setSubmitDataSourceText] = useState('');
  const [submitDataSourceImages, setSubmitDataSourceImages] = useState<string[]>([]);

  const cancelStationMoveRef = useRef<() => void>(() => {});
  const { undoStack, redoStack, setUndoStack, setRedoStack, handleUndo, handleRedo } = useDrawingHistory({
    isBlocked: () => isRoutingRef.current,
    readCurrent: () => ({ points: drawnPoints, edges: drawnEdges, selectedIdx: selectedPointIdx }),
    restore: entry => {
      cancelStationMoveRef.current();
      setSelectedEdgeId(null);
      setCutStartIdx(null);
      setDrawnPoints(entry.points);
      setDrawnEdges(entry.edges);
      setSelectedPointIdx(entry.selectedIdx);
    },
  });

  const drawingActions = useEditorDrawingActions({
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
    editorSubmitting,
    showSubmitModal,
    showSettings,
    showExitConfirm,
    setLoading,
    showDrawingHint,
  });
  cancelStationMoveRef.current = drawingActions.cancelStationMove;

  const enterEditor = useCallback((href = '/edit/') => {
    const url = new URL(href, window.location.origin);
    clearMapCardsForEditor();
    setReviewComparison(null);
    setEditorTab(new URLSearchParams(url.search).get('mode') === 'review' ? 'review' : 'draw');
    openedEditorLine.current = '';
    window.history.pushState(null, '', url.pathname + url.search);
    setEditorSearch(url.search);
    setEditorPage(true);
  }, [clearMapCardsForEditor]);

  const exitEditor = useCallback(() => {
    setReviewComparison(null);
    setShowSubmitModal(false);
    setEditorTab('draw');
    setEditorTarget(null);
    setEditorLineStatus('normal');
    setIsDrawingMode(false);
    setDrawnPoints([]);
    setDrawnEdges([]);
    setDrawingHint('');
    setEditorSearchedStop(null);
    setViewportDetailReady(false);
    window.history.pushState(null, '', '/');
    setEditorSearch('');
    setEditorPage(false);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const nextEditor = isEditPath(window.location.pathname);
      setShowSubmitModal(false);
      setEditorSearch(window.location.search);
      setEditorTab(new URLSearchParams(window.location.search).get('mode') === 'review' ? 'review' : 'draw');
      if (!nextEditor) {
        beforeEditorBack.current();
        setReviewComparison(null);
        setEditorTarget(null);
        setEditorLineStatus('normal');
        setIsDrawingMode(false);
        setDrawnPoints([]);
        setDrawnEdges([]);
        setDrawingHint('');
      } else {
        clearMapCardsForEditor();
        openedEditorLine.current = '';
      }
      setEditorPage(nextEditor);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const editQuery = useMemo(() => new URLSearchParams(editorSearch), [editorSearch]);
  const editorFamilyName = editorPage && !reviewing ? editQuery.get('family') || undefined : undefined;
  const editorFamilyCity = editQuery.get('city') || undefined;
  const editorDirections = useRouteDirections(editorFamilyCity, editorFamilyName);

  const editedDraft = (direction: Pick<RouteDirection, 'city' | 'id' | 'name'>) => editorDrafts.find(draft => draft.target
    && draft.city.trim().replace(/市$/, '') === direction.city.trim().replace(/市$/, '')
    && (direction.id ? draft.line.id === direction.id : draft.line.name === direction.name));

  const workspaceRouteChanged = Boolean(isDrawingMode && editorTarget && (
    editorTarget.originalPoints !== drawnPoints || editorTarget.originalEdges !== drawnEdges
    || scheduleChanged(editorTarget.line)
    || editorTarget.line.name !== submitLineName.trim()
    || editorLineStatus !== (editorTarget.draft?.action === 'delete' ? 'deleted' : editorTarget.line.suspended ? 'suspended' : 'normal')
  ));

  const startEditorDrawing = (target?: EditableLine, report?: 'suspended' | 'deleted', draft?: EditorDraft) => {
    if (!gameAccount) { openSignIn(); return; }
    drawingActions.cancelStationMove();
    if (activeBusLinePolylineRef.current && lineGroupRef.current) {
      lineGroupRef.current.removeOverlay(activeBusLinePolylineRef.current);
    }
    activeBusLinePolylineRef.current = null;
    setActiveBusLine(null);
    let entry = draft;
    if (!entry) {
      const localId = crypto.randomUUID();
      const city = target?.line.city || editQuery.get('city') || currentCity;
      let line = target?.line;
      if (!line) {
        let name = `新线路${nextNewLineNumber.current++}`;
        while (editorDrafts.some(item => item.line.name === name)) name = `新线路${nextNewLineNumber.current++}`;
        line = { id: localId, name, city, path: [], stops: [], via_stops: [] };
      }
      entry = {
        localId,
        city,
        line,
        target: target?.target,
        base: target?.baseHash,
        revision: target?.revision,
        reason: '',
        workspace: {
          changed: !target || Boolean(report),
          incomplete: !target,
          originalSuspended: target?.line.suspended,
          siblings: target?.siblings,
          applyToAll: Boolean(report) && !editQuery.has('family'),
        },
      };
    }
    if (entry.target) entry = { ...entry, line: orientPublishedRoute(entry.line) };
    const initialGraph = entry.workspace?.graph ?? graphFromBusLine(entry.line);
    setEditorDrafts(drafts => drafts.some(item => item.localId === entry.localId) ? drafts : [...drafts, entry]);
    setEditorTarget({
      ...entry,
      draft: entry,
      siblings: target?.siblings ?? entry.workspace?.siblings,
      originalPoints: initialGraph.nodes,
      originalEdges: initialGraph.edges,
    });
    setEditorLineStatus(report ?? (entry.action === 'delete' ? 'deleted' : entry.line.suspended ? 'suspended' : 'normal'));
    setApplyToAllDirections(report ? !editQuery.has('family') : entry.workspace?.applyToAll ?? false);
    restoreEditorInfo.current = null;
    setSubmitCity(entry.city);
    setSubmitLineName(entry.line.name);
    setSubmitLineNote(entry.note ?? '');
    setSubmitDataSourceText(entry.reason);
    setSubmitDataSourceImages(entry.photos ?? []);
    loadEditorSchedule(entry.line, entry.workspace?.serviceCalendarDraft);
    const AMap = window.AMap;
    if (mapInstance && AMap && entry.line.path.length > 1) {
      const [west, south, east, north] = entry.line.path.reduce(
        ([w, s, e, n], [lng, lat]) => [Math.min(w, lng), Math.min(s, lat), Math.max(e, lng), Math.max(n, lat)],
        [Infinity, Infinity, -Infinity, -Infinity],
      );
      mapInstance.setBounds(new AMap.Bounds([west, south], [east, north]), false, [48, 48, 48, 48]);
    } else if (initialGraph.nodes.length) {
      const first = initialGraph.nodes[0];
      mapInstance?.setZoomAndCenter(15, [first.lng, first.lat]);
    }
    setIsDrawingMode(true);
    setDrawingSubMode(entry.workspace?.reversePending ? 'select' : 'snap');
    if (entry.workspace?.reversePending) setEditorStopsOpen(true);
    setSelectedEdgeId(null);
    setDrawingMenu(undefined);
    setStationInsertion(undefined);
    setDrawingHint('');
    setDrawnPoints(initialGraph.nodes);
    setDrawnEdges(initialGraph.edges);
    setUndoStack([]);
    setRedoStack([]);
    const startIndex = initialGraph.nodes.findIndex(node => node.id === initialGraph.startNodeId);
    setSelectedPointIdx(startIndex >= 0 ? startIndex : null);
    setShowExitConfirm(false);
    setIsBoxSelectMode(false);
    setBoxSelectedStops([]);
  };

  useEffect(() => {
    const AMap = window.AMap;
    if (!reviewing || !reviewComparison || !mapInstance || !AMap) return;
    const info = new AMap.InfoWindow({ offset: new AMap.Pixel(0, -8) });
    const showPreviewInfo = (title: string, details: string, lnglat: unknown) => {
      const content = document.createElement('div');
      const heading = document.createElement('strong');
      const text = document.createElement('p');
      heading.textContent = title;
      text.textContent = details;
      content.append(heading, text);
      info.setContent(content);
      info.open(mapInstance, lnglat);
    };
    const versions = [
      { line: reviewComparison.old, color: '#AE6363', visible: reviewView !== 'after', previous: true },
      { line: reviewComparison.proposed, color: '#346DB3', visible: reviewView !== 'before', previous: false },
    ];
    const overlays = versions.flatMap(({ line, color, visible, previous }) => {
      if (!line || !visible || !line.path?.length) return [];
      const caption = previous ? '修改前' : '修改后';
      const path = new AMap.Polyline({
        path: line.path,
        strokeColor: color,
        strokeWeight: previous ? 8 : 5,
        strokeStyle: previous ? 'dashed' : 'solid',
        zIndex: previous ? 130 : 131,
        bubble: true,
      });
      path.on('click', event =>
        showPreviewInfo(line.name, `${caption} · 首末班 ${line.stime || '—'} / ${line.etime || '—'}`, event.lnglat));
      const stops = (line.via_stops ?? []).map(stop => {
        const center = [stop.location.lng, stop.location.lat];
        const marker = new AMap.CircleMarker({
          center,
          radius: previous ? 5 : 4,
          fillColor: color,
          strokeColor: '#fff',
          strokeWeight: 1,
          fillOpacity: 1,
          zIndex: 132,
          bubble: true,
        });
        marker.on('click', () => showPreviewInfo(stop.name, `${caption} · ${line.name}`, center));
        return marker;
      });
      return [path, ...stops];
    });
    if (!overlays.length) return;
    mapInstance.add(overlays);
    return () => { info.close(); mapInstance.remove(overlays); };
  }, [reviewing, reviewComparison, reviewView, mapInstance]);

  useEffect(() => {
    if (reviewComparison && !reviewComparison.proposed && reviewView === 'after') {
      setReviewView('both');
    }
  }, [reviewComparison, reviewView]);

  useEffect(() => {
    const AMap = window.AMap;
    if (!reviewing || !reviewComparison || !mapInstance || !AMap) return;
    const points = (reviewComparison.old?.path ?? []).concat(reviewComparison.proposed?.path ?? []);
    if (!points.length) return;
    const [west, south, east, north] = points.reduce(
      ([w, s, e, n], [lng, lat]) => [Math.min(w, lng), Math.min(s, lat), Math.max(e, lng), Math.max(n, lat)],
      [Infinity, Infinity, -Infinity, -Infinity],
    );
    mapInstance.setBounds(new AMap.Bounds([west, south], [east, north]), false, [58, 42, 38, 42]);
  }, [reviewing, reviewComparison, mapInstance]);

  const reversePending = editorTarget?.draft?.workspace?.reversePending;
  const pendingPlatforms = drawnPoints.filter(point => point.isStop && point.reverseChoices).length;
  const drawingCompleteError = useMemo(() => {
    if (pendingPlatforms) return '请核实反向站台。';
    if (reversePending) return '请核实走向和运营时间。';
    if (editorLineStatus === 'deleted') return '';
    const preserveGeometry = Boolean(
      editorPage && editorTarget && !editorTarget.draft?.workspace?.graph
      && editorTarget.originalPoints === drawnPoints && editorTarget.originalEdges === drawnEdges,
    );
    if (preserveGeometry && editorTarget && editorTarget.line.path.length >= 2 && (editorTarget.line.via_stops?.length ?? 0) >= 2) return '';
    const res = serializeDrawingGraph({
      nodes: drawnPoints,
      edges: drawnEdges,
      startNodeId: selectedPointIdx !== null ? drawnPoints[selectedPointIdx]?.id ?? null : null,
    }, editorTarget?.originalPoints, editorPage);
    if ('error' in res) return res.error;
    if (res.stops.some(stop => !stop.name.trim())) return '请补齐未命名站点。';
    if (res.stops.length < 2) return '请至少设置两个站点后再提交。';
    if (res.polyline.length < 2) return '请绘制连接站点的线路后再提交。';
    return '';
  }, [editorLineStatus, editorPage, editorTarget, drawnPoints, drawnEdges, selectedPointIdx, reversePending, pendingPlatforms]);

  const currentIssue = workspaceIssue(
    pendingPlatforms,
    !!reversePending,
    drawingCompleteError,
    editorLineStatus !== 'deleted' && editorScheduleIncomplete,
    submitCity,
    submitLineName,
  );

  const editorRouteEndpoints = useMemo(() => {
    if (editorPage && isDrawingMode && drawnPoints.length) {
      return drawingRouteEndpoints({ nodes: drawnPoints, edges: drawnEdges }, editorTarget?.originalPoints ?? []);
    }
    const via = editorTarget?.line.via_stops ?? [];
    return { start: via[0]?.name?.trim(), end: via.at(-1)?.name?.trim() };
  }, [editorPage, isDrawingMode, drawnPoints, drawnEdges, editorTarget]);

  const workspaceSnapshot = (): EditorDraft | undefined => {
    const entry = isDrawingMode ? editorTarget?.draft : undefined;
    if (!entry || !editorTarget) return;
    const original = entry.line;
    const graphChanged = editorTarget.originalPoints !== drawnPoints || editorTarget.originalEdges !== drawnEdges;
    const graph = {
      nodes: drawnPoints,
      edges: drawnEdges,
      startNodeId: selectedPointIdx === null ? null : drawnPoints[selectedPointIdx]?.id ?? null,
    };
    const action = editorLineStatus === 'deleted' && (entry.target || entry.missingTarget) ? 'delete' : undefined;
    const serialized = graphChanged && !action ? serializeDrawingGraph(graph, editorTarget.originalPoints, true) : undefined;
    const line: BusLine = {
      ...original,
      ...editedSchedule(original),
      name: submitLineName.trim(),
      city: submitCity.trim(),
      suspended: editorLineStatus === 'suspended' || undefined,
    };
    if (serialized && 'polyline' in serialized) {
      line.path = serialized.polyline.map(point => [point.lng, point.lat]);
      line.via_stops = serialized.stops;
      const imported = entry.workspace?.importedName;
      if (imported) {
        line.start_stop = serialized.stops[0]?.name;
        line.end_stop = serialized.stops.at(-1)?.name;
        if (line.name === imported.temporary && line.start_stop && line.end_stop) {
          line.name = imported.base + '(' + line.start_stop + '--' + line.end_stop + ')';
        }
      }
    }
    const changed = (entry.workspace?.changed ?? true) || workspaceRouteChanged;
    return {
      ...entry,
      action,
      line,
      city: line.city || '',
      note: submitLineNote.trim() || undefined,
      reason: submitDataSourceText,
      photos: submitDataSourceImages,
      workspace: {
        ...entry.workspace,
        graph: graphChanged || entry.workspace?.graph ? graph : undefined,
        serviceCalendarDraft: editorDatedSchedule && !editorCalendar ? serviceCalendarDraft : undefined,
        incomplete: Boolean(currentIssue),
        issue: currentIssue,
        changed,
        siblings: editorTarget.siblings,
        applyToAll: applyToAllDirections,
      },
    };
  };

  const saveActiveWorkspace = () => {
    const next = workspaceSnapshot();
    if (next) setEditorDrafts(drafts => drafts.map(draft => draft.localId === next.localId ? next : draft));
    return next;
  };

  beforeEditorBack.current = saveActiveWorkspace;
  const owner = gameAccount?.id;
  const [loadedOwner, setLoadedOwner] = useState<string>();
  const workspaceReady = Boolean(owner && loadedOwner === owner);
  const storage = useRef<Awaited<ReturnType<typeof openWorkspace>> | undefined>(undefined);
  const restoreRoute = useRef<string | undefined>(undefined);
  const [storageWarning, setStorageWarning] = useState('');
  const workspaceOwner = useRef(owner);

  useEffect(() => {
    if (workspaceOwner.current !== owner) {
      if (workspaceOwner.current) {
        setEditorDrafts([]);
        setStationDrafts([]);
        setWorkspaceOrder([]);
        if (editorTarget) {
          setEditorTarget(null);
          setIsDrawingMode(false);
          setDrawnPoints([]);
          setDrawnEdges([]);
          setShowSubmitModal(false);
        }
      }
      workspaceOwner.current = owner;
      openedEditorLine.current = '';
      setLoadedOwner(undefined);
      setStorageWarning('');
    }
    return () => {
      storage.current?.close();
      storage.current = undefined;
      restoreRoute.current = undefined;
    };
  }, [owner]);

  useEffect(() => {
    if (!owner || !editorPage || workspaceReady) return;
    let cancelled = false;
    void openWorkspace(owner).then(session => {
      if (cancelled) return session.close();
      storage.current = session;
      const saved = session.initial;
      if (saved) {
        setEditorDrafts(saved.routes);
        setStationDrafts(current => [...saved.stations, ...current]);
        setWorkspaceOrder(saved.order);
        if (saved.search === editorSearch || !editQuery.has('name')) {
          restoreRoute.current = saved.active;
          openedEditorLine.current = editorSearch;
        }
      }
      setLoadedOwner(owner);
    }).catch(() => {
      if (cancelled) return;
      setStorageWarning('无法读取本地草稿，本次编辑不会自动保存。');
      setLoadedOwner(owner);
    });
    return () => { cancelled = true; };
  }, [owner, editorPage, workspaceReady, editorSearch, editQuery]);

  useEffect(() => {
    const session = storage.current;
    if (!workspaceReady || !session || !editorPage || reviewing || restoreRoute.current) return;
    const snapshot = captureWorkspace(editorDrafts, stationDrafts, workspaceOrder, editorSearch, workspaceSnapshot());
    void session.save(snapshot).then(() => {
      if (storage.current === session) setStorageWarning('');
    }, () => {
      if (storage.current === session) setStorageWarning('本地保存失败，请勿刷新。请检查存储空间或其他编辑窗口。');
    });
  }, [
    workspaceReady, editorPage, reviewing, editorDrafts, stationDrafts, workspaceOrder,
    editorTarget, isDrawingMode, drawnPoints, drawnEdges, selectedPointIdx, editorLineStatus,
    applyToAllDirections, submitLineName, submitLineNote, submitCity, submitDataSourceText, submitDataSourceImages,
    editorFirst, editorLast, editorScheduleType, editorDepartures, editorDatedSchedule, editorServicePlans,
  ]);

  const openWorkspaceDirection = async (
    direction: Pick<RouteDirection, 'city' | 'id' | 'name'>,
    report?: 'suspended' | 'deleted',
    signal?: AbortSignal,
  ) => {
    if (!gameAccount) { openSignIn(); return; }
    if (editorSubmitting || isRoutingRef.current) return;
    const existing = editedDraft(direction);
    if (existing && !report) { openWorkspaceDraft(existing); return; }
    setEditorLineLoading(true);
    try {
      const target = await routeEditRequest<EditableLine>('/line?' + new URLSearchParams({
        city: direction.city,
        id: direction.id,
        name: direction.name,
      }), undefined, signal);
      if (signal?.aborted || !isEditPath(window.location.pathname)) return;
      const draft = editorDrafts.find(item => item.target === target.target
        && item.city.trim().replace(/市$/, '') === direction.city.trim().replace(/市$/, ''));
      saveActiveWorkspace();
      setEditorTab('draw');
      startEditorDrawing(target, report, draft);
      if (target.pool) {
        showDrawingHint(`该线路已有待审修改${target.pool.authorName ? `（${target.pool.authorName}）` : ''}，已载入最新版本，提交后会与它合并。`);
      }
      if (report) { closeNotice(); setShowSubmitModal(true); }
    } catch (error) {
      if (!signal?.aborted && isEditPath(window.location.pathname)) {
        setEditorSubmitNotice(error instanceof Error ? error.message : '无法读取线路。');
      }
    } finally {
      setEditorLineLoading(false);
    }
  };

  useEffect(() => {
    const name = editQuery.get('name');
    if (!workspaceReady || !editorPage || reviewing || !gameAccount || !mapInstance) return;
    const pendingId = restoreRoute.current;
    if (pendingId) {
      restoreRoute.current = undefined;
      const saved = editorDrafts.find(row => row.localId === pendingId);
      if (saved) { startEditorDrawing(undefined, undefined, saved); return; }
    }
    if (!name || openedEditorLine.current === editorSearch) return;
    const controller = new AbortController();
    openedEditorLine.current = editorSearch;
    const report = editQuery.get('report');
    let pending = true;
    void openWorkspaceDirection(
      { city: editQuery.get('city') || currentCity, id: editQuery.get('id') || '', name },
      report === 'suspended' || report === 'deleted' ? report : undefined,
      controller.signal,
    ).finally(() => { pending = false; });
    return () => {
      controller.abort();
      if (pending && openedEditorLine.current === editorSearch) openedEditorLine.current = '';
    };
  }, [workspaceReady, editorPage, reviewing, gameAccount, mapInstance, editorSearch, editQuery]);

  const openWorkspaceDraft = (draft: EditorDraft, info = false) => {
    if (isRoutingRef.current || editorSubmitting) return;
    if (!isDrawingMode || editorTarget?.draft?.localId !== draft.localId) {
      saveActiveWorkspace();
      startEditorDrawing(undefined, undefined, draft);
      restoreEditorInfo.current = null;
    } else if (info) {
      const before = {
        submitCity, submitLineName, submitLineNote, editorFirst, editorLast, editorScheduleType, editorDepartures,
        editorDatedSchedule, editorServicePlans, submitDataSourceText, submitDataSourceImages, applyToAllDirections,
      };
      restoreEditorInfo.current = () => {
        setSubmitCity(before.submitCity);
        setSubmitLineName(before.submitLineName);
        setSubmitLineNote(before.submitLineNote);
        setEditorFirst(before.editorFirst);
        setEditorLast(before.editorLast);
        setEditorScheduleType(before.editorScheduleType);
        setEditorDepartures(before.editorDepartures);
        setEditorDatedSchedule(before.editorDatedSchedule);
        setEditorServicePlans(before.editorServicePlans);
        setSubmitDataSourceText(before.submitDataSourceText);
        setSubmitDataSourceImages(before.submitDataSourceImages);
        setApplyToAllDirections(before.applyToAllDirections);
      };
    }
    if (info && !restoreEditorInfo.current) {
      restoreEditorInfo.current = () => {
        setSubmitCity(draft.city);
        setSubmitLineName(draft.line.name);
        setSubmitLineNote(draft.note ?? '');
        loadEditorSchedule(draft.line, draft.workspace?.serviceCalendarDraft);
        setSubmitDataSourceText(draft.reason);
        setSubmitDataSourceImages(draft.photos ?? []);
        setApplyToAllDirections(draft.workspace?.applyToAll ?? false);
      };
    }
    if (info) setShowSubmitModal(true);
  };

  const locateDraftIssue = (draft: EditorDraft) => {
    if (isRoutingRef.current || editorSubmitting) return;
    const issue = draftIssue(draft);
    if (!issue) return;
    openWorkspaceDraft(draft, issue.target === 'info');
    if (issue.target === 'info') return;
    setEditorStopsOpen(true);
    const graph = draft.workspace?.graph;
    const index = graph ? issuePoint(graph, issue.target) : -1;
    if (graph && index >= 0) {
      const node = graph.nodes[index];
      setSelectedEdgeId(null);
      setSelectedPointIdx(index);
      mapInstance?.setZoomAndCenter(17, [node.lng, node.lat]);
      requestAnimationFrame(() => {
        document.querySelector<HTMLElement>('[data-swap-stop="' + CSS.escape(node.id) + '"]')
          ?.scrollIntoView({ block: 'nearest' });
      });
    } else if (issue.target === 'direction') {
      requestAnimationFrame(() => document.getElementById('reverse-confirmation')?.focus());
    } else {
      showDrawingHint(issue.message);
    }
  };

  const saveWorkspaceInfo = () => {
    if (editorScheduleIncomplete && editorLineStatus !== 'deleted') {
      alert(editorDatedSchedule ? '请完整填写分日期运营计划。' : '请填写每一班的发车时间。');
      return;
    }
    if (!submitLineName.trim()) { alert('请填写线路名称。'); return; }
    if (!submitCity.trim() || submitCity.trim() === '全国') { alert('请填写线路所在城市。'); return; }
    const sameDirection = (draft: EditorDraft) => {
      const endpoints = draft.workspace?.graph
        ? drawingRouteEndpoints(draft.workspace.graph)
        : { start: draft.line.via_stops?.[0]?.name?.trim(), end: draft.line.via_stops?.at(-1)?.name?.trim() };
      return (endpoints.start || '') === (editorRouteEndpoints.start || '')
        && (endpoints.end || '') === (editorRouteEndpoints.end || '');
    };
    if (editorDrafts.some(draft =>
      draft.localId !== editorTarget?.draft?.localId && !draft.target && !editorTarget?.target
      && draft.city === submitCity.trim() && draft.line.name.trim() === submitLineName.trim() && sameDirection(draft),
    )) {
      alert('工作区已有同名且同始末站的新线路。');
      return;
    }
    saveActiveWorkspace();
    restoreEditorInfo.current = null;
    setShowSubmitModal(false);
  };

  const handleOpenSubmitDialog = () => {
    if (editorTarget?.draft) { openWorkspaceDraft(editorTarget.draft, true); return; }
    if (drawingCompleteError) { showDrawingHint(drawingCompleteError); return; }
    if (!editorTarget || (drawnPoints.length < 2 && editorLineStatus !== 'deleted')) return;
    setSubmitCity(editorTarget.line.city || editQuery.get('city') || currentCity);
    setShowSubmitModal(true);
  };

  useEffect(() => {
    const map = mapInstance;
    const AMap = window.AMap;
    if (editorSearchedStopMarkerRef.current) {
      try { map?.remove(editorSearchedStopMarkerRef.current); } catch { /* ignore */ }
      editorSearchedStopMarkerRef.current = null;
    }
    if (!map || !AMap || !editorPage || reviewing || !editorSearchedStop) return;
    const safeName = editorSearchedStop.name.replace(
      /[&<>"']/g,
      ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]!),
    );
    const marker = new AMap.Marker({
      position: editorSearchedStop.location,
      anchor: 'center',
      offset: new AMap.Pixel(0, 0),
      bubble: true,
      zIndex: 112,
      content: `
        <div class="pointer-events-none relative flex items-center justify-center" style="width: 24px; height: 24px;">
          <div class="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 flex items-center gap-1 rounded-full bg-amber-600 px-2.5 py-0.5 text-[11px] font-bold text-white shadow-lg whitespace-nowrap border border-amber-300">
            <span>${safeName}</span>
          </div>
          <span class="absolute inset-0 rounded-full bg-amber-400/45 animate-ping"></span>
          <span class="relative h-3.5 w-3.5 rounded-full bg-amber-500 border-2 border-white shadow-md"></span>
        </div>
      `,
    });
    map.add(marker);
    editorSearchedStopMarkerRef.current = marker;
    return () => {
      try { map.remove(marker); } catch { /* ignore */ }
      if (editorSearchedStopMarkerRef.current === marker) editorSearchedStopMarkerRef.current = null;
    };
  }, [editorSearchedStop, editorPage, reviewing, mapInstance]);

  pickEditorRef.current = point => {
    const layer = viewportSelectionRef.current;
    if (!editorPage || reviewing || !mapInstance || !layer || editorSubmitting || editorLineLoading || (gameAccount && !workspaceReady)) return;
    setEditorPick(pickEditorFeature(layer, point, p => mapInstance.lngLatToContainer(p)));
  };

  useEffect(() => {
    const close = () => setEditorPick(undefined);
    close();
    mapInstance?.on('movestart', close);
    mapInstance?.on('zoomstart', close);
    window.addEventListener('resize', close);
    return () => {
      mapInstance?.off('movestart', close);
      mapInstance?.off('zoomstart', close);
      window.removeEventListener('resize', close);
    };
  }, [mapInstance, editorPage, reviewing, drawingSubMode, editorTarget, editorSubmitting, owner]);

  const addPickedStation = (station: StationToRename) => {
    const existing = stationDrafts.find(draft => draft.station.city === station.city
      && stationStopMatches(draft.station, stopNameKey(station.name), station.location));
    const draft = existing ?? { localId: crypto.randomUUID(), station, newName: '', reason: '', photos: [], cities: [] };
    if (!existing) setStationDrafts(current => [...current, draft]);
    setStationDraftToEdit(draft);
    setStationRename(draft.station);
  };

  const endEditorDrawing = () => {
    setIsDrawingMode(false);
    setDrawnPoints([]);
    setDrawnEdges([]);
    setUndoStack([]);
    setRedoStack([]);
    setSelectedPointIdx(null);
    setEditorTarget(null);
    setEditorLineStatus('normal');
    setDrawingSubMode('snap');
    setDrawingHint('');
    setShowExitConfirm(false);
    setSubmitLineNote('');
  };

  const activeWorkspace = editorTarget?.draft?.localId;
  const workspaceRows = editorDrafts.map(draft => draft.localId !== activeWorkspace ? draft : {
    ...draft,
    line: { ...draft.line, ...editedSchedule(draft.line), name: submitLineName, suspended: editorLineStatus === 'suspended' },
    action: editorLineStatus === 'deleted' ? 'delete' as const : undefined,
    note: submitLineNote.trim() || undefined,
    workspace: {
      ...draft.workspace,
      graph: {
        nodes: drawnPoints,
        edges: drawnEdges,
        startNodeId: selectedPointIdx === null ? null : drawnPoints[selectedPointIdx]?.id ?? null,
      },
      changed: (draft.workspace?.changed ?? true) || workspaceRouteChanged,
      reversePending,
      incomplete: Boolean(currentIssue),
      issue: currentIssue,
    },
  });

  const workspaceSteps = orderedWorkspaceSteps(workspaceRows, stationDrafts, workspaceOrder);
  const pendingWorkspaceRows = workspaceRows.filter(draft => draft.workspace?.changed ?? true);
  const readyWorkspaceRows = pendingWorkspaceRows.filter(draft => !draft.workspace?.incomplete && !draft.missingTarget);
  const workspaceBlocked = readyWorkspaceRows.length !== pendingWorkspaceRows.length
    || stationDrafts.some(draft => !draft.newName.trim() || !draft.reason.trim());

  const moveWorkspaceStep = (id: string, offset: -1 | 1) => {
    const order = workspaceSteps.map(step => step.draft.localId);
    const index = order.indexOf(id);
    if (index < 0 || index + offset < 0 || index + offset >= order.length) return;
    [order[index], order[index + offset]] = [order[index + offset], order[index]];
    setWorkspaceOrder(order);
  };

  const beginWorkspaceLine = () => {
    if (isRoutingRef.current || editorSubmitting) return;
    saveActiveWorkspace();
    startEditorDrawing();
  };

  const branchToOpen = useRef<string | undefined>(undefined);
  useEffect(() => {
    const id = branchToOpen.current;
    if (!id) return;
    branchToOpen.current = undefined;
    const draft = editorDrafts.find(entry => entry.localId === id);
    if (draft && editorPageRef.current) openWorkspaceDraft(draft);
  });

  const branchWorkspaceLine = async (draft: EditorDraft, reverse = false) => {
    if (editorSubmitting || !gameAccount || isRoutingRef.current) return;
    const fresh = saveActiveWorkspace();
    const source = fresh?.localId === draft.localId ? fresh : draft;
    if (source.workspace?.reversePending || source.workspace?.graph?.nodes.some(n => n.isStop && n.reverseChoices)) {
      throw Error('请先核实反向交路。');
    }
    const base = workspaceBranchBase(source.line.name);
    if (!base || !source.city.trim() || source.city === '全国') {
      throw Error('请先填写原线路的名称和城市。');
    }
    if (reverse) {
      const city = source.city.trim().replace(/市$/, '');
      const local = editorDrafts.filter(item => item.city.trim().replace(/市$/, '') === city);
      const dataset = await transit.loadCity(source.city).catch(() => null);
      if (!editorPageRef.current) return;
      const id = crypto.randomUUID();
      const branch = reverseDirection(
        source,
        id,
        dataset?.lines ?? [],
        [...local.map(item => item.line), ...(source.workspace?.siblings ?? []).map(item => item.line)],
      );
      if (!applyPublishedReverse(branch, dataset?.lines ?? [])) {
        setEditorLineLoading(true);
        try {
          const road = await planReverseRoad(window.AMap as Parameters<typeof planReverseRoad>[0], branch.line.path);
          if (!editorPageRef.current) return;
          if (!applyReverseRoad(branch, road)) {
            const matched = recoverReverseSegments(branch, dataset?.lines ?? [], road);
            const total = (branch.line.via_stops?.length ?? 1) - 1;
            if (!matched) {
              const stops = branch.workspace?.graph?.nodes.filter(n => n.isStop) ?? [];
              for (const stop of stops.slice(1)) {
                stop.reviewIncomingRoad = true;
                stop.reverseChoices ??= [];
              }
            }
            if (matched < total && !window.confirm(
              matched
                ? `已匹配 ${matched}/${total} 个站间路段，其余沿用原路。继续手动核实？`
                : '未能确认对侧道路。保留反转草稿，手动修正走向和站台？',
            )) return;
          }
        } finally {
          setEditorLineLoading(false);
        }
      }
      branchToOpen.current = id;
      setEditorDrafts(drafts => drafts.flatMap(item => item.localId === source.localId ? [item, branch] : [item]));
      return;
    }
    const query = new URLSearchParams({ city: source.city, name: source.line.name });
    const remote = await routeEditRequest<{ number: number }>('/line/branch-number?' + query);
    if (!editorPageRef.current) return;
    const cityName = source.city.trim().replace(/市$/, '');
    const localId = crypto.randomUUID();
    branchToOpen.current = localId;
    setEditorDrafts(drafts => {
      const index = drafts.findIndex(entry => entry.localId === draft.localId);
      if (index === -1) return drafts;
      const local = drafts.filter(entry => entry.city.trim().replace(/市$/, '') === cityName).map(entry => entry.line.name);
      const number = nextWorkspaceBranchNumber(base, local, remote.number);
      const branch = createWorkspaceBranch(source, localId, `${base}（分支${number}）`);
      return [...drafts.slice(0, index + 1), branch, ...drafts.slice(index + 1)];
    });
  };

  const removeWorkspaceLine = (id: string) => {
    if (editorSubmitting || isRoutingRef.current) return;
    const draft = editorDrafts.find(entry => entry.localId === id);
    if (
      draft
      && (draft.workspace?.changed || draft.source || (id === activeWorkspace && workspaceRouteChanged))
      && !window.confirm(`移除「${draft.line.name}」及工作区里的修改？`)
    ) return;
    if (id === activeWorkspace) endEditorDrawing();
    setEditorDrafts(drafts => drafts.filter(entry => entry.localId !== id));
  };

  const sendEditorDrafts = async (contribution: Contribution) => {
    if (workspaceBlocked || editorSubmitting || !gameAccount || isRoutingRef.current) return;
    const fresh = saveActiveWorkspace();
    const workspace = editorDrafts.map(draft => draft.localId === fresh?.localId ? fresh : draft);
    const selected = workspace.filter(draft => draft.workspace?.changed ?? true);
    if (selected.some(draft => draft.workspace?.incomplete || draft.missingTarget) || (!selected.length && !stationDrafts.length)) return;
    setEditorSubmitting(true);
    setEditorSubmitNotice('');
    const additions = additionalDirections(workspace, selected);
    if (additions.length) setEditorDrafts(drafts => [...drafts, ...additions]);
    const steps = orderedWorkspaceSteps([...selected, ...additions], stationDrafts, workspaceOrder);
    let sentCount = 0;
    try {
      await submitWorkspace(workspaceGateway, steps, contribution, (city, group) => {
        setEditorDrafts(current => current.filter(draft => !group.stepIds.has(draft.localId)));
        setStationDrafts(current => current.flatMap(draft => {
          if (!group.stepIds.has(draft.localId)) return [draft];
          const completedCities = [...new Set([...(draft.completedCities ?? []), city])];
          return draft.cities.every(entry => completedCities.includes(entry.city)) ? [] : [{ ...draft, completedCities }];
        }));
        if (activeWorkspace && group.stepIds.has(activeWorkspace)) endEditorDrawing();
        sentCount += group.items.length;
        setEditorVersion(value => value + 1);
      });
      setEditorSubmitNotice(sentCount ? `已提交 ${sentCount} 个线路方向审核。` : '这些改动合成后没有差异。');
    } catch (error) {
      const message = error instanceof Error ? error.message : '提交失败。';
      setEditorSubmitNotice(sentCount ? `已提交 ${sentCount} 个方向，后续暂未提交。 ${message}` : message);
    } finally {
      setEditorSubmitting(false);
    }
  };

  const resetOnLogout = () => {
    setEditorDrafts([]);
    setStationDrafts([]);
    setWorkspaceOrder([]);
    setEditorSubmitNotice('');
  };

  return {
    editorSearch,
    editQuery,
    editorFamilyName,
    editorDirections,
    editedDraft,
    reviewComparison,
    setReviewComparison,
    reviewView,
    setReviewView,
    workspaceCollapsed,
    setWorkspaceCollapsed,
    editorPick,
    setEditorPick,
    pickEditorRef,
    stationRename,
    setStationRename,
    stationDraftToEdit,
    setStationDraftToEdit,
    stationEditNotice,
    setStationEditNotice,
    isRoutingRef,
    editorTarget,
    setEditorTarget,
    editorLineStatus,
    setEditorLineStatus,
    applyToAllDirections,
    setApplyToAllDirections,
    editorVersion,
    restoreEditorInfo,
    editorDrafts,
    setEditorDrafts,
    stationDrafts,
    setStationDrafts,
    editorLineLoading,
    setDraftPreviews,
    editorSubmitting,
    editorSubmitNotice,
    storageWarning,
    workspaceReady,
    editorSchedule,
    drawnEdges,
    undoStack,
    redoStack,
    handleUndo,
    handleRedo,
    selectedPointIdx,
    setSelectedPointIdx,
    selectedEdgeId,
    setSelectedEdgeId,
    drawingMenu,
    setDrawingMenu,
    drawingMenuRef,
    closeDrawingMenu,
    stationInsertion,
    setStationInsertion,
    editorStopsOpen,
    setEditorStopsOpen,
    drawingHint,
    namingStopIdx,
    setNamingStopIdx,
    namingValue,
    setNamingValue,
    drawingSubMode,
    setDrawingSubMode,
    showExitConfirm,
    setShowExitConfirm,
    showSubmitModal,
    setShowSubmitModal,
    showDrawNotice,
    noticeCountdown,
    openNoticeManually,
    closeNotice,
    submitCity,
    setSubmitCity,
    submitLineName,
    setSubmitLineName,
    submitLineNote,
    setSubmitLineNote,
    submitDataSourceText,
    setSubmitDataSourceText,
    submitDataSourceImages,
    setSubmitDataSourceImages,
    reversePending,
    pendingPlatforms,
    editorRouteEndpoints,
    activeWorkspace,
    workspaceRows,
    workspaceSteps,
    readyWorkspaceRows,
    workspaceBlocked,
    branchToOpen,
    enterEditor,
    exitEditor,
    openWorkspaceDirection,
    openWorkspaceDraft,
    locateDraftIssue,
    saveWorkspaceInfo,
    handleOpenSubmitDialog,
    saveActiveWorkspace,
    addPickedStation,
    endEditorDrawing,
    moveWorkspaceStep,
    beginWorkspaceLine,
    branchWorkspaceLine,
    removeWorkspaceLine,
    sendEditorDrafts,
    resetOnLogout,
    ...drawingActions,
  };
}
