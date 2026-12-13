import { captureWorkspace, openWorkspace } from './features/editor/workspaceStorage';
import { selectStationPlatforms, stationPlatformsAt } from './features/map/selectionCards';
import { createRouteCardActions } from './features/map/routeCardActions';
import { useSelectionPin } from './features/map/useSelectionPin';
import { useTimelineMap } from './features/map/useTimelineMap';
import { useMapSearch } from './features/map/useMapSearch';
import { MapSelectionCard } from './features/map/MapSelectionCard';
import { ActiveRouteCard } from './features/map/ActiveRouteCard';
import { StationCoverageCard } from './features/map/StationCoverageCard';
import { useStationCoverage } from './features/map/useStationCoverage';
import { createRouteHighlight } from './features/map/createRouteHighlight';
import { useGameMap } from './features/game/useGameMap';
import { useGameAccount } from './features/game/useGameAccount';
import { useGameSession } from './features/game/useGameSession';
import { useBaseMapLayers, type BaseTileLayer } from './features/map/useBaseMapLayers';
import type { MapMode, StationDisplayMode } from './types/map';
import { useMapPreferences } from './features/map/useMapPreferences';
import { DrawingTools } from './features/editor/DrawingTools';
import { useDrawingLayer, type DrawingGroup } from './features/editor/useDrawingLayer';
import { useTransitEmphasis } from './features/map/useTransitEmphasis';
import { bindDrawingPointerEvents, drawingNodeAt } from './features/editor/drawingPointer';
import { DrawingContextMenu } from './features/editor/DrawingContextMenu';
import { EditorScheduleFields } from './features/editor/EditorScheduleFields';
import { useEditorSchedule } from './features/editor/useEditorSchedule';
import { useMapLifecycle } from './features/map/useMapLifecycle';
import { useDrawingHistory } from './features/editor/useDrawingHistory';
import { useDrawingContextMenu } from './features/editor/useDrawingContextMenu';
import type { DrawingSubMode } from './features/editor/drawingState';
import { useStationMove } from './features/editor/useStationMove';
import { applyPublishedReverse, applyReverseRoad, planReverseRoad, recoverReverseSegments } from './utils/reverseRoad';
import { reverseDirection, choosePlatform, type PlatformChoice } from './utils/reverseDirection';
import { createWorkspaceBranch, nextWorkspaceBranchNumber, workspaceBranchBase } from './utils/workspaceBranch';
import { orientPublishedRoute } from './utils/routeDirectionOrder';
import { TermsDocument } from './components/TermsDocument';
import type { Contribution } from './utils/contributionAgreement';
import { findMapCity, loadMapCityBoundaries } from './utils/mapCityBoundaries';
import { createPortal } from 'react-dom';
import {NearbyRoutes,type NearbyState} from './components/NearbyRoutes';
import { loadNearbyTransitTiles } from './utils/nearbyTransitTiles';
import { loadPublishedCities, loadGameCity } from './utils/publishedTransit';
import { COUNTY_GAME_RADIUS_METERS } from './utils/offlineGame';
import {DAILY_LOCATION_KEY,claimDailyLocation,gpsToMap,nearbyLines,cityTouchesRadius,distanceMeters,radiusRing,type PublishedCity,type Point} from './utils/localTransit';
import { AMAP_API_PRIVACY_NOTICE, citySearchApiStatus } from './utils/citySearchApi';
import { resolveAmapCredentials } from './utils/amapCredentials';
import { AMAP_PROVIDER_STORAGE, COCOMAP_KEY_STORAGE, createCocomapSearchServices, isCocomapKey, readCocomapKey } from './utils/cocomap';
import { CityOverviewLayer } from './components/CityOverviewLayer';
import { ViewportTransitLayer, type ViewportTransitSelection, type ViewportRoute, type ViewportStop } from './components/ViewportTransitLayer';
import { ContributorProfileDialog } from './components/ContributorProfileDialog';
import { CityExplorePanel, CityExplorePill, type ExploreViewMode } from './components/CityExplorePanel';
import { ExploreTransitLayer } from './components/ExploreTransitLayer';
import {
  classifyCityLines,
  countUniqueStops,
  flattenLeafGroups,
  leafGroupIds,
  shortCityName,
  type ExploreChangeRecord,
} from './utils/cityExplore';
import { GeometryDebugPanel } from './components/GeometryDebugPanel';
import { CITY_DETAIL_ZOOM, TRANSIT_STOP_RADIUS } from './utils/cityOverview';
import { cityDataCache } from './utils/spatialLoader';
import { viewportStopMarkers, syncLazyMarkers, clearStopMarkerGroup } from './utils/lazyStopMarker';
import { RouteRenderIndex, offsetRoutePath, type RenderRoute } from './utils/routeRenderIndex';
import { RouteEditPanel, type DraftPreview, type EditorTab, type RouteComparison } from './features/editor/RouteEditPanel';
import { routeEditRequest, submitRouteEdit, type EditableLine, type EditorDraft, type RouteDirection } from './utils/routeEditClient';
import { CityDataPanel } from './components/CityDataPanel';
import { gatewayBase, sharedCityDataEnabled } from './utils/sharedCityClient';
import { isValidBusLineName, lineBaseIdentity, matchesReturnedLine, routeFamilyIdentity } from './utils/lineIdentity';
import { segmentGridKeys, type StationCoverageDepth } from './utils/stationCoverage';
import { stationGroupRadius, stopNameKey } from './utils/stopIdentity';
import { buildWorkspaceSubmission, orderedWorkspaceSteps, type StationDraft, type StationWorkspacePlan } from './features/editor/workspaceSubmission';
import { EditorMapPick, pickStation, pickEditorFeature, type MapPick } from './features/editor/EditorMapPick';
import { stationStopMatches, type StationToRename } from './utils/stationRename';
import { StationRenameDialog } from './features/review/StationRenameDialog';
import { joinLineSegments, roadNetworkStyle } from './utils/mapPerformance';
import { getLatLng, projectMapPointToSegment } from './utils/mapGeometry';
import { APP_LAST_VERSION_KEY, APP_VERSION, compareVersions } from './utils/appVersion';
import { parseDataSourceImages } from './utils/routeEvidence';
import type { BuslineSearchResult } from './utils/buslineSearch';
import { BusPlanner } from './components/BusPlanner';
import { pickPlannerMapSelection } from './utils/plannerMapSelection';
import { isLocalBusLine, plannerTransferMarkers, type BusPlan, type PlannerMapSelection, type PlannerPoint } from './utils/busPlanner';
import { TimelineBar } from './components/TimelineBar';
import { isLineOperating, type TimelineOverlayEntry } from './utils/timeline';
import { compressImageToBase64 } from './utils/compressImageToBase64';
import { RouteFamilyWindow, type RouteFamily } from './features/map/RouteFamilyWindow';
import { directionKey, directionLabel, useRouteDirections } from './components/useRouteDirections';
import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { BusStop, BusLine, LineSegment } from './types';
import {
  APP_LINE_CACHE_ENABLED_KEY,
  LineCacheStats,
  checkAndPurgeIfMonthChanged,
  clearAllLineCache,
  getLineCacheStats,
  saveLinesToCache,
} from './utils/lineCache';
import { Bus, Map as MapIcon, ZoomIn, Info, Loader2, List, X, Plus, Minus, Search, Camera, Eye, EyeOff, Navigation, Paintbrush, ClipboardCheck, Database, Trash2, Edit3, Undo, Redo, MapPin, Check, LogOut, Magnet, GitCommit, BoxSelect, ImagePlus, RefreshCw, AlertTriangle, Satellite, Zap, Gamepad2, GripVertical, Clock, Route, ChevronDown, ChevronUp, Settings, Layers, UserRound } from 'lucide-react';
import {
  canConnectNodes,
  clearStopAtNode,
  cutBetweenNodes,
  drawingRouteEndpoints,
  graphFromBusLine,
  insertStopOnDrawingEdge,
  nodeDegree,
  orderDrawingStopIndices,
  pickDrawingEdge,
  removeNodeAndIncidentEdges,
  serializeDrawingGraph,
  swapDrawingStopNames,
  type DrawingEdgePosition,
  type DrawingPixel,
  type LatLngPoint,
  type DrawnEdge,
  type DrawnNode,
} from './utils/routeDrawingGraph';
import { motion, AnimatePresence } from 'motion/react';
import html2canvas from 'html2canvas';
import { gameAccountEnabled } from './utils/gameAccount';
import { getWechatRegistrationToken, WechatAccountLink } from './components/WechatAccountLink';
import { QQIcon } from './components/QQIcon';
import type { GameViewProps } from './types/gameView';
import { isEditPath } from './pages/pagePath';
import { contestRouteEndpoints, fullContestRouteName } from './utils/contestRouteName';

const getInitialAmapConfig = () => {
  const defaultKey = import.meta.env.VITE_AMAP_KEY || '20f5c6b65349e5d4cb5f58c7e0c4a4ba'; 
  const defaultSecurityCode = import.meta.env.VITE_AMAP_SECURITY_CODE || '312d8a4369a48971f1f9e2b19280d075';
  let storage: Storage | undefined;
  try { storage = typeof window === 'undefined' ? undefined : window.localStorage; } catch { storage = undefined; }
  return resolveAmapCredentials(storage, defaultKey, defaultSecurityCode);
};

const initialAmapConfig = getInitialAmapConfig();
const AMAP_KEY = initialAmapConfig.key;
const SECURITY_CODE = initialAmapConfig.securityCode;
const ADMIN_GATEWAY_URL = (import.meta.env.VITE_GAME_GATEWAY_URL || import.meta.env.VITE_CITY_UPDATE_GATEWAY_URL || '').replace(/\/$/, '');
const cocomapGateway = gatewayBase || ADMIN_GATEWAY_URL;
const getSavedCocomapKey = () => {
  try { return readCocomapKey(typeof window === 'undefined' ? undefined : window.localStorage); }
  catch { return ''; }
};
const savedCocomapKey = getSavedCocomapKey();
const cocomapServices = savedCocomapKey ? createCocomapSearchServices(cocomapGateway, savedCocomapKey) : null;
const amapSearch = (AMap: any) => cocomapServices ?? AMap;

if (typeof window !== 'undefined') {
  (window as any)._AMapSecurityConfig = {
    securityJsCode: SECURITY_CODE,
  };
}

async function mapKeyForPage(signal: AbortSignal) {
  if (initialAmapConfig.isCustom || import.meta.env.VITE_TOKYO_SAME_ORIGIN_ACCOUNT !== 'true') return AMAP_KEY;
  try {
    const response = await fetch('/route-editor/map/config', { signal, cache: 'no-store' });
    const config = response.ok ? await response.json() : null;
    if (signal.aborted || typeof config?.key !== 'string' || !/^[a-z0-9]{32}$/i.test(config.key)) return AMAP_KEY;
    (window as any)._AMapSecurityConfig = {
      serviceHost: window.location.origin + '/route-editor/map/_AMapService',
    };
    return config.key;
  } catch {
    return AMAP_KEY;
  }
}

export default function App({ GameView }: { GameView?: React.ComponentType<GameViewProps> }) {
  const routeEditorEnabled = import.meta.env.VITE_ROUTE_EDITOR_ENABLED === 'true';
  const [editorPage, setEditorPage] = useState(() => isEditPath(window.location.pathname));
  const [editorSearch, setEditorSearch] = useState(() => window.location.search);
  const editorPageRef = useRef(editorPage);
  const [editorTab, setEditorTab] = useState<EditorTab>(() =>
    new URLSearchParams(window.location.search).get('mode') === 'review' ? 'review' : 'draw');
  const [reviewComparison, setReviewComparison] = useState<RouteComparison | null>(null);
  const [reviewView, setReviewView] = useState<'both' | 'before' | 'after'>('both');
  const reviewing = editorPage && editorTab === 'review';
  const gamePage = Boolean(GameView);
  useEffect(() => {
    editorPageRef.current = editorPage;
    if (!gamePage) document.title = editorPage ? '绘制 · 巴士线路图' : '巴士线路图';
  }, [editorPage, gamePage]);

  const visitPingedRef = useRef(false);
  useEffect(() => {
    if (visitPingedRef.current) return;
    visitPingedRef.current = true;
    if (/^\/admin(?:\/|$)/.test(window.location.pathname)) return;
    void fetch('/route-editor/visit', { method: 'POST', keepalive: true }).catch(() => {});
  }, []);
  const mapRef = useRef<any>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [isBoxSelectMode, setIsBoxSelectMode] = useState(false);
  const [isBoxSelecting, setIsBoxSelecting] = useState(false);
  const [boxSelectStartPos, setBoxSelectStartPos] = useState<{ x: number; y: number } | null>(null);
  const [boxSelectEndPos, setBoxSelectEndPos] = useState<{ x: number; y: number } | null>(null);
  const [boxSelectedStops, setBoxSelectedStops] = useState<any[]>([]);
  const [isBoxPanelCollapsed, setIsBoxPanelCollapsed] = useState(false);
  const allMapStopsRef = useRef<Map<string, any>>(new Map());
  const fetchedLinesCache = useRef<Map<string, BusLine>>(new Map());
  const markerGroupRef = useRef<any>(null);
  const lineGroupRef = useRef<any>(null);
  const selectionMarkerRef = useRef<any>(null);
  const geocoderRef = useRef<any>(null);

  // Search results preservation refs
  const roadOverlaysRef = useRef<any[]>([]);
  const communityRoutesRef = useRef<any>(null);
  const roadViewportCleanupRef = useRef<(() => void) | null>(null);
  const roadStopMarkersRef = useRef<any[]>([]);
  const activeRawMarkersRef = useRef<any[]>([]);
  const roadStopsDataRef = useRef<Map<string, any>>(new Map());
  const activeBusLinePolylineRef = useRef<any | null>(null);
  const draftPreviewGroupRef = useRef<any>(null);
  const draftPreviewFitRef = useRef('');

  const searchVersionRef = useRef<number>(0);
  const aggregateVersionRef = useRef(0);
  const selectionAddressVersionRef = useRef(0);
  const isClearedRef = useRef<boolean>(false);

  const getStopColor = useCallback((count: number, defaultColor: string) => {
    if (!stationLineStatsRef.current || count === 0) return defaultColor;
    if (count <= 2) return '#557EB3'; // Blue for stops served by a few lines
    if (count <= 6) return '#C29B63'; // Morandi Warm Ochre
    return '#B56666'; // Morandi Dusty Terracotta
  }, []);

  const mapClickHandlerRef = useRef<any>(null);
  const defaultMapClickHandlerRef = useRef<any>(null);
  const [loading, setLoading] = useState(true);
  const [nearbyPanel,setNearbyPanel]=useState<NearbyState|null>(null);
  const dailyLocationCheckedRef=useRef(false);
  const locationRequestRef=useRef(0);
  const nearbyRequestRef=useRef<AbortController | null>(null);
  const [zoomLevel, setZoomLevel] = useState(() => {
    const saved = localStorage.getItem('map_zoom');
    return saved ? parseFloat(saved) : 11;
  });
  const [selectedSegmentLines, setSelectedSegmentLines] = useState<string[] | null>(null);
  useEffect(() => {
    if (!selectedSegmentLines) {
      selectedViewportRoutesRef.current = [];
    }
  }, [selectedSegmentLines]);
  const [selectedStop, setSelectedStop] = useState<any | null>(null);
  const [stationRename, setStationRename] = useState<StationToRename>();
  const [stationDraftToEdit, setStationDraftToEdit] = useState<StationDraft>();
  const [stationEditNotice, setStationEditNotice] = useState('');
  const [stationConnectivityCard, setStationConnectivityCard] = useState<{
    stop: { name: string; city: string; location: Point };
    depth: StationCoverageDepth;
  } | null>(null);
  const coverageActiveRef = useRef(false);
  coverageActiveRef.current = Boolean(stationConnectivityCard);

  const { gameAccount, setGameAccount, gameAccessToken, setGameAccessToken, gameAuthLoading, setGameAuthLoading } =
    useGameAccount(message => setGameDataError(message));
  const {
    setGameDataError, isMinigameActiveRef, gameHistory, reviewIndex, setReviewNetworkStatus, gameState,
    setGameHistory, showMinigameModal, reviewShowBasemap, setReviewHoveredStop, reviewShowStops, gameCatalog,
    gameMode, gameHints, gameRulesRef, currentGameQuestionRef, gameLoading, localGameDrawing,
    gameAnswerPanelRef, setAmapGameDrawing, setGameCity, setGameProvince, setGameCountyProvince, gameDivision,
    startMinigame, contest, simulationMode, gameCity, setGameDivision, contestRegion, setContestRegion,
    setContest, setContestTags, contestTags, simulationTags, setSimulationTags, setSimulationMode, bestRecords,
    simulationKey, gameProvince, gameProvinces, gameCities, gameCountyProvince, countyProvinces,
    gameCatalogLoading, gameDataError, gameCatalogError, contestBoardRevision, startMinigameReview,
    amapGameDrawing, gameQuestionNum, contestResultLocked, returnToMinigameMenu, gameLaunchAnimation,
    contestTimeLeft, contestDeadlineRef, gameQuestionData, gameTimeLeft, gameScore, confirmQuitGame,
    setConfirmQuitGame, activeContestRef, adminQuizAnswer, setAdminQuizAnswer, handleGameHint, gameFeedback,
    gameHint, handleMinigameSubmit, gameUserInput, setGameUserInput, generateQuestion, gameTimedOut,
    gameElapsedMs, playedContestTags, gameAuthMessage, contestSubmissionFailed, saveContestResult,
    reviewNetworkStatus, reviewHoveredStop, setReviewAutoPlay, setGameState, setReviewIndex, reviewAutoPlay,
    setReviewShowBasemap, setReviewShowStops, restoreMapAfterMinigame,
  } = useGameSession({
    gamePage, gameAccount, gameAccessToken,
    readMapMode: () => mapMode, setMapMode: next => setMapMode(next),
    clearMapStateForMinigame: () => clearMapStateForMinigame(),
    resetCountyMask: () => setCountyGameMask(),
    clearGameOverlays: () => {
      if (lineGroupRef.current) lineGroupRef.current.clearOverlays();
      if (markerGroupRef.current) clearStopMarkerGroup(markerGroupRef.current);
    },
    resetQuestionMap: () => {
      setActiveBusLine(null);setSelectedStop(null);setSelectedSegmentLines(null);setStationConnectivityCard(null);setSelectionPos(null);
      roadViewportCleanupRef.current?.();roadViewportCleanupRef.current=null;
      activeRawMarkersRef.current=[];roadStopMarkersRef.current=[];allMapStopsRef.current.clear();roadStopsDataRef.current.clear();
      lineGroupRef.current?.clearOverlays();if(markerGroupRef.current)clearStopMarkerGroup(markerGroupRef.current);
      setCountyGameMask();
    },
    openSignIn: () => { setSettingsTab('profile'); setShowSettings(true); },
  });
  const [isAdminVerified, setIsAdminVerified] = useState(false);
  const countyMaskRef=useRef<any>(null);
  const setCountyGameMask=(center?:Point,radius=COUNTY_GAME_RADIUS_METERS)=>{
    const map=mapRef.current,AMap=(window as any).AMap;
    if(countyMaskRef.current){map?.remove(countyMaskRef.current);countyMaskRef.current=null;}
    if(!center||!map||!AMap?.Polygon)return;
    const outer=[[60,-5],[150,-5],[150,65],[60,65],[60,-5]];
    const polygon=new AMap.Polygon({path:[outer,radiusRing(center,radius).reverse()],fillColor:'#F9F7E9',fillOpacity:1,strokeWeight:0,strokeOpacity:0,zIndex:950,bubble:true});
    map.add(polygon);countyMaskRef.current=polygon;
  };

  const clearMapStateForMinigame = () => {
    setCountyGameMask();
    handleClear();
    if (drawingGroupRef.current) {
      try { drawingGroupRef.current.clearOverlays(); } catch {}
    }
    if (locationMarkerRef.current) {
      try {
        locationMarkerRef.current.setMap(null);
        if (mapRef.current) mapRef.current.remove(locationMarkerRef.current);
      } catch {}
      locationMarkerRef.current = null;
    }
    setIsDrawingMode(false);
    setStationConnectivityCard(null);
  };

  const [isSearching, setIsSearching] = useState(false);
  const customApiSectionRef = useRef<HTMLDivElement>(null);
  const focusCustomApiRef = useRef(false);
  const [publishedCitySummary, setPublishedCitySummary] = useState<PublishedCity | null>(null);
  const [cityDataNotice, setCityDataNotice] = useState<string | null>(null);
  const [workspaceCollapsed, setWorkspaceCollapsed] = useState(false);
  const [editorPick, setEditorPick] = useState<MapPick>();
  const pickEditorRef = useRef<(point: [number, number]) => void>(() => {});
  const pickViewportRef = useRef<(point: [number, number]) => boolean>(() => false);
  const selectedViewportRoutesRef = useRef<ViewportRoute[]>([]);
  const viewportSelectionRef = useRef<ViewportTransitSelection | null>(null);
  const [viewportDetailReady, setViewportDetailReady] = useState(false);
  const [viewportStats, setViewportStats] = useState({ lines: 0, stops: 0 });
  const [lineThickness] = useState<'thick' | 'thin'>('thick');
  const {
    priorityCoverageRef, coverageActive, coverageBusy, coverageStopCount, coverageRoutePlan, clearPriorityCoverage,
    clearCoveragePathOverlay, pickCoverageStopAt, showStopConnectivity, executeStationConnectivity,
  } = useStationCoverage({
    mapRef, lineThickness, searchVersionRef, isMinigameActiveRef, boxSelectedStops,
    readCurrentCity: () => currentCity,
    setConnectivityToast: message => setConnectivityToast(message),
    setApiErrorNotification: message => setApiErrorNotification(message),
  });
  const [stats, setStats] = useState({ stops: 0, lines: 0 });
  const [cacheUpdateTick, setCacheUpdateTick] = useState(0);

  const {
    mapMode, setMapMode, stationMode, setStationMode, showBaseMap, setShowBaseMap,
    useSatelliteMap, setUseSatelliteMap, showStations, setShowStations,
  } = useMapPreferences(gamePage, mode => {
    const isTerm = mode === 'terminal';
    setFilterTerminalOnly(isTerm);
    filterTerminalOnlyRef.current = isTerm;
    const AMap = (window as Window & { AMap?: unknown }).AMap;
    if (!isMinigameActiveRef.current && mapRef.current && AMap) {
      syncStopMarkersToMap(mapRef.current, AMap);
    }
  });
  const satelliteLayerRef = useRef<BaseTileLayer>(null);
  const roadNetLayerRef = useRef<BaseTileLayer>(null);
  const showMoreInfo = false;
  const [stationLineStats, setStationLineStats] = useState(() => {
    const saved = localStorage.getItem('app_station_line_stats');
    return saved === null ? true : saved === 'true';
  });
  const stationLineStatsRef = useRef(stationLineStats);
  useEffect(() => { stationLineStatsRef.current = stationLineStats; }, [stationLineStats]);

  const stopCountCacheRef = useRef<Map<string, number>>(new Map());

  const [showSettings, setShowSettings] = useState(() => Boolean(getWechatRegistrationToken()));
  const [showBusPlanner, setShowBusPlanner] = useState(false);
  const [plannerPreloading, setPlannerPreloading] = useState(false);
  const [plannerRouteVisible, setPlannerRouteVisible] = useState(false);
  const [plannerMapSelection, setPlannerMapSelection] = useState<PlannerMapSelection | null>(null);
  const plannerOverlaysRef = useRef<any[]>([]);
  const plannerMapModeRef = useRef(false);
  const plannerMapHitRef = useRef<((point: Point) => PlannerMapSelection | null) | null>(null);
  const plannerMapFocusRef = useRef<((selection: PlannerMapSelection | null) => void) | null>(null);
  useEffect(() => { plannerMapFocusRef.current?.(plannerMapSelection); }, [plannerMapSelection]);
  const plannerSearchVersionRef = useRef(0);
  const clearBusPlan = () => {
    if (plannerOverlaysRef.current.length) mapRef.current?.remove(plannerOverlaysRef.current);
    plannerOverlaysRef.current = [];
    plannerMapHitRef.current = null;
    plannerMapFocusRef.current = null;
    setPlannerRouteVisible(false);
    setPlannerMapSelection(null);
  };
  const plannerStopPickerRef = useRef<((station: PlannerPoint) => void) | null>(null);
  const setPlannerStopPicker = useCallback((handler: ((station: PlannerPoint) => void) | null) => {
    plannerStopPickerRef.current = handler;
  }, []);
  const selectPlannerStop = (station: PlannerPoint, lines: readonly string[]): boolean => {
    const pick = plannerStopPickerRef.current;
    if (!pick) return false;
    if (station.city && station.name && lines.some(isLocalBusLine)) pick(station);
    return true;
  };
  const pickPlannerMapStop = (point: Point, map: any): boolean => {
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
    if (selected) selectPlannerStop({ city: selected.city, name: selected.name, location: getLatLng(selected.location) }, selected.lines);
    return true;
  };
  const handlePlannerMapClick = (point: Point, map: any, fallback?: PlannerMapSelection): boolean => {
    if (!plannerMapModeRef.current) return false;
    const validPoint = point.every(Number.isFinite);
    if (validPoint && pickPlannerMapStop(point, map)) return true;
    if (plannerStopPickerRef.current) return true;
    const selection = (validPoint ? plannerMapHitRef.current?.(point) : null) ?? fallback;
    if (selection) setPlannerMapSelection(selection);
    return true;
  };
  const [showTimeline, setShowTimeline] = useState(false);
  const plannerMapMode = showBusPlanner && !showTimeline;
  plannerMapModeRef.current = plannerMapMode;
  useEffect(() => {
    if (!plannerMapMode) return;
    selectedViewportRoutesRef.current = [];
    setSelectedStop(null);
    setSelectedSegmentLines(null);
    setSelectedSegmentName(null);
    setSelectedSegmentAddress(null);
    setStationConnectivityCard(null);
    setSelectionPos(null);
  }, [plannerMapMode]);
  const [timelineAvailable, setTimelineAvailable] = useState(false);
  const [timelineMinute, setTimelineMinute] = useState(() => new Date().getHours() * 60 + new Date().getMinutes());
  const [timelinePlaying, setTimelinePlaying] = useState(false);
  const [timelineUsesTiles, setTimelineUsesTiles] = useState(false);
  const [timelineTileStats, setTimelineTileStats] = useState({ active: 0, total: 0, overview: false });
  const tiledTimeline = showTimeline && timelineUsesTiles;
  const [timelineLines, setTimelineLines] = useState<BusLine[]>([]);
  const timelineOverlaysRef = useRef<TimelineOverlayEntry[]>([]);
  const timelineMinuteRef = useRef(timelineMinute);
  timelineMinuteRef.current = timelineMinute;
  const displayedLineNamesRef = useRef<string[]>([]);
  const timelineSchedules = useMemo(() => {
    const schedules = new Map<string, { line: BusLine; count: number }>();
    for (const line of timelineLines) {
      const key = JSON.stringify([line.stime, line.etime]);
      const entry = schedules.get(key);
      if (entry) entry.count++;
      else schedules.set(key, { line, count: 1 });
    }
    return [...schedules.values()];
  }, [timelineLines]);
  const timelineActiveCount = timelineSchedules.reduce((count, schedule) =>
    count + (isLineOperating(schedule.line, timelineMinute) === true ? schedule.count : 0), 0);

  const [settingsTab, setSettingsTab] = useState<'profile' | 'about'>('profile');
  const [mapOrbMenu, setMapOrbMenu] = useState<'station' | 'basemap' | null>(null);
  const mapOrbRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!mapOrbMenu) return;
    const closeOnOutside = (event: PointerEvent) => {
      if (mapOrbRef.current && !mapOrbRef.current.contains(event.target as Node)) setMapOrbMenu(null);
    };
    window.addEventListener('pointerdown', closeOnOutside, true);
    return () => window.removeEventListener('pointerdown', closeOnOutside, true);
  }, [mapOrbMenu]);
  const appSettingsVisible = false;

  // WeChat Group QR Code management
  const [showWeChatQR, setShowWeChatQR] = useState(false);
  const [showQQGroup, setShowQQGroup] = useState(false);
  const [wechatQRImg] = useState(() => {
    return localStorage.getItem('app_wechat_qr_img') || '';
  });
  const [wechatUploadTime] = useState(() => {
    const saved = localStorage.getItem('app_wechat_qr_upload_time');
    return saved ? parseInt(saved, 10) : Date.now();
  });
  const getWeChatExpiryDate = () => {
    let baseTime = wechatUploadTime;
    if (!localStorage.getItem('app_wechat_qr_upload_time')) {
      baseTime = Date.now();
    }
    const expiry = new Date(baseTime + 7 * 24 * 60 * 60 * 1000);
    const m = expiry.getMonth() + 1;
    const d = expiry.getDate();
    return `${m}月${d}日`;
  };

  const [filterAirportBus, setFilterAirportBus] = useState(() => {
    const saved = localStorage.getItem('app_filter_airport_bus');
    return saved === null ? false : saved === 'true';
  });
  const filterAirportBusRef = useRef(filterAirportBus);
  useEffect(() => {
    filterAirportBusRef.current = filterAirportBus;
  }, [filterAirportBus]);

  const [filterIntervalBus, setFilterIntervalBus] = useState(() => {
    const saved = localStorage.getItem('app_filter_interval_bus');
    return saved === 'true';
  });
  const filterIntervalBusRef = useRef(filterIntervalBus);
  useEffect(() => {
    filterIntervalBusRef.current = filterIntervalBus;
  }, [filterIntervalBus]);

  // Terminal station only filter
  const [filterTerminalOnly, setFilterTerminalOnly] = useState(false);
  const filterTerminalOnlyRef = useRef(filterTerminalOnly);
  useEffect(() => {
    filterTerminalOnlyRef.current = filterTerminalOnly;
  }, [filterTerminalOnly]);

  const [enableLineCache, setEnableLineCache] = useState(() => {
    return localStorage.getItem(APP_LINE_CACHE_ENABLED_KEY) === 'true';
  });
  const enableLineCacheRef = useRef(enableLineCache);
  useEffect(() => {
    enableLineCacheRef.current = enableLineCache;
  }, [enableLineCache]);
  const [lineCacheStats, setLineCacheStats] = useState<LineCacheStats>({ linesCount: 0, stopsCount: 0, regionsCount: 0 });
  const [cacheClearedFeedback, setCacheClearedFeedback] = useState(false);

  const refreshLineCacheStats = useCallback(async () => {
    const statsData = await getLineCacheStats();
    setLineCacheStats(statsData);
  }, []);

  useEffect(() => {
    const initLineCache = async () => {
      await checkAndPurgeIfMonthChanged();
      await refreshLineCacheStats();
    };
    initLineCache();
  }, [refreshLineCacheStats]);

  useEffect(() => {
    if (appSettingsVisible) {
      checkAndPurgeIfMonthChanged().then(() => refreshLineCacheStats());
    }
  }, [appSettingsVisible, refreshLineCacheStats]);








  const [showToolbox, setShowToolbox] = useState(false);
  const [mapInstance, setMapInstance] = useState<any>(null);
  const [activeBusLine, setActiveBusLine] = useState<any | null>(null);
  const [routeFamily, setRouteFamily] = useState<RouteFamily>();
  const [topCard, setTopCard] = useState<'stop' | 'line'>('stop');

  useGameMap({
    gameHistory, reviewIndex, setReviewNetworkStatus, gameState, setGameHistory, showMinigameModal,
    mapInstance, setCountyGameMask, setMapMode, reviewShowBasemap, setReviewHoveredStop, reviewShowStops,
    lineGroupRef, markerGroupRef, renderBusLine: (...args) => renderBusLine(...args), lineThickness, gameCatalog,
    gameMode, gameHints, gameRulesRef, currentGameQuestionRef, gameLoading, localGameDrawing,
    gameAnswerPanelRef, setAmapGameDrawing,
    resetReviewMap: () => {
      setActiveBusLine(null);
      setSelectedStop(null);
      setSelectedSegmentLines(null);
      setStationConnectivityCard(null);
      setReviewHoveredStop(null);
      activeBusLinePolylineRef.current = null;
      roadViewportCleanupRef.current?.();
      roadViewportCleanupRef.current = null;
      roadOverlaysRef.current = [];
      if (lineGroupRef.current) lineGroupRef.current.clearOverlays();
      if (markerGroupRef.current) clearStopMarkerGroup(markerGroupRef.current);
    },
  });

  // --- USER DEFINED DRAWING AND ADMIN STATES ---
  // Switch to show user submitted data (defaults to false / disabled)
  const [showUserSubmittedData] = useState<boolean>(false);
  const [isDrawingMode, setIsDrawingMode] = useState(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const isDrawingModeRef = useRef(isDrawingMode);
  useEffect(() => {
    isDrawingModeRef.current = isDrawingMode && !reviewing;
  }, [isDrawingMode, reviewing]);

  const [drawnPoints, setDrawnPoints] = useState<DrawnNode[]>([]);
  const { foregroundTransit, foregroundTransitRef } = useTransitEmphasis(
    plannerRouteVisible || Boolean(activeBusLine) || coverageActive || (isDrawingMode && !reviewing && drawnPoints.length > 0),
    lineThickness === 'thin', roadOverlaysRef, communityRoutesRef,
  );
  const [editorTarget, setEditorTarget] = useState<(Omit<EditableLine, 'target' | 'revision'> & { target?: string; revision?: string; base?: string; draft?: EditorDraft; originalPoints: DrawnNode[]; originalEdges: DrawnEdge[] }) | null>(null);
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
    const AMap = (window as any).AMap;
    if (!map || !AMap) return;
    if (!draftPreviewGroupRef.current) {
      draftPreviewGroupRef.current = new AMap.OverlayGroup();
      map.add(draftPreviewGroupRef.current);
    }
    draftPreviewGroupRef.current.clearOverlays();
    draftPreviewFitRef.current = '';
    if (!draftPreviews.length) return;
    const overlays: any[] = [];
    const polylines: any[] = [];
    for (const preview of draftPreviews) {
      const path = preview.line.path || [];
      if (path.length < 2) continue;
      const polyline = new AMap.Polyline({
        path, strokeColor: preview.color, strokeWeight: 6, strokeOpacity: 0.95,
        isOutline: true, outlineColor: '#ffffff', borderWeight: 1.5, zIndex: 120,
        lineJoin: 'round', lineCap: 'round',
      });
      polylines.push(polyline);
      overlays.push(polyline);
      for (const stop of preview.line.via_stops || []) {
        overlays.push(new AMap.CircleMarker({
          center: [stop.location.lng, stop.location.lat], radius: 4,
          fillColor: preview.color, fillOpacity: 1, strokeColor: '#ffffff', strokeWeight: 1.5, zIndex: 121,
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
  useEffect(() => {
    drawnPointsRef.current = drawnPoints;
  }, [drawnPoints]);
  useEffect(() => {
    drawnEdgesRef.current = drawnEdges;
  }, [drawnEdges]);

  const { undoStack, redoStack, setUndoStack, setRedoStack, handleUndo, handleRedo } = useDrawingHistory({
    isBlocked: () => isRoutingRef.current,
    readCurrent: () => ({ points: drawnPoints, edges: drawnEdges, selectedIdx: selectedPointIdx }),
    restore: entry => {
      cancelStationMove();
      setSelectedEdgeId(null);
      setCutStartIdx(null);
      setDrawnPoints(entry.points);
      setDrawnEdges(entry.edges);
      setSelectedPointIdx(entry.selectedIdx);
    },
  });
  const [selectedPointIdx, setSelectedPointIdx] = useState<number | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const { drawingMenu, setDrawingMenu, drawingMenuRef, closeDrawingMenu } = useDrawingContextMenu();
  const [stationInsertion, setStationInsertion] = useState<DrawingEdgePosition>();
  const [swapSource, setSwapSource] = useState<string>();
  const [swapTarget, setSwapTarget] = useState<string>();
  const stopDrag = useRef<{ id: string; x: number; y: number; moved: boolean } | null>(null);
  const [editorStopsOpen, setEditorStopsOpen] = useState<boolean>(() =>
    typeof window === 'undefined' ? true : window.innerWidth >= 768
  );
  const selectedPointIdxRef = useRef<number | null>(selectedPointIdx);
  useEffect(() => {
    selectedPointIdxRef.current = selectedPointIdx;
  }, [selectedPointIdx]);

  const [cutStartIdx, setCutStartIdx] = useState<number | null>(null);
  const cutStartIdxRef = useRef<number | null>(cutStartIdx);
  useEffect(() => {
    cutStartIdxRef.current = cutStartIdx;
  }, [cutStartIdx]);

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

  const [showDrawNotice, setShowDrawNotice] = useState(false);
  const [noticeCountdown, setNoticeCountdown] = useState(0);
  const [showSubmitModal, setShowSubmitModal] = useState(false);

  useEffect(() => {
    if (isDrawingMode && !showSubmitModal) {
      const hasSeen = localStorage.getItem('has_seen_draw_notice');
      if (!hasSeen) {
        setShowDrawNotice(true);
        setNoticeCountdown(5);
      }
    }
  }, [isDrawingMode, showSubmitModal]);

  useEffect(() => {
    let timer: any;
    if (showDrawNotice && noticeCountdown > 0) {
      timer = setInterval(() => {
        setNoticeCountdown(prev => prev - 1);
      }, 1000);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [showDrawNotice, noticeCountdown]);

  const openNoticeManually = () => {
    setShowDrawNotice(true);
    setNoticeCountdown(0);
  };

  const [submitCity, setSubmitCity] = useState('');
  const [submitLineName, setSubmitLineName] = useState('');
  const [submitLineNote, setSubmitLineNote] = useState('');
  const [submitDataSourceText, setSubmitDataSourceText] = useState('');
  const [submitDataSourceImages, setSubmitDataSourceImages] = useState<string[]>([]);
  const [approvedUserLines, setApprovedUserLines] = useState<any[]>([]);

  const [filterUserSubmissions, setFilterUserSubmissions] = useState(() => {
    const saved = localStorage.getItem('app_filter_user_submissions');
    return saved === 'true';
  });

  const filterUserSubmissionsRef = useRef(filterUserSubmissions);
  useEffect(() => {
    filterUserSubmissionsRef.current = filterUserSubmissions;
  }, [filterUserSubmissions]);

  // Blocked keywords/routes custom tags state
  const [blockedKeywords, setBlockedKeywords] = useState<string[]>(() => {
    const saved = localStorage.getItem('app_blocked_keywords');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        console.error('Error parsing blocked keywords:', e);
      }
    }
    // Auto migrate from previous settings
    const list: string[] = [];
    if (localStorage.getItem('app_filter_airport_bus') === 'true') {
      list.push('机场');
    }
    if (localStorage.getItem('app_filter_interval_bus') === 'true') {
      list.push('区间');
    }
    return list;
  });

  const blockedKeywordsRef = useRef<string[]>(blockedKeywords);
  useEffect(() => {
    blockedKeywordsRef.current = blockedKeywords;
    localStorage.setItem('app_blocked_keywords', JSON.stringify(blockedKeywords));
  }, [blockedKeywords]);

  const [newKeyword, setNewKeyword] = useState('');

  const isLineNameBlockedRef = useCallback((name: string) => {
    if (!name) return false;
    return blockedKeywordsRef.current.some(keyword => keyword && name.includes(keyword));
  }, []);

  const viewportLineBlocked = useCallback((name: string) => blockedKeywords.some(keyword => keyword && name.includes(keyword))
    || (filterIntervalBus && name.includes('区间')) || (filterAirportBus && /机场(巴士|大巴)|空港/.test(name)),
  [blockedKeywords, filterIntervalBus, filterAirportBus]);

  const addBlockedKeyword = (keyword: string) => {
    const trimmed = keyword.trim();
    if (!trimmed) return;
    if (blockedKeywords.includes(trimmed)) return;
    const next = [...blockedKeywords, trimmed];
    setBlockedKeywords(next);
    setCacheUpdateTick(v => v + 1);

    // Auto-refresh lines on map
    if (mapInstance) {
      if (activeBusLine) {
        renderBusLine(activeBusLine, (window as any).AMap, mapInstance, true, true, false);
      } else if (selectedSegmentLines?.length && roadOverlaysRef.current.length) {
        const AMap = (window as any).AMap;
        aggregateAndVisualize(selectedSegmentLines, mapInstance, AMap);
      }
    }
  };

  const removeBlockedKeyword = (keyword: string) => {
    const next = blockedKeywords.filter(k => k !== keyword);
    setBlockedKeywords(next);
    setCacheUpdateTick(v => v + 1);

    // Auto-refresh lines on map
    if (mapInstance) {
      if (activeBusLine) {
        renderBusLine(activeBusLine, (window as any).AMap, mapInstance, true, true, false);
      } else if (selectedSegmentLines?.length && roadOverlaysRef.current.length) {
        const AMap = (window as any).AMap;
        aggregateAndVisualize(selectedSegmentLines, mapInstance, AMap);
      }
    }
  };

  // Custom AMap API configuration state
  const [useCustomApiKey, setUseCustomApiKey] = useState(() => {
    return localStorage.getItem('app_use_custom_api_key') === 'true';
  });
  useEffect(() => {
    if (!showSettings || !focusCustomApiRef.current) return;
    const frame = requestAnimationFrame(() => {
      customApiSectionRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      customApiSectionRef.current?.querySelector('input')?.focus({ preventScroll: true });
      focusCustomApiRef.current = false;
    });
    return () => cancelAnimationFrame(frame);
  }, [showSettings, settingsTab, useCustomApiKey]);

  const [amapApiProvider, setAmapApiProvider] = useState<'official' | 'cocomap'>(() =>
    localStorage.getItem(AMAP_PROVIDER_STORAGE) === 'cocomap' ? 'cocomap' : 'official');
  const [cocomapKey, setCocomapKey] = useState(() => localStorage.getItem(COCOMAP_KEY_STORAGE) || '');
  const [customApiKey, setCustomApiKey] = useState(() => {
    return localStorage.getItem('app_custom_api_key') || '';
  });
  const [customApiSecurityCode, setCustomApiSecurityCode] = useState(() => {
    return localStorage.getItem('app_custom_api_security_code') || '';
  });
  useEffect(() => {
    localStorage.setItem('app_use_custom_api_key', String(useCustomApiKey));
  }, [useCustomApiKey]);
  useEffect(() => {
    localStorage.setItem('app_custom_api_key', customApiKey);
  }, [customApiKey]);
  useEffect(() => {
    localStorage.setItem('app_custom_api_security_code', customApiSecurityCode);
  }, [customApiSecurityCode, useCustomApiKey]);

  // Onboarding cards are no longer shown; keep this stable flag for the map
  // loading guards that previously waited for the guide to finish.
  const onboardingStep = 0;
  const [showVersionUpdate, setShowVersionUpdate] = useState(() => {
    const savedVersion = localStorage.getItem(APP_LAST_VERSION_KEY);
    return !!savedVersion && compareVersions(APP_VERSION, savedVersion) > 0;
  });

  const handleResetApp = async () => {
    try {
      // Limit reset to this origin's disposable browsing/cache data. In
      // particular, do not clear user-created route records or API settings.
      localStorage.removeItem(APP_LINE_CACHE_ENABLED_KEY);
      localStorage.removeItem('app_line_cache_month');
      localStorage.removeItem(DAILY_LOCATION_KEY);
      sessionStorage.clear();
      await clearAllLineCache();
      if ('caches' in window) {
        const names = await window.caches.keys();
        await Promise.all(names.map(name => window.caches.delete(name)));
      }
    } catch {}
    window.location.reload();
  };

  // Admin and stats
  const [showAdminLogin, setShowAdminLogin] = useState(false);
  const [adminPassword, setAdminPassword] = useState('');
  const [connectivityToast, setConnectivityToast] = useState<string | null>(null);
  const [apiErrorNotification, setApiErrorNotification] = useState<string | null>(null);

  // Check on mount if an API fallback notification was queued
  useEffect(() => {
    const fallbackMsg = localStorage.getItem('app_api_fallback_message');
    if (fallbackMsg) {
      localStorage.removeItem('app_api_fallback_message');
      setApiErrorNotification(fallbackMsg);
    }
  }, []);

  useEffect(() => {
    if (apiErrorNotification) {
      const timer = setTimeout(() => setApiErrorNotification(null), 9000);
      return () => clearTimeout(timer);
    }
  }, [apiErrorNotification]);

  useEffect(() => {
    const handleWindowError = (e: ErrorEvent) => {
      const msg = String(e.message || '').toUpperCase();
      if (
        msg.includes('INVALID_USER_KEY') || 
        msg.includes('USERKEY_PLAT_NOMATCH') || 
        msg.includes('INVALID_USER_SCODE') ||
        msg.includes('KEY_NOT_EXIST')
      ) {

        setApiErrorNotification('高德 API Key 无效或平台类型不匹配，请前往设置检查。');
      } else if (msg.includes('DAILY_QUERY_OVER_LIMIT') || msg.includes('OVER_LIMIT')) {
        setApiErrorNotification('公共高德 API 配额不足，请稍后再试；已有共享线路仍可查看。');
      }
    };

    const handleUnhandledRejection = (e: PromiseRejectionEvent) => {
      const reason = String(e.reason?.message || e.reason || '').toUpperCase();
      if (
        reason.includes('INVALID_USER_KEY') || 
        reason.includes('USERKEY_PLAT_NOMATCH') || 
        reason.includes('INVALID_USER_SCODE') ||
        reason.includes('KEY_NOT_EXIST') ||
        (reason.includes('AMAP') && (reason.includes('FAIL') || reason.includes('ERROR')))
      ) {
        setApiErrorNotification('公共高德服务暂时不可用，请稍后重试。');
      }
    };

    window.addEventListener('error', handleWindowError);
    window.addEventListener('unhandledrejection', handleUnhandledRejection);
    return () => {
      window.removeEventListener('error', handleWindowError);
      window.removeEventListener('unhandledrejection', handleUnhandledRejection);
    };
  }, []);

  const [footerClickCount, setFooterClickCount] = useState(0);
  const [lastFooterClickTime, setLastFooterClickTime] = useState(0);

  const locationMarkerRef = useRef<any>(null);
  const isRoutingRef = useRef(false);


  const boxSelectedLines = useMemo(() => {
    const linesSet = new Set<string>();
    boxSelectedStops.forEach((stop: any) => {
      if (stop.lines) {
        stop.lines.forEach((l: string) => {
          if (isValidBusLineName(l)) {
            if (!showUserSubmittedData) {
              const isUserLine = approvedUserLines.some((ul: any) => ul.name === l) || fetchedLinesCache.current?.get(l)?.isUserSubmitted;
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
      locations: any[];
    }>();

    boxSelectedStops.forEach((stop: any) => {
      const name = stop.name;
      let existing = mapByName.get(name);
      if (!existing) {
        existing = {
          name,
          keys: [],
          lines: new Set<string>(),
          locations: []
        };
        mapByName.set(name, existing);
      }
      existing.keys.push(stop.key);
      if (stop.location) {
        existing.locations.push(stop.location);
      }
      if (stop.lines) {
        stop.lines.forEach((l: string) => {
          if (isValidBusLineName(l)) {
            existing!.lines.add(l);
          }
        });
      }
    });

    return Array.from(mapByName.values()).map(g => ({
      name: g.name,
      key: g.keys[0],
      keys: g.keys,
      lines: Array.from(g.lines),
      location: g.locations[0]
    }));
  }, [boxSelectedStops]);

  const removeBoxStops = (keys: string[]) => {
    const removal = new Set(keys);
    setBoxSelectedStops(previous => previous.filter(stop => !removal.has(stop.key)));
  };

  const handleBoxSelectMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    setBoxSelectStartPos({ x, y });
    setBoxSelectEndPos({ x, y });
    setIsBoxSelecting(true);
  };

  const handleBoxSelectMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isBoxSelecting || !boxSelectStartPos) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    setBoxSelectEndPos({ x, y });
  };

  const handleBoxSelectMouseUp = async (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isBoxSelecting || !boxSelectStartPos || !boxSelectEndPos) {
      setIsBoxSelecting(false);
      return;
    }

    setIsBoxSelecting(false);

    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const x1 = boxSelectStartPos.x;
    const y1 = boxSelectStartPos.y;
    const x2 = x;
    const y2 = y;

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
      const key = overlay.getExtData?.()?.key;
      const stop = allMapStopsRef.current.get(key);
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

    setBoxSelectStartPos(null);
    setBoxSelectEndPos(null);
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

    overlays.forEach((o: any) => {
      const ext = o.getExtData ? o.getExtData() : null;
      if (ext && ext.key) {
        const isSelected = selectedKeys.has(ext.key);
        if (isSelected) {
          o.setOptions({
            strokeColor: '#B56666',
            strokeWeight: 2,
            radius: TRANSIT_STOP_RADIUS,
            fillColor: '#F5DDDD'
          });
          if (o.setZIndex) o.setZIndex(100);
        } else {
          const count = stopCountCacheRef.current.get(ext.key) || 0;
          const originalColor = stationLineStatsRef.current ? getStopColor(count, '#346DB3') : '#346DB3';
          o.setOptions({
            strokeColor: '#fff',
            strokeWeight: 1.5,
            radius: TRANSIT_STOP_RADIUS,
            fillColor: originalColor
          });
          if (o.setZIndex) o.setZIndex(30);
        }
      }
    });
  }, [boxSelectedStops, cacheUpdateTick, stationLineStats]);

  useEffect(() => {
    const AMap = (window as any).AMap;
    if (!mapInstance || !AMap || showMinigameModal || showTimeline) return;
    const markers = boxSelectedStops.filter(stop => stop.key.startsWith('tile:')).map(stop => new AMap.CircleMarker({
      center: getLatLng(stop.location), radius: TRANSIT_STOP_RADIUS, fillColor: '#f5dddd', strokeColor: '#b56666',
      strokeWeight: 2, zIndex: 101, bubble: true,
    }));
    if (markers.length) mapInstance.add(markers);
    return () => { if (markers.length) mapInstance.remove(markers); };
  }, [boxSelectedStops, mapInstance, showMinigameModal, showTimeline]);

  // Older clients could save approved lines locally. Keep these readable without
  // requesting the retired submissions API or rewriting the saved data.
  useEffect(() => {
    let lines: BusLine[] = [];
    try {
      const saved = JSON.parse(localStorage.getItem('client_approved_user_lines') || '[]');
      if (Array.isArray(saved)) lines = saved;
    } catch {
      return;
    }
    setApprovedUserLines(showUserSubmittedData ? lines : []);
    for (const line of lines) {
      if (!line?.name || !Array.isArray(line.path)) continue;
      const stops = Array.isArray(line.via_stops) ? line.via_stops : [];
      fetchedLinesCache.current.set(line.name, {
        id: line.id,
        name: line.name,
        path: line.path.map((point: [number, number] | LatLngPoint) => Array.isArray(point) ? point : [point.lng, point.lat]),
        stops: [],
        start_stop: stops[0]?.name || '始发站',
        end_stop: stops.at(-1)?.name || '终点站',
        via_stops: stops,
        isUserSubmitted: true,
        creatorNickname: line.creatorNickname,
      });
    }
    setCacheUpdateTick(value => value + 1);
  }, [showUserSubmittedData]);

  // Translation dictionary (Simplified for Chinese)
  const translations: Record<string, string> = {
    settings: '设置',
    general: '通用',
    filterAirportBus: '过滤机场巴士',
    filterIntervalBus: '过滤区间车',
    filterUserSubmissions: '过滤用户添加',
    stationLineStats: '站点线路统计',
    about: '关于',
    version: '当前版本',
    startSearch: '检索',
    searching: '检索中...',
    showStations: '显示站点',
    showBaseMap: '显示底图',
    satelliteMap: '卫星底图',
    showUserSubmittedData: '显示用户添加数据',
    customDrawingDisabledHint: '自定义绘图功能已停用',
    cityWideSearch: '全市搜索',
    cancel: '取消',
    confirmEnable: '确认开启',
    stats: '统计',
    stops: '站点',
    lines: '线路',
    searchHint: '请放大以检索',
    locate: '定位',
    level: '缩放',
    title: '巴士线路图',
    searchPlaceholder: '搜索公交站、线路...',
    loadingDetails: '正在加载详情...',
    connectivity: '查看通达度',
    noDirection: '暂无方向信息',
    warning: '线路加载较多，请等待...',
    initializing: '系统初始化中',
    lineLabel: '线路',
  };

  const t = (key: string) => translations[key] || key;

  const [baseMapVisible, setBaseMapVisible] = useState(true);
  const [selectionPos, setSelectionPos] = useState<[number, number] | null>(null);
  useEffect(() => { setStationEditNotice(''); }, [selectedStop?.name, selectedStop?.city, selectionPos]);
  const [selectedSegmentName, setSelectedSegmentName] = useState<string | null>(null);
  const [selectedSegmentAddress, setSelectedSegmentAddress] = useState<string | null>(null);
  const [currentCity, setCurrentCity] = useState<string>('全国');
  const currentCityRef = useRef(currentCity);
  currentCityRef.current = currentCity;
  const [publishedCities, setPublishedCities] = useState<PublishedCity[]>([]);
  const [contributorId, setContributorId] = useState<string | null>(() =>
    window.location.pathname === '/' ? new URLSearchParams(window.location.search).get('contributor') : null);
  const closeContributorProfile = () => {
    setContributorId(null);
    const url = new URL(window.location.href);
    if (url.searchParams.has('contributor')) {
      url.searchParams.delete('contributor');
      window.history.replaceState(window.history.state, '', url);
    }
  };
  const [exploreCity, setExploreCity] = useState<string | null>(null);
  const [exploreView, setExploreView] = useState<ExploreViewMode>('overview');
  const [exploreDataset, setExploreDataset] = useState<{ city: string; lines: BusLine[]; capturedAt?: string } | null>(null);
  const [exploreLoading, setExploreLoading] = useState(false);
  const [exploreError, setExploreError] = useState('');
  const [exploreHistory, setExploreHistory] = useState<ExploreChangeRecord[]>([]);
  const [exploreHistoryLoading, setExploreHistoryLoading] = useState(false);
  const [exploreVisibleGroups, setExploreVisibleGroups] = useState<Set<string>>(() => new Set());
  const [exploreSelectedLine, setExploreSelectedLine] = useState<BusLine | null>(null);
  const [exploreMinute, setExploreMinute] = useState<number>(480);
  const [explorePlaying, setExplorePlaying] = useState(false);
  const exploreSelectedOverlaysRef = useRef<any[]>([]);
  const exploreFitDoneRef = useRef<string>('');

  useEffect(() => {
    if (editorPage || gamePage || !sharedCityDataEnabled) return;
    let active = true;
    void loadPublishedCities().then(list => { if (active) setPublishedCities(list); }).catch(() => {});
    return () => { active = false; };
  }, [editorPage, gamePage]);

  const matchedExploreCity = useMemo(() => {
    if (!currentCity || currentCity === '全国' || !publishedCities.length) return null;
    const strip = (value: string) =>
      value.trim().replace(/(?:特别行政区|自治州|林区|地区|盟|自治县|市|县)$/, '');
    const normalized = strip(currentCity);
    const shortTarget = shortCityName(currentCity);
    const hit = publishedCities.find(item =>
      item.city === currentCity ||
      strip(item.city) === normalized ||
      shortCityName(item.city) === shortTarget,
    );
    return hit?.city ?? null;
  }, [currentCity, publishedCities]);

  const exploreGroups = useMemo(() => (
    exploreDataset ? classifyCityLines(exploreDataset.lines) : []
  ), [exploreDataset]);

  const exploreTotalRoutes = useMemo(
    () => exploreGroups.reduce((sum, group) => sum + group.routes.length, 0),
    [exploreGroups],
  );

  const exploreTotalStops = useMemo(
    () => (exploreDataset ? countUniqueStops(exploreDataset.lines) : 0),
    [exploreDataset],
  );

  const exploreScheduledLines = useMemo(() => {
    if (!exploreDataset) return [] as BusLine[];
    return exploreDataset.lines.filter(line => isLineOperating(line, 0) !== null);
  }, [exploreDataset]);

  const exploreActiveTimelineCount = useMemo(() => {
    if (!exploreScheduledLines.length) return 0;
    let count = 0;
    for (const line of exploreScheduledLines) {
      if (isLineOperating(line, exploreMinute) === true) count++;
    }
    return count;
  }, [exploreScheduledLines, exploreMinute]);

  const enterExplore = useCallback((cityName: string) => {
    setNearbyPanel(null);
    setSelectedStop(null);
    setSelectedSegmentLines(null);
    setActiveBusLine(null);
    setRouteFamily(undefined);
    setShowTimeline(false);
    setShowBusPlanner(false);
    setExploreSelectedLine(null);
    setExploreView('overview');
    setExplorePlaying(false);
    setExploreMinute(480);
    setExploreCity(cityName);
    exploreFitDoneRef.current = '';
  }, []);

  const exitExplore = useCallback(() => {
    setExploreCity(null);
    setExploreView('overview');
    setExploreSelectedLine(null);
    setExplorePlaying(false);
    setExploreDataset(null);
    setExploreHistory([]);
    setExploreError('');
    exploreFitDoneRef.current = '';
  }, []);

  // Sync visible group IDs whenever active classification groups change
  useEffect(() => {
    setExploreVisibleGroups(new Set(leafGroupIds(exploreGroups)));
  }, [exploreGroups]);

  // Load city lines and public recent history when entering explore mode
  useEffect(() => {
    if (!exploreCity) return;
    let cancelled = false;
    setExploreLoading(true);
    setExploreError('');
    setExploreHistoryLoading(true);
    setExploreHistory([]);
    void cityDataCache.get(exploreCity).then(dataset => {
      if (cancelled) return;
      if (!dataset || !dataset.lines.length) {
        setExploreDataset({ city: exploreCity, lines: [] });
        setExploreError('暂未读取到该城市的线路数据。');
        return;
      }
      setExploreDataset({ city: dataset.city || exploreCity, lines: dataset.lines, capturedAt: dataset.capturedAt });
    }).catch(() => {
      if (!cancelled) setExploreError('读取城市线路数据失败，请稍后重试。');
    }).finally(() => {
      if (!cancelled) setExploreLoading(false);
    });

    void fetch(`/route-editor/public-history?city=${encodeURIComponent(exploreCity)}`, { signal: AbortSignal.timeout(8000) })
      .then(res => (res.ok ? res.json() : { records: [] }))
      .then(body => {
        if (!cancelled && Array.isArray(body?.records)) setExploreHistory(body.records.slice(0, 5));
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setExploreHistoryLoading(false);
      });

    return () => { cancelled = true; };
  }, [exploreCity]);

  const enterEditor = useCallback((href = '/edit/') => {
    const url = new URL(href, window.location.origin);
    setNearbyPanel(null);
    setSelectedStop(null);
    setSelectedSegmentLines(null);
    setActiveBusLine(null);
    setRouteFamily(undefined);
    setShowTimeline(false);
    setShowBusPlanner(false);
    setExploreCity(null);
    setReviewComparison(null);
    setEditorTab(new URLSearchParams(url.search).get('mode') === 'review' ? 'review' : 'draw');
    openedEditorLine.current = '';
    window.history.pushState(null, '', url.pathname + url.search);
    setEditorSearch(url.search);
    setEditorPage(true);
  }, []);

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
        setNearbyPanel(null);
        setSelectedStop(null);
        setSelectedSegmentLines(null);
        setActiveBusLine(null);
        setShowTimeline(false);
        setShowBusPlanner(false);
        setExploreCity(null);
        openedEditorLine.current = '';
      }
      setEditorPage(nextEditor);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Resize map smoothly throughout and after container shrink/expand animation
  useEffect(() => {
    const map = mapInstance;
    if (!map) return;
    const timers = [80, 220, 360, 460].map(delay =>
      window.setTimeout(() => { try { map.resize(); } catch {} }, delay),
    );
    return () => { timers.forEach(id => window.clearTimeout(id)); };
  }, [exploreCity, editorPage, editorTab, isDrawingMode, mapInstance, workspaceCollapsed]);

  // Timeline playback loop in explore mode
  useEffect(() => {
    if (!exploreCity || exploreView !== 'timeline' || !explorePlaying) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      setExploreMinute(prev => (prev + dt * 45) % 1440);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [exploreCity, exploreView, explorePlaying]);

  // Smoothly fit map bounds once when entering a city's explore mode (without building heavy polylines)
  useEffect(() => {
    const map = mapInstance;
    const AMap = (window as any).AMap;
    if (!exploreCity || !exploreDataset || !exploreDataset.lines.length || !map || !AMap?.Bounds) return;
    if (exploreFitDoneRef.current === exploreCity) return;
    exploreFitDoneRef.current = exploreCity;
    let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
    for (const line of exploreDataset.lines) {
      const path = line.path;
      if (!path || path.length < 2) continue;
      // Sample endpoints + midpoint for instant O(lines) bbox calculation
      const indices = [0, Math.floor(path.length / 2), path.length - 1];
      for (const idx of indices) {
        const pt: any = path[idx];
        const lng = Array.isArray(pt) ? Number(pt[0]) : Number(pt?.lng);
        const lat = Array.isArray(pt) ? Number(pt[1]) : Number(pt?.lat);
        if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
        if (lng < minLng) minLng = lng;
        if (lat < minLat) minLat = lat;
        if (lng > maxLng) maxLng = lng;
        if (lat > maxLat) maxLat = lat;
      }
    }
    if (!Number.isFinite(minLng) || !Number.isFinite(maxLng)) return;
    const timer = window.setTimeout(() => {
      try {
        map.resize();
        map.setBounds(new AMap.Bounds([minLng, minLat], [maxLng, maxLat]), false, [40, 40, 40, 40]);
      } catch {}
    }, 180);
    return () => window.clearTimeout(timer);
  }, [exploreCity, exploreDataset, mapInstance]);

  // Highlight selected line in explore routes view
  useEffect(() => {
    const map = mapInstance;
    const AMap = (window as any).AMap;
    const clearSelected = () => {
      if (map && exploreSelectedOverlaysRef.current.length) {
        try { map.remove(exploreSelectedOverlaysRef.current); } catch {}
      }
      exploreSelectedOverlaysRef.current = [];
    };
    clearSelected();
    if (!exploreCity || exploreView !== 'routes' || !exploreSelectedLine || !map || !AMap) return;

    const group = flattenLeafGroups(exploreGroups).find(g =>
      g.routes.some(r => r.directions.some(d => d.id === exploreSelectedLine.id && d.name === exploreSelectedLine.name)),
    );
    const color = group?.color || '#346DB3';
    const overlays: any[] = [];
    if (exploreSelectedLine.path && exploreSelectedLine.path.length >= 2) {
      overlays.push(new AMap.Polyline({
        path: exploreSelectedLine.path,
        strokeColor: color,
        strokeWeight: 6,
        strokeOpacity: 0.98,
        isOutline: true,
        outlineColor: '#ffffff',
        borderWeight: 2,
        showDir: true,
        lineJoin: 'round',
        lineCap: 'round',
        zIndex: 85,
      }));
    }
    for (const stop of exploreSelectedLine.via_stops ?? []) {
      if (!stop.location) continue;
      overlays.push(new AMap.CircleMarker({
        center: [stop.location.lng, stop.location.lat],
        radius: TRANSIT_STOP_RADIUS,
        fillColor: color,
        fillOpacity: 0.95,
        strokeColor: '#ffffff',
        strokeWeight: 1.5,
        zIndex: 90,
      }));
    }
    if (overlays.length) {
      map.add(overlays);
      exploreSelectedOverlaysRef.current = overlays;
      try { map.setFitView([overlays[0]], false, [60, 60, 60, 60]); } catch {}
    }
    return clearSelected;
  }, [exploreCity, exploreView, exploreSelectedLine, exploreGroups, mapInstance]);
  const {
    searchQuery, setSearchQuery, searchScope, setSearchScope,
    suggestions, setSuggestions, showSuggestions, setShowSuggestions,
    searchContainerRef, editorSearchContainerRef, editorSearchedStop, setEditorSearchedStop,
    searchActiveRef, searchComposingRef, suggestionsLoading, suggestionsError,
    dismissSearchSuggestions, selectBuslineSearchResult, onSearchInputChange, startSearchComposition,
  } = useMapSearch({
    mapRef, editorPageRef, currentCity, showUserSubmittedData, approvedUserLines,
    isLineNameBlocked: isLineNameBlockedRef,
    openWorkspaceDirection: direction => openWorkspaceDirection(direction),
    openMapResult: result => { void handleManualSearch({ name: result.name, buslineSearchResult: result }); },
  });
  const editorSearchedStopMarkerRef = useRef<any>(null);
  const mapDockRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const updateDockPosition = () => {
      const input = searchContainerRef.current?.querySelector('input');
      const offset = input && document.activeElement === input
        ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
        : 0;
      mapDockRef.current?.style.setProperty('--busline-keyboard-offset', `${offset}px`);
    };
    viewport.addEventListener('resize', updateDockPosition);
    viewport.addEventListener('scroll', updateDockPosition);
    document.addEventListener('focusin', updateDockPosition);
    const resetDockPosition = () => mapDockRef.current?.style.removeProperty('--busline-keyboard-offset');
    const searchContainer = searchContainerRef.current;
    searchContainer?.addEventListener('focusout', resetDockPosition);
    return () => {
      viewport.removeEventListener('resize', updateDockPosition);
      viewport.removeEventListener('scroll', updateDockPosition);
      document.removeEventListener('focusin', updateDockPosition);
      searchContainer?.removeEventListener('focusout', resetDockPosition);
    };
  }, []);

  const getRandomPastelColor = () => {
    const h = Math.floor(Math.random() * 360);
    return `hsl(${h}, 70%, 60%)`;
  };

  const locateAndReadNearby = async (allowLegacy = false) => {
    if(!mapRef.current||!(window as any).AMap)return;
    const request=++locationRequestRef.current;
    nearbyRequestRef.current?.abort();
    const controller = new AbortController();
    nearbyRequestRef.current = controller;
    setNearbyPanel({status:'locating',lines:[]});
    if(!navigator.geolocation){setNearbyPanel({status:'error',lines:[],message:'此浏览器不支持定位。'});return;}
    try {
      const location=await new Promise<GeolocationPosition>((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:true,timeout:12000,maximumAge:60000}));
      if(request!==locationRequestRef.current)return;
      const position=gpsToMap([location.coords.longitude,location.coords.latitude]);
      // The game lobby follows the city/province containing the user's
      // accepted location; if it cannot resolve one, its defaults stay Beijing.
      void Promise.all([loadMapCityBoundaries(), loadPublishedCities()]).then(([boundaries, catalog]) => {
        if (request !== locationRequestRef.current) return;
        const city = findMapCity(boundaries, position);
        const matched = catalog.find(entry => entry.city === city?.name);
        if (!matched) return;
        setGameCity(matched.city);
        setGameProvince(matched.province);
        setGameCountyProvince(matched.province);
      }).catch(() => {});
      const map=mapRef.current,AMap=(window as any).AMap;
      if(!map||!AMap)return;
      if(!isMinigameActiveRef.current){
        map.setZoomAndCenter(16,position);
        if(locationMarkerRef.current)locationMarkerRef.current.setPosition(position);
        else {locationMarkerRef.current=new AMap.Marker({position,content:'<div style="width:14px;height:14px;border:2px solid white;border-radius:50%;background:#3b82f6;box-shadow:0 0 5px #0004"></div>',offset:new AMap.Pixel(-7,-7),zIndex:1000});locationMarkerRef.current.setMap(map);}
      }
      setNearbyPanel({status:'loading',lines:[],accuracy:location.coords.accuracy});
      let lines: NearbyState['lines'] = [], failed = 0;
      try {
        ({ lines, failed } = await loadNearbyTransitTiles(position, controller.signal));
      } catch (error) {
        if (!allowLegacy || controller.signal.aborted) throw error;
        // Explicit retries still work on older publications without the tile index.
        const catalog = await loadPublishedCities();
        const candidates = catalog.filter(city => cityTouchesRadius(city,position,500));
        for (const { city } of candidates) {
          if (request !== locationRequestRef.current) return;
          try {
            const data = await loadGameCity(city);
            lines.push(...nearbyLines(data, position, 500));
          } catch { failed++; }
        }
        lines.sort((a,b) => a.distance - b.distance);
      }
      if (request !== locationRequestRef.current) return;
      setNearbyPanel({status:lines.length?'ready':failed?'error':'missing',lines,accuracy:location.coords.accuracy,
        message:failed?'部分附近线路暂时未能读取，可稍后重新定位。':lines.length?undefined:'附近500米暂无网站已保存的线路数据。'});
    } catch(error:any) {
      if(request!==locationRequestRef.current)return;
      setNearbyPanel({status:error?.code===1?'denied':'error',lines:[],message:error?.code===1?'未获得定位权限。您可在浏览器设置中允许定位后重试。':'定位或附近线路读取失败，您仍可正常浏览地图。'});
    }
  };
  const handleLocate = () => {void locateAndReadNearby(true);};
  useEffect(()=>{
    if(editorPage||gamePage||dailyLocationCheckedRef.current||!mapInstance||loading||onboardingStep!==0||showMinigameModal)return;
    dailyLocationCheckedRef.current=true;
    const locate=async()=>{if(claimDailyLocation(localStorage))await locateAndReadNearby();};
    if(navigator.locks)void navigator.locks.request('busline-daily-location',{ifAvailable:true},async lock=>{if(lock)await locate();}).catch(()=>locate());
    else void locate();
  },[editorPage,gamePage,mapInstance,loading,onboardingStep,showMinigameModal]);
  useEffect(()=>()=>{locationRequestRef.current++;nearbyRequestRef.current?.abort();},[]);



  const stopNameNormalizeCache = useMemo(() => new Map<string, string>(), []);
  const normalizeStopName = useCallback((name: string): string => {
    if (!name) return '';
    const cached = stopNameNormalizeCache.get(name);
    if (cached !== undefined) return cached;
    const res = stopNameKey(name);
    stopNameNormalizeCache.set(name, res);
    return res;
  }, [stopNameNormalizeCache]);

  const cachedLinesVersionRef = useRef(0);
  const lastTerminalLinesVersionRef = useRef(-1);
  const terminalNamesCacheRef = useRef<Set<string>>(new Set());
  const terminalCacheSizeRef = useRef(-1);

  const updateTerminalNamesCache = useCallback(() => {
    const cache = fetchedLinesCache.current;
    const terminalSet = new Set<string>();
    if (cache && cache.size > 0) {
      for (const [, line] of cache.entries()) {
        if (!line) continue;
        if (line.end_stop) {
          const c = normalizeStopName(line.end_stop);
          if (c) terminalSet.add(c);
        }
        if (line.start_stop) {
          const c = normalizeStopName(line.start_stop);
          if (c) terminalSet.add(c);
        }
        if (line.via_stops && line.via_stops.length > 0) {
          const first = line.via_stops[0];
          const last = line.via_stops[line.via_stops.length - 1];
          if (first?.name) {
            const c = normalizeStopName(first.name);
            if (c) terminalSet.add(c);
          }
          if (last?.name) {
            const c = normalizeStopName(last.name);
            if (c) terminalSet.add(c);
          }
        }
      }
    }
    terminalNamesCacheRef.current = terminalSet;
    terminalCacheSizeRef.current = cache.size;
    lastTerminalLinesVersionRef.current = cachedLinesVersionRef.current;
  }, [normalizeStopName]);

  const isTerminalStation = useCallback((stop: any): boolean => {
    if (!stop || !stop.name) return false;
    const sClean = normalizeStopName(stop.name);
    if (!sClean) return false;

    // Direct terminal title in stop name
    if (sClean.endsWith('终点站') || sClean.endsWith('总站')) {
      return true;
    }

    if (lastTerminalLinesVersionRef.current !== cachedLinesVersionRef.current || terminalCacheSizeRef.current !== fetchedLinesCache.current.size) {
      updateTerminalNamesCache();
      lastTerminalLinesVersionRef.current = cachedLinesVersionRef.current;
    }

    // 1. Check direct cache set
    if (terminalNamesCacheRef.current.has(sClean)) {
      return true;
    }

    return false;
  }, [normalizeStopName, updateTerminalNamesCache]);

  const syncVisibleStopsRef = useRef<() => void>(() => {});
  syncVisibleStopsRef.current = () => { if (mapRef.current && (window as any).AMap) syncStopMarkersToMap(mapRef.current, (window as any).AMap); };

  function syncStopMarkersToMap(map: any, AMap: any) {
    if (!markerGroupRef.current || isMinigameActiveRef.current) return;

    if (!showStations || (map.getZoom() < CITY_DETAIL_ZOOM && !activeBusLine)) {
      syncLazyMarkers(markerGroupRef.current, []);
      setStats((prev: any) => ({ ...prev, stops: 0 }));
      return;
    }

    const rawMarkers = activeRawMarkersRef.current || [];
    let visibleMarkers = rawMarkers;

    // Filter using active keys in allMapStopsRef if allMapStopsRef has active stops
    if (allMapStopsRef.current && allMapStopsRef.current.size > 0) {
      visibleMarkers = visibleMarkers.filter((marker: any) => {
        const ext = marker.getExtData ? marker.getExtData() : null;
        if (ext && ext.key) {
          return allMapStopsRef.current.has(ext.key);
        }
        return true;
      });
    }

    // Filter terminal stations only
    const isTerminalMode = filterTerminalOnlyRef.current && !activeBusLine;
    if (isTerminalMode) {
      visibleMarkers = visibleMarkers.filter((marker: any) => {
        const ext = marker.getExtData ? marker.getExtData() : null;
        if (ext && ext.key) {
          const stopData = allMapStopsRef.current?.get(ext.key) || roadStopsDataRef.current?.get(ext.key);
          if (stopData) {
            return isTerminalStation(stopData);
          }
        }
        return false;
      });

    }




    const eligibleCount = visibleMarkers.length;
    if (!activeBusLine) visibleMarkers = viewportStopMarkers(visibleMarkers, map);
    if (isTerminalMode) {
      // Use a distinct terminal color at the standard station size.
      visibleMarkers.forEach((marker: any) => {
        try {
          marker.setOptions({
            fillColor: '#52525B', // Deep neutral charcoal/zinc gray
            strokeColor: '#FFFFFF', // High-contrast crisp white border
            strokeWeight: 1.5,
            radius: TRANSIT_STOP_RADIUS,
            fillOpacity: 0.95,
            zIndex: 85
          });
        } catch (e) {}
      });
    } else {
      // Normal mode: restore original marker colors and radius
      visibleMarkers.forEach((marker: any) => {
        try {
          const ext = marker.getExtData ? marker.getExtData() : null;
          marker.setOptions({
            fillColor: ext?.originalColor || '#3b82f6',
            strokeColor: '#FFFFFF',
            strokeWeight: 1.5,
            radius: TRANSIT_STOP_RADIUS,
            fillOpacity: 0.9,
            zIndex: 60
          });
        } catch (e) {}
      });
    }

    syncLazyMarkers(markerGroupRef.current, visibleMarkers);
    setStats((prev: any) => ({ ...prev, stops: eligibleCount }));

  }

  const toggleTerminalFilter = useCallback(() => {
    setFilterTerminalOnly(prev => {
      const next = !prev;
      filterTerminalOnlyRef.current = next;
      if (next && !showStations) {
        setShowStations(true);
        localStorage.setItem('app_show_stations', 'true');
      }
      if (mapInstance && (window as any).AMap) {
        syncStopMarkersToMap(mapInstance, (window as any).AMap);
      }
      return next;
    });
  }, [mapInstance, showStations]);

  const terminalStopsCount = useMemo(() => {
    const stopsMap = roadStopsDataRef.current.size > 0 ? roadStopsDataRef.current : allMapStopsRef.current;
    if (!stopsMap || stopsMap.size === 0) return 0;
    let count = 0;
    stopsMap.forEach((s) => {
      if (isTerminalStation(s)) count++;
    });
    return count;
  }, [cacheUpdateTick, stats.lines, stats.stops, isTerminalStation]);



  const renderBusLine = createRouteHighlight({
    currentCity, lineThickness, lineGroupRef, markerGroupRef, activeBusLinePolylineRef,
    allMapStopsRef, stopCountCacheRef, activeRawMarkersRef, isMinigameActiveRef, plannerMapModeRef,
    getRandomPastelColor, getStopColor, handlePlannerMapClick, selectPlannerStop, syncStopMarkersToMap,
    loadStopDetails: (name, point, city, published) => fetchStopDetails(name, point, city, published),
    loadingDetails: () => t('loadingDetails'),
    onCache: (line, path) => {
      const cachedLine = { ...line, path, stops: [], scheduleFetched: true,
        sourceQueries: [...new Set([...(fetchedLinesCache.current.get(line.name)?.sourceQueries || []), ...(line.sourceQueries || [])])] };
      fetchedLinesCache.current.set(line.name, cachedLine);
      if (enableLineCacheRef.current && line.city) void saveLinesToCache(line.city, [cachedLine], []).then(() => refreshLineCacheStats());
      cachedLinesVersionRef.current++;
      setCacheUpdateTick(value => value + 1);
    },
    onDisplayed: (name, clear) => {
      displayedLineNamesRef.current = clear ? [name] : Array.from(new Set([...displayedLineNamesRef.current, name]));
      setTimelineAvailable(true);
    },
    onActivate: line => { setActiveBusLine(line); setTopCard('line'); },
    onSegment: (projected, city, segmentName) => {
      setSelectionPos(projected);
      setSelectedSegmentName(null);
      setSelectedSegmentLines(null);
      setSelectedSegmentAddress(null);
      setTopCard('stop');
      setSelectedStop({ name: '当前路段', lines: [], city, isBusStop: false, segmentName });
    },
    onStop: (stop, point) => {
      if (point) {
        setSelectionPos(point);
        setTopCard('stop');
      }
      setSelectedStop(stop);
    },
  });

  const fetchStopDetails = async (name: string, location: [number, number], city: string, publishedOnly: boolean | BusLine = false): Promise<any> => {
    const cleanStopName = stopNameKey(name);
    const matchesStop = (stop: any) => stopNameKey(stop?.name) === cleanStopName
      && distanceMeters(getLatLng(stop.location), location) <= stationGroupRadius;

    const visiblePlatforms = viewportSelectionRef.current?.platforms() ?? [];
    const platforms = stationPlatformsAt(name, location, visiblePlatforms);

    // A viewport tile can contain only the routes available in its currently
    // loaded area. Always consult the complete saved city snapshot as well,
    // otherwise clicking a stop may show merely a subset of its routes.
    const cityNames = new Set([city || currentCity]);
    if (publishedOnly) for (const candidate of visiblePlatforms) {
      if (stopNameKey(candidate.name) !== cleanStopName ||
        distanceMeters(getLatLng(candidate.location), location) > stationGroupRadius) continue;
      for (const member of candidate.members) cityNames.add(member.city);
    }
    const savedCities = await Promise.all([...cityNames].map(name => cityDataCache.get(name).catch(() => null)));
    const savedLines = savedCities.flatMap(dataset => dataset?.lines ?? []);
    if (typeof publishedOnly === 'object') {
      const buslineSearchLines = new Map([[publishedOnly.name, publishedOnly]]);
      const cardRoutes: BusLine[] = [publishedOnly];
      for (const line of savedLines) {
        if (isLineNameBlockedRef(line.name) || !line.via_stops?.some(matchesStop)) continue;
        if (!buslineSearchLines.has(line.name)) buslineSearchLines.set(line.name, line);
        if (line.id !== publishedOnly.id || line.name !== publishedOnly.name) cardRoutes.push(line);
      }
      const publishedRoutes = new Map<string, ViewportRoute>();
      for (const [name, line] of buslineSearchLines) {
        publishedRoutes.set(name, {
          city: line.city || city, id: line.id, name,
          stime: line.stime, etime: line.etime, scheduleDescription: line.scheduleDescription, fixedSchedule: Boolean(line.departures?.length || line.serviceCalendar?.mode === 'fixed'), datedSchedule: Boolean(line.serviceCalendar),
        });
      }
      return {
        name, city, address: '', isBusStop: true, lines: [...buslineSearchLines.keys()],
        publishedRoutes, buslineSearchLines, cardRoutes, platforms, key: `tile:search:${city}:${location.join(',')}`,
      };
    }
    const platformRoutes = new Map<string, BusLine>();
    const publishedRoutes = new Map<string, ViewportRoute>();
    const cardRoutes: BusLine[] = [];
    for (const line of fetchedLinesCache.current.values()) {
      if (isLineNameBlockedRef(line.name) || !line.via_stops?.some(matchesStop)) continue;
      platformRoutes.set(line.name, line);
    }
    for (const line of savedLines) {
      if (isLineNameBlockedRef(line.name) || !line.via_stops?.some(matchesStop)) continue;
      platformRoutes.set(line.name, line);
      if (publishedOnly) {
        cardRoutes.push(line);
        publishedRoutes.set(line.name, {
          city: line.city || city, id: line.id, name: line.name,
          stime: line.stime, etime: line.etime, scheduleDescription: line.scheduleDescription, fixedSchedule: Boolean(line.departures?.length || line.serviceCalendar?.mode === 'fixed'), datedSchedule: Boolean(line.serviceCalendar),
        });
      }
    }
    if (showUserSubmittedData) {
      for (const line of approvedUserLines) {
        if (isLineNameBlockedRef(line.name) || !line.via_stops?.some(matchesStop)) continue;
        platformRoutes.set(line.name, line);
      }
    }
    return platformRoutes.size ? { name, address: '', lines: [...platformRoutes.keys()], isBusStop: true, publishedRoutes, cardRoutes, platforms, platformRoutes } : null;
  };

  const [addressLookup, setAddressLookup] = useState<{ point: Point; status: 'loading' | 'error' } | null>(null);
  const currentSelectionRef = useRef(selectionPos);
  currentSelectionRef.current = selectionPos;

  const lookupSelectionLocation = () => {
    const point = selectionPos;
    const AMap = (window as any).AMap;
    const Geocoder = AMap && amapSearch(AMap)?.Geocoder;
    if (!point || !Geocoder) return;
    const version = ++selectionAddressVersionRef.current;
    setAddressLookup({ point, status: 'loading' });
    const finish = (result?: any) => {
      if (version !== selectionAddressVersionRef.current || currentSelectionRef.current !== point) return;
      selectionAddressVersionRef.current++;
      const location = result?.regeocode;
      const address = location?.formattedAddress;
      if (!address) {
        setAddressLookup({ point, status: 'error' });
        return;
      }
      const road = location.roads?.[0]?.name || location.addressComponent?.street;
      setAddressLookup(null);
      if (selectedStop) {
        setSelectedStop((previous: any) => previous && {
          ...previous, address, name: previous.isBusStop === false && road ? road : previous.name,
        });
      } else {
        if (road) setSelectedSegmentName(road);
        setSelectedSegmentAddress(address);
      }
    };
    const timer = window.setTimeout(() => finish(), 8000);
    try {
      const geocoder = geocoderRef.current ??= new Geocoder({ radius: 200, extensions: 'all' });
      geocoder.getAddress(point, (status: string, result: any) => {
        window.clearTimeout(timer);
        finish(status === 'complete' ? result : undefined);
      });
    } catch {
      window.clearTimeout(timer);
      finish();
    }
  };

  pickViewportRef.current = point => {
    const layer = viewportSelectionRef.current;
    const map = mapRef.current;
    if (!layer || !map || timelineAvailable) return false;
    const pixel = map.lngLatToContainer(point);
    let nearest = 11;
    let selected;
    for (const stop of layer.platforms()) {
      const where = map.lngLatToContainer(!editorPage && stop.road?.display
        ? stop.road.point : getLatLng(stop.location));
      const distance = Math.hypot(pixel.x - where.x, pixel.y - where.y);
      if (distance < nearest) { nearest = distance; selected = stop; }
    }
    if (selected) {
      const selectedLocation = getLatLng(selected.location);
      const platforms = stationPlatformsAt(selected.name, selectedLocation, layer.platforms(), selected.key);
      const mergedTileLines = new Set(platforms.flatMap(platform => platform.lines));
      selectedViewportRoutesRef.current = [];
      setSelectedSegmentLines(null);
      setSelectedSegmentName(null);
      setSelectedSegmentAddress(null);
      setSelectionPos(selectedLocation);
      setTopCard('stop');
      setSelectedStop({
        ...selected,
        address: '',
        lines: [...mergedTileLines],
        platforms,
      });
      // Keep tile routes visible while merging the full published snapshot.
      // A map click on published data must not fan out into live SDK searches.
      const selectedKey = selected.key;
      void fetchStopDetails(selected.name, selectedLocation, selected.city || currentCity, true)
        .then(details => {
          if (!details) return;
          setSelectedStop((previous: any) => {
            if (!previous || previous.key !== selectedKey) return previous;
            return {
              ...previous,
              lines: Array.from(new Set([...(previous.lines || []), ...(details.lines || [])])),
              publishedRoutes: details.publishedRoutes, cardRoutes: details.cardRoutes, platformRoutes: details.platformRoutes,
            };
          });
        });
      return true;
    }
    const routes = layer.routesAt(point);
    if (!routes.length) return false;
    selectedViewportRoutesRef.current = routes;
    setSelectedStop(null);
    setSelectionPos(point);
    setTopCard('stop');
    setSelectedSegmentName('当前路段');
    setSelectedSegmentAddress(null);
    setSelectedSegmentLines([...new Set(routes.map(route => route.name))]);
    return true;
  };

  const openTimeline = async () => {
    if (showTimeline) { setShowTimeline(false); return; }
    clearPriorityCoverage();
    const version = searchVersionRef.current;
    const map = mapRef.current;
    if ((!timelineAvailable || !displayedLineNamesRef.current.length) && sharedCityDataEnabled && viewportSelectionRef.current) {
      setTimelineUsesTiles(true);
      setTimelineTileStats({ active: 0, total: 0, overview: false });
      setTimelineLines([]);
      setSelectedStop(null); setSelectedSegmentLines(null); setActiveBusLine(null); setStationConnectivityCard(null);
      setShowTimeline(true);
      return;
    }
    let lines = displayedLineNamesRef.current.map(name => fetchedLinesCache.current.get(name)).filter((line): line is BusLine => !!line);
    if (!timelineAvailable || !lines.length) {
      setIsSearching(true);
      try {
        const published = await cityDataCache.get(currentCity).catch(() => null);
        lines = published?.lines.filter(line => !viewportLineBlocked(line.name)) || [];
      } finally {
        if (version === searchVersionRef.current) setIsSearching(false);
      }
    }
    // The timeline is an estimate based on a concrete first/last departure.
    // Date-specific schedules cannot be placed on one daily axis.
    lines = lines.filter(line => isLineOperating(line, 0) !== null);
    if (version !== searchVersionRef.current || map !== mapRef.current || isMinigameActiveRef.current || !lines.length) return;
    setTimelineUsesTiles(false);
    setTimelineLines(lines);
    setSelectedStop(null); setSelectedSegmentLines(null); setActiveBusLine(null); setStationConnectivityCard(null);
    setShowTimeline(true);
  };

  const onStopClick = async (item: any) => {
    const map = mapRef.current;
    if (!map) return;
    const AMap = (window as any).AMap;
    if (!AMap) return;

    if (item.location) {
      const itemLatLng = getLatLng(item.location);
      map.setCenter(itemLatLng);
      if (map.getZoom() < 16) map.setZoom(16);
      setSelectionPos(itemLatLng);
    }

    setSelectedStop({
      name: item.name,
      address: t('loadingDetails'),
      lines: [],
      city: currentCity
    });

    const pos = item.location ? getLatLng(item.location) : (selectionPos || [0, 0]);
    const details = await fetchStopDetails(item.name, pos as [number, number], currentCity);
    if (details) {
      setSelectedStop({ ...details, city: currentCity });
    } else {
      setSelectedStop({
        name: item.name,
        address: item.address,
        lines: (item.address || '').split(/[;；]/).map((s: string) => s.trim()).filter((s: string) =>
          s.length > 0 && !isLineNameBlockedRef(s)
        ).filter(isValidBusLineName),
        city: currentCity
      });
    }
  };

  const cycleMapMode = () => {
    setMapMode(prev => {
      let next: MapMode;
      if (prev === 'normal') next = 'satellite';
      else if (prev === 'satellite') next = 'blank';
      else next = 'normal';
      return next;
    });
  };

  const cycleStationMode = () => {
    setStationMode(prev => {
      let next: StationDisplayMode;
      if (prev === 'all') next = 'terminal';
      else if (prev === 'terminal') next = 'none';
      else next = prev === 'detail' ? 'all' : 'detail';
      return next;
    });
  };

  const toggleStations = () => {
    cycleStationMode();
  };

  const toggleBaseMap = () => {
    cycleMapMode();
  };

  const toggleSatelliteMap = () => {
    cycleMapMode();
  };

  const toggleFilterAirportBus = () => {
    const next = !filterAirportBus;
    setFilterAirportBus(next);
    localStorage.setItem('app_filter_airport_bus', next.toString());
    setCacheUpdateTick(v => v + 1);

    if (mapInstance) {
      if (activeBusLine) {
        renderBusLine(activeBusLine, (window as any).AMap, mapInstance, true, true, false);
      } else if (selectedSegmentLines?.length && roadOverlaysRef.current.length) {
        const AMap = (window as any).AMap;
        aggregateAndVisualize(selectedSegmentLines, mapInstance, AMap);
      }
    }
  };

  const toggleFilterIntervalBus = () => {
    const next = !filterIntervalBus;
    setFilterIntervalBus(next);
    localStorage.setItem('app_filter_interval_bus', next.toString());
    setCacheUpdateTick(v => v + 1);

    if (mapInstance) {
      if (activeBusLine) {
        renderBusLine(activeBusLine, (window as any).AMap, mapInstance, true, true, false);
      } else if (selectedSegmentLines?.length && roadOverlaysRef.current.length) {
        const AMap = (window as any).AMap;
        aggregateAndVisualize(selectedSegmentLines, mapInstance, AMap);
      }
    }
  };

  const toggleFilterUserSubmissions = () => {
    const next = !filterUserSubmissions;
    setFilterUserSubmissions(next);
    localStorage.setItem('app_filter_user_submissions', next.toString());
    setCacheUpdateTick(v => v + 1);

    // Auto re-aggregate lines if needed
    if (mapInstance) {
      if (activeBusLine) {
        renderBusLine(activeBusLine, (window as any).AMap, mapInstance, true, true, false);
      } else if (selectedSegmentLines?.length && roadOverlaysRef.current.length) {
        const AMap = (window as any).AMap;
        aggregateAndVisualize(selectedSegmentLines, mapInstance, AMap);
      }
    }
  };

  const toggleStationLineStats = () => {
    const next = !stationLineStats;
    setStationLineStats(next);
    stationLineStatsRef.current = next; // Synchronously update ref
    localStorage.setItem('app_station_line_stats', next.toString());

    // Refresh colors across active maps
    setCacheUpdateTick(v => v + 1);
    if (markerGroupRef.current) {
        const overlays = markerGroupRef.current.getOverlays();
        overlays.forEach((o: any) => {
           const ext = o.getExtData ? o.getExtData() : null;
           if (ext && ext.key) {
             const count = stopCountCacheRef.current.get(ext.key) || 0;
             const expectedColor = next ? getStopColor(count, '#3b82f6') : '#3b82f6';
             if (o._opts && o._opts.fillColor !== expectedColor) {
                o.setOptions({ fillColor: expectedColor });
             }
           }
        });
    }
  };

  // --- USER DRAWING OPERATIONS AND ROUTING HANDLERS ---
  const routeBetweenCoords = useCallback(
    (
      fromCoord: { lng: number; lat: number },
      toCoord: { lng: number; lat: number },
      mode: 'snap' | 'straight',
      onDone: (path: { lng: number; lat: number }[] | null) => void,
    ) => {
      const AMap = (window as any).AMap;
      if (!AMap) { onDone(null); return; }
      if (mode === 'straight') {
        onDone([
          { lng: fromCoord.lng, lat: fromCoord.lat },
          { lng: toCoord.lng, lat: toCoord.lat },
        ]);
        return;
      }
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

  const handleDrawingNodeClick = useCallback(
    (idx: number) => {
      if (isRoutingRef.current || editorLineStatusRef.current === 'deleted' || stationMoveId.current
        || Date.now() < suppressStationMoveClick.current) return;
      const points = drawnPointsRef.current;
      const edges = drawnEdgesRef.current;
      const targetNode = points[idx];
      if (!targetNode) return;

      if (drawingSubModeRef.current === 'cut') {
        const firstIdx = cutStartIdxRef.current;
        if (firstIdx === null) {
          setCutStartIdx(idx);
          return;
        }
        if (firstIdx === idx) {
          setCutStartIdx(null);
          return;
        }
        const firstNode = points[firstIdx];
        if (!firstNode) {
          setCutStartIdx(idx);
          return;
        }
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

  const findDrawingEdge = useCallback((map: any, pixel: { x: number; y: number }) =>
    pickDrawingEdge(drawnEdgesRef.current, pixel, point => map.lngLatToContainer([point.lng, point.lat])), []);

  const {
    stationMoveId, stationHold, suppressStationMoveClick, beginStationMove, cancelStationMove,
    startStationHold, trackStationPointer, finishStationHold, handleStationPlacementClick,
    handleStationCaptureLost, handleStationPointerLeave, stationMoveOverlay, isMovingStation,
  } = useStationMove({
    enabled: editorPage && isDrawingMode && !reviewing && editorLineStatus !== 'deleted' && drawingSubMode === 'select',
    mapInstance, mapRef, containerRef, isRoutingRef, drawnPointsRef, drawnEdgesRef, selectedPointIdxRef, viewportSelectionRef,
    setUndoStack, setRedoStack, setDrawnPoints, setDrawnEdges, setSelectedEdgeId, setSelectedPointIdx, setDrawingSubMode, showDrawingHint,
  });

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
    const node = editable ? drawingNodeAt(drawnPointsRef.current, target?.getAttribute('data-drawing-point') ?? null, pixel,
      point => map.lngLatToContainer([point.lng, point.lat])) : undefined;
    const edge = editable && !node ? findDrawingEdge(map, pixel) : undefined;
    if (!pick && !node && !edge) return false;
    event.preventDefault();
    event.stopPropagation();
    const location = { x: Math.max(8, Math.min(event.clientX, window.innerWidth - 170)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - (node?.isStop ? 160 : 100))) };
    const edit = () => {
      setEditorPick(undefined);
      if (edge) setDrawingMenu({ ...location, edge });
      else if (node) setDrawingMenu({ ...location, nodeId: node.id });
    };
    if (pick) {
      closeDrawingMenu();
      setEditorPick({ ...pick, edit: node || edge ? edit : undefined });
    } else edit();
    return true;
  };

  const drawingPointerActions = {
    openMenu: openDrawingContextMenu, press: startStationHold, move: trackStationPointer, release: finishStationHold,
    cancel: cancelStationMove, lost: handleStationCaptureLost, leave: handleStationPointerLeave, click: handleStationPlacementClick,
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
    const AMap = (window as any).AMap;
    if (!AMap || editorLineStatusRef.current === 'deleted' || stationMoveId.current
      || Date.now() < suppressStationMoveClick.current) return;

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
      console.log("路由搜索中，忽略重复点击");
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
          snappedStop = { name: stopName, lng: stopLng, lat: stopLat };
        }
      }
    }

    const clickedLngLat = snappedStop
      ? { lng: snappedStop.lng, lat: snappedStop.lat }
      : { lng: e.lnglat.lng, lat: e.lnglat.lat };
    const currentPoints = drawnPointsRef.current;
    const currentEdges = drawnEdgesRef.current;

    // 1. First point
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

    // 2. Subsequent points connect from the active start point (selectedPointIdx)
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

      const endCoord = snappedStop || mode === 'straight'
        ? clickedLngLat
        : snappedEnd;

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
    setSwapSource(undefined);
    setSwapTarget(undefined);
    if (isRoutingRef.current) return;
    const next = swapDrawingStopNames(drawnPoints, first, second);
    if (next === drawnPoints) return;
    setUndoStack(stack => [...stack, { points: drawnPoints, edges: drawnEdges, selectedIdx: selectedPointIdx }]);
    setRedoStack([]);
    setDrawnPoints(next);
    showDrawingHint('已互换两站站名');
  };

  const pickStationName = (id: string) => {
    if (swapSource && swapSource !== id) swapEditorStops(swapSource, id);
    else setSwapSource(swapSource === id ? undefined : id);
  };

  const stopAtPointer = (event: React.PointerEvent<HTMLButtonElement>) =>
    document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-swap-stop]')?.getAttribute('data-swap-stop');

  const handleAddStopAtSelected = () => {
    if (selectedPointIdx === null) return;
    const pt = drawnPoints[selectedPointIdx];
    setNamingStopIdx(selectedPointIdx);

    if (pt.isStop && pt.name) {
      setNamingValue(pt.name);
    } else {
      const currentStopCount = drawnPointsRef.current.filter(p => p.isStop).length;
      setNamingValue(`站点${currentStopCount + 1}`);
    }
  };

  const handleSaveStopName = () => {
    if (namingStopIdx === null && !stationInsertion) return;
    const value = namingValue.trim();
    if (!value) {
      alert('站点名称不能为空！');
      return;
    }

    if (stationInsertion) {
      const graph = { nodes: drawnPoints, edges: drawnEdges,
        startNodeId: selectedPointIdx === null ? null : drawnPoints[selectedPointIdx]?.id ?? null };
      const next = insertStopOnDrawingEdge(graph, stationInsertion, { id: crypto.randomUUID(), name: value });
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
      return;
    }

    setUndoStack(u => [...u, { points: drawnPoints, edges: drawnEdges, selectedIdx: selectedPointIdx }]);
    setRedoStack([]);

    setDrawnPoints(prev => prev.map((pt, idx) => {
      if (idx === namingStopIdx) {
        return {
          ...pt,
          isStop: true,
          name: value
        };
      }
      return pt;
    }));

    setNamingStopIdx(null);
    setNamingValue('');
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
      if (event.defaultPrevented || event.isComposing || event.altKey || isRoutingRef.current || editorSubmitting
        || showSubmitModal || showSettings || showExitConfirm || namingStopIdx !== null || stationInsertion
        || document.querySelector('dialog[open]')
        || (event.target instanceof HTMLElement && (event.target.isContentEditable ||
          event.target.closest('input, textarea, select, [role="textbox"]')))) return;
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
        const button = document.querySelector<HTMLButtonElement>(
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

  const startEditorDrawing = (target?: EditableLine, report?: 'suspended' | 'deleted', draft?: EditorDraft) => {
    if (!gameAccount) { setSettingsTab('profile'); setShowSettings(true); return; }
    cancelStationMove();
    // The search selection highlight no longer matches once the editor graph takes over.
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
        localId, city, line, target: target?.target, base: target?.baseHash, revision: target?.revision,
        reason: '', workspace: { changed: !target || Boolean(report), incomplete: !target,
          originalSuspended: target?.line.suspended, siblings: target?.siblings, applyToAll: Boolean(report) && !editQuery.has('family') },
      };
    }
    if (entry.target) entry = { ...entry, line: orientPublishedRoute(entry.line) };
    const initialGraph = entry.workspace?.graph ?? graphFromBusLine(entry.line);
    setEditorDrafts(drafts => drafts.some(item => item.localId === entry.localId) ? drafts : [...drafts, entry]);
    setEditorTarget({ ...entry, draft: entry, siblings: target?.siblings ?? entry.workspace?.siblings,
      originalPoints: initialGraph.nodes, originalEdges: initialGraph.edges });
    setEditorLineStatus(report ?? (entry.action === 'delete' ? 'deleted' : entry.line.suspended ? 'suspended' : 'normal'));
    setApplyToAllDirections(report ? !editQuery.has('family') : entry.workspace?.applyToAll ?? false);
    restoreEditorInfo.current = null;
    setSubmitCity(entry.city);
    setSubmitLineName(entry.line.name);
    setSubmitLineNote(entry.note ?? '');
    setSubmitDataSourceText(entry.reason);
    setSubmitDataSourceImages(entry.photos ?? []);
    loadEditorSchedule(entry.line, entry.workspace?.serviceCalendarDraft);
    const AMap = (window as any).AMap;
    if (mapInstance && AMap && entry.line.path.length > 1) {
      const [west, south, east, north] = entry.line.path.reduce(
        ([w, s, e, n], [lng, lat]) => [Math.min(w, lng), Math.min(s, lat), Math.max(e, lng), Math.max(n, lat)],
        [Infinity, Infinity, -Infinity, -Infinity]);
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
    setSwapSource(undefined);
    setSwapTarget(undefined);
    setDrawingHint('');
    setDrawnPoints(initialGraph.nodes);
    setDrawnEdges(initialGraph.edges);
    setUndoStack([]);
    setRedoStack([]);
    const startIndex = initialGraph.nodes.findIndex(node => node.id === initialGraph.startNodeId);
    setSelectedPointIdx(startIndex >= 0 ? startIndex : null);
    setShowExitConfirm(false); setIsBoxSelectMode(false); setBoxSelectedStops([]);
  };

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

  const openWorkspaceDirection = async (
    direction: Pick<RouteDirection, 'city' | 'id' | 'name'>,
    report?: 'suspended' | 'deleted', signal?: AbortSignal,
  ) => {
    if (!gameAccount) { setSettingsTab('profile'); setShowSettings(true); return; }
    if (editorSubmitting || isRoutingRef.current) return;
    const existing = editedDraft(direction);
    if (existing && !report) { openWorkspaceDraft(existing); return; }
    setEditorLineLoading(true);
    try {
      const target = await routeEditRequest<EditableLine>('/line?' + new URLSearchParams({
        city: direction.city, id: direction.id, name: direction.name,
      }), undefined, signal);
      if (signal?.aborted || !isEditPath(window.location.pathname)) return;
      const draft = editorDrafts.find(item => item.target === target.target &&
        item.city.trim().replace(/市$/, '') === direction.city.trim().replace(/市$/, ''));
      saveActiveWorkspace();
      setEditorTab('draw');
      startEditorDrawing(target, report, draft);
      if (target.pool) {
        showDrawingHint(`该线路已有待审修改${target.pool.authorName ? `（${target.pool.authorName}）` : ''}，已载入最新版本，提交后会与它合并。`);
      }
      if (report) { setShowDrawNotice(false); setShowSubmitModal(true); }
    } catch (error) {
      if (!signal?.aborted && isEditPath(window.location.pathname)) {
        setEditorSubmitNotice(error instanceof Error ? error.message : '无法读取线路。');
      }
    } finally { setEditorLineLoading(false); }
  };

  useEffect(() => {
    const AMap = (window as any).AMap;
    if (!reviewing || !reviewComparison || !mapInstance || !AMap) return;
    const info = new AMap.InfoWindow({ offset: new AMap.Pixel(0, -8) });
    const showPreviewInfo = (title: string, details: string, lnglat: unknown) => {
      const content = document.createElement('div');
      const heading = document.createElement('strong');
      const text = document.createElement('p');
      heading.textContent = title; text.textContent = details;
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
      const path = new AMap.Polyline({ path: line.path, strokeColor: color, strokeWeight: previous ? 8 : 5,
        strokeStyle: previous ? 'dashed' : 'solid', zIndex: previous ? 130 : 131, bubble: true });
      path.on('click', (event: { lnglat: unknown }) =>
        showPreviewInfo(line.name, `${caption} · 首末班 ${line.stime || '—'} / ${line.etime || '—'}`, event.lnglat));
      const stops = (line.via_stops ?? []).map(stop => {
        const center = [stop.location.lng, stop.location.lat];
        const marker = new AMap.CircleMarker({ center, radius: previous ? 5 : 4,
          fillColor: color, strokeColor: '#fff', strokeWeight: 1, fillOpacity: 1, zIndex: 132, bubble: true });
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
    const AMap = (window as any).AMap;
    if (!reviewing || !reviewComparison || !mapInstance || !AMap) return;
    const points = (reviewComparison.old?.path ?? []).concat(reviewComparison.proposed?.path ?? []);
    if (!points.length) return;
    const [west, south, east, north] = points.reduce(
      ([w, s, e, n], [lng, lat]) => [Math.min(w, lng), Math.min(s, lat), Math.max(e, lng), Math.max(n, lat)],
      [Infinity, Infinity, -Infinity, -Infinity]);
    mapInstance.setBounds(new AMap.Bounds([west, south], [east, north]), false, [58, 42, 38, 42]);
  }, [reviewing, reviewComparison, mapInstance]);

  const reversePending = editorTarget?.draft?.workspace?.reversePending;
  const pendingPlatforms = drawnPoints.filter(point => point.isStop && point.reverseChoices).length;
  const drawingCompleteError = useMemo(() => {
    if (pendingPlatforms) return '请核实反向站台。';
    if (reversePending) return '请核实走向和运营时间。';
    if (editorLineStatus === 'deleted') return '';
    const preserveGeometry = Boolean(
      editorPage && editorTarget && !editorTarget.draft?.workspace?.graph && editorTarget.originalPoints === drawnPoints && editorTarget.originalEdges === drawnEdges,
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
    const graph = { nodes: drawnPoints, edges: drawnEdges,
      startNodeId: selectedPointIdx === null ? null : drawnPoints[selectedPointIdx]?.id ?? null };
    const action = editorLineStatus === 'deleted' && (entry.target || entry.missingTarget) ? 'delete' : undefined;
    const serialized = graphChanged && !action ? serializeDrawingGraph(graph, editorTarget.originalPoints, true) : undefined;
    const line: BusLine = {
      ...original, ...editedSchedule(original), name: submitLineName.trim(), city: submitCity.trim(),
      suspended: editorLineStatus === 'suspended' || undefined,
    };
    if (serialized && 'polyline' in serialized) {
      line.path = serialized.polyline.map(point => [point.lng, point.lat]);
      line.via_stops = serialized.stops;
      const imported = entry.workspace?.importedName;
      if (imported) {
        line.start_stop = serialized.stops[0]?.name;
        line.end_stop = serialized.stops.at(-1)?.name;
        if (line.name === imported.temporary && line.start_stop && line.end_stop)
          line.name = imported.base + '(' + line.start_stop + '--' + line.end_stop + ')';
      }
    }
    const changed = (entry.workspace?.changed ?? true) || workspaceRouteChanged;
    return { ...entry, action, line, city: line.city || '', note: submitLineNote.trim() || undefined, reason: submitDataSourceText, photos: submitDataSourceImages,
      workspace: { ...entry.workspace, graph: graphChanged || entry.workspace?.graph ? graph : undefined,
        serviceCalendarDraft: editorDatedSchedule && !editorCalendar ? serviceCalendarDraft : undefined,
        incomplete: Boolean((!action && editorScheduleIncomplete) || drawingCompleteError || !line.city || line.city === '全国' || !line.name),
        changed, siblings: editorTarget.siblings, applyToAll: applyToAllDirections } };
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
        setEditorDrafts([]); setStationDrafts([]); setWorkspaceOrder([]);
        if (editorTarget) {
          setEditorTarget(null); setIsDrawingMode(false); setDrawnPoints([]); setDrawnEdges([]);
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
  }, [workspaceReady, editorPage, reviewing, editorDrafts, stationDrafts, workspaceOrder,
    editorTarget, isDrawingMode, drawnPoints, drawnEdges, selectedPointIdx, editorLineStatus,
    applyToAllDirections, submitLineName, submitLineNote, submitCity, submitDataSourceText, submitDataSourceImages,
    editorFirst, editorLast, editorScheduleType, editorDepartures, editorDatedSchedule, editorServicePlans]);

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
    void openWorkspaceDirection({ city: editQuery.get('city') || currentCity, id: editQuery.get('id') || '', name },
      report === 'suspended' || report === 'deleted' ? report : undefined, controller.signal).finally(() => { pending = false; });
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
      const before = { submitCity, submitLineName, submitLineNote, editorFirst, editorLast, editorScheduleType, editorDepartures, editorDatedSchedule, editorServicePlans,
        submitDataSourceText, submitDataSourceImages, applyToAllDirections };
      restoreEditorInfo.current = () => {
        setSubmitCity(before.submitCity); setSubmitLineName(before.submitLineName); setSubmitLineNote(before.submitLineNote);
        setEditorFirst(before.editorFirst); setEditorLast(before.editorLast);
        setEditorScheduleType(before.editorScheduleType); setEditorDepartures(before.editorDepartures);
        setEditorDatedSchedule(before.editorDatedSchedule); setEditorServicePlans(before.editorServicePlans);
        setSubmitDataSourceText(before.submitDataSourceText);
        setSubmitDataSourceImages(before.submitDataSourceImages); setApplyToAllDirections(before.applyToAllDirections);
      };
    }
    if (info && !restoreEditorInfo.current) restoreEditorInfo.current = () => {
      setSubmitCity(draft.city); setSubmitLineName(draft.line.name); setSubmitLineNote(draft.note ?? '');
      loadEditorSchedule(draft.line, draft.workspace?.serviceCalendarDraft);
      setSubmitDataSourceText(draft.reason); setSubmitDataSourceImages(draft.photos ?? []);
      setApplyToAllDirections(draft.workspace?.applyToAll ?? false);
    };
    if (info) setShowSubmitModal(true);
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
    if (editorDrafts.some(draft => draft.localId !== editorTarget?.draft?.localId && !draft.target && !editorTarget?.target
      && draft.city === submitCity.trim() && draft.line.name.trim() === submitLineName.trim() && sameDirection(draft))) {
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

  const handleFooterClick = () => {
    const now = Date.now();
    // Use a tighter interval (600ms instead of 800ms) to ensure accidental clicks don't chain easily
    if (now - lastFooterClickTime < 600) {
      const nextCount = footerClickCount + 1;
      if (nextCount >= 3) {
        if (isAdminVerified) {
          setIsAdminVerified(false);
          alert('管理员模式已退出！');
        } else {
          setShowAdminLogin(true);
          setAdminPassword('');
        }
        setFooterClickCount(0);
      } else {
        setFooterClickCount(nextCount);
      }
    } else {
      setFooterClickCount(1);
    }
    setLastFooterClickTime(now);
  };

  const handleAdminLoginVerify = async () => {
    try {
      if (!ADMIN_GATEWAY_URL) {
        alert('管理员服务尚未配置，无法验证密钥。');
        return;
      }
      setLoading(true);
      const trimmed = adminPassword.trim();
      const res = await fetch(`${ADMIN_GATEWAY_URL}/admin/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: trimmed }),
      });
      setLoading(false);

      if (res.ok) {
        const payload = await res.json();
        if (!payload?.sessionToken) {
          throw new Error('管理员会话创建失败');
        }
        setIsAdminVerified(true);
        setShowAdminLogin(false);
        setAdminPassword('');
        alert('安全密码验证成功！管理员模式已激活。');
      } else {
        alert('安全凭据校验失败！请确定输入正确的管理员私钥。');
      }
    } catch (err) {
      setLoading(false);
      console.error(err);
      alert('密码校验异常，无法连接到后台服务器进行验证。');
    }
  };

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
  const drawingGroupRef = useRef<DrawingGroup>(null);
  useDrawingLayer({
    resolvePlatform, drawingGroupRef, mapInstance, editorPage, isDrawingMode, reviewing, editorLineStatus, drawingSubMode, drawnPoints, drawnEdges,
    selectedPointIdx, selectedEdgeId, cutStartIdx, isRoutingRef, stationMoveId, suppressStationMoveClick,
    setSelectedEdgeId, setSelectedPointIdx, handleDrawingNodeClick,
  });

  useEffect(() => {
    const map = mapInstance;
    const AMap = (window as any).AMap;
    if (editorSearchedStopMarkerRef.current) {
      try { map?.remove(editorSearchedStopMarkerRef.current); } catch {}
      editorSearchedStopMarkerRef.current = null;
    }
    if (!map || !AMap || !editorPage || reviewing || !editorSearchedStop) return;
    const safeName = editorSearchedStop.name.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]!));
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
      try { map.remove(marker); } catch {}
      if (editorSearchedStopMarkerRef.current === marker) editorSearchedStopMarkerRef.current = null;
    };
  }, [editorSearchedStop, editorPage, reviewing, mapInstance]);

  const handleClearLineCache = async () => {
    await clearAllLineCache();
    await refreshLineCacheStats();
    setCacheClearedFeedback(true);
    setTimeout(() => setCacheClearedFeedback(false), 2000);
  };

  const toggleLineCache = async () => {
    if (!enableLineCache) {
      setEnableLineCache(true);
      enableLineCacheRef.current = true;
      localStorage.setItem(APP_LINE_CACHE_ENABLED_KEY, 'true');
      await checkAndPurgeIfMonthChanged();
      await refreshLineCacheStats();
    } else {
      setEnableLineCache(false);
      enableLineCacheRef.current = false;
      localStorage.setItem(APP_LINE_CACHE_ENABLED_KEY, 'false');
      await clearAllLineCache();
      await refreshLineCacheStats();
    }
  };

  const handleManualSearch = async (item: any) => {
    setRouteFamily(undefined);
    dismissSearchSuggestions();
    setShowTimeline(false);
    setTimelineAvailable(false);
    const map = mapRef.current;
    if (!map) return;
    isClearedRef.current = false;
    const version = ++searchVersionRef.current;
    const AMap = (window as any).AMap;
    clearPriorityCoverage();
    setShowSuggestions(false);
    setSearchQuery(item.name);
    const local = item.buslineSearchResult as BuslineSearchResult | undefined;
    if (local) {
      if (local.type === 'city') {
        setCurrentCity(local.city);
        setActiveBusLine(null);
        setSelectedStop(null);
        setSelectedSegmentLines(null);
        const boundaries = await loadMapCityBoundaries().catch(() => []);
        if (version !== searchVersionRef.current || map !== mapRef.current) return;
        const sameCity = (name?: string) => name?.replace(/市$/, '') === local.city.replace(/市$/, '');
        const boundary = boundaries.find(entry => sameCity(entry.name));
        if (local.bounds && AMap?.Bounds) {
          const [west, south, east, north] = local.bounds;
          const center: Point = [(west + east) / 2, (south + north) / 2];
          if (!boundary || sameCity(findMapCity(boundaries, center)?.name)) {
            map.setBounds(new AMap.Bounds([west, south], [east, north]), false, [60, 40, 60, 40]);
            return;
          }
        }
        map.setZoomAndCenter(12, boundary?.center ?? local.center);
        return;
      }
      if (local.type === 'busline') {
        if (local.line) {
          fetchedLinesCache.current.set(local.line.name, local.line);
          renderBusLine({ ...local.line, buslineOnly: true }, AMap, map);
          return;
        }
        const targetCity = local.city || currentCity;
        const cachedLocal = fetchedLinesCache.current.get(local.name);
        if (cachedLocal && (!targetCity || targetCity === '全国' || cachedLocal.city?.replace(/市$/, '') === targetCity.replace(/市$/, ''))) {
          renderBusLine({ ...cachedLocal, buslineOnly: true }, AMap, map);
          return;
        }
        const peekedLocal = cityDataCache.peek(targetCity);
        const peekedSaved = peekedLocal?.lines.find(line => local.id && line.id === local.id && line.name === local.name)
          || peekedLocal?.lines.find(line => line.name === local.name)
          || peekedLocal?.lines.find(line => local.id && line.id === local.id);
        if (peekedSaved) {
          fetchedLinesCache.current.set(peekedSaved.name, peekedSaved);
          renderBusLine({ ...peekedSaved, buslineOnly: true }, AMap, map);
          return;
        }
        setLoading(true);
        try {
          const qs = new URLSearchParams({ city: targetCity, id: local.id || '', name: local.name });
          const res = await fetch(`/route-editor/search/line?${qs}`, { signal: AbortSignal.timeout(8000) });
          if (res.ok) {
            const data = await res.json();
            if (version !== searchVersionRef.current || map !== mapRef.current || isMinigameActiveRef.current) return;
            if (data?.line) {
              fetchedLinesCache.current.set(data.line.name, data.line);
              renderBusLine({ ...data.line, buslineOnly: true }, AMap, map);
              return;
            }
          }
        } catch {
          /* fall back to cityDataCache below */
        } finally {
          setLoading(false);
        }
        const dataset = await cityDataCache.get(targetCity).catch(() => null);
        if (version !== searchVersionRef.current || map !== mapRef.current || isMinigameActiveRef.current) return;
        const saved = dataset?.lines.find(line => local.id && line.id === local.id && line.name === local.name)
          || dataset?.lines.find(line => line.name === local.name)
          || dataset?.lines.find(line => local.id && line.id === local.id);
        if (saved) renderBusLine({ ...saved, buslineOnly: true }, AMap, map);
        else setApiErrorNotification('暂时无法读取所选线路。');
      } else {
        const lineMap = local.lines ?? new Map<string, BusLine>();
        const publishedRoutes = new Map<string, ViewportRoute>();
        for (const [name, line] of lineMap) publishedRoutes.set(name, {
          city: line.city || local.city, id: line.id, name,
          stime: line.stime, etime: line.etime, scheduleDescription: line.scheduleDescription, fixedSchedule: Boolean(line.departures?.length || line.serviceCalendar?.mode === 'fixed'), datedSchedule: Boolean(line.serviceCalendar),
        });
        const stopKey = `tile:search:${local.city}:${local.location.join(',')}`;
        const initialLines = lineMap.size > 0
          ? [...lineMap.keys()]
          : (local.sampleLines ? local.sampleLines.split('、').filter(Boolean) : []);
        selectedViewportRoutesRef.current = [];
        setSelectedSegmentLines(null);
        setSelectedSegmentName(null);
        setSelectedSegmentAddress(null);
        setTopCard('stop');
        setSelectedStop({
          name: local.name, location: { lng: local.location[0], lat: local.location[1] },
          city: local.city, isBusStop: true, lines: initialLines, publishedRoutes, cardRoutes: [...lineMap.values()],
          buslineSearchLines: lineMap.size > 0 ? lineMap : undefined, key: stopKey,
        });
        setSelectionPos(local.location);
        map.setZoomAndCenter(17, local.location);
        void fetchStopDetails(local.name, local.location, local.city, true).then(details => {
          if (!details) return;
          setSelectedStop((previous: any) => {
            if (!previous || previous.key !== stopKey) return previous;
            return {
              ...previous,
              lines: Array.from(new Set([...(details.lines || []), ...(previous.lines || [])])),
              publishedRoutes: details.publishedRoutes, cardRoutes: details.cardRoutes,
            };
          });
        });
      }
      return;
    }
    const userLine = showUserSubmittedData && !item.sourceCity && !filterUserSubmissions
      ? approvedUserLines.find(line => line.name === item.name || line.id === item.id)
      : undefined;
    if (userLine) {
      setTopCard('line');
      renderBusLine({ ...userLine, isUserSubmitted: true }, AMap, map);
      return;
    }

    const city = item.sourceCity || currentCity;
    const findLineInDataset = (dataset: { lines: BusLine[] } | null | undefined) =>
      dataset?.lines.find(line => item.routeId && line.id === item.routeId && line.name === item.name)
      || dataset?.lines.find(line => line.name === item.name)
      || dataset?.lines.find(line => item.routeId && line.id === item.routeId)
      || dataset?.lines.find(line => matchesReturnedLine(item.name, line));

    const cached = fetchedLinesCache.current.get(item.name);
    const instantLine = item.lineData
      || (cached && (!city || city === '全国' || cached.city?.replace(/市$/, '') === city.replace(/市$/, '')) ? cached : undefined)
      || findLineInDataset(cityDataCache.peek(city));
    if (instantLine) {
      fetchedLinesCache.current.set(instantLine.name, instantLine);
      renderBusLine({ ...instantLine, buslineOnly: true }, AMap, map);
      return;
    }

    if (city && city !== '全国') {
      setLoading(true);
      try {
        const qs = new URLSearchParams({ city, id: item.routeId || '', name: item.name });
        const res = await fetch(`/route-editor/search/line?${qs}`, { signal: AbortSignal.timeout(8000) });
        if (res.ok) {
          const data = await res.json();
          if (version !== searchVersionRef.current || map !== mapRef.current || isMinigameActiveRef.current) return;
          if (data?.line) {
            fetchedLinesCache.current.set(data.line.name, data.line);
            renderBusLine({ ...data.line, buslineOnly: true }, AMap, map);
            return;
          }
        }
      } catch {
        /* fall back to whole-city dataset below */
      } finally {
        setLoading(false);
      }
    }

    const dataset = await cityDataCache.get(city).catch(() => null);
    if (version !== searchVersionRef.current || map !== mapRef.current || isMinigameActiveRef.current) return;
    const saved = findLineInDataset(dataset);
    if (saved) {
      fetchedLinesCache.current.set(saved.name, saved);
      renderBusLine({ ...saved, buslineOnly: true }, AMap, map);
    } else setApiErrorNotification('暂时无法读取所选线路。');
  };

  const handleSelectPlatform = useCallback((key: string) => {
    const platforms = selectedStop?.platforms;
    if (!platforms?.length) return;
    const next = selectStationPlatforms(platforms, key);
    const selected = next.find(platform => platform.selected);
    const location = selected?.locations[0];
    if (!selected || !location) return;
    setSelectionPos(location);
    const map = mapRef.current;
    if (map) {
      if ((map.getZoom?.() ?? 0) < 16) map.setZoomAndCenter?.(16, location);
      else map.setCenter?.(location);
    }
    setSelectedStop((previous: any) => previous ? { ...previous, platforms: next } : previous);
  }, [selectedStop?.platforms]);
  const containerPos = useSelectionPin({
    mapRef, map: mapInstance, selectionMarkerRef, selectionPos, selectedStop, platforms: selectedStop?.platforms,
    onSelectPlatform: handleSelectPlatform, stationLineStats, getStopColor,
  });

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
    const existing = stationDrafts.find(draft => draft.station.city === station.city &&
      stationStopMatches(draft.station, stopNameKey(station.name), station.location));
    const draft = existing ?? { localId: crypto.randomUUID(), station, newName: '', reason: '', photos: [], cities: [] };
    if (!existing) setStationDrafts(current => [...current, draft]);
    setStationDraftToEdit(draft);
    setStationRename(draft.station);
  };

  useMapLifecycle({
    gamePage, containerRef, mapRef, initialZoom: zoomLevel, setMapInstance, setLoading, setCurrentCity, setZoomLevel,
    markerGroupRef, lineGroupRef, priorityCoverageRef, satelliteLayerRef, roadNetLayerRef,
    syncVisibleStopsRef, defaultMapClickHandlerRef, mapClickHandlerRef, roadViewportCleanupRef, timelineOverlaysRef,
    mapKeyForPage, setApiErrorNotification,
    onMapClick: (e, map) => {
  if (gamePage || isMinigameActiveRef.current) return;
  if (isDrawingModeRef.current) {
    setEditorPick(undefined);
    handleDrawingMapClick(e);
    return;
  }
  if (editorPageRef.current) {
    if (e?.lnglat) pickEditorRef.current(getLatLng(e.lnglat));
    return;
  }
  if (coverageActiveRef.current) {
    if (e?.lnglat) pickCoverageStopAt(getLatLng(e.lnglat));
    return;
  }
  if (!e?.lnglat) return;
  const [lng, lat] = getLatLng(e.lnglat);
  if (handlePlannerMapClick([lng, lat], map)) return;
  if (map.getZoom() >= CITY_DETAIL_ZOOM && pickViewportRef.current([lng, lat])) return;
  if (map.getZoom() < 14) return;

  setSelectionPos([lng, lat]);
  setTopCard('stop');
  setSelectedSegmentName(null);
  setSelectedSegmentAddress(null);
  setSelectedSegmentLines(null);
  setSelectedStop({
    name: '当前位置',
    location: { lng, lat },
    lines: [],
    city: currentCityRef.current,
    isBusStop: false,
  });
    },
  });

  // Controlling visibility of station markers


  useEffect(() => {
    if (mapInstance && (window as any).AMap) syncStopMarkersToMap(mapInstance, (window as any).AMap);
  }, [showStations, mapInstance, activeBusLine]);

  // Initial markers search if stations are shown on load could be handled here or just wait for map click/search button
  // Removing the effect that called handleSearch on showStations toggle

  // Recover selected stop and lines if map recreates
  useEffect(() => {
    if (mapInstance && selectedStop) {
      // Normalize location: could be {lng, lat} or selectionPos [lng, lat]
      const pos = selectedStop.location ? 
        (Array.isArray(selectedStop.location) ? { lng: selectedStop.location[0], lat: selectedStop.location[1] } : selectedStop.location) : 
        (selectionPos ? { lng: selectionPos[0], lat: selectionPos[1] } : null);

      if (pos) {
        onStopClick({
          name: selectedStop.name,
          location: pos,
          address: selectedStop.address
        });
      }
    }
  }, [mapInstance]);

  useBaseMapLayers({
    mapInstance, showBaseMap: (gamePage && gameState === 'menu') || showBaseMap,
    useSatelliteMap, gamePage, gameState, gameMode,
    satelliteLayerRef, roadNetLayerRef,
  });

  const handleClear = () => {
    clearPriorityCoverage();
    setCityDataNotice(null);
    dismissSearchSuggestions();
    clearBusPlan();
    setShowTimeline(false);
    setTimelineAvailable(false);
    displayedLineNamesRef.current = [];

    isClearedRef.current = true;
    searchVersionRef.current++;

    if (mapRef.current && mapClickHandlerRef.current) {
      mapRef.current.off('click', mapClickHandlerRef.current);
    }
    if (mapRef.current && defaultMapClickHandlerRef.current) {
      mapRef.current.on('click', defaultMapClickHandlerRef.current);
      mapClickHandlerRef.current = defaultMapClickHandlerRef.current;
    }

    if (markerGroupRef.current) clearStopMarkerGroup(markerGroupRef.current);
    if (lineGroupRef.current) lineGroupRef.current.clearOverlays();





    if (selectionMarkerRef.current) {
      try {
        selectionMarkerRef.current.setMap(null);
        if (mapRef.current) mapRef.current.remove(selectionMarkerRef.current);
      } catch (e) {}
      selectionMarkerRef.current = null;
    }

    if (mapRef.current) {
      try {
        const textOverlays = mapRef.current.getAllOverlays?.('text') || [];
        textOverlays.forEach((t: any) => {
          try {
            t.setMap(null);
            mapRef.current.remove(t);
          } catch {}
        });
      } catch {}
    }

    // Clear local runtime map overlays/refs (persistent IndexedDB line cache is managed separately)
    fetchedLinesCache.current.clear();
    allMapStopsRef.current.clear();
    stopCountCacheRef.current.clear();
    setBoxSelectedStops([]);
    setIsBoxSelectMode(false);
    setSearchQuery('');
    setSuggestions([]);
    setShowSuggestions(false);
    setActiveBusLine(null);
    setStats({ stops: 0, lines: 0 });
    setFilterTerminalOnly(false);
    filterTerminalOnlyRef.current = false;
    setSelectedSegmentLines(null);
    setSelectedStop(null);
    setSelectionPos(null);
    setSelectedSegmentName(null);
    setSelectedSegmentAddress(null);
    setIsSearching(false);
    roadViewportCleanupRef.current?.();
    roadViewportCleanupRef.current = null;
    roadOverlaysRef.current = [];
    roadStopMarkersRef.current = [];
    activeRawMarkersRef.current = [];
    roadStopsDataRef.current.clear();
    activeBusLinePolylineRef.current = null;
  };

  const aggregateAndVisualize = async (activeLineSet: string[], map: any, AMap: any) => {
    roadViewportCleanupRef.current?.();
    roadViewportCleanupRef.current = null;
    const renderVersion = ++aggregateVersionRef.current;
    const searchVersion = searchVersionRef.current;
    const cancelled = () => renderVersion !== aggregateVersionRef.current || searchVersion !== searchVersionRef.current || isClearedRef.current || isMinigameActiveRef.current;
    let sliceStarted = performance.now();
    const yieldToUI = async () => {
      await new Promise(resolve => setTimeout(resolve, 0));
      sliceStarted = performance.now();
      return cancelled();
    };
    if (await yieldToUI()) return;
    const cityWideRendering = true;
    const expandedLineNames: string[] = [];
    const cacheKeys = Array.from(fetchedLinesCache.current.keys()) as string[];

    activeLineSet.forEach(name => {
      const matches = fetchedLinesCache.current.has(name) ? [name] : cacheKeys.filter(key => matchesReturnedLine(name, fetchedLinesCache.current.get(key)!));
      if (matches.length > 0) {
        expandedLineNames.push(...matches);
      }
    });

    // If selectedSegmentLines is active, filter allMapStopsRef to only include stops belonging to the selected lines
    if (selectedSegmentLines && selectedSegmentLines.length > 0) {
      const activeLineNamesSet = new Set(expandedLineNames.map(name => name.split('(')[0]));
      const filteredStops = new Map<string, any>();
      roadStopsDataRef.current.forEach((stop, key) => {
        const hasMatchingLine = stop.lines.some((l: string) => activeLineNamesSet.has(l.split('(')[0]));
        if (hasMatchingLine) {
          filteredStops.set(key, stop);
        }
      });
      if (filteredStops.size > 0) {
        allMapStopsRef.current = filteredStops;
      }
    }

    // Add approved user-submitted lines if not filtered out
    const isFilteredOut = localStorage.getItem('app_filter_user_submissions') === 'true';
    if (showUserSubmittedData && !isFilteredOut) {
      const currentBounds = map.getBounds();
      if (currentBounds) {
        const sw = currentBounds.getSouthWest();
        const ne = currentBounds.getNorthEast();
        approvedUserLines.forEach(ul => {
          const inBounds = ul.path && ul.path.some((pt: any) => {
            const lng = pt.lng !== undefined ? pt.lng : pt[0];
            const lat = pt.lat !== undefined ? pt.lat : pt[1];
            return lng >= sw.lng - 0.05 && lng <= ne.lng + 0.05 && lat >= sw.lat - 0.05 && lat <= ne.lat + 0.05;
          });
          if (inBounds) {
            const matches = cacheKeys.filter(key => key === ul.name);
            matches.forEach(m => {
              if (!expandedLineNames.includes(m)) {
                expandedLineNames.push(m);
              }
            });
          }
        });
      }
    }

    expandedLineNames.splice(0, expandedLineNames.length, ...new Set(expandedLineNames));
    displayedLineNamesRef.current = [...expandedLineNames];
    setTimelineAvailable(expandedLineNames.length > 0);

    // Retain whole paths and small bounding blocks. No per-edge objects/Sets or mutated source geometry.
    const renderRoutes: RenderRoute[] = [];
    const colorGroups = new Map<string, Array<[number, number][]>>();
    for (const name of expandedLineNames) {
      if (performance.now() - sliceStarted > 8 && await yieldToUI()) return;
      const line = fetchedLinesCache.current.get(name);
      if (!line || line.path.length < 2) continue;
      const displayPath = offsetRoutePath(line.path);
      renderRoutes.push({ name, path: line.path, displayPath });
      const color = line.suspended ? '#94a3b8' : line.isUserSubmitted ? '#9C7A97' : '#346DB3';
      if (!colorGroups.has(color)) colorGroups.set(color, []);
      colorGroups.get(color)!.push(displayPath);
    }
    const hitIndex = new RouteRenderIndex(renderRoutes);
    setStats(prev => ({ ...prev, lines: new Set(expandedLineNames.map(lineBaseIdentity)).size }));

    const allOverlays: any[] = [];



    const networkLayers: { color: string; overlay: any }[] = [];
    const visibleGroups = () => {
      if(map.getZoom()<CITY_DETAIL_ZOOM)return new Map<string,[number,number][][]>();
      const bounds = map.getBounds(), sw = bounds.getSouthWest(), ne = bounds.getNorthEast();
      const padX = (ne.lng - sw.lng) * .15, padY = (ne.lat - sw.lat) * .15;
      const visible = hitIndex.visiblePaths({minLng:sw.lng-padX,maxLng:ne.lng+padX,minLat:sw.lat-padY,maxLat:ne.lat+padY});
      const groups = new Map<string, [number,number][][]>();
      for (const [name, paths] of visible) {
        const cachedLine = fetchedLinesCache.current.get(name);
        const color = cachedLine?.suspended ? '#94a3b8' : cachedLine?.isUserSubmitted ? '#9C7A97' : '#346DB3';
        if (!groups.has(color)) groups.set(color, []);
        for (const path of paths) {
          const clipped = [path];
          for (const segment of clipped) groups.get(color)!.push(segment);
        }
      }
      return groups;
    };
    const initialGroups = visibleGroups();
    colorGroups.forEach((_paths, color) => {
      const paths = initialGroups.get(color) || [];
      const joinedPaths = paths;

      {
        const polyline = new AMap.Polyline({
          path: joinedPaths,
          strokeColor: color,
          strokeWeight: lineThickness === 'thin' ? 3 : 6,
          ...roadNetworkStyle(foregroundTransitRef.current, lineThickness === 'thin'),
          lineJoin: 'round',
          lineCap: 'round',
          isOutline: true,
          bubble: true,
          zIndex: color === '#B56666' ? 15 : (color === '#C29B63' ? 12 : 10)
        });
        allOverlays.push(polyline);
        networkLayers.push({color,overlay:polyline});
      }
    });

    if (cancelled()) return;
    const selectedPolyline = activeBusLinePolylineRef.current;
    lineGroupRef.current.clearOverlays();
    lineGroupRef.current.addOverlays(allOverlays);
    if (selectedPolyline) lineGroupRef.current.addOverlay(selectedPolyline);
    roadOverlaysRef.current = allOverlays;
    const updateViewport = () => {
      if (cancelled()) return;
      const attached = lineGroupRef.current?.getOverlays() || [];
      if (!networkLayers.every(layer => attached.includes(layer.overlay))) return;
      const groups = visibleGroups();
      for (const {color,overlay} of networkLayers) overlay.setPath(groups.get(color) || []);
    };
    map.on('moveend', updateViewport);
    map.on('zoomend', updateViewport);
    roadViewportCleanupRef.current = () => { map.off('moveend', updateViewport); map.off('zoomend', updateViewport); };
    if (mapClickHandlerRef.current) {
      map.off('click', mapClickHandlerRef.current);
    }

    const onMapClick = (e: any) => {
      if (isMinigameActiveRef.current) return;
      if (coverageActiveRef.current) {
        if (e?.lnglat) pickCoverageStopAt(getLatLng(e.lnglat));
        return;
      }
      if (isDrawingModeRef.current) {
        setEditorPick(undefined);
        handleDrawingMapClick(e);
        return;
      }
      if (!e?.lnglat) return;
      if (editorPageRef.current) { pickEditorRef.current(getLatLng(e.lnglat)); return; }
      const clickLngLat = getLatLng(e.lnglat);
      if (handlePlannerMapClick(clickLngLat, map)) return;

      const currentZoom = map.getZoom();
      const zoomFactor = Math.max(1, Math.pow(2, 16 - currentZoom));
      const SEARCH_DIST = 0.00018 * zoomFactor;
      const foundSegments = hitIndex.query(clickLngLat, SEARCH_DIST);

      if (foundSegments.length > 0) {
        foundSegments.sort((a, b) => a.dist - b.dist);
        const closest = foundSegments[0];
        const minDist = closest.dist;

        if (minDist > SEARCH_DIST) return;

        const selectionThreshold = Math.max(minDist + 0.000045 * zoomFactor, minDist * 1.6);
        const linesSet = new Set<string>();

        // Calculate direction of the closest segment to filter out opposite directions
        const v1x = closest.data.end[0] - closest.data.start[0];
        const v1y = closest.data.end[1] - closest.data.start[1];

        foundSegments.forEach(s => {
          if (s.dist <= selectionThreshold) {
            const v2x = s.data.end[0] - s.data.start[0];
            const v2y = s.data.end[1] - s.data.start[1];
            // Use dot product to ensure same general direction
            if (v1x * v2x + v1y * v2y >= 0) {
              s.lines.forEach(l => linesSet.add(l));
            }
          }
        });

        if (linesSet.size > 0) {
          const closestSegmentProjectedVisual = projectMapPointToSegment(clickLngLat, closest.data.offsetStart, closest.data.offsetEnd);

          setSelectionPos(closestSegmentProjectedVisual as [number, number]);
          setTopCard('stop');
          setSelectedStop(null);
          setSelectedSegmentName('当前路段');
          setSelectedSegmentAddress(null);
          setSelectedSegmentLines(Array.from(linesSet));
        }
      }
    };

    map.on('click', onMapClick);
    mapClickHandlerRef.current = onMapClick;

  };

  useEffect(() => {
    if (!mapInstance || !sharedCityDataEnabled || !currentCity || currentCity === '全国' || showMinigameModal
      || (!appSettingsVisible && (onboardingStep !== 0 || zoomLevel < CITY_DETAIL_ZOOM))) {
      setCityDataNotice(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void loadPublishedCities().then(cities => {
        if (cancelled) return;
        const city = cities.find(entry => entry.city.replace(/市$/, '') === currentCity.replace(/市$/, ''));
        setPublishedCitySummary(city ?? null);
        setCityDataNotice(city ? null : currentCity);
      }).catch(() => {});
    }, 700);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [mapInstance, currentCity, zoomLevel >= CITY_DETAIL_ZOOM, showMinigameModal, onboardingStep, appSettingsVisible]);

  useEffect(() => {
    const AMap = (window as any).AMap;
    if (!mapInstance || !AMap || !showUserSubmittedData || filterUserSubmissions || !approvedUserLines.length
      || showMinigameModal || showTimeline || timelineAvailable) return;
    const routes = approvedUserLines.filter(line => !viewportLineBlocked(line.name) && line.path?.length > 1)
      .map(line => {
        const path = line.path.map(getLatLng);
        return { name: line.name, path, displayPath: offsetRoutePath(path) };
      });
    if (!routes.length) return;
    const index = new RouteRenderIndex(routes);
    const overlay = new AMap.Polyline({
      path: [], strokeColor: '#9c7a97', strokeWeight: lineThickness === 'thin' ? 3 : 6,
      lineCap: 'round', lineJoin: 'round', bubble: true, zIndex: 10,
      strokeOpacity: roadNetworkStyle(foregroundTransitRef.current, lineThickness === 'thin').strokeOpacity,
    });
    const refresh = () => {
      const bounds = mapInstance.getBounds();
      const sw = bounds?.getSouthWest(), ne = bounds?.getNorthEast();
      const visible = sw && ne && mapInstance.getZoom() >= CITY_DETAIL_ZOOM
        ? index.visiblePaths({ minLng: sw.lng, minLat: sw.lat, maxLng: ne.lng, maxLat: ne.lat }) : new Map();
      overlay.setPath([...visible.values()].flat());
    };
    communityRoutesRef.current = overlay;
    mapInstance.add(overlay);
    refresh();
    mapInstance.on('moveend', refresh);
    mapInstance.on('zoomend', refresh);
    return () => {
      mapInstance.off('moveend', refresh);
      mapInstance.off('zoomend', refresh);
      mapInstance.remove(overlay);
      if (communityRoutesRef.current === overlay) communityRoutesRef.current = null;
    };
  }, [mapInstance, showUserSubmittedData, filterUserSubmissions, approvedUserLines, showMinigameModal,
    showTimeline, timelineAvailable, viewportLineBlocked, lineThickness]);

  useEffect(() => {
    if (showTimeline || showMinigameModal) priorityCoverageRef.current?.hide();
    else priorityCoverageRef.current?.show();
  }, [mapInstance, showTimeline, showMinigameModal]);

  useTimelineMap({
    mapRef, mapInstance, lineGroupRef, markerGroupRef, mapClickHandlerRef, timelineOverlaysRef,
    timelineMinuteRef, showTimeline, tiledTimeline, timelineLines, timelinePlaying, timelineMinute,
    lineThickness, setTimelineMinute, setTimelinePlaying, setTimelineLines,
    routesAt: point => viewportSelectionRef.current?.routesAt(point) ?? [],
    pickPlannerStop: pickPlannerMapStop,
    selectRoad: (point, names, routes) => {
      selectedViewportRoutesRef.current = routes ?? [];
      setSelectedStop(null);
      if (!routes) setActiveBusLine(null);
      setSelectionPos(point);
      setTopCard('stop');
      setSelectedSegmentName('当前路段');
      setSelectedSegmentAddress(null);
      setSelectedSegmentLines([...new Set(names)]);
    },
  });

  const drawBusPlan = (plan: BusPlan) => {
    const map = mapRef.current, AMap = (window as any).AMap;
    if (!map || !AMap || isMinigameActiveRef.current || plannerSearchVersionRef.current !== searchVersionRef.current) throw new Error('地图状态已改变，请重新规划。');
    if (plannerOverlaysRef.current.length) map.remove(plannerOverlaysRef.current);
    setPlannerMapSelection(null);
    const overlays: any[] = [];
    const markers = plannerTransferMarkers(plan.steps);
    const stepOverlays = new Map<number, { border: any; line: any; walking: boolean }>();
    const markerOverlays: any[] = [];
    let routeIndex: RouteRenderIndex | undefined;
    plannerMapHitRef.current = point => {
      const project = (coord: Point) => map.lngLatToContainer(coord);
      const pixel = project(point);
      const bounds = map.getBounds();
      const { width, height } = map.getSize();
      const southwest = bounds?.getSouthWest(), northeast = bounds?.getNorthEast();
      const searchRadius = southwest && northeast && width > 0 && height > 0
        ? 12 * Math.hypot((northeast.lng - southwest.lng) / width, (northeast.lat - southwest.lat) / height)
        : 0.0002;
      routeIndex ??= new RouteRenderIndex(plan.steps.map(({ path }, index) => ({
        name: String(index), path, displayPath: path,
      })));
      return pickPlannerMapSelection(point, pixel, project, searchRadius, routeIndex, markers);
    };
    plan.steps.forEach((step, index) => {
      if (step.path.length < 2) return;
      const walking = step.mode === 'WALK';
      const options = { path: step.path, strokeStyle: 'solid', strokeOpacity: 1,
        lineJoin: 'round', lineCap: 'round', cursor: 'pointer', bubble: false };
      const border = new AMap.Polyline({ ...options, strokeColor: walking ? '#115e59' : '#775419', strokeWeight: walking ? 6 : 9, zIndex: 80 });
      const line = new AMap.Polyline({ ...options, strokeColor: walking ? '#14b8a6' : '#FFD43B', strokeWeight: walking ? 4 : 7, zIndex: 81 });
      for (const overlay of [border, line]) overlay.on('click', (event: any) => {
        if (event?.lnglat) handlePlannerMapClick(getLatLng(event.lnglat), map, { kind: 'step', indices: [index] });
        else if (plannerMapModeRef.current && !plannerStopPickerRef.current) setPlannerMapSelection({ kind: 'step', indices: [index] });
      });
      stepOverlays.set(index, { border, line, walking });
      overlays.push(border, line);
    });
    markers.forEach(({ center }, index) => {
      const marker = new AMap.CircleMarker({
        center, radius: 4, fillColor: '#dc2626', fillOpacity: 1, strokeColor: '#fff',
        strokeWeight: 1.5, zIndex: 94, cursor: 'pointer', bubble: false,
      });
      marker.on('click', () => {
        if (!plannerMapModeRef.current || pickPlannerMapStop(center, map)) return;
        setPlannerMapSelection({ kind: 'transfer', index });
      });
      markerOverlays.push(marker);
      overlays.push(marker);
    });
    plannerMapFocusRef.current = selection => {
      const targets: any[] = [];
      stepOverlays.forEach(({ border, line, walking }, index) => {
        const selected = selection?.kind === 'step' && selection.indices.includes(index);
        border.setOptions({ strokeColor: walking ? (selected ? '#134e4a' : '#115e59') : (selected ? '#9a3412' : '#775419'), zIndex: selected ? 82 : 80 });
        line.setOptions({ strokeColor: walking ? (selected ? '#0d9488' : '#14b8a6') : (selected ? '#f97316' : '#FFD43B'), zIndex: selected ? 83 : 81 });
        if (selected) targets.push(line);
      });
      markerOverlays.forEach((marker, index) => {
        const selected = selection?.kind === 'transfer' && selection.index === index;
        marker.setOptions({ radius: selected ? 6 : 4, strokeColor: selected ? '#c2410c' : '#fff',
          strokeWeight: selected ? 2 : 1.5, fillOpacity: selected ? .75 : 1, zIndex: selected ? 96 : 94 });
        if (selected) targets.push(marker);
      });
      if (selection?.fromDetails && targets.length) {
        const padding = window.innerWidth >= 640 ? [90, 80, 440, 36] : [64, Math.round(window.innerHeight * .52) + 12, 20, 20];
        map.setFitView(targets, false, padding, 17);
      }
    };
    plannerOverlaysRef.current = overlays;
    setPlannerRouteVisible(Boolean(overlays.length));
    map.add(overlays);
    if (overlays.length) map.setFitView(overlays, false, window.innerWidth >= 640 ? [100, 50, 120, 440] : [76, 28, 180, 28]);
  };

  const handleScreenshot = async () => {
    if (!containerRef.current) return;
    try {
      const canvas = await html2canvas(containerRef.current, {
        useCORS: true,
        allowTaint: true,
        backgroundColor: null,
      });
      const link = document.createElement('a');
      link.download = `bus-line-screenshot-${new Date().getTime()}.png`;
      link.href = canvas.toDataURL();
      link.click();
    } catch (error) {
      console.error('Screenshot error:', error);
    }
  };

  const parseLineInfo = (lineStr: string) => {
    // Check if it's an approved user-submitted line
    const userLine = showUserSubmittedData ? approvedUserLines.find(ul => ul.name === lineStr) : null;
    if (userLine) {
      const firstStop = userLine.via_stops[0]?.name || '始发站';
      const lastStop = userLine.via_stops[userLine.via_stops.length - 1]?.name || '终点站';
      return {
        name: userLine.name,
        start: firstStop,
        end: lastStop
      };
    }

    const direction = contestRouteEndpoints(lineStr);
    if (direction) {
      return { name: lineStr.split(/[（(]/, 1)[0].trim(), ...direction };
    }

    let info = fetchedLinesCache.current.get(lineStr);

    if (!info) {
      const cleanLineStr = lineStr.replace('路', '').trim();
      const baseName = cleanLineStr.split('(')[0].trim();
      const bracketMatch = cleanLineStr.match(/\((.+?)\)/);
      const bracketText = bracketMatch ? bracketMatch[1].trim() : '';

      // First try to find exact direction if available, else first match
      for (const [key, value] of fetchedLinesCache.current.entries()) {
        const cleanKey = key.replace('路', '').trim();
        const keyBaseName = cleanKey.split('(')[0].trim();

        if (keyBaseName === baseName) {
           if (bracketText && !cleanKey.includes(bracketText)) {
             continue;
           }
           info = value;
           break;
        }
      }
    }

    if (info) {
      return { 
        name: info.name.split('(')[0].trim(), 
        start: (info.start_stop || info.via_stops?.[0]?.name || '始发站').trim(), 
        end: (info.end_stop || info.via_stops?.[info.via_stops.length - 1]?.name || '终点站').trim()
      };
    }

    return { name: lineStr.trim(), start: '-', end: '-' };
  };

  const closeActiveLine = () => {
    setRouteFamily(undefined);
    setActiveBusLine(null);
    dismissSearchSuggestions();
    setSearchQuery('');
    setSuggestions([]);
    setShowSuggestions(false);
    if (lineGroupRef.current && activeBusLinePolylineRef.current) {
      try {
        lineGroupRef.current.removeOverlay(activeBusLinePolylineRef.current);
      } catch (e) {}
      activeBusLinePolylineRef.current = null;
    }
    if (!roadOverlaysRef.current.length) {
      displayedLineNamesRef.current = [];
      setTimelineAvailable(false);
    }
    activeRawMarkersRef.current = roadStopMarkersRef.current;
    allMapStopsRef.current = new Map(roadStopsDataRef.current);
  };

  const closeStopOrSegment = () => {
    const hadSegmentLines = selectedSegmentLines !== null;
    setSelectedStop(null);
    setSelectedSegmentLines(null);
    setSelectionPos(null);
    setSelectedSegmentName(null);
    setSelectedSegmentAddress(null);
    if (hadSegmentLines && roadStopsDataRef.current.size > 0) {
      allMapStopsRef.current = new Map(roadStopsDataRef.current);
      if (mapInstance && (window as any).AMap) {
        syncStopMarkersToMap(mapInstance, (window as any).AMap);
      }
    }
  };

  const previewRouteDirection = (line: BusLine) => {
    const map = mapRef.current;
    const AMap = (window as any).AMap;
    if (!map || !AMap) return;
    setShowTimeline(false);
    renderBusLine(line, AMap, map);
  };

  const { backFromRouteFamily, closeRouteCards } = createRouteCardActions({
    initialDirection: routeFamily?.initial,
    activeDirection: activeBusLine,
    clearFamily: () => setRouteFamily(undefined),
    closeActiveLine, closeStopOrSegment, previewRouteDirection,
  });

  const renderDirectionStops = (line: BusLine & { buslineOnly?: boolean }) => (
    <div className="relative flex flex-col pl-1">
      <div className="absolute left-[9px] top-3 bottom-3 w-0.5 bg-m3-outline-variant/35" />
      {(line.via_stops || []).map((stop, idx) => {
        const isSelected = selectedStop?.name === stop.name;
        const count = stopCountCacheRef.current.get(`${stop.location.lng},${stop.location.lat}`) || 0;
        const iconColor = getStopColor(count, '#346DB3');
        return (
          <button
            type="button"
            key={idx}
            className="flex items-center gap-3 py-1.5 relative cursor-pointer group rounded-lg text-left hover:bg-m3-primary-container/25 px-1 -mx-1 transition"
            onClick={async () => {
              if (!mapRef.current) return;
              closeActiveLine();
              mapRef.current.setCenter([stop.location.lng, stop.location.lat]);
              mapRef.current.setZoom(17);
              setSelectionPos([stop.location.lng, stop.location.lat]);
              setSelectedStop({
                name: stop.name,
                address: t('loadingDetails'),
                lines: [],
                city: currentCity
              });
              const details = await fetchStopDetails(stop.name, [stop.location.lng, stop.location.lat], line.city || currentCity, line.buslineOnly ? line : undefined);
              if (details) {
                setSelectedStop({ ...details, city: currentCity });
              } else {
                setSelectedStop({
                  name: stop.name,
                  address: '',
                  lines: [line.name.split('(')[0]],
                  city: currentCity,
                  isBusStop: true
                });
              }
            }}
          >
            <div className="flex items-center shrink-0">
              <div className="w-[13px] h-[13px] rounded-full border-2 border-white shadow-xs z-10" style={{ backgroundColor: iconColor, boxShadow: `0 0 0 1px ${iconColor}4D` }} />
            </div>
            <span className={`text-xs font-bold leading-snug truncate ${isSelected ? 'text-m3-primary font-black' : 'text-slate-700 group-hover:text-m3-primary'}`}>
              {stop.name}
            </span>
          </button>
        );
      })}
    </div>
  );

  const routeFamilyMapSelection = JSON.stringify([selectedStop?.key, selectedSegmentLines, selectionPos]);
  useEffect(() => { setRouteFamily(undefined); }, [routeFamilyMapSelection]);

  const cardLineGroups = (() => {
    type Direction = { key: string; line: string; info: ReturnType<typeof parseLineInfo>; route?: ViewportRoute; saved?: BusLine };
    const directions = new Map<string, Direction>();
    const byName = new Map<string, { route: ViewportRoute; saved?: BusLine }[]>();
    const register = (route: ViewportRoute, saved?: BusLine) => {
      const matches = byName.get(route.name) ?? [];
      matches.push({ route, saved });
      byName.set(route.name, matches);
    };
    if (selectedStop) {
      for (const saved of (selectedStop.cardRoutes ?? []) as BusLine[]) {
        register({ ...saved, city: saved.city || selectedStop.city || currentCity }, saved);
      }
    } else if (selectedSegmentLines) {
      for (const route of selectedViewportRoutesRef.current) register(route);
    }
    const raw: string[] = selectedStop ? selectedStop.lines || [] : selectedSegmentLines || [];
    const entries = [...new Set([...raw, ...byName.keys()])];
    for (const line of entries) {
      const info = parseLineInfo(line);
      const known = byName.get(line) ?? [{ route: selectedStop?.publishedRoutes?.get(line), saved: selectedStop?.buslineSearchLines?.get(line) }];
      for (const { route, saved } of known) {
        const key = JSON.stringify(route?.id ? [route.city, route.id, line] : [line, info.start, info.end]);
        const start = saved?.start_stop || saved?.via_stops?.[0]?.name || info.start;
        const end = saved?.end_stop || saved?.via_stops?.at(-1)?.name || info.end;
        directions.set(key, { key, line, info: { ...info, start, end }, route, saved });
      }
    }
    const groups = new Map<string, { key: string; name: string; city: string; directions: Direction[] }>();
    for (const direction of directions.values()) {
      const name = fullContestRouteName(direction.line) || direction.info.name;
      const city = direction.route?.city || direction.saved?.city || selectedStop?.city || currentCity;
      const key = JSON.stringify([city.trim().replace(/市$/, ''), routeFamilyIdentity(name)]);
      const group = groups.get(key) ?? { key, name, city, directions: [] };
      group.directions.push(direction);
      groups.set(key, group);
    }
    return [...groups.values()].map(group => {
      // A bare search summary can borrow display endpoints from the cache.
      // Keep the entries that actually identify a route direction when available.
      const resolved = group.directions.filter(direction =>
        direction.route?.id || direction.saved || contestRouteEndpoints(direction.line));
      return resolved.length ? { ...group, directions: resolved } : group;
    }).sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true }));
  })();

  const parseLineInfoRef = useRef(parseLineInfo);
  parseLineInfoRef.current = parseLineInfo;
  const directionFetchRef = useRef(new Set<string>());
  useEffect(() => {
    const raw = (selectedStop ? selectedStop.lines : selectedSegmentLines) || [];
    if (!raw.length) return;
    for (const line of raw) {
      const info = parseLineInfoRef.current(line);
      if (info.start !== '-' && info.end !== '-') continue;
      const route = selectedStop?.publishedRoutes?.get(line)
        || selectedViewportRoutesRef.current.find(candidate => candidate.name === line);
      const city = route?.city || selectedStop?.city || currentCity;
      if (!city || city === '全国') continue;
      const id = route?.id || '';
      const key = `${city}|${id}|${line}`;
      if (directionFetchRef.current.has(key)) continue;
      directionFetchRef.current.add(key);
      const qs = new URLSearchParams({ city, id, name: line });
      fetch(`/route-editor/search/line?${qs}`, { signal: AbortSignal.timeout(8000) })
        .then(response => response.ok ? response.json() : null)
        .then(data => {
          if (!data?.line) return;
          fetchedLinesCache.current.set(data.line.name, data.line);
          setCacheUpdateTick(value => value + 1);
        })
        .catch(() => { /* keep the key to avoid a fetch loop */ });
    }
  }, [selectedStop, selectedSegmentLines, currentCity]);

  const geometryDebug = import.meta.env.DEV && typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('debugGeometry');
  const isAnswering = showMinigameModal && gameState === 'playing';
  const editorControl = 'workspace-control rounded-xl bg-m3-surface-container px-3 py-2 text-sm font-bold text-m3-on-surface hover:bg-m3-primary-container disabled:opacity-40';
  const editorIcon = editorControl + ' workspace-icon';
  const endEditorDrawing = () => {
    setIsDrawingMode(false); setDrawnPoints([]); setDrawnEdges([]); setUndoStack([]); setRedoStack([]);
    setSelectedPointIdx(null); setEditorTarget(null); setEditorLineStatus('normal'); setDrawingSubMode('snap'); setDrawingHint(''); setShowExitConfirm(false);
    setSubmitLineNote('');
  };
  const activeWorkspace = editorTarget?.draft?.localId;
  const workspaceRows = editorDrafts.map(draft => draft.localId !== activeWorkspace ? draft : {
    ...draft,
    line: { ...draft.line, ...editedSchedule(draft.line), name: submitLineName, suspended: editorLineStatus === 'suspended' },
    action: editorLineStatus === 'deleted' ? 'delete' as const : undefined,
    note: submitLineNote.trim() || undefined,
    workspace: { ...draft.workspace, graph: { nodes: drawnPoints, edges: drawnEdges,
        startNodeId: selectedPointIdx === null ? null : drawnPoints[selectedPointIdx]?.id ?? null },
      changed: (draft.workspace?.changed ?? true) || workspaceRouteChanged,
      incomplete: Boolean((editorLineStatus !== 'deleted' && editorScheduleIncomplete) || drawingCompleteError || !submitCity.trim() || submitCity === '全国' || !submitLineName.trim()) },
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
    if (source.workspace?.reversePending || source.workspace?.graph?.nodes.some(n => n.isStop && n.reverseChoices))
      throw Error('请先核实反向交路。');
    const base = workspaceBranchBase(source.line.name);
    if (!base || !source.city.trim() || source.city === '全国') {
      throw Error('请先填写原线路的名称和城市。');
    }
    if (reverse) {
      const city = source.city.trim().replace(/市$/, '');
      const local = editorDrafts.filter(item => item.city.trim().replace(/市$/, '') === city);
      const dataset = await cityDataCache.get(source.city).catch(() => null);
      if (!editorPageRef.current) return;
      const id = crypto.randomUUID();
      const branch = reverseDirection(source, id, dataset?.lines ?? [],
        [...local.map(item => item.line), ...(source.workspace?.siblings ?? []).map(item => item.line)]);
      if (!applyPublishedReverse(branch, dataset?.lines ?? [])) {
        setEditorLineLoading(true);
        try {
          const road = await planReverseRoad((window as any).AMap, branch.line.path);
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
            if (matched < total && !window.confirm(matched
              ? `已匹配 ${matched}/${total} 个站间路段，其余沿用原路。继续手动核实？`
              : '未能确认对侧道路。保留反转草稿，手动修正走向和站台？')) return;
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
    if (draft && (draft.workspace?.changed || draft.source || (id === activeWorkspace && workspaceRouteChanged))
      && !window.confirm(`移除「${draft.line.name}」及工作区里的修改？`)) return;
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
    const additions: EditorDraft[] = [];
    for (const draft of selected) {
      if (!draft.workspace?.applyToAll) continue;
      const suspended = Boolean(draft.line.suspended);
      if (!draft.action && suspended === Boolean(draft.workspace.originalSuspended)) continue;
      for (const sibling of draft.workspace.siblings ?? []) {
        const city = sibling.city || sibling.line.city || draft.city;
        if (workspace.concat(additions).some(entry => entry.target === sibling.target
          && entry.city.trim().replace(/市$/, '') === city.trim().replace(/市$/, ''))) continue;
        if (!draft.action && Boolean(sibling.line.suspended) === suspended) continue;
        additions.push({
          localId: crypto.randomUUID(), city, target: sibling.target, revision: sibling.revision ?? draft.revision,
          base: sibling.baseHash, line: { ...sibling.line, city, suspended: suspended || undefined },
          action: draft.action, reason: draft.reason, photos: draft.photos,
        });
      }
    }
    if (additions.length) setEditorDrafts(drafts => [...drafts, ...additions]);
    const steps = orderedWorkspaceSteps([...selected, ...additions], stationDrafts, workspaceOrder);
    let sentCount = 0;
    try {
      const plans = new Map<string, StationWorkspacePlan>();
      for (const step of steps) {
        if (step.type !== 'station') continue;
        const { draft } = step;
        const completedCities = draft.completedCities ?? [];
        const cities = draft.cities.filter(city => !completedCities.includes(city.city));
        plans.set(draft.localId, await routeEditRequest<StationWorkspacePlan>('/station-rename/workspace', {
          method: 'POST', body: { ...draft.station, newName: draft.newName, cities, completedCities },
        }));
      }
      const groups = buildWorkspaceSubmission(steps, plans);
      // Finish each city's ordered changes together. Stop at the first failed city
      // and retain the unsent steps so a retry does not repeat earlier cities.
      for (const [city, group] of groups) {
        if (group.items.length) {
          try {
            await submitRouteEdit(city, 'mixed', group.items, contribution, undefined, undefined, group.photos);
          } catch (error) {
            throw Error(`${city} · ${error instanceof Error ? error.message : '提交失败。'}`);
          }
        }
        setEditorDrafts(current => current.filter(draft => !group.stepIds.has(draft.localId)));
        setStationDrafts(current => current.flatMap(draft => {
          if (!group.stepIds.has(draft.localId)) return [draft];
          const completedCities = [...new Set([...(draft.completedCities ?? []), city])];
          return draft.cities.every(entry => completedCities.includes(entry.city)) ? [] : [{ ...draft, completedCities }];
        }));
        if (activeWorkspace && group.stepIds.has(activeWorkspace)) endEditorDrawing();
        sentCount += group.items.length;
        setEditorVersion(value => value + 1);
      }
      setEditorSubmitNotice(sentCount ? `已提交 ${sentCount} 个线路方向审核。` : '这些改动合成后没有差异。');
    } catch (error) {
      const message = error instanceof Error ? error.message : '提交失败。';
      setEditorSubmitNotice(sentCount ? `已提交 ${sentCount} 个方向，后续暂未提交。 ${message}` : message);
    } finally { setEditorSubmitting(false); }
  };
  const isEditorDeleted = editorLineStatus === 'deleted';
  const editorTools = isDrawingMode && <DrawingTools
    editorLineStatus={editorLineStatus} setEditorLineStatus={setEditorLineStatus}
    drawingSubMode={drawingSubMode} setDrawingSubMode={setDrawingSubMode}
    pointCount={drawnPoints.length} edgeCount={drawnEdges.length}
    selectedPointIdx={selectedPointIdx} selectedEdgeId={selectedEdgeId}
    isSelectedStop={selectedPointIdx !== null && Boolean(drawnPoints[selectedPointIdx]?.isStop)}
    canUndo={Boolean(undoStack.length)} canRedo={Boolean(redoStack.length)}
    hasExistingDirection={Boolean(editorTarget?.target || editorTarget?.draft?.missingTarget)}
    wasSuspended={Boolean(editorTarget?.line.suspended)}
    handleAddStopAtSelected={handleAddStopAtSelected}
    handleClearStopAtIndex={handleClearStopAtIndex} handleDeleteDrawingEdge={handleDeleteDrawingEdge}
    handleDeletePointAtIndex={handleDeletePointAtIndex} handleUndo={handleUndo} handleRedo={handleRedo}
    openNoticeManually={openNoticeManually} handleOpenSubmitDialog={handleOpenSubmitDialog}
    editorSubmitting={editorSubmitting} showExitConfirm={showExitConfirm} setShowExitConfirm={setShowExitConfirm}
    onDiscard={() => { if (activeWorkspace) removeWorkspaceLine(activeWorkspace); else endEditorDrawing(); }}
    endEditorDrawing={endEditorDrawing}
  />;
  if (!GameView) return (
    <div className={'busline-map flex h-dvh w-full flex-col overflow-hidden bg-m3-surface-container-low font-sans text-slate-900 relative selection:bg-m3-primary/20' + (editorPage ? ' editor-workspace' : '')}
      data-editor-family={editorPage && !reviewing && !workspaceCollapsed ? 'true' : undefined}
      data-editor-state={editorPage ? reviewing ? 'review' : isDrawingMode ? 'editing' : gameAccount ? 'ready' : 'guest' : undefined}>
      {geometryDebug && mapInstance && <GeometryDebugPanel map={mapInstance} />}
      {/* Global API Quota / Error Banner */}
      <AnimatePresence>
        {apiErrorNotification && (
          <motion.div
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: -20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -20, scale: 0.95 }}
            className="fixed top-5 left-1/2 -translate-x-1/2 z-[150] max-w-md w-[92vw] bg-amber-600 text-white p-3 sm:p-3.5 rounded-2xl shadow-2xl backdrop-blur-md flex items-center justify-between gap-3 border border-amber-400/50 pointer-events-auto"
          >
            <div className="flex items-center gap-2.5 flex-1 min-w-0">
              <AlertTriangle className="w-5 h-5 shrink-0 text-amber-200" />
              <span className="text-xs font-bold leading-tight">{apiErrorNotification}</span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  focusCustomApiRef.current = true;
                  setUseCustomApiKey(true);
                  setShowSettings(true);
                  setSettingsTab('profile');
                  setApiErrorNotification(null);
                }}
                className="px-2.5 py-1 bg-white/20 hover:bg-white/30 rounded-lg text-xs font-black transition-all cursor-pointer"
              >
                填写自己的 API
              </button>
              <button
                type="button"
                aria-label="关闭提示"
                onClick={() => { setApiErrorNotification(null); }}
                className="p-1 hover:bg-white/20 rounded-lg transition-all cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showBusPlanner && <BusPlanner hidden={showTimeline} mapSelection={plannerMapSelection} searchServices={cocomapServices}
          onDetailSelection={setPlannerMapSelection} onDiscard={clearBusPlan} onClose={() => { setShowBusPlanner(false); clearBusPlan(); }}
          currentCity={currentCity} onMapPick={setPlannerStopPicker} onPreload={setPlannerPreloading}
          showDetails={isAdminVerified}
          disabled={isSearching || loading || showMinigameModal || isDrawingMode}
          onSearchStart={() => { plannerSearchVersionRef.current = searchVersionRef.current; }}
          onClear={() => {
            if (isMinigameActiveRef.current || isDrawingModeRef.current || plannerSearchVersionRef.current !== searchVersionRef.current) throw new Error('地图状态已改变，请重新规划。');
            handleClear();
            plannerSearchVersionRef.current = searchVersionRef.current;
          }} onDraw={drawBusPlan} />}
      </AnimatePresence>

      <header ref={mapDockRef} className={`busline-map-dock map-home-controls fixed inset-x-0 px-3 pointer-events-none md:top-0 md:px-4 md:pt-5 ${editorPage || exploreCity ? 'hidden' : showSuggestions ? 'z-[80]' : 'z-[60] md:z-20'}`}>
        {!isAnswering && !isDrawingMode && (
          <div className="flex w-full flex-col gap-1.5 md:h-[46px] md:flex-row md:items-center md:justify-between md:gap-2">
            {/* Pure Material 3 Search Bar (without logo, slightly narrower) */}
            <div ref={searchContainerRef} className="map-search-surface relative flex h-12 w-full min-w-0 items-center rounded-[1.45rem] border border-m3-outline-variant/80 bg-m3-surface/94 shadow-[0_6px_20px_-6px_rgba(22,39,67,0.16),0_1px_3px_rgba(22,39,67,0.06)] backdrop-blur-xl pointer-events-auto md:h-[46px] md:max-w-[340px] md:flex-1 md:rounded-full">

              {/* Search Lead Icon */}
              <div className="flex items-center justify-center pl-4 pr-1.5 shrink-0 text-m3-primary">
                <Search className="w-4.5 h-4.5 text-[#346DB3]" />
              </div>

              {/* Input Field Area */}
              <div className="flex-1 flex items-center overflow-hidden h-full pl-1 pr-1.5 gap-1">
                <input 
                  type="text" 
                  placeholder="搜索全国城市、线路、站点…"
                  className="h-full min-w-0 flex-1 border-none bg-transparent text-base font-medium text-slate-800 outline-none placeholder:text-[#66768D] md:text-sm"
                  value={searchQuery}
                  onChange={(e) => onSearchInputChange(e.target.value)}
                  role="combobox"
                  aria-label="搜索全国已收录的城市、公交线路或站点"
                  enterKeyHint="search"
                  aria-autocomplete="list"
                  aria-expanded={showSuggestions}
                  aria-controls="search-suggestions"
                  onFocus={() => { searchActiveRef.current = true; if (searchQuery.trim()) onSearchInputChange(searchQuery); }}
                  onCompositionStart={startSearchComposition}
                  onCompositionEnd={e => { searchComposingRef.current = false; onSearchInputChange(e.currentTarget.value); }}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || searchComposingRef.current || e.keyCode === 229) return;
                    if (e.key === 'Escape') { dismissSearchSuggestions(); return; }
                    if (e.key === 'Enter') {
                      if (!suggestionsLoading && suggestions.length && showSuggestions) {
                        selectBuslineSearchResult(suggestions[0]);
                      } else {
                        onSearchInputChange(searchQuery, true);
                      }
                    }
                  }}
                />
                {searchQuery && (
                  <button 
                    type="button"
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => handleClear()}
                    className="px-1 shrink-0 h-full flex items-center text-[#66768D] hover:text-slate-800"
                    title="清空搜索"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => {
                    const nextScope = searchScope === 'city' ? 'all' : 'city';
                    setSearchScope(nextScope);
                    if (searchQuery.trim()) onSearchInputChange(searchQuery, false, nextScope);
                  }}
                  title={searchScope === 'all' ? '当前：全国搜索（点击切换为本城优先）' : '当前：本城优先（点击切换为全国搜索）'}
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold transition-colors ${
                    searchScope === 'all'
                      ? 'bg-m3-primary text-white'
                      : 'bg-m3-surface-container-high text-slate-600 hover:bg-m3-primary-container hover:text-m3-on-primary-container'
                  }`}
                >
                  {searchScope === 'all' ? '全国' : (currentCity && currentCity !== '全国' ? currentCity.replace(/(?:特别行政区|自治州|地区|盟|市)$/, '') : '全国')}
                </button>
              </div>

              {!showMinigameModal && <button type="button" aria-label="公交线路规划 Beta" title="公交线路规划 Beta" aria-pressed={showBusPlanner && !showTimeline}
                onClick={() => {
                  dismissSearchSuggestions();
                  const openingPlanner = !showBusPlanner || showTimeline;
                  setShowBusPlanner(openingPlanner);
                  setShowTimeline(false);
                  if (!openingPlanner) clearBusPlan();
                }}
                className={`mr-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors ${showBusPlanner ? 'bg-m3-primary text-white' : 'bg-m3-primary-container/70 text-m3-primary hover:bg-m3-primary-container'}`}>
                <Route className="h-4.5 w-4.5" />
              </button>}

              {/* Suggestions Dropdown - Material 3 Floating Card */}
              <AnimatePresence>
                {showSuggestions && searchQuery.trim().length > 0 && (
                  <motion.div
                    id="search-suggestions" role="listbox" aria-busy={suggestionsLoading}
                    initial={{ opacity: 0, scale: 0.98 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.98 }}
                    transition={{ type: 'spring', damping: 20, stiffness: 280 }}
                    className="busline-search-suggestions absolute inset-x-0 bottom-[calc(100%+8px)] z-50 overflow-y-auto overscroll-contain rounded-[1.45rem] border border-m3-outline-variant/40 bg-m3-surface/98 py-1.5 shadow-xl backdrop-blur-2xl pointer-events-auto md:top-[calc(100%+8px)] md:bottom-auto md:max-h-[22rem]"
                  >
                    {suggestionsLoading && <p role="status" className="px-5 py-3 text-xs text-slate-500">正在查找…</p>}
                    {!suggestionsLoading && suggestions.length === 0 && <p role="status" className="px-5 py-3 text-xs text-slate-500">{suggestionsError || '已收录数据中暂无匹配线路或站点。'}</p>}
                    {suggestions.map((tip, idx) => (
                      <button
                        key={tip.type + ':' + (tip.city || '') + ':' + tip.name + ':' + (tip.type === 'busline' ? (tip.id || tip.line?.id || idx) : tip.type === 'busstop' ? tip.location.join(',') : tip.city)}
                        type="button"
                        role="option"
                        aria-selected={false}
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => selectBuslineSearchResult(tip)}
                        className="w-full px-4 py-2.5 text-left hover:bg-m3-primary/8 transition-colors flex flex-col gap-0.5 relative border-b border-m3-outline-variant/15 last:border-0"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className={`truncate text-xs font-bold ${tip.type === 'busline' && (tip.suspended || tip.line?.suspended) ? 'text-slate-400' : 'text-slate-800'}`}>{tip.name}</span>
                          {tip.type === 'city' ? (
                            <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[9px] font-bold text-emerald-800">城市</span>
                          ) : tip.type === 'busstop' ? (
                            <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[9px] font-bold text-amber-800">站点</span>
                          ) : (tip.suspended || tip.line?.suspended) ? (
                            <span className="shrink-0 rounded-full bg-slate-200 px-2 py-0.5 text-[9px] font-bold text-slate-600">停运</span>
                          ) : (
                            <span className="shrink-0 rounded-full bg-m3-primary-container px-2 py-0.5 text-[9px] font-bold text-m3-on-primary-container">线路</span>
                          )}
                          {tip.type !== 'city' && tip.city && (
                            <span className="ml-auto shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                              {tip.city.replace(/(?:特别行政区|自治州|地区|盟|市)$/, '')}
                            </span>
                          )}
                          {tip.type === 'busline' && tip.line?.isUserSubmitted && (
                            <span className="px-1.5 py-0.5 rounded-full bg-m3-tertiary-container text-[8px] font-bold text-m3-on-tertiary-container border border-m3-outline/10 whitespace-nowrap">
                              用户
                            </span>
                          )}
                        </div>
                        <span className="truncate text-[10px] font-medium text-slate-500">
                          {tip.type === 'city'
                            ? `${tip.lineCount.toLocaleString()} 条线路 · ${tip.stopCount.toLocaleString()} 个站点 · 点击跳转`
                            : tip.type === 'busstop'
                              ? (tip.sampleLines ? `途经 ${tip.sampleLines}${tip.lineCount && tip.lineCount > 5 ? ` 等 ${tip.lineCount} 条线路` : ''}` : tip.city)
                              : [tip.startStop && tip.endStop ? `${tip.startStop} → ${tip.endStop}` : '', tip.stime && tip.etime ? `${tip.stime}–${tip.etime}` : ''].filter(Boolean).join(' · ') || tip.city}
                        </span>
                      </button>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Quick Actions Container - Material Design 3 (Stations and Basemap moved to bottom hub) */}
            <div className="map-quick-actions flex min-h-11 w-full flex-wrap items-center justify-evenly gap-1 rounded-[1.25rem] border border-m3-outline-variant/40 bg-m3-surface/96 px-2 py-0.5 shadow-md backdrop-blur-xl pointer-events-auto md:mr-[58px] md:min-h-0 md:w-auto md:shrink-0 md:justify-start md:gap-1.5 md:border-0 md:bg-transparent md:p-0 md:shadow-none md:backdrop-blur-none md:pointer-events-none">

              {/* Custom Draw Mode Paintbrush FAB - hidden when showUserSubmittedData is disabled */}
              {routeEditorEnabled && !editorPage && <a aria-label="绘制" title="绘制"
                className="workspace-control pointer-events-auto grid h-[38px] w-[38px] shrink-0 place-items-center rounded-full bg-m3-primary-container text-m3-on-primary-container hover:bg-[#c8dffd]"
                href="/edit/"
                onClick={event => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                  event.preventDefault();
                  enterEditor('/edit/');
                }}><Edit3 size={18} /></a>}
              <a href="/game"
                className="workspace-control pointer-events-auto inline-flex h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-full bg-m3-primary px-3.5 text-[12px] font-extrabold text-white transition hover:bg-[#285489] active:scale-95 md:gap-2 md:px-4 md:text-[13px]">
                <Gamepad2 className="h-4 w-4" aria-hidden="true" />
                巴士猜线
              </a>
              <button type="button" onClick={() => { setSettingsTab('profile'); setShowSettings(true); }}
                className="flex min-h-[42px] items-center gap-1.5 rounded-xl px-2.5 text-xs font-bold text-m3-primary md:hidden">
                <UserRound className="h-4.5 w-4.5" aria-hidden="true" /> 我的
              </button>
            </div>
          </div>
        )}


      </header>

      <AnimatePresence>
        {!editorPage && !gamePage && !exploreCity && !isDrawingMode && !showBusPlanner && !showMinigameModal && !isAnswering && !activeBusLine && viewportDetailReady && matchedExploreCity && (
          <CityExplorePill city={matchedExploreCity} onEnter={() => enterExplore(matchedExploreCity)} />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {!editorPage && exploreCity && (
          <CityExplorePanel
            city={exploreCity}
            loading={exploreLoading}
            error={exploreError}
            capturedAt={exploreDataset?.capturedAt}
            groups={exploreGroups}
            totalRoutes={exploreTotalRoutes}
            totalDirections={exploreDataset?.lines.length ?? 0}
            totalStops={exploreTotalStops}
            history={exploreHistory}
            historyLoading={exploreHistoryLoading}
            view={exploreView}
            onViewChange={next => {
              setExploreView(next);
              if (next !== 'routes') setExploreSelectedLine(null);
              if (next !== 'timeline') setExplorePlaying(false);
            }}
            onClose={exitExplore}
            onOpenContributor={setContributorId}
            visibleGroupIds={exploreVisibleGroups}
            onToggleGroupIds={ids => {
              setExploreVisibleGroups(prev => {
                const next = new Set(prev);
                const anyVisible = ids.some(id => next.has(id));
                if (anyVisible) ids.forEach(id => next.delete(id));
                else ids.forEach(id => next.add(id));
                return next;
              });
            }}
            onSoloGroupIds={ids => {
              setExploreVisibleGroups(prev => {
                const isAlreadySolo = prev.size === ids.length && ids.every(id => prev.has(id));
                return isAlreadySolo ? new Set(leafGroupIds(exploreGroups)) : new Set(ids);
              });
            }}
            onShowAllGroups={() => setExploreVisibleGroups(new Set(leafGroupIds(exploreGroups)))}
            selectedLine={exploreSelectedLine}
            onSelectLine={setExploreSelectedLine}
            minute={exploreMinute}
            onMinuteChange={value => { setExplorePlaying(false); setExploreMinute(value); }}
            playing={explorePlaying}
            onTogglePlaying={() => setExplorePlaying(p => !p)}
            activeTimelineDirections={exploreActiveTimelineCount}
            scheduledTimelineDirections={exploreScheduledLines.length}
          />
        )}
      </AnimatePresence>

      {contributorId && <ContributorProfileDialog key={contributorId} id={contributorId} onClose={closeContributorProfile} />}
      {!editorPage && !exploreCity && nearbyPanel && !plannerMapMode && !showMinigameModal && onboardingStep===0 && !activeBusLine && !selectedStop && <NearbyRoutes state={nearbyPanel}
        onClose={()=>{locationRequestRef.current++;nearbyRequestRef.current?.abort();setNearbyPanel(null);}} onRetry={handleLocate}
        onSelect={({ city, line }) => void handleManualSearch({ name: line.name, routeId: line.id, sourceCity: city, type: 'busline' })} />}
      {editorPage && <RouteEditPanel importCity={currentCity} onImportLines={rows => {
        if (!workspaceReady || isRoutingRef.current || editorSubmitting || editorLineLoading) throw Error('请等待当前操作完成。');
        saveActiveWorkspace();
        branchToOpen.current = rows[0].localId;
        setEditorDrafts(current => [...current, ...rows]);
      }} collapsed={workspaceCollapsed} onToggleWorkspace={() => {
        closeDrawingMenu();
        setEditorPick(undefined);
        setWorkspaceCollapsed(value => !value);
      }} signedIn={Boolean(gameAccount)} loading={gameAuthLoading}
        onSignIn={() => { setSettingsTab('profile'); setShowSettings(true); }} onBack={() => { saveActiveWorkspace(); exitEditor(); }} onDraw={beginWorkspaceLine} version={editorVersion}
        tab={editorTab} onTab={setEditorTab} onComparison={pair => { setReviewComparison(pair); setReviewView('both'); }}
        tools={editorTools} editing={isDrawingMode} editorName={submitLineName} familyName={editorFamilyName}
        accountName={gameAccount?.displayName} mapReady={Boolean(mapInstance) && workspaceReady} linkedRouteName={editQuery.get('name')}
        accountId={gameAccount?.id} onEditDraft={openWorkspaceDraft}
        onDeselectDraft={() => {
          if (isRoutingRef.current || editorSubmitting || editorLineLoading) return;
          saveActiveWorkspace();
          cancelStationMove();
          setDrawingMenu(undefined);
          setSelectedEdgeId(null);
          endEditorDrawing();
        }}
        drafts={workspaceRows} activeDraftId={activeWorkspace}
        workspaceSteps={workspaceSteps} workspaceBlocked={workspaceBlocked} readyCount={readyWorkspaceRows.length + stationDrafts.length}
        onMoveStep={moveWorkspaceStep} onEditStation={draft => { setStationDraftToEdit(draft); setStationRename(draft.station); }}
        onRemoveStation={id => setStationDrafts(drafts => drafts.filter(draft => draft.localId !== id))}
        submitting={editorSubmitting} submitNotice={[storageWarning, editorSubmitNotice].filter(Boolean).join(' ')} onSubmitDrafts={sendEditorDrafts}
        onEditInfo={draft => openWorkspaceDraft(draft, true)} onBranchDraft={branchWorkspaceLine} onRemoveDraft={removeWorkspaceLine}
        onPreviewDrafts={setDraftPreviews}
        directions={editorFamilyName && <div className="space-y-2 border-t border-m3-outline-variant pt-2">
          <h3 className="truncate text-xs font-bold text-m3-secondary">{editorFamilyName} · 可添加方向</h3>
          {editorDirections.error && <button type="button" className="text-xs font-semibold text-m3-primary"
            onClick={editorDirections.retry}>重新读取方向</button>}
          {!editorDirections.directions && !editorDirections.error && <p role="status" className="text-xs">正在读取方向…</p>}
          {editorDirections.directions?.filter(direction => !editedDraft(direction)).map(direction =>
            <button type="button" key={directionKey(direction)} className="editor-order workspace-control"
              disabled={editorLineLoading || editorSubmitting || !mapInstance}
              onClick={() => void openWorkspaceDirection(direction)}>
              <span className="min-w-0 break-words font-semibold">{directionLabel(direction)}</span><Plus size={14} className="shrink-0"/>
            </button>)}
        </div>} />}
      {editorPage && editorLineLoading && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-m3-surface/45 backdrop-blur-md pointer-events-auto" role="status" aria-label="加载中">
          <Loader2 className="h-8 w-8 animate-spin text-m3-primary" />
        </div>
      )}
      {!editorPage && cityDataNotice && !isSearching && <div role="status" className="absolute top-24 left-4 sm:left-6 z-30 max-w-sm rounded-2xl bg-m3-surface/95 border border-m3-outline-variant/40 p-4 shadow-lg flex items-center gap-3">
        <div className="text-xs text-slate-600"><p className="font-bold text-slate-800 mb-1">{cityDataNotice}</p>本站暂未收录该城市的公交线路。</div>
        <button type="button" aria-label="关闭城市数据提示" onClick={() => setCityDataNotice(null)} className="text-slate-400"><X className="w-4 h-4" /></button>
      </div>}

      <main className={`fixed overflow-hidden bg-m3-surface transition-[top,right,bottom,left,border-radius,box-shadow] duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
        editorPage
          ? 'editor-map-frame'
          : exploreCity
            ? 'top-3 right-3 bottom-[calc(54dvh+0.75rem)] left-3 md:top-3.5 md:right-3.5 md:bottom-3.5 md:left-[380px] rounded-[22px] border border-m3-outline-variant/80 shadow-[0_14px_40px_-10px_rgba(22,39,67,0.20)]'
            : 'top-0 right-0 bottom-0 left-0 rounded-none border-0 shadow-none'
      }`}>
        <div className="relative w-full h-full">
          <CityOverviewLayer map={mapInstance} enabled={!reviewing && !showTimeline && !showMinigameModal && !exploreCity} detailReady={viewportDetailReady} subdued={foregroundTransit} />
          <ViewportTransitLayer map={mapInstance} editorPage={editorPage}
            enabled={!reviewing && !exploreCity && sharedCityDataEnabled && (!showTimeline || tiledTimeline) && !showMinigameModal}
            timelineMinute={tiledTimeline ? timelineMinute : undefined} onTimelineStats={setTimelineTileStats}
            suspendNeighborPrefetch={plannerPreloading || tiledTimeline}
            stationMode={editorPage ? 'detail' : stationMode} thick={lineThickness === 'thick'} stationLineStats={stationLineStats}
            subdued={!tiledTimeline && (foregroundTransit || timelineAvailable)}
            blocked={viewportLineBlocked} selection={viewportSelectionRef} onStats={setViewportStats} onDetailReady={setViewportDetailReady} />
          <ExploreTransitLayer
            map={mapInstance}
            enabled={Boolean(exploreCity && exploreDataset && !editorPage)}
            lines={exploreDataset?.lines ?? []}
            groups={exploreGroups}
            view={exploreView}
            visibleGroupIds={exploreVisibleGroups}
            selectedLine={exploreSelectedLine}
            minute={exploreMinute}
            thin={lineThickness === 'thin'}
          />
          <div ref={containerRef} data-moving-station={isMovingStation}
            className={`w-full h-full bg-white shadow-inner ${editorPage ? 'overflow-hidden rounded-2xl' : ''}`} id="amap-container" />
          {editorPage && !reviewing && editorPick && containerRef.current && <EditorMapPick
            pick={editorPick} width={containerRef.current.clientWidth} height={containerRef.current.clientHeight}
            close={() => setEditorPick(undefined)}
            addStation={station => {
              setEditorPick(undefined);
              if (!gameAccount) { setSettingsTab('profile'); setShowSettings(true); return; }
              if (workspaceReady) addPickedStation(station);
            }}
            addRoute={route => {
              setEditorPick(undefined);
              if (!gameAccount || workspaceReady) void openWorkspaceDirection(route);
            }} />}
          {editorPage && !reviewing && (
            <div
              ref={editorSearchContainerRef}
              className="absolute top-3 left-3 z-25 w-[min(calc(100%-1.5rem),22rem)]"
              onClick={e => e.stopPropagation()}
              onMouseDown={e => e.stopPropagation()}
            >
              <div className="flex h-10 items-center gap-1.5 rounded-2xl border border-m3-outline-variant/75 bg-m3-surface/96 px-3 shadow-md backdrop-blur-md">
                <Search className="h-4 w-4 shrink-0 text-[#66768D]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => onSearchInputChange(e.target.value)}
                  onFocus={() => { searchActiveRef.current = true; if (searchQuery.trim()) onSearchInputChange(searchQuery); }}
                  onCompositionStart={startSearchComposition}
                  onCompositionEnd={e => { searchComposingRef.current = false; onSearchInputChange(e.currentTarget.value); }}
                  onKeyDown={e => {
                    if (e.nativeEvent.isComposing || searchComposingRef.current || e.keyCode === 229) return;
                    if (e.key === 'Escape') { dismissSearchSuggestions(); return; }
                    if (e.key === 'Enter') {
                      if (!suggestionsLoading && suggestions.length && showSuggestions) {
                        void selectBuslineSearchResult(suggestions[0]);
                      } else {
                        onSearchInputChange(searchQuery, true);
                      }
                    }
                  }}
                  placeholder="搜索公交线路或站点…"
                  aria-label="在编辑地图中搜索公交站点"
                  className="h-full min-w-0 flex-1 border-none bg-transparent text-sm font-medium text-slate-800 outline-none placeholder:text-[#66768D]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => { setSearchQuery(''); setEditorSearchedStop(null); dismissSearchSuggestions(); }}
                    className="shrink-0 p-1 text-[#66768D] hover:text-slate-800"
                    title="清空搜索"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => {
                    const nextScope = searchScope === 'city' ? 'all' : 'city';
                    setSearchScope(nextScope);
                    if (searchQuery.trim()) onSearchInputChange(searchQuery, false, nextScope);
                  }}
                  title={searchScope === 'all' ? '当前：全国搜索（点击切换为本城优先）' : '当前：本城优先（点击切换为全国搜索）'}
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold transition-colors ${
                    searchScope === 'all'
                      ? 'bg-m3-primary text-white'
                      : 'bg-m3-surface-container-high text-slate-600 hover:bg-m3-primary-container hover:text-m3-on-primary-container'
                  }`}
                >
                  {searchScope === 'all' ? '全国' : (currentCity && currentCity !== '全国' ? currentCity.replace(/(?:特别行政区|自治州|地区|盟|市)$/, '') : '全国')}
                </button>
              </div>
              {showSuggestions && searchQuery.trim().length > 0 && (
                <div
                  role="listbox"
                  aria-busy={suggestionsLoading}
                  className="mt-1.5 max-h-[18rem] overflow-y-auto overscroll-contain rounded-2xl border border-m3-outline-variant/60 bg-m3-surface/98 py-1 shadow-xl backdrop-blur-xl"
                >
                  {suggestionsLoading && <p role="status" className="px-4 py-2.5 text-xs text-slate-500">正在查找…</p>}
                  {!suggestionsLoading && suggestions.length === 0 && <p role="status" className="px-4 py-2.5 text-xs text-slate-500">{suggestionsError || '暂无匹配线路或站点。'}</p>}
                  {suggestions.filter((tip): tip is Extract<BuslineSearchResult, { type: 'busstop' | 'busline' }> => tip.type !== 'city').map(tip => (
                    <button
                      key={'ed:' + tip.type + ':' + tip.city + ':' + tip.name + ':' + (tip.type === 'busstop' ? tip.location.join(',') : tip.id || '')}
                      type="button"
                      role="option"
                      aria-selected={false}
                      onMouseDown={e => e.preventDefault()}
                      onClick={() => void selectBuslineSearchResult(tip)}
                      className="flex w-full flex-col gap-0.5 border-b border-m3-outline-variant/15 px-3.5 py-2 text-left transition-colors hover:bg-m3-primary/8 last:border-0"
                    >
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate text-xs font-bold text-slate-800">{tip.name}</span>
                        <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">站点</span>
                        {tip.city && (
                          <span className="ml-auto shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                            {tip.city.replace(/(?:特别行政区|自治州|地区|盟|市)$/, '')}
                          </span>
                        )}
                      </div>
                      <span className="truncate text-[10px] font-medium text-slate-500">
                        {tip.type === 'busline' ? [tip.city, '加入工作区'].filter(Boolean).join(' · ')
                          : tip.sampleLines ? `途经 ${tip.sampleLines}` : tip.city}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {editorPage && !reviewing && isDrawingMode && !isEditorDeleted && (() => {
            const orderedStopIndices = orderDrawingStopIndices(drawnPoints, drawnEdges, editorTarget?.originalPoints);
            if (!orderedStopIndices.length) return null;
            return (
              <div
                className="pointer-events-none absolute top-[3.65rem] bottom-3 left-3 z-20 flex flex-col"
                onClick={e => e.stopPropagation()}
                onMouseDown={e => e.stopPropagation()}
              >
                {!editorStopsOpen ? (
                  <button
                    type="button"
                    onClick={() => setEditorStopsOpen(true)}
                    className="pointer-events-auto inline-flex h-9 items-center gap-1.5 rounded-2xl border border-m3-outline-variant/75 bg-m3-surface/96 px-3 text-xs font-bold text-slate-800 shadow-md backdrop-blur-md transition hover:bg-m3-surface"
                  >
                    <List size={14} className="text-m3-primary" />
                    <span>站点 ({orderedStopIndices.length})</span>
                    <ChevronDown size={14} className="text-slate-500" />
                  </button>
                ) : (
                  <div className="pointer-events-auto flex w-[min(calc(100vw-2rem),17.5rem)] md:w-[272px] max-h-[42dvh] md:max-h-full flex-col overflow-hidden rounded-2xl border border-m3-outline-variant/75 bg-m3-surface/96 shadow-xl backdrop-blur-md">
                    <div className="flex shrink-0 items-center justify-between border-b border-m3-outline-variant/40 px-3 py-2">
                      <div className="flex items-center gap-1.5">
                        <List size={14} className="text-m3-primary" />
                        <span className="text-xs font-extrabold text-slate-800">站点 ({orderedStopIndices.length})</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setEditorStopsOpen(false)}
                        aria-label="收起站点列表"
                        className="inline-flex items-center gap-0.5 rounded-lg px-2 py-1 text-[11px] font-bold text-slate-500 transition hover:bg-m3-surface-container hover:text-slate-800"
                      >
                        <span>收起</span>
                        <ChevronUp size={13} />
                      </button>
                    </div>
                    {reversePending && <button className="shrink-0 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900"
                      onClick={() => {
                        const index = drawnPoints.findIndex(point => point.isStop && point.reverseChoices);
                        if (index >= 0) {
                          const point = drawnPoints[index];
                          setSelectedPointIdx(index);
                          mapInstance?.setZoomAndCenter(17, [point.lng, point.lat]);
                          document.querySelectorAll('[data-swap-stop]')[orderedStopIndices.indexOf(index)]?.scrollIntoView({ block: 'nearest' });
                          return;
                        }
                        setEditorTarget(target => {
                          const draft = target?.draft;
                          if (!target || !draft?.workspace) return target;
                          return { ...target, draft: { ...draft, workspace: { ...draft.workspace, reversePending: false } } };
                        });
                      }}>{pendingPlatforms ? `待核实 ${pendingPlatforms} 站 · 定位下一站` : '确认走向和运营时间'}</button>}
                    <div className="min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain px-2 py-1.5 custom-scrollbar">
                      <div className="relative flex flex-col">
                        {orderedStopIndices.map((pointIdx, orderPos) => {
                          const point = drawnPoints[pointIdx];
                          if (!point) return null;
                          const isSelected = selectedPointIdx === pointIdx;
                          const isFirst = orderPos === 0;
                          const isLast = orderPos === orderedStopIndices.length - 1;
                          return (
                            <div
                              key={point.id || pointIdx}
                              data-swap-stop={point.id}
                              className={`relative rounded-xl transition-colors ${swapTarget === point.id || swapSource === point.id ? 'outline outline-2 outline-offset-[-2px] outline-m3-primary' : ''} ${
                                isSelected
                                  ? 'bg-m3-primary-container/65 ring-1 ring-m3-primary/30'
                                  : 'hover:bg-m3-surface-container/70'
                              }`}
                            >
                              {/* Vertical transit rail connecting stops from top to bottom */}
                              {orderedStopIndices.length > 1 && (
                                <span
                                  aria-hidden="true"
                                  className="pointer-events-none absolute left-[17px] w-[2px] bg-m3-primary/28"
                                  style={{
                                    top: isFirst ? '18px' : '0px',
                                    bottom: isLast ? 'calc(100% - 18px)' : '0px',
                                  }}
                                />
                              )}
                              <div className="flex items-center gap-2 px-2 py-2 md:py-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedEdgeId(null);
                                    setSelectedPointIdx(pointIdx);
                                    mapInstance?.setCenter([point.lng, point.lat]);
                                  }}
                                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                                >
                                  <span
                                    className={`relative z-10 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border-2 text-[9px] font-black transition ${
                                      isSelected
                                        ? 'border-m3-primary bg-m3-primary text-white shadow-sm'
                                        : 'border-m3-primary bg-white text-m3-primary'
                                    }`}
                                  >
                                    {orderPos + 1}
                                  </span>
                                  <span className={`truncate text-xs ${isSelected ? 'font-extrabold text-m3-on-primary-container' : 'font-semibold text-slate-800'}`}>
                                    {point.reverseChoices && <span className={point.roadSuggested || point.reverseChoices.length ? 'text-amber-700' : 'text-red-600'}>{point.reviewIncomingRoad ? '核实上段 · ' : '待核实 · '}</span>}
                                    {point.name || '未命名站点'}
                                  </span>
                                </button>
                                <button type="button" title="拖到另一站互换站名，也可依次点选两站"
                                  aria-label={`选择互换站名 · ${point.name}`} aria-pressed={swapSource === point.id}
                                  className="workspace-control touch-none shrink-0 cursor-grab rounded-lg p-1.5 text-slate-500 hover:bg-white/80 active:cursor-grabbing"
                                  onPointerDown={event => {
                                    if (event.button !== 0 || !event.isPrimary) return;
                                    stopDrag.current = { id: point.id, x: event.clientX, y: event.clientY, moved: false };
                                    event.currentTarget.setPointerCapture(event.pointerId);
                                  }}
                                  onPointerMove={event => {
                                    const drag = stopDrag.current;
                                    if (!event.isPrimary || drag?.id !== point.id) return;
                                    if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
                                    drag.moved = true;
                                    setSwapSource(point.id);
                                    setSwapTarget(stopAtPointer(event) || undefined);
                                  }}
                                  onPointerUp={event => {
                                    const drag = stopDrag.current;
                                    if (!event.isPrimary || drag?.id !== point.id) return;
                                    stopDrag.current = null;
                                    if (!drag.moved) { pickStationName(point.id); return; }
                                    const target = stopAtPointer(event);
                                    if (target) swapEditorStops(point.id, target);
                                    else { setSwapSource(undefined); setSwapTarget(undefined); }
                                  }}
                                  onLostPointerCapture={() => {
                                    if (stopDrag.current?.id !== point.id) return;
                                    stopDrag.current = null;
                                    setSwapSource(undefined);
                                    setSwapTarget(undefined);
                                  }}
                                  onClick={event => { if (event.detail === 0) pickStationName(point.id); }}>
                                  <GripVertical size={14} aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={'重命名 ' + (point.name || '站点')}
                                  title="重命名站点"
                                  onClick={() => {
                                    setSelectedEdgeId(null);
                                    setSelectedPointIdx(pointIdx);
                                    setNamingStopIdx(pointIdx);
                                    setNamingValue(point.name || '');
                                  }}
                                  className="shrink-0 rounded-lg p-1.5 text-slate-500 transition hover:bg-white/80 hover:text-m3-primary"
                                >
                                  <Edit3 size={13} />
                                </button>
                              </div>
                              {isSelected && point.reverseChoices && <div className="flex flex-wrap gap-1 pb-2 pl-9 pr-2 text-[11px]">
                                {point.reverseChoices.map((choice, i) => <button key={i} className="rounded bg-amber-100 p-1 text-amber-900"
                                  onClick={() => resolvePlatform(pointIdx, choice)}>{i + 1} · {choice.name !== point.name ? choice.name : null} {choice.meters}米 {choice.direction}</button>)}
                                <button className="rounded bg-white p-1 text-blue-800" onClick={() => resolvePlatform(pointIdx)}>{point.roadSuggested ? '确认建议站台' : '保留本站台'}</button>
                              </div>}
                              {isSelected && (
                                <div className="flex items-center gap-1.5 pb-2 pl-9 pr-2">
                                  <button
                                    type="button"
                                    onClick={() => handleClearStopAtIndex(pointIdx)}
                                    title="仅清空此点的站数据，保留节点和连线"
                                    className="inline-flex min-h-[28px] items-center gap-1 rounded-lg border border-amber-300/80 bg-amber-50/90 px-2 py-1 text-[11px] font-bold text-amber-800 transition hover:bg-amber-100 active:scale-95"
                                  >
                                    <span>删除站点</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeletePointAtIndex(pointIdx)}
                                    title="删除此节点并去掉其与相邻两点的连线"
                                    className="inline-flex min-h-[28px] items-center gap-1 rounded-lg border border-red-200 bg-red-50/95 px-2 py-1 text-[11px] font-bold text-red-700 transition hover:bg-red-100 active:scale-95"
                                  >
                                    <Trash2 size={11} />
                                    <span>删除</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
          {isDrawingMode && drawingHint && (
            <div role="status" className="pointer-events-none absolute top-3 left-1/2 z-30 -translate-x-1/2 max-w-[90%] rounded-full bg-slate-900/88 px-3.5 py-1.5 text-xs font-semibold text-white shadow-lg backdrop-blur-md">
              {drawingHint}
            </div>
          )}
          {reviewing && <div className="editor-map-legend">
            {reviewComparison ? <>
              <strong className="mr-2">{reviewComparison.proposed?.name ?? reviewComparison.old?.name ?? '待删除线路'}</strong>
              {([['both', '叠加'], ['before', '修改前'], ['after', '修改后']] as const).map(([value, label]) =>
                <button key={value} disabled={(value === 'before' && !reviewComparison.old) || (value === 'after' && !reviewComparison.proposed)} aria-pressed={reviewView === value}
                  className={'rounded-lg px-2 py-1.5 font-bold disabled:opacity-40 ' + (reviewView === value ? 'bg-m3-primary-container' : 'bg-m3-surface-container')}
                  onClick={() => setReviewView(value)}>{label}</button>)}
              {reviewComparison.old && <span className="ml-1 text-m3-error">红色虚线 · 修改前</span>}
              {reviewComparison.proposed
                ? <span className="ml-1 text-m3-primary">蓝色 · 修改后</span>
                : <span className="ml-1 font-semibold text-m3-error">将删除（不存在线路）</span>}
            </> : <span>从审核队列选择线路，查看变更前后的走向。</span>}
          </div>}
          {editorPage && mapInstance && <div className="editor-zoom" role="group" aria-label="地图缩放">
            <button type="button" className="workspace-control" aria-label="放大地图" title="放大地图" onClick={() => mapInstance.zoomIn()}><Plus size={18}/></button>
            <button type="button" className="workspace-control" aria-label="缩小地图" title="缩小地图" onClick={() => mapInstance.zoomOut()}><Minus size={18}/></button>
            {!reviewing && !isDrawingMode && <button type="button" className="workspace-control" aria-label="定位当前位置" title="定位当前位置" onClick={handleLocate}><Navigation size={16}/></button>}
          </div>}
          {isBoxSelectMode && (
            <div 
              onMouseDown={handleBoxSelectMouseDown}
              onMouseMove={handleBoxSelectMouseMove}
              onMouseUp={handleBoxSelectMouseUp}
              className="absolute inset-0 z-10 cursor-crosshair select-none"
            >
              {isBoxSelecting && boxSelectStartPos && boxSelectEndPos && (
                <div 
                  className="absolute border-2 border-dashed border-m3-primary bg-m3-primary/10 rounded pointer-events-none"
                  style={{
                    left: Math.min(boxSelectStartPos.x, boxSelectEndPos.x),
                    top: Math.min(boxSelectStartPos.y, boxSelectEndPos.y),
                    width: Math.abs(boxSelectEndPos.x - boxSelectStartPos.x),
                    height: Math.abs(boxSelectEndPos.y - boxSelectStartPos.y),
                  }}
                />
              )}
            </div>
          )}
        </div>

        {/* Custom Drawing Mode Left Sidebar for Stations (Requirement 2) */}
        {!editorPage && isDrawingMode && drawnPoints.length > 0 && (
          <div className="absolute top-24 left-4 z-20 w-[240px] md:w-[260px] max-h-[calc(100vh-240px)] bg-slate-900/95 backdrop-blur-2xl border border-slate-700/80 text-white shadow-[0_20px_50px_rgba(0,0,0,0.4)] rounded-[24px] overflow-hidden flex flex-col pointer-events-auto border-t border-t-slate-800 animate-in fade-in slide-in-from-left-4 duration-300">
            {/* Header */}
            <div className="p-3.5 border-b border-slate-800 flex items-center justify-between bg-slate-950/40">
              <div className="flex items-center gap-2">
                <div className="w-5 h-5 rounded-lg bg-emerald-500 flex items-center justify-center text-white">
                  <List className="w-3.5 h-3.5" />
                </div>
                <span className="font-black text-[13px] text-slate-100 tracking-tight">站点</span>
              </div>
              <span className="text-[10px] font-black text-emerald-400 bg-emerald-950/60 border border-emerald-500/20 px-2 py-0.5 rounded-full">
                {drawnPoints.filter(p => p.isStop).length} 站
              </span>
            </div>

            {/* List Body */}
            <div className="flex-1 overflow-y-auto custom-scrollbar p-2 flex flex-col gap-1.5 scroll-smooth text-slate-100">
              {(() => {
                let stopCounter = 0;
                return drawnPoints.map((pt, idx) => {
                  if (!pt.isStop) return null;
                  stopCounter++;
                  const currentStopNum = stopCounter;
                  const isSelected = selectedPointIdx === idx;

                  return (
                    <div
                      key={pt.id || idx}
                      onClick={() => {
                        setSelectedPointIdx(idx);
                        if (mapInstance) {
                          mapInstance.setCenter([pt.lng, pt.lat]);
                        }
                      }}
                      className={`group flex items-center justify-between p-2.5 rounded-2xl border transition-all duration-200 cursor-pointer ${
                        isSelected
                          ? 'bg-emerald-500/10 border-emerald-500/50 shadow-sm'
                          : 'bg-slate-900/40 hover:bg-slate-800/60 border-slate-800/80 hover:border-slate-700'
                      }`}
                    >
                      {/* Circle Stop indicator with order index number */}
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <div className={`w-5 h-5 rounded-full font-black text-[10px] flex items-center justify-center shrink-0 transition-transform ${
                          isSelected
                            ? 'bg-emerald-500 text-white shadow-sm scale-110'
                            : 'bg-slate-800 text-slate-400 group-hover:bg-slate-700 group-hover:scale-105'
                        }`}>
                          {currentStopNum}
                        </div>

                        <div className="flex flex-col min-w-0">
                          <span className={`text-[11px] font-black leading-tight tracking-tight truncate ${isSelected ? 'text-emerald-300' : 'text-slate-200'}`}>
                            {pt.name || `站点${currentStopNum}`}
                          </span>
                          <span className="text-[8px] text-slate-500 font-mono tracking-tighter truncate leading-none mt-0.5">
                            {pt.lng.toFixed(5)}, {pt.lat.toFixed(5)}
                          </span>
                        </div>
                      </div>

                      {/* Actions on hover/select */}
                      <div className="flex items-center gap-0.5 shrink-0 pl-1">
                        {/* Loop close shortcut */}
                        {idx === 0 && drawnPoints.length >= 2 && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCloseLoop();
                            }}
                            className="w-6.5 h-6.5 flex items-center justify-center text-orange-400 hover:text-orange-300 hover:bg-orange-950/50 rounded-lg transition-colors"
                            title="闭合交路（创建环线）"
                          >
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="stroke-current" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67" />
                            </svg>
                          </button>
                        )}

                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setNamingStopIdx(idx);
                            setNamingValue(pt.name || '');
                          }}
                          className="w-6.5 h-6.5 flex items-center justify-center text-slate-400 hover:text-emerald-400 hover:bg-slate-800 rounded-lg transition-colors opacity-0 group-hover:opacity-100 focus:opacity-100"
                          title="修改站点名称"
                        >
                          <Edit3 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        )}

        {boxSelectedStops.length > 0 && (
          <div className="absolute top-24 left-4 z-40 w-[calc(100vw-32px)] md:w-[340px] max-h-[45vh] md:max-h-[calc(100vh-140px)] backdrop-blur-2xl bg-white/95 border border-slate-200/60 shadow-2xl rounded-3xl overflow-hidden flex flex-col pointer-events-auto animate-in fade-in slide-in-from-left-4 duration-300">
            {/* Minimalist Header without titles/subtexts */}
            <div className="p-3 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
              <div 
                onClick={() => setIsBoxPanelCollapsed(!isBoxPanelCollapsed)}
                className="flex items-center gap-2 cursor-pointer flex-1 select-none"
              >
                <div className="w-6 h-6 rounded-lg bg-blue-600 flex items-center justify-center text-white shadow-sm shadow-blue-500/20">
                  <BoxSelect className="w-4 h-4" />
                </div>
                <span className="font-black text-xs text-slate-600 tracking-tight">统计</span>
              </div>
              <div className="flex items-center gap-1">
                <button 
                  onClick={() => setBoxSelectedStops([])}
                  className="p-1 px-2.5 rounded-full hover:bg-slate-200/60 text-slate-400 hover:text-slate-700 text-xs font-black transition-colors"
                >
                  清除
                </button>
                <button 
                  onClick={() => setIsBoxPanelCollapsed(!isBoxPanelCollapsed)}
                  className="p-1 px-2 rounded-lg bg-slate-100 hover:bg-slate-200/60 text-slate-500 text-xs font-bold transition-all"
                >
                  {isBoxPanelCollapsed ? "展开" : "收起"}
                </button>
              </div>
            </div>

            {!isBoxPanelCollapsed && (
              <>
                {/* Counts Stats Row (Swapped order: Lines first, Stops second) */}
                <div className="grid grid-cols-2 divide-x divide-slate-100 border-b border-slate-100 bg-slate-50/20 text-center py-2.5">
                  <div>
                    <span className="block text-lg font-black text-blue-600 leading-none">{boxSelectedLines.length}</span>
                    <span className="text-[9px] font-bold text-slate-400 tracking-wider uppercase mt-1 inline-block">线路</span>
                  </div>
                  <div>
                    <span className="block text-lg font-black text-slate-800 leading-none">{mergedSelectedStops.length}</span>
                    <span className="text-[9px] font-bold text-slate-400 tracking-wider uppercase mt-1 inline-block">站点</span>
                  </div>
                </div>

                {/* Scrollable Contents */}
                <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-4">

                  {/* Swapped List 1: Selected Stops now in Grid Button format */}
                  <div>
                    <div className="flex items-center gap-1.5 mb-2 px-1">
                      <div className="w-1.5 h-3 bg-m3-error rounded-full" />
                      <span className="text-xs font-black text-slate-700">站点 ({mergedSelectedStops.length})</span>
                    </div>
                    {mergedSelectedStops.length === 0 ? (
                      <p className="text-xs text-slate-400 italic px-1 py-1.5">无站点</p>
                    ) : (
                      <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto custom-scrollbar pr-1">
                        {mergedSelectedStops.map((stop: any) => {
                          return (
                            <button
                              key={stop.key}
                              onClick={(e) => {
                                if (e.ctrlKey || e.metaKey) {
                                  removeBoxStops(stop.keys);
                                } else {
                                  if (mapRef.current) {
                                    const latlng = getLatLng(stop.location);
                                    mapRef.current.setCenter(latlng);
                                    mapRef.current.setZoom(17);
                                    setSelectionPos(latlng);
                                  }
                                }
                              }}
                              className="w-full text-left p-2 rounded-xl border border-slate-100 bg-white hover:border-m3-error/30 hover:bg-m3-error-container/20 transition-all flex flex-col gap-0.5 shadow-sm active:scale-95 group relative"
                            >
                              <div className="flex items-center gap-1 pr-3 min-w-0">
                                <MapPin className="w-3 h-3 text-m3-error shrink-0" />
                                <span className="font-black text-[11px] text-slate-800 group-hover:text-m3-error truncate leading-none">
                                  {stop.name}
                                </span>
                              </div>
                              <span className="text-[9px] text-slate-400 font-medium truncate w-[130px]">
                                {stop.lines?.length || 0} 条线路
                              </span>
                              <span 
                                onClick={(e) => {
                                  e.stopPropagation();
                                  removeBoxStops(stop.keys);
                                }}
                                className="absolute right-1 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-slate-100 text-slate-300 hover:text-m3-error transition-all"
                                title="移除"
                              >
                                <X className="w-3.5 h-3.5" />
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Swapped List 2: Contained Lines now in Spacious Vertical Card list format */}
                  <div>
                    <div className="flex items-center gap-1.5 mb-2 px-1">
                      <div className="w-1.5 h-3 bg-blue-500 rounded-full" />
                      <span className="text-xs font-black text-slate-700">线路 ({boxSelectedLines.length})</span>
                    </div>
                    {boxSelectedLines.length === 0 ? (
                      <p className="text-xs text-slate-400 italic px-1 py-2">所选站点内无公交线路</p>
                    ) : (
                      <div className="space-y-1.5 max-h-40 overflow-y-auto custom-scrollbar pr-1">
                        {boxSelectedLines.map((lineName: string) => {
                          const info = parseLineInfo(lineName);
                          const isUserSub = fetchedLinesCache.current.get(lineName)?.isUserSubmitted || approvedUserLines.some(ul => ul.name === lineName);
                          return (
                            <div
                              key={lineName}
                              onClick={() => handleManualSearch({ name: lineName, type: 'busline',
                                sourceCity: boxSelectedStops.find(stop => stop.key.startsWith('tile:') && stop.lines.includes(lineName))?.city })}
                              className="flex items-center justify-between p-2 rounded-xl bg-slate-50 border border-slate-100/50 hover:bg-slate-100 hover:border-slate-200 transition-all cursor-pointer group"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <Bus className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="font-black text-[11px] text-slate-800 truncate block leading-none">
                                      {info.name}
                                    </span>
                                    {isUserSub && (
                                      <span className="px-1 py-0.5 rounded bg-purple-50 text-[8px] font-bold text-[#BA55D3] border border-purple-100 scale-90 origin-left">
                                        用户
                                      </span>
                                    )}
                                  </div>
                                  <span className="text-[9px] text-slate-400 font-medium truncate block mt-0.5 leading-none">
                                    {info.start !== '-' ? `${info.start} ⇌ ${info.end}` : '双向 / 环线'}
                                  </span>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {boxSelectedLines.length > 0 && (
                      <button
                        type="button"
                        onClick={() => void showStopConnectivity(boxSelectedLines)}
                        disabled={coverageBusy || isSearching}
                        className="w-full mt-3 py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-xs shadow-sm transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Eye className="w-4 h-4" />
                        查看通达度 ({boxSelectedLines.length}条线路)
                      </button>
                    )}
                  </div>

                </div>
              </>
            )}
          </div>
        )}





        {showTimeline && <TimelineBar minute={timelineMinute} onChange={minute => { setTimelinePlaying(false); setTimelineMinute(minute); setSelectedSegmentLines(null); setSelectedStop(null); }} onClose={() => setShowTimeline(false)} onTogglePlayback={() => setTimelinePlaying(value => !value)} playing={timelinePlaying}
          viewport={tiledTimeline} overview={tiledTimeline && timelineTileStats.overview} active={tiledTimeline ? timelineTileStats.active : timelineActiveCount} total={tiledTimeline ? timelineTileStats.total : timelineLines.length} />}

        {stationMoveOverlay}

        {drawingMenu && editorPage && !reviewing && isDrawingMode && !isEditorDeleted && (
          <DrawingContextMenu
            menu={drawingMenu}
            menuRef={drawingMenuRef}
            points={drawnPoints}
            onClose={closeDrawingMenu}
            onInsert={edge => { setStationInsertion(edge); setNamingValue(''); }}
            onMove={id => beginStationMove(id)}
            onRename={(index, name) => { setNamingStopIdx(index); setNamingValue(name); }}
            onClearStop={handleClearStopAtIndex}
            onDeleteEdge={handleDeleteDrawingEdge}
            onDeletePoint={handleDeletePointAtIndex}
          />
        )}

        {/* Naming Station Overlay Pop-up Modal */}
        {(namingStopIdx !== null || stationInsertion) && createPortal(
          <div className="fixed inset-0 z-[210] flex items-center justify-center p-4 bg-slate-950/20 backdrop-blur-sm pointer-events-auto">
            <div className={`bg-slate-900 border border-slate-700 p-6 rounded-3xl shadow-2xl w-full max-w-sm flex flex-col gap-4 text-white max-h-[85dvh] overflow-y-auto ${editorPage ? 'route-editor-dialog' : ''}`}>
              <h3 className="text-base font-black tracking-tight text-center">{stationInsertion ? '添加站点' : '修改站点名称'}</h3>
              <input
                type="text"
                placeholder="输入站点名称"
                value={namingValue}
                onChange={e => setNamingValue(e.target.value)}
                className="px-4 py-3 bg-slate-800 text-white rounded-xl border border-slate-700 outline-none focus:border-blue-500 text-xs font-bold w-full"
                autoFocus
              />
              <div className="flex justify-end gap-3.5 mt-2">
                <button
                  type="button"
                  onClick={() => {
                    setNamingStopIdx(null);
                    setStationInsertion(undefined);
                    setNamingValue('');
                  }}
                  className="px-4 py-2 border border-slate-700 rounded-xl hover:bg-slate-800 text-xs text-slate-300 font-bold"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleSaveStopName}
                  className="px-5 py-2 rounded-xl bg-emerald-600 border border-emerald-500 hover:bg-emerald-500 text-xs text-white font-black shadow-lg shadow-emerald-500/15"
                >
                  确定
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

        {/* User Submission Info Form Modal */}
        {showSubmitModal && createPortal(
          <div className="fixed inset-0 z-[210] flex items-center justify-center p-4 bg-slate-950/40 backdrop-blur-sm pointer-events-auto">
            <div className={`bg-slate-900 border border-slate-700 px-6 py-6 rounded-[2.5rem] shadow-2xl w-full max-w-sm flex flex-col gap-4 text-white max-h-[85dvh] overflow-y-auto ${editorPage ? 'route-editor-dialog' : ''}`}>
              <div className="flex items-center gap-2">
                <span className={`w-2 h-2 rounded-full ${editorLineStatus === 'deleted' ? 'bg-red-500' : editorLineStatus === 'suspended' ? 'bg-slate-400' : 'bg-emerald-500 animate-pulse'}`} />
                <h3 className="text-base font-black tracking-tight">线路信息与证明材料</h3>
                {editorPage && editorLineStatus === 'suspended' && (
                  <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-bold text-slate-700">停运线路</span>
                )}
                {editorPage && editorLineStatus === 'deleted' && (
                  <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-700">不存在线路 · 审核后删除</span>
                )}
              </div>
              {editorPage && (editorRouteEndpoints.start || editorRouteEndpoints.end) && (
                <p className="-mt-2 text-xs font-semibold text-slate-400">
                  {editorRouteEndpoints.start || '—'} → {editorRouteEndpoints.end || '—'}
                </p>
              )}

              {editorPage && editorTarget?.siblings && editorTarget.siblings.length > 0 && (() => {
                const isUnsuspending = Boolean(editorTarget.draft?.workspace?.originalSuspended && editorLineStatus === 'normal');
                const eligible = editorLineStatus === 'deleted'
                  ? editorTarget.siblings
                  : editorLineStatus === 'suspended'
                    ? editorTarget.siblings.filter(s => !s.line.suspended)
                    : isUnsuspending
                      ? editorTarget.siblings.filter(s => s.line.suspended)
                      : [];
                if (!eligible.length) return null;
                const crossCities = [...new Set(eligible.map(s => s.city).filter((c): c is string => Boolean(c)))];
                return (
                  <label className="flex items-start gap-2 rounded-xl border border-slate-700/60 bg-slate-800/50 px-3 py-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      className="mt-0.5 shrink-0"
                      checked={applyToAllDirections}
                      onChange={e => setApplyToAllDirections(e.target.checked)}
                    />
                    <span className="min-w-0">
                      <span className="font-bold block">
                        同时应用到其他 {eligible.length} 个方向{crossCities.length ? `（含跨城：${crossCities.join('、')}）` : ''}
                      </span>
                      <span className="text-[11px] opacity-75 block truncate">
                        {eligible.map(s => (s.city ? `[${s.city}] ` : '') + s.line.name).join('、')}
                      </span>
                    </span>
                  </label>
                );
              })()}

              <div className="flex flex-col gap-3">
                <div className="flex items-center gap-3 w-full">
                  <div className="flex-1 min-w-0 flex flex-col gap-1">
                    <label className="text-[10px] font-bold text-slate-400">城市</label>
                    <input
                      type="text"
                      value={submitCity}
                      readOnly={editorPage && Boolean(editorTarget?.target)}
                      onChange={e => setSubmitCity(e.target.value)}
                      className="px-3 py-2 bg-slate-800 text-white rounded-xl border border-slate-700 outline-none text-xs font-bold w-full"
                    />
                  </div>
                </div>

                {editorPage && <EditorScheduleFields schedule={editorSchedule} />}
                <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-bold text-slate-400">线路名称 (必填)</label>
                  <input
                    type="text"
                    placeholder="如：923路"
                    value={submitLineName}
                    onChange={e => setSubmitLineName(e.target.value)}
                    className="px-3 py-2.5 bg-slate-800 text-white rounded-xl border border-slate-700 outline-none focus:border-emerald-500 text-xs font-bold placeholder:text-slate-500 w-full"
                  />
                </div>

                {editorPage && <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-bold text-slate-400">备注（可选，最多 30 字）</label>
                  <input
                    type="text"
                    maxLength={30}
                    placeholder="仅显示在工作区草稿上"
                    value={submitLineNote}
                    onChange={event => setSubmitLineNote(event.target.value)}
                    className="px-3 py-1.5 bg-slate-800 text-white rounded-xl border border-slate-700 outline-none focus:border-emerald-500 text-[11px] font-bold placeholder:text-slate-500 w-full"
                  />
                </div>}

                <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-bold text-slate-400">{editorPage ? '变更理由（可选）' : '数据来源（可选）'}</label>
                  <textarea
                    placeholder="例如：运营公告链接、生效日期或线路变更说明"
                    value={submitDataSourceText}
                    onChange={e => setSubmitDataSourceText(e.target.value)}
                    className="px-3 py-1.5 bg-slate-800 text-white rounded-xl border border-slate-700 outline-none focus:border-emerald-500 text-[11px] font-bold placeholder:text-slate-500 w-full h-12 resize-none"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-[10px] font-bold text-slate-400 flex items-center justify-between">
                    <span>上传公告或站牌照片（可选）</span>
                    {submitDataSourceImages.length > 0 && (
                      <button 
                        type="button" 
                        onClick={() => setSubmitDataSourceImages([])}
                        className="text-[9px] text-m3-error hover:opacity-80 font-bold"
                      >
                        清除所有图片 ({submitDataSourceImages.length}/5)
                      </button>
                    )}
                  </label>

                  {/* Grid of uploaded image previews */}
                  {submitDataSourceImages.length > 0 && (
                    <div className="grid grid-cols-5 gap-1.5 mb-1.5">
                      {submitDataSourceImages.map((imgBase64, idx) => (
                        <div key={idx} className="relative aspect-square rounded-lg overflow-hidden border border-slate-700 bg-slate-900 group">
                          <img 
                            src={imgBase64} 
                            alt={`Preview ${idx + 1}`} 
                            className="w-full h-full object-cover"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              setSubmitDataSourceImages(prev => prev.filter((_, i) => i !== idx));
                            }}
                            className="absolute top-1 right-1 p-0.5 bg-m3-error hover:opacity-90 rounded-full text-white cursor-pointer shadow-md transition"
                            title="删除图片"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      id="data-source-image-file"
                      className="hidden"
                      onChange={async (e) => {
                        const files = Array.from(e.target.files || []);
                        if (files.length > 0) {
                          const newTotal = submitDataSourceImages.length + files.length;
                          if (newTotal > 5) {
                            alert(`本次最多只能上传5张图片（当前已添加${submitDataSourceImages.length}张，您又选择了${files.length}张）`);
                          }
                          const sliceCount = Math.max(0, 5 - submitDataSourceImages.length);
                          const allowedFiles = files.slice(0, sliceCount);

                          try {
                            setLoading(true);
                            const promises = allowedFiles.map(file => compressImageToBase64(file as File));
                            const compressedList = await Promise.all(promises);
                            setSubmitDataSourceImages(prev => [...prev, ...compressedList]);
                            setLoading(false);
                          } catch (err) {
                            setLoading(false);
                            alert('图片文件读取失败，请检查文件类型。');
                          }
                        }
                      }}
                    />
                    <label
                      htmlFor="data-source-image-file"
                      className="flex-1 px-3 py-2 bg-slate-800 hover:bg-slate-750 text-slate-300 border border-slate-700 border-dashed rounded-xl text-center text-[10px] font-bold transition flex items-center justify-center gap-1 cursor-pointer"
                    >
                      添加图片 (已添加 {submitDataSourceImages.length} / 5)
                    </label>
                  </div>
                  <span className="text-[9px] text-slate-500 leading-tight">
                    可附运营公告或站牌照片，方便审核员核实。
                  </span>
                </div>
              </div>

              <div className="flex justify-end gap-3 mt-2">
                <button
                  onClick={() => {
                    restoreEditorInfo.current?.();
                    restoreEditorInfo.current = null;
                    setShowSubmitModal(false);
                  }}
                  className="px-4 py-2 border border-slate-700 rounded-xl hover:bg-slate-800 text-xs text-slate-300 font-bold"
                >
                  取消
                </button>
                <button
                  onClick={saveWorkspaceInfo}
                  className="px-5 py-2 rounded-xl bg-emerald-600 border border-emerald-500 hover:bg-emerald-500 text-xs text-white font-black shadow-lg shadow-emerald-500/15"
                >
                  保存
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

        {/* Use Drawing Guidelines Tips Notice Modal */}
        {showDrawNotice && createPortal(
          <div className="fixed inset-0 z-[210] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-md pointer-events-auto">
            <div className={`bg-slate-900 border border-slate-700 p-6 md:p-8 rounded-[2.5rem] shadow-2xl w-full max-w-sm md:max-w-md flex flex-col gap-5 text-white animate-in fade-in duration-200 max-h-[85dvh] overflow-y-auto ${editorPage ? 'route-editor-dialog' : ''}`}>
              <div className="flex items-center gap-3 border-b border-slate-800 pb-3">
                <Info className="w-5 h-5 text-emerald-400 shrink-0" />
                <h3 className="text-base font-black tracking-tight text-slate-100">使用绘制功能提示</h3>
              </div>

              <div className="flex flex-col gap-4 text-xs font-medium text-slate-300 leading-relaxed">
                <div className="flex gap-2.5">
                  <span className="flex items-center justify-center w-5 h-5 rounded-full bg-slate-800 text-slate-400 shrink-0 font-bold text-[10px]">1</span>
                  <p>请规范绘制，不得绘制违法、违规的不良信息，否则审核将不予通过并追究责任。</p>
                </div>
                <div className="flex gap-2.5">
                  <span className="flex items-center justify-center w-5 h-5 rounded-full bg-slate-800 text-slate-400 shrink-0 font-bold text-[10px]">2</span>
                  <p>请勿短期内恶意大量绘制无效线路，否则用户将被禁止使用该功能。</p>
                </div>
                <div className="flex gap-2.5">
                  <span className="flex items-center justify-center w-5 h-5 rounded-full bg-slate-800 text-slate-400 shrink-0 font-bold text-[10px]">3</span>
                  <p>该功能当前为测试功能，若您遇到使用上的问题，可通过微信公众号<strong className="text-emerald-400 font-black">“巴士线路图”</strong>进行反馈。</p>
                </div>
              </div>

              <div className="flex justify-end gap-3 border-t border-slate-800 pt-4 mt-1">
                <button
                  type="button"
                  disabled={noticeCountdown > 0}
                  onClick={() => {
                    setShowDrawNotice(false);
                    localStorage.setItem('has_seen_draw_notice', 'true');
                  }}
                  className={`px-6 py-2.5 rounded-xl text-xs font-black transition-all w-full text-center flex items-center justify-center gap-2 select-none
                    ${noticeCountdown > 0 
                      ? 'bg-slate-800 border border-slate-700 text-slate-500 cursor-not-allowed' 
                      : 'bg-emerald-600 border border-emerald-500 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-500/15 active:scale-95'}`}
                >
                  {noticeCountdown > 0 ? `了解并同意 (${noticeCountdown}s)` : '了解并进入'}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

        {/* Admin Login Modal Overlay Trigger */}
        {showAdminLogin && (
          <div className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/30 backdrop-blur-sm pointer-events-auto">
            <div className="bg-slate-900 border border-slate-700 p-6 rounded-3xl shadow-2xl w-full max-w-xs flex flex-col gap-4 text-white">
              <h3 className="text-sm font-black tracking-tight text-center">输入密码</h3>
              <input
                type="password"
                placeholder="密码"
                value={adminPassword}
                onChange={e => setAdminPassword(e.target.value)}
                className="px-4 py-2.5 bg-slate-800 text-white rounded-xl border border-slate-700 outline-none focus:border-blue-500 text-xs font-bold"
                onKeyDown={e => e.key === 'Enter' && handleAdminLoginVerify()}
              />
              <div className="flex justify-end gap-3 mt-1">
                <button
                  type="button"
                  onClick={() => {
                    setShowAdminLogin(false);
                    setAdminPassword('');
                  }}
                  className="px-4 py-2 border border-slate-700 rounded-xl hover:bg-slate-800 text-xs text-slate-300 font-bold"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleAdminLoginVerify}
                  className="px-5 py-2 rounded-xl bg-blue-600 border border-blue-500 hover:bg-blue-500 text-xs text-white font-black"
                >
                  确定
                </button>
              </div>
            </div>
          </div>
        )}

        <WechatAccountLink
          account={gameAccount}
          accessToken={gameAccessToken}
          authLoading={gameAuthLoading}
          hideTrigger={isAnswering || editorPage || Boolean(exploreCity)}
          triggerClassName="hidden md:block"
          notificationsEnabled={routeEditorEnabled && !editorPage}
          open={showSettings}
          tab={settingsTab}
          onTabChange={setSettingsTab}
          onOpen={() => { setSettingsTab('profile'); setShowSettings(true); }}
          onClose={() => setShowSettings(false)}
          onSignedIn={(account, accessToken) => {
            setGameAccount(account);
            setGameAccessToken(accessToken);
            setGameAuthLoading(false);
          }}
          onLogout={() => {
            setEditorDrafts([]);
            setStationDrafts([]);
            setWorkspaceOrder([]);
            setEditorSubmitNotice('');
            setGameAccessToken('');
            setGameAccount(null);
            setGameAuthLoading(false);
          }}
        >
                      <div className="flex flex-col items-center justify-center min-h-full py-2 gap-4 bg-m3-surface select-none">
                        <div className="w-18 h-18 bg-m3-surface-container border border-m3-outline-variant/35 rounded-3xl flex items-center justify-center shadow-lg mb-1 transition-all hover:scale-105 hover:rotate-2 duration-300">
                           <svg width="36" height="36" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                            <path d="M4 17H20" stroke="#3B6B91" strokeWidth="2.5" strokeLinecap="round" fill="none" />
                            <path d="M17 4V20" stroke="#3B6B91" strokeWidth="2.5" strokeLinecap="round" fill="none" />
                            <path d="M8 20V13L13 8H22" stroke="#3B6B91" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
                          </svg>
                        </div>
                        <h3 className="text-lg font-black text-slate-800 tracking-tight">{t('title')}</h3>
                        <div className="px-3 py-1 bg-m3-primary-container rounded-full border border-m3-outline/5 select-none font-sans">
                           <span className="text-[9px] font-black text-m3-on-primary-container tracking-widest uppercase">busline 5.5</span>
                        </div>
                        <div className="flex flex-col items-center mt-2 gap-3">
                           <span 
                             onClick={handleFooterClick}
                             className="text-[11px] font-extrabold text-slate-505 cursor-pointer hover:text-m3-primary transition-colors select-none"
                           >
                             @TsFeng
                           </span>
                           <div className="flex items-center gap-2.5">
                             <button 
                               type="button"
                               onClick={() => setShowQQGroup(true)} 
                               className="w-8 h-8 flex items-center justify-center rounded-xl bg-[#1EBAFC] text-white hover:bg-[#0FA8E8] transition-all shadow-sm hover:scale-110 active:scale-95 cursor-pointer border border-[#0FA8E8]/25"
                               title="加入 QQ 群"
                             >
                                <QQIcon className="w-5 h-5" />
                             </button>
                             <a href="https://space.bilibili.com/24964342" target="_blank" rel="noreferrer" className="w-8 h-8 flex items-center justify-center rounded-xl bg-[#fb7299] text-white hover:bg-[#ff8eb3] transition-all shadow-sm border border-[#ff8eb3]/20 hover:scale-110 active:scale-95">
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M17.813 4.653h.854c1.51.054 2.769.578 3.773 1.574 1.004.995 1.524 2.249 1.56 3.76v7.36c-.036 1.51-.556 2.769-1.56 3.773s-2.262 1.524-3.773 1.56H5.333c-1.51-.036-2.769-.556-3.773-1.56S.036 18.858 0 17.347v-7.36c.036-1.511.556-2.765 1.56-3.76 1.004-.996 2.262-1.52 3.773-1.574h.774l-1.174-1.12a1.234 1.234 0 0 1-.373-.906c0-.356.124-.658.373-.907l.027-.027c.267-.249.573-.373.92-.373.347 0 .653.124.92.373L9.653 4.44c.071.071.134.142.187.213h4.267a.836.836 0 0 1 .16-.213l2.853-2.747c.267-.249.573-.373.92-.373.347 0 .662.151.929.4.267.249.391.551.391.907 0 .355-.124.657-.373.906zM5.333 7.24c-.746.018-1.373.276-1.88.773-.506.498-.769 1.13-.786 1.894v7.52c.017.764.28 1.395.786 1.893.507.498 1.134.755 1.88.773h13.334c.746-.017 1.373-.275 1.88-.773.506-.498.769-1.129.786-1.893v-7.52c-.017-.765-.28-1.396-.786-1.894-.507-.497-1.134-.755-1.88-.773zM8 11.107c.373 0 .684.124.933.373.25.249.383.569.4.96v1.173c-.017.391-.15.711-.4.96-.249.25-.56.374-.933.374s-.684-.125-.933-.374c-.25-.249-.383-.569-.4-.96V12.44c0-.373.129-.689.386-.947.258-.257.574-.386.947-.386zm8 0c.373 0 .684.124.933.373.25.249.383.569.4.96v1.173c-.017.391-.15.711-.4.96-.249.25-.56.374-.933.374s-.684-.125-.933-.374c-.25-.249-.383-.569-.4-.96V12.44c0-.373.129-.689.386-.947.258-.257.574-.386.947-.386z"/></svg>
                              </a>
                               <a href="https://github.com/tsfeng6" target="_blank" rel="noreferrer" className="w-8 h-8 flex items-center justify-center rounded-xl bg-slate-900 text-white hover:bg-black transition-all shadow-sm hover:scale-110 active:scale-95 border border-slate-800">
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"/></svg>
                              </a>
                           </div>
                           <details className="w-full rounded-xl border border-m3-outline-variant/45 px-3 py-2 text-left">
                             <summary className="cursor-pointer text-xs font-bold text-m3-primary">使用条款</summary>
                             <div className="mt-2 max-h-64 overflow-y-auto overscroll-contain">
                               <TermsDocument />
                             </div>
                           </details>
                        </div>
                      </div>
        </WechatAccountLink>


        {/* WeChat Group QR Code Modal */}
        <AnimatePresence>
          {showWeChatQR && (
            <>
              {/* Backdrop */}
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setShowWeChatQR(false)}
                className="fixed inset-0 z-[120] bg-slate-900/40 backdrop-blur-sm pointer-events-auto"
              />
              {/* Modal Container */}
              <motion.div
                initial={{ opacity: 0, scale: 0.9, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.9, y: 20 }}
                className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-[121] w-[340px] bg-m3-surface-container rounded-[2rem] shadow-2xl overflow-hidden flex flex-col pointer-events-auto border border-m3-outline-variant/30 select-none"
              >
                {/* Header info */}
                <div className="pt-6 pb-4 px-6 flex flex-col items-center justify-center relative">
                  <button
                    type="button"
                    onClick={() => setShowWeChatQR(false)}
                    className="absolute top-4 right-4 w-7.5 h-7.5 flex items-center justify-center rounded-full bg-m3-surface-container-high text-m3-outline hover:text-m3-primary hover:bg-m3-primary-container transition-all shadow-sm z-10 border border-m3-outline-variant/10"
                  >
                    <X className="w-4 h-4" />
                  </button>

                  {/* 3x3 Grid User Avatars (collage like WeChat Group Avatar) */}
                  <div className="w-14 h-14 bg-slate-200/80 rounded-xl p-1 grid grid-cols-3 gap-1 shadow-inner border border-slate-300 mb-3 select-none">
                    {Array.from({ length: 9 }).map((_, i) => {
                      const gradients = [
                        'from-rose-400 to-red-500',
                        'from-blue-400 to-indigo-500',
                        'from-emerald-400 to-teal-500',
                        'from-amber-400 to-orange-500',
                        'from-purple-400 to-fuchsia-500',
                        'from-sky-400 to-cyan-500',
                        'from-pink-400 to-rose-500',
                        'from-lime-400 to-green-500',
                        'from-violet-400 to-indigo-600',
                      ];
                      return (
                        <div 
                          key={i} 
                          className={`w-full h-full rounded bg-gradient-to-br ${gradients[i % gradients.length]} opacity-85 shadow-[0_0.5px_1px_rgba(0,0,0,0.1)]`}
                        />
                      );
                    })}
                  </div>

                  {/* Group Name */}
                  <h3 className="text-base font-bold text-slate-800 tracking-tight flex items-center gap-1.5 leading-tight select-none">
                    群聊: Busline Home
                  </h3>
                </div>

                {/* QR Code Canvas Card Area */}
                <div className="px-6 pb-6 flex flex-col items-center">
                  <div className="w-full bg-m3-surface rounded-3xl p-6 border border-m3-outline-variant/30 flex flex-col items-center shadow-md relative group">
                    {wechatQRImg ? (
                      <div className="relative w-52 h-52 flex items-center justify-center bg-white">
                        <img 
                          src={wechatQRImg} 
                          alt="WeChat Group QR Code" 
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-contain rounded-lg"
                        />
                      </div>
                    ) : (
                      /* Fallback: Beautiful simulated vector QR Code SVG with the green WeChat icon in center */
                      <div className="relative w-52 h-52 flex flex-col items-center justify-center p-3 border border-dashed border-m3-outline-variant/60 bg-m3-surface-container-low rounded-2xl select-none">
                        <svg width="120" height="120" viewBox="0 0 24 24" className="text-slate-700 opacity-80" fill="currentColor">
                          <rect x="1" y="1" width="7" height="7" fill="none" stroke="currentColor" strokeWidth="1.5" />
                          <rect x="3" y="3" width="3" height="3" />
                          <rect x="16" y="1" width="7" height="7" fill="none" stroke="currentColor" strokeWidth="1.5" />
                          <rect x="18" y="3" width="3" height="3" />
                          <rect x="1" y="16" width="7" height="7" fill="none" stroke="currentColor" strokeWidth="1.5" />
                          <rect x="3" y="18" width="3" height="3" />
                          <rect x="16" y="16" width="3" height="3" />
                          <rect x="10" y="2" width="1.5" height="1.5" />
                          <rect x="13" y="4" width="1.5" height="1.5" />
                          <rect x="10" y="7" width="1.5" height="1.5" />
                          <rect x="2" y="10" width="1.5" height="1.5" />
                          <rect x="5" y="12" width="1.5" height="1.5" />
                          <rect x="7" y="10" width="1.5" height="1.5" />
                          <rect x="10" y="11" width="1.5" height="1.5" />
                          <rect x="12" y="13" width="1.5" height="1.5" />
                          <rect x="14" y="9" width="1.5" height="1.5" />
                          <rect x="20" y="11" width="1.5" height="1.5" />
                          <rect x="22" y="13" width="1.5" height="1.5" />
                          <rect x="11" y="17" width="1.5" height="1.5" />
                          <rect x="13" y="19" width="1.5" height="1.5" />
                          <rect x="13" y="22" width="1.5" height="1.5" />
                          <rect x="9" y="20" width="1.5" height="1.5" />
                        </svg>

                        <div className="absolute inset-0 flex items-center justify-center">
                          <div className="w-10 h-10 bg-[#07c160] rounded-full border-4 border-white shadow flex items-center justify-center">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="white" className="animate-pulse">
                              <path d="M8.22 2c-3.69 0-6.68 2.45-6.68 5.48 0 1.76.98 3.33 2.5 4.39l-.65 1.94 2.22-.1.1.1a12.83 12.83 0 0 0 2.51.27c.4 0 .78-.03 1.15-.08a4.98 4.98 0 0 1-.16-1.22c0-2.61 2.37-4.73 5.3-4.73.47 0 .93.06 1.36.17l.06-.35c.19-1.92-1.57-4.14-4.88-5.32L11 2H8.22M5.7 5.16a.71.71 0 1 1 0 1.42.71.71 0 0 1 0-1.42zm4.44.03a.72.72 0 1 1 0 1.43.72.72 0 0 1 0-1.43zm6.33 4.25c-3.08 0-5.58 2.05-5.58 4.56 0 1.46.82 2.77 2.09 3.65l-.54 1.62 1.85-.92c.67.18 1.4.29 2.18.29 3.08 0 5.58-2.05 5.58-4.56S19.55 9.44 16.47 9.44m-2.12 2.33a.6.6 0 1 1 0 1.19.6.6 0 0 1 0-1.19zm3.83 0a.6.6 0 1 1 0 1.19.6.6 0 0 1 0-1.19z"/>
                            </svg>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>

        {/* QQ Group QR Code Modal */}
        <AnimatePresence>
          {showQQGroup && (
            <>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setShowQQGroup(false)}
                className="fixed inset-0 z-[120] bg-slate-900/40 backdrop-blur-sm pointer-events-auto"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.9, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.9, y: 20 }}
                className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-[121] w-[340px] max-w-[calc(100vw-2rem)] bg-m3-surface-container rounded-[2rem] shadow-2xl overflow-hidden flex flex-col pointer-events-auto border border-m3-outline-variant/30 select-none"
              >
                <div className="relative p-4">
                  <button
                    type="button"
                    onClick={() => setShowQQGroup(false)}
                    aria-label="关闭"
                    className="absolute top-3 right-3 z-10 w-8 h-8 flex items-center justify-center rounded-full bg-slate-900/70 text-white hover:bg-slate-900 transition-all shadow-sm"
                  >
                    <X className="w-4 h-4" />
                  </button>
                  <img src="/qq-group.jpg" alt="巴士线路图官方 QQ 群二维码" className="w-full rounded-2xl" />
                  <p className="mt-3 text-center text-xs font-bold text-slate-600">扫一扫二维码，加入巴士线路图官方交流群</p>
                  <p className="mt-1 text-center text-[11px] text-slate-500">群号：994247300</p>
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>

        {/* Removed duplicate UI elements */}

        {showMoreInfo && (
          <div className="hidden md:block absolute bottom-5 left-5 z-20 pointer-events-none">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="backdrop-blur-md bg-m3-surface/95 border border-m3-outline-variant/40 p-3 rounded-2xl shadow-md flex flex-col gap-2.5 pointer-events-auto min-w-[130px]"
            >
              {/* Legend Row */}
              <div className="hidden md:flex items-center justify-between px-1 select-none">
                <div className="flex items-center gap-1.5">
                  <div className="w-2 h-2 rounded-full bg-[#557EB3] shadow-sm" />
                  <span className="text-[10px] font-bold text-slate-500">1-3</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <div className="w-2 h-2 rounded-full bg-[#C29B63] shadow-sm" />
                  <span className="text-[10px] font-bold text-slate-500">4-9</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <div className="w-2 h-2 rounded-full bg-[#B56666] shadow-sm" />
                  <span className="text-[10px] font-bold text-slate-500">10+</span>
                </div>
              </div>

              {/* Separator */}
              <div className="hidden md:block h-px bg-m3-outline-variant/20 w-full" />

              {/* Stats row with pulsing indicator */}
              <div className="flex items-center justify-between px-1 select-none">
                <div className="flex gap-4">
                  <div className="flex flex-col">
                    <span className="text-sm font-black text-slate-800 leading-none">{timelineAvailable ? stats.stops : viewportStats.stops}</span>
                    <span className="text-[8px] font-bold text-slate-500 uppercase tracking-tighter mt-1">{filterTerminalOnly ? '终点站' : t('stops')}</span>
                  </div>
                  <div className="flex flex-col">
                    <span className="text-sm font-black text-slate-800 leading-none">{timelineAvailable ? stats.lines : viewportStats.lines}</span>
                    <span className="text-[8px] font-bold text-slate-500 uppercase tracking-tighter mt-1">{t('lines')}</span>
                  </div>
                </div>
                <div className="w-1.5 h-1.5 rounded-full bg-m3-primary animate-pulse shadow-[0_0_6px_var(--m3-primary)]" />
              </div>
            </motion.div>
          </div>
        )}

        <MapSelectionCard
          visible={Boolean((selectedStop || selectedSegmentLines) && !routeFamily && !plannerMapMode && !isAnswering && !stationConnectivityCard && !activeBusLine)}
          selectedStop={selectedStop} topCard={topCard} setTopCard={setTopCard} closeStopOrSegment={closeStopOrSegment}
          routeEditorEnabled={routeEditorEnabled} selectionPos={selectionPos} currentCity={currentCity} signedIn={Boolean(gameAccount)}
          openSignIn={() => { setSettingsTab('profile'); setShowSettings(true); }}
          setStationEditNotice={setStationEditNotice} setStationRename={setStationRename} selectedSegmentName={selectedSegmentName}
          cardLineGroups={cardLineGroups} t={t} isTerminalStation={isTerminalStation} selectedSegmentAddress={selectedSegmentAddress}
          addressLookup={addressLookup} lookupSelectionLocation={lookupSelectionLocation}
          clearPriorityCoverage={clearPriorityCoverage} setConnectivityToast={setConnectivityToast}
          setStationConnectivityCard={setStationConnectivityCard} stationEditNotice={stationEditNotice} setRouteFamily={setRouteFamily}
          fetchedLinesCache={fetchedLinesCache} timelineLines={timelineLines} showTimeline={showTimeline} timelineMinute={timelineMinute}
          approvedUserLines={approvedUserLines} selectBuslineSearchResult={selectBuslineSearchResult} handleManualSearch={handleManualSearch}
          onSelectPlatform={handleSelectPlatform}
        />

        {!editorPage && !plannerMapMode && !isAnswering && !stationConnectivityCard && routeFamily && <RouteFamilyWindow key={routeFamily.city + ':' + routeFamily.name}
          family={routeFamily} signedIn={Boolean(gameAccount)} onPreview={previewRouteDirection}
          renderStops={renderDirectionStops} onClose={closeRouteCards}
          onBack={routeFamily.initial || selectedStop || selectedSegmentLines ? backFromRouteFamily : undefined}
          onSignIn={() => { setRouteFamily(undefined); setSettingsTab('profile'); setShowSettings(true); }}
          onEdit={routeEditorEnabled && routeFamily.city !== '全国' ? event => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
            event.preventDefault();
            enterEditor(event.currentTarget.href);
          } : undefined} />}

        {stationRename && <StationRenameDialog station={stationRename} draft={stationDraftToEdit}
          onClose={() => { setStationRename(undefined); setStationDraftToEdit(undefined); }}
          onSave={draft => {
            saveActiveWorkspace();
            setStationDrafts(drafts => drafts.some(entry => entry.localId === draft.localId)
              ? drafts.map(entry => entry.localId === draft.localId ? draft : entry) : [...drafts, draft]);
            setStationRename(undefined);
            setStationDraftToEdit(undefined);
            if (!editorPage) enterEditor();
          }} />}


        <StationCoverageCard
          visible={!plannerMapMode && !isAnswering} stationConnectivityCard={stationConnectivityCard}
          setStationConnectivityCard={setStationConnectivityCard} clearPriorityCoverage={clearPriorityCoverage}
          setConnectivityToast={setConnectivityToast} coverageBusy={coverageBusy} coverageActive={coverageActive}
          coverageStopCount={coverageStopCount} coverageRoutePlan={coverageRoutePlan} clearCoveragePathOverlay={clearCoveragePathOverlay}
          parseLineInfo={parseLineInfo} connectivityToast={connectivityToast} executeStationConnectivity={executeStationConnectivity}
          isSearching={isSearching}
        />

        <ActiveRouteCard
          visible={!editorPage && !routeFamily && !plannerMapMode && !isAnswering && !stationConnectivityCard}
          activeBusLine={activeBusLine} parseLineInfo={parseLineInfo} hasBackList={Boolean(selectedStop || selectedSegmentLines)}
          currentCity={currentCity} enterEditor={enterEditor} setTopCard={setTopCard} closeActiveLine={closeActiveLine}
          setRouteFamily={setRouteFamily} closeRouteCards={closeRouteCards} routeEditorEnabled={routeEditorEnabled}
          renderDirectionStops={renderDirectionStops}
        />

        {!editorPage && !exploreCity && !isAnswering && !isDrawingMode && (
          <div ref={mapOrbRef} className={`fixed bottom-[calc(var(--busline-dock-clearance)+1.75rem)] md:bottom-6 right-4 md:right-6 z-30 flex flex-col items-end gap-2.5 pointer-events-auto ${(nearbyPanel || plannerMapMode) ? 'hidden md:flex' : ''}`}>
            {/* QQ 群圆球 */}
            <button
              type="button"
              aria-label="加入 QQ 群"
              onClick={() => { setMapOrbMenu(null); setShowQQGroup(true); }}
              className="backdrop-blur-xl border border-m3-outline-variant/40 bg-m3-surface/95 text-[#1EBAFC] hover:text-[#0FA8E8] hover:bg-m3-surface-container-high w-11 h-11 sm:w-12 sm:h-12 rounded-full shadow-[0_6px_20px_rgba(28,47,39,0.15)] flex items-center justify-center transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer"
              title="加入 QQ 群"
            >
              <QQIcon className="w-5 h-5" />
            </button>

            {/* 底图样式切换圆球 */}
            <div className="relative flex items-center">
              <AnimatePresence>
                {mapOrbMenu === 'basemap' && (
                  <motion.div
                    initial={{ opacity: 0, x: 8, scale: 0.94 }}
                    animate={{ opacity: 1, x: 0, scale: 1 }}
                    exit={{ opacity: 0, x: 8, scale: 0.94 }}
                    transition={{ duration: 0.14 }}
                    className="mr-2.5 flex items-center gap-1 rounded-full border border-m3-outline-variant/45 bg-m3-surface/96 p-1 shadow-[0_10px_28px_rgba(22,39,67,0.16)] backdrop-blur-xl"
                  >
                    {([
                      { id: 'normal' as const, label: '正常底图' },
                      { id: 'satellite' as const, label: '卫星底图' },
                      { id: 'blank' as const, label: '空白底图' },
                    ]).map(option => (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => { setMapMode(option.id); setMapOrbMenu(null); }}
                        className={`whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                          mapMode === option.id
                            ? 'bg-m3-primary text-m3-on-primary shadow-xs'
                            : 'text-slate-600 hover:bg-m3-surface-container-high hover:text-slate-900'
                        }`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
              <button
                type="button"
                aria-label="切换底图样式"
                aria-expanded={mapOrbMenu === 'basemap'}
                onClick={() => setMapOrbMenu(prev => prev === 'basemap' ? null : 'basemap')}
                className={`backdrop-blur-xl border w-11 h-11 sm:w-12 sm:h-12 rounded-full shadow-[0_6px_20px_rgba(28,47,39,0.15)] flex items-center justify-center transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer ${
                  mapOrbMenu === 'basemap' || mapMode !== 'normal'
                    ? 'border-m3-primary/50 bg-m3-primary-container text-m3-primary'
                    : 'border-m3-outline-variant/40 bg-m3-surface/95 text-slate-700 hover:text-m3-primary hover:bg-m3-surface-container-high'
                }`}
                title={`底图样式：${mapMode === 'normal' ? '正常底图' : mapMode === 'satellite' ? '卫星底图' : '空白底图'}`}
              >
                <Layers className="w-5 h-5" />
              </button>
            </div>

            {/* 站点显示切换圆球 */}
            <div className="relative flex items-center">
              <AnimatePresence>
                {mapOrbMenu === 'station' && (
                  <motion.div
                    initial={{ opacity: 0, x: 8, scale: 0.94 }}
                    animate={{ opacity: 1, x: 0, scale: 1 }}
                    exit={{ opacity: 0, x: 8, scale: 0.94 }}
                    transition={{ duration: 0.14 }}
                    className="mr-2.5 flex max-w-[calc(100vw-5rem)] flex-wrap justify-center items-center gap-0.5 rounded-3xl border border-m3-outline-variant/45 bg-m3-surface/96 p-1 shadow-[0_10px_28px_rgba(22,39,67,0.16)] backdrop-blur-xl"
                  >
                    {([
                      { id: 'detail' as const, label: '详细数据' },
                      { id: 'all' as const, label: '精简数据' },
                      { id: 'terminal' as const, label: '仅终点站' },
                      { id: 'none' as const, label: '不显示' },
                    ]).map(option => (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => { setStationMode(option.id); setMapOrbMenu(null); }}
                        className={`whitespace-nowrap rounded-full px-1.5 sm:px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                          stationMode === option.id
                            ? 'bg-m3-primary text-m3-on-primary shadow-xs'
                            : 'text-slate-600 hover:bg-m3-surface-container-high hover:text-slate-900'
                        }`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
              <button
                type="button"
                aria-label="切换站点显示"
                aria-expanded={mapOrbMenu === 'station'}
                onClick={() => setMapOrbMenu(prev => prev === 'station' ? null : 'station')}
                className={`backdrop-blur-xl border w-11 h-11 sm:w-12 sm:h-12 rounded-full shadow-[0_6px_20px_rgba(28,47,39,0.15)] flex items-center justify-center transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer ${
                  mapOrbMenu === 'station' || stationMode !== 'detail'
                    ? 'border-m3-primary/50 bg-m3-primary-container text-m3-primary'
                    : 'border-m3-outline-variant/40 bg-m3-surface/95 text-slate-700 hover:text-m3-primary hover:bg-m3-surface-container-high'
                }`}
                title={`站点显示：${stationMode === 'detail' ? '详细数据' : stationMode === 'all' ? '精简数据' : stationMode === 'terminal' ? '仅终点站' : '不显示'}`}
              >
                <MapPin className="w-5 h-5" />
              </button>
            </div>

            {/* 定位当前位置圆球 */}
            <button
              type="button"
              onClick={handleLocate}
              className="backdrop-blur-xl border border-m3-outline-variant/40 bg-m3-surface/95 text-slate-700 hover:text-m3-primary hover:bg-m3-surface-container-high w-11 h-11 sm:w-12 sm:h-12 rounded-full shadow-[0_6px_20px_rgba(28,47,39,0.15)] flex items-center justify-center transition-all duration-200 hover:scale-105 active:scale-95 group cursor-pointer"
              title="定位当前位置"
            >
              <Navigation className="w-5 h-5 transition-transform group-hover:scale-110 text-m3-primary fill-current" />
            </button>
          </div>
        )}

        <AnimatePresence>
          {showVersionUpdate && (
            <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/20 backdrop-blur-sm pointer-events-auto">
              <motion.div role="dialog" aria-modal="true" aria-labelledby="version-update-title"
                initial={{ opacity: 0, y: 16, scale: 0.94 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.94 }}
                transition={{ type: 'spring', damping: 24, stiffness: 240 }}
                className="w-[360px] max-w-full bg-m3-surface border border-m3-outline-variant/40 rounded-[28px] shadow-2xl p-7 text-center">
                <div className="mx-auto mb-4 w-14 h-14 rounded-2xl bg-m3-primary-container text-m3-primary flex items-center justify-center"><Check className="w-7 h-7" /></div>
                <h2 id="version-update-title" className="text-lg font-black text-m3-on-primary-container">版本已更新至 {APP_VERSION}</h2>
                <button type="button" autoFocus onClick={() => {
                  localStorage.setItem(APP_LAST_VERSION_KEY, APP_VERSION);
                  setShowVersionUpdate(false);
                }} className="w-full mt-6 py-3 rounded-full bg-m3-primary text-white text-sm font-bold hover:opacity-95 active:scale-95 transition-all">进入主页</button>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

      </main>

      {!editorPage && !exploreCity && !isAnswering && showMoreInfo && <footer className="fixed bottom-[var(--busline-dock-clearance)] right-4 md:bottom-6 md:right-[82px] z-20 pointer-events-none flex flex-col items-end gap-1.5">
        {showMoreInfo && (
          <div className="hidden md:flex backdrop-blur-xl bg-white/70 border border-white/50 p-1 px-4 rounded-xl shadow-xl items-center gap-2 pointer-events-auto h-[44px]">
            <div className="py-2 flex items-center gap-3 text-slate-500">
              <span className="text-[10px] font-black uppercase tracking-widest opacity-60">{t('level')}</span>
              <span className="text-sm font-black text-slate-700 leading-none">{zoomLevel.toFixed(1)}</span>
              <div className="flex gap-1">
                {[1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className={`w-1 h-1 rounded-full transition-all ${
                    (zoomLevel - 13) * 2 >= i ? 'bg-blue-500' : 'bg-slate-200'
                  }`} />
                ))}
              </div>
            </div>
          </div>
        )}
      </footer>}


    </div>
  );
  const launchSelectedGame = () => {
    if (gameDivision === 'contest') {
      startMinigame(contest.game, contest.scope, contest.scope, true);
    } else {
      startMinigame(simulationMode, gameCity);
    }
  };
  const lobby: GameViewProps['lobby'] = {
    division: gameDivision,
    onDivision: next => { setGameDivision(next); setGameDataError(''); },
    regionId: contestRegion,
    onRegion: setContestRegion,
    contest,
    onContest: next => { if (next.id !== contest.id) { setContest(next); setContestTags([]); } setGameDataError(''); },
    tags: gameDivision === 'contest' ? contestTags : simulationTags,
    onTags: gameDivision === 'contest' ? setContestTags : setSimulationTags,
    mode: simulationMode,
    onMode: next => { setSimulationMode(next); setSimulationTags([]); setGameDataError(''); },
    bestScore: bestRecords[simulationKey] ?? 0,
    province: gameProvince,
    provinces: gameProvinces,
    onProvince: setGameProvince,
    city: gameCity,
    cities: gameCities.map(city => city.city),
    onCity: setGameCity,
    countyProvince: gameCountyProvince,
    countyProvinces,
    onCountyProvince: setGameCountyProvince,
    catalog: gameCatalog,
    catalogLoading: gameCatalogLoading,
    catalogAvailable: !!gameCatalog.length,
    error: gameDataError || ((gameDivision === 'simulation' || contest.game === 'county') ? gameCatalogError : ''),
    accountName: gameAccount?.displayName,
    accountLoading: gameAuthLoading,
    accountEnabled: gameAccountEnabled,
    boardRevision: contestBoardRevision,
    onAccount: () => { setSettingsTab('profile'); setShowSettings(true); },
    onStart: launchSelectedGame,
    reviewCount: gameHistory.length,
    onReview: startMinigameReview,
  };
  return <GameView {...{
    lobby, mapInstance, containerRef, gameAnswerPanelRef, currentGameQuestionRef, gameState, isAnswering, gameDrawing: localGameDrawing,
    amapGameDrawing, gameQuestionNum, gameLoading, contestResultLocked, returnToMinigameMenu,
    gameLaunchAnimation, contestTimeLeft, contestStarted: contestDeadlineRef.current !== null, gameQuestionData, gameMode, gameTimeLeft, gameScore,
    confirmQuitGame, setConfirmQuitGame, isAdminVerified, isContest: Boolean(activeContestRef.current), adminQuizAnswer, setAdminQuizAnswer,
    handleGameHint, gameFeedback, gameHints, gameHint, gameHintLimit: gameRulesRef.current?.hintLimit ?? 7, handleMinigameSubmit, gameUserInput,
    setGameUserInput, retryQuestion: () => generateQuestion(gameMode!, gameCity, gameQuestionNum), gameTimedOut, gameElapsedMs, gameHistory, playedContestTags, gameAuthMessage,
    contestSubmissionFailed, saveContestResult, startMinigameReview, reviewIndex, reviewNetworkStatus,
    reviewHoveredStop, setReviewAutoPlay, restoreMapAfterMinigame, setGameState, setReviewIndex, reviewAutoPlay,
    setReviewShowBasemap, reviewShowBasemap, setReviewShowStops, reviewShowStops, gameAccount, gameAccessToken,
    gameAuthLoading, gameDataError, showSettings, setShowSettings, setGameAccount, setGameAccessToken, setGameAuthLoading,
  }} />;
}
