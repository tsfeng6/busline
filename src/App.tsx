import { DepartureTimeFields, newServicePlan, ServiceCalendarFields } from './components/ServiceCalendarFields';
import { normalizeServiceCalendar, type ServiceCalendarDraft, type ServicePlanDraft } from './utils/routeServiceCalendar';
import { createWorkspaceBranch, nextWorkspaceBranchNumber, workspaceBranchBase } from './utils/workspaceBranch';
import { normalizeRouteDepartures } from './utils/routeDepartures';
import { orientPublishedRoute } from './utils/routeDirectionOrder';
import { TermsDocument } from './components/TermsDocument';
import type { Contribution } from './utils/contributionAgreement';
import { findMapCity, loadMapCityBoundaries } from './utils/mapCityBoundaries';
import { createPortal } from 'react-dom';
import type { RankedPuzzle } from './utils/rankedGame';
import { isGameAnswerCorrect } from './utils/gameAnswers';
import {NearbyRoutes,type NearbyState} from './components/NearbyRoutes';
import { loadNearbyTransitTiles } from './utils/nearbyTransitTiles';
import {loadPublishedCities,loadGameCity,loadGameCityImage} from './utils/publishedTransit';
import type { CityDataset } from './utils/cityDataset';
import {COUNTY_GAME_RADIUS_METERS, type GameMode, type OfflineQuestion} from './utils/offlineGame';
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
import { lazyTimelineRoute } from './utils/lazyTimelineRoute';
import { lazyStopMarker, viewportStopMarkers, syncLazyMarkers, clearStopMarkerGroup } from './utils/lazyStopMarker';
import { RouteRenderIndex, offsetRoutePath, type RenderRoute } from './utils/routeRenderIndex';
import { RouteEditPanel, type DraftPreview, type EditorTab, type RouteComparison } from './components/RouteEditPanel';
import { routeEditRequest, submitRouteEdit, type EditableLine, type EditorDraft, type RouteDirection } from './utils/routeEditClient';
import { CityDataPanel } from './components/CityDataPanel';
import { gatewayBase, sharedCityDataEnabled } from './utils/sharedCityClient';
import { lineBaseIdentity, matchesReturnedLine, routeFamilyIdentity } from './utils/lineIdentity';
import { expandSavedStationCoverage, extractCoverageStops, findCoveragePath, segmentGridKeys, type CoveragePathLeg, type CoverageReachableStop, type StationCoverageDepth } from './utils/stationCoverage';
import { stationGroupRadius, stopNameKey } from './utils/stopIdentity';
import type { StationToRename } from './utils/stationRename';
import { StationRenameDialog } from './components/StationRenameDialog';
import { joinLineSegments } from './utils/mapPerformance';
import { searchBuslineData, type BuslineSearchResult } from './utils/buslineSearch';
import { BusPlanner } from './components/BusPlanner';
import { pickPlannerMapSelection } from './utils/plannerMapSelection';
import { isLocalBusLine, plannerTransferMarkers, type BusPlan, type PlannerMapSelection, type PlannerPoint } from './utils/busPlanner';
import { TimelineBar } from './components/TimelineBar';
import { isLineOperating, updateTimelineVisibility, type TimelineOverlayEntry } from './utils/timeline';
import { getOperatingHours } from './utils/operatingHours';
import { OperatingHours } from './components/OperatingHours';
import { RouteSourceBadge } from './components/RouteSourceBadge';
import { compressImageToBase64 } from './utils/compressImageToBase64';
import { RouteFamilyWindow, type RouteFamily } from './components/RouteFamilyWindow';
import { directionKey, directionLabel, useRouteDirections } from './components/useRouteDirections';
import { FeedbackModal } from './components/FeedbackModal';
import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import AMapLoader from '@amap/amap-jsapi-loader';
import { BusStop, BusLine, LineSegment } from './types';
import {
  APP_LINE_CACHE_ENABLED_KEY,
  LineCacheStats,
  checkAndPurgeIfMonthChanged,
  clearAllLineCache,
  getLineCacheStats,
  saveLinesToCache,
} from './utils/lineCache';
import { Bus, Map as MapIcon, ZoomIn, Info, Loader2, List, X, Plus, Minus, Search, Camera, Eye, EyeOff, Navigation, Paintbrush, ClipboardCheck, Database, Trash2, Edit3, Undo, Redo, MapPin, Check, LogOut, Magnet, GitCommit, BoxSelect, ImagePlus, RefreshCw, AlertTriangle, Flag, Satellite, Zap, Gamepad2, GripVertical, Trophy, Sparkles, Clock, Route, Shield, RotateCcw, History, ChevronLeft, ChevronRight, ChevronDown, ChevronUp, Play, Pause, Settings, Scissors, MousePointer2, Layers, UserRound, MessageSquarePlus } from 'lucide-react';
import {
  canConnectNodes,
  clearStopAtNode,
  cutBetweenNodes,
  drawingTerminalTailEdges,
  findStopMoveDestination,
  graphFromBusLine,
  insertStopOnDrawingEdge,
  moveStopOnDrawingEdge,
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
import { getGameHint, isGameHintComplete } from './utils/gameHint';
import { getContestTotalTime, formatGameTime } from './utils/gameTimer';
import { establishGameSession, gameAccountEnabled, getGameAccount, submitContestResult, type GameAccount } from './utils/gameAccount';
import { getWechatRegistrationToken, WechatAccountLink } from './components/WechatAccountLink';
import { QQIcon } from './components/QQIcon';
import { GameLobby, type ContestRegionId } from './components/GameLobby';
import { RankedGameDrawing } from './components/RankedGameDrawing';
import { contests, gameNames, contestTagGroups, contestRules, contestPrompts, type ContestRules } from './utils/contestRules';
import { createSimulationQuestion } from './utils/simulationQuestion';
import { drawContestQuestion } from './utils/contestDrawing';
import { contestRouteColors } from './utils/contestRouteColors';
import { contestRouteEndpoints, fullContestRouteName } from './utils/contestRouteName';
import { mountContestMap } from './utils/contestMap';
import { createNetworkContestQuestion } from './utils/contestQuestions';

const isFirebaseEnabled = () => true;

const submitLineToFirebase = async (data: any) => {
  const response = await fetch(`${API_BASE_URL}/api/submissions/submit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!response.ok) throw new Error('Submission failed');
  return response.json();
};

const fetchApprovedLinesFromFirebase = async () => {
  const response = await fetch(`${API_BASE_URL}/api/submissions/approved`);
  if (!response.ok) throw new Error('Failed to fetch approved lines');
  return response.json();
};

const checkSubmissionStatusFromFirebase = async (ids: string[]) => {
  const response = await fetch(`${API_BASE_URL}/api/submissions/status?ids=${ids.join(',')}`);
  if (!response.ok) return {};
  return response.json();
};

const getPendingSubmissionsFromFirebase = async (adminSession?: string) => {
  const response = await fetch(`${API_BASE_URL}/api/admin/pending`, {
    headers: { 'x-admin-session': adminSession || '' }
  });
  if (!response.ok) throw new Error('Failed to fetch pending lines (Unauthorized)');
  return response.json();
};

const updateSubmissionStatusInFirebase = async (id: string, status: string, rejectReason?: string, adminSession?: string) => {
  const endpoint = status === 'approved' ? '/api/admin/approve' : '/api/admin/reject';
  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    method: 'POST',
    headers: { 
      'Content-Type': 'application/json',
      'x-admin-session': adminSession || ''
    },
    body: JSON.stringify({ id, rejectReason }),
  });
  if (!response.ok) throw new Error('Failed to update status (Unauthorized)');
  return response.json();
};

const editApprovedLineInFirebase = async (id: string, name: string, adminSession?: string) => {
  const response = await fetch(`${API_BASE_URL}/api/admin/edit-approved`, {
    method: 'POST',
    headers: { 
      'Content-Type': 'application/json',
      'x-admin-session': adminSession || ''
    },
    body: JSON.stringify({ id, name }),
  });
  if (!response.ok) throw new Error('Failed to edit approved line (Unauthorized)');
  return response.json();
};

const deleteApprovedLineInFirebase = async (id: string, adminSession?: string) => {
  const response = await fetch(`${API_BASE_URL}/api/admin/delete-approved`, {
    method: 'POST',
    headers: { 
      'Content-Type': 'application/json',
      'x-admin-session': adminSession || ''
    },
    body: JSON.stringify({ id }),
  });
  if (!response.ok) throw new Error('Failed to delete approved line (Unauthorized)');
  return response.json();
};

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
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';
const ADMIN_GATEWAY_URL = (import.meta.env.VITE_GAME_GATEWAY_URL || import.meta.env.VITE_CITY_UPDATE_GATEWAY_URL || API_BASE_URL || '').replace(/\/$/, '');
const cocomapGateway = gatewayBase || ADMIN_GATEWAY_URL;
const getSavedCocomapKey = () => {
  try { return readCocomapKey(typeof window === 'undefined' ? undefined : window.localStorage); }
  catch { return ''; }
};
const savedCocomapKey = getSavedCocomapKey();
const cocomapServices = savedCocomapKey ? createCocomapSearchServices(cocomapGateway, savedCocomapKey) : null;
const amapSearch = (AMap: any) => cocomapServices ?? AMap;

const APP_VERSION = '5.5';
const APP_LAST_VERSION_KEY = 'app_last_visited_version';

const compareVersions = (v1: string, v2: string): number => {
  const p1 = v1.split('.').map((n) => parseInt(n, 10) || 0);
  const p2 = v2.split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(p1.length, p2.length);
  for (let i = 0; i < len; i++) {
    const a = p1[i] || 0;
    const b = p2[i] || 0;
    if (a > b) return 1;
    if (a < b) return -1;
  }
  return 0;
};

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

const isValidBusLineName = (s: string): boolean => {
  if (!s || s.length === 0 || s.length > 20) return false;
  const clean = s.trim();
  const badSubstrings = ['附近', '交叉口', '靠近', '沿线', '胡同', '街道', '路口', '政府', '医院', '学校', '公寓', '小区', '公园', '中心', '大厦', '大路', '公路', '国道', '省道', '高速'];
  if (badSubstrings.some(b => clean.includes(b))) {
    return false;
  }
  const hasDigit = /\d+/.test(clean);
  const hasLetter = /[A-Za-z]+/.test(clean);
  const busKeywords = /路|线|专线|临线|支线|区间|快线|快速|捷运|直达|通勤|班车|穿梭|高快|夜班|快车|慢车|大巴|巴士|常规|高峰|社区|地铁|轻轨|公交/;
  return hasDigit || hasLetter || busKeywords.test(clean);
};

const getLatLng = (loc: any): [number, number] => {
  if (!loc) return [0, 0];
  if (Array.isArray(loc)) return [Number(loc[0] || 0), Number(loc[1] || 0)];
  const lng = typeof loc.getLng === 'function' ? loc.getLng() : (typeof loc.lng === 'number' ? loc.lng : parseFloat(loc.lng || 0));
  const lat = typeof loc.getLat === 'function' ? loc.getLat() : (typeof loc.lat === 'number' ? loc.lat : parseFloat(loc.lat || 0));
  return [lng || 0, lat || 0];
};

const parseDataSourceImages = (val: string | null | undefined): string[] => {
  if (!val) return [];
  const trimmed = val.trim();
  if (trimmed.startsWith('[')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return [val];
    }
  }
  return [val];
};

function roadNetworkStyle(subdued: boolean, thin: boolean) {
  return {
    strokeOpacity: subdued ? 0.22 : 0.9,
    outlineColor: subdued ? 'transparent' : '#ffffff',
    borderWeight: subdued ? 0 : thin ? 0.5 : 1.5,
  };
}

export default function App() {
  const routeEditorEnabled = import.meta.env.VITE_ROUTE_EDITOR_ENABLED === 'true';
  const isEditPath = (pathname: string) => /^\/edit(?:\/index\.html|\/)?$/.test(pathname);
  const [editorPage, setEditorPage] = useState(() => isEditPath(window.location.pathname));
  const [editorSearch, setEditorSearch] = useState(() => window.location.search);
  const editorPageRef = useRef(editorPage);
  const [editorTab, setEditorTab] = useState<EditorTab>(() =>
    new URLSearchParams(window.location.search).get('mode') === 'review' ? 'review' : 'draw');
  const [reviewComparison, setReviewComparison] = useState<RouteComparison | null>(null);
  const [reviewView, setReviewView] = useState<'both' | 'before' | 'after'>('both');
  const reviewing = editorPage && editorTab === 'review';
  const gamePage = /^\/game(?:\/index\.html|\/)?$/.test(window.location.pathname);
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
  const [gameDivision, setGameDivision] = useState<'contest' | 'simulation'>('contest');
  const [contestRegion, setContestRegion] = useState<ContestRegionId | null>(null);
  const [contest, setContest] = useState<(typeof contests)[number]>(contests[0]);
  const [contestTags, setContestTags] = useState<string[]>([]);
  const [simulationMode, setSimulationMode] = useState<GameMode>('line');
  const [simulationTags, setSimulationTags] = useState<string[]>([]);
  useEffect(() => {
    if (gamePage) document.title = '巴士猜线';
  }, [gamePage]);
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
  const [stationEditNotice, setStationEditNotice] = useState('');
  const [stationConnectivityCard, setStationConnectivityCard] = useState<{
    stop: { name: string; city: string; location: Point };
    depth: StationCoverageDepth;
  } | null>(null);
  const coverageActiveRef = useRef(false);
  coverageActiveRef.current = Boolean(stationConnectivityCard);

  // Minigame States & Logic
  const showMinigameModal = gamePage;
  const [gameMode, setGameMode] = useState<GameMode | null>(null);
  const [gameCity, setGameCity] = useState('北京市');
  const [gameProvince, setGameProvince] = useState('北京市');
  const [gameCountyProvince, setGameCountyProvince] = useState('浙江省');
  const [gameState, setGameState] = useState<'menu' | 'playing' | 'gameover' | 'review'>('menu');
  const [gameLoading, setGameLoading] = useState(false);
  const [gameScore, setGameScore] = useState(0);
  const [gameAccount, setGameAccount] = useState<GameAccount | null>(null);
  // The literal marker means that the authenticated session is held only in
  // the HttpOnly gateway cookie, never in JavaScript-accessible storage.
  const [gameAccessToken, setGameAccessToken] = useState('');
  // Do not show a login prompt until the HttpOnly session restore has answered.
  // On slower gateways this prevents a signed-in player from briefly seeing
  // the unauthenticated state before their profile arrives.
  const [gameAuthLoading, setGameAuthLoading] = useState(gameAccountEnabled);
  const gameSessionRestoreRef = useRef<ReturnType<typeof getGameAccount> | null>(null);
  const editorLoginReturn = useRef('');
  const [gameAuthMessage, setGameAuthMessage] = useState('');
  const [gameLaunchAnimation, setGameLaunchAnimation] = useState(false);

  // Supabase's server-generated magic link returns the short-lived session in
  // the fragment. Remove it from the address bar and establish the cookie
  // before reading the profile.
  useEffect(() => {
    const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    // Supabase may normalize an allowed redirect URL to the Site URL and drop
    // its query string. The fragment is never sent to the server, so accepting
    // its access token here is safe and makes either redirect form work.
    const accessToken = fragment.get('access_token');
    const refreshToken = fragment.get('refresh_token') || undefined;
    if (!gameAccountEnabled) return;
    let cancelled = false;
    setGameAuthLoading(true);
    if (!gameSessionRestoreRef.current) {
      if (accessToken) {
        window.history.replaceState({}, '', window.location.pathname + window.location.search);
        try {
          editorLoginReturn.current = sessionStorage.getItem('busline_after_wechat_edit') || '';
          sessionStorage.removeItem('busline_after_wechat_edit');
        } catch { /* Session storage is optional. */ }
      }
      gameSessionRestoreRef.current = accessToken
        ? establishGameSession(accessToken, refreshToken)
        : getGameAccount();
    }
    const pendingProfile = gameSessionRestoreRef.current;
    const restore = async () => {
      try {
        const { account } = await pendingProfile;
        if (cancelled) return;
        if (/^\/edit\/(?:\?|$)/.test(editorLoginReturn.current)) {
          window.location.replace(editorLoginReturn.current);
          return;
        }
        setGameAccount(account);
        setGameAccessToken('cookie');
      } catch (error: any) {
        if (cancelled) return;
        if (error?.status !== 401) setGameDataError('暂时无法确认登录状态，请稍后重试。');
      } finally {
        if (!cancelled) {
          setGameAuthLoading(false);
        }
      }
    };
    void restore();
    return () => { cancelled = true; };
  }, []);
  const [isAdminVerified, setIsAdminVerified] = useState(false);
  const [gameCatalog,setGameCatalog]=useState<PublishedCity[]>([]);
  const [gameDataError,setGameDataError]=useState('');
  const [gameCatalogLoading,setGameCatalogLoading]=useState(false);
  const [gameCatalogError, setGameCatalogError] = useState('');
  const gameProvinces=[...new Set(gameCatalog.map(item=>item.province).filter(Boolean))];
  const gameCities=gameCatalog.filter(item=>item.province===gameProvince);
  const countyProvinces=[...new Set(gameCatalog.filter(item=>item.countySeats.length).map(item=>item.province).filter(Boolean))];
  useEffect(()=>{
    if(!showMinigameModal)return;
    let cancelled=false;setGameCatalogLoading(true);setGameCatalogError('');
    loadPublishedCities(true).then(catalog=>{if(cancelled)return;setGameCatalog(catalog);
      const provinces=[...new Set(catalog.map(item=>item.province).filter(Boolean))];
      setGameProvince(previous=>provinces.includes(previous)?previous:provinces[0]||'');
      const counties=[...new Set(catalog.filter(item=>item.countySeats.length).map(item=>item.province).filter(Boolean))];
      setGameCountyProvince(previous=>counties.includes(previous)?previous:counties[0]||'');
    }).catch(()=>{if(!cancelled)setGameCatalogError('暂时无法读取已收录城市，请刷新后重试。');}).finally(()=>{if(!cancelled)setGameCatalogLoading(false);});
    return()=>{cancelled=true;};
  },[showMinigameModal]);
  useEffect(()=>{if(gameCities.length&&!gameCities.some(item=>item.city===gameCity))setGameCity(gameCities[0].city);},[gameCatalog,gameProvince,gameCity]);
  const countyMaskRef=useRef<any>(null);
  const setCountyGameMask=(center?:Point,radius=COUNTY_GAME_RADIUS_METERS)=>{
    const map=mapRef.current,AMap=(window as any).AMap;
    if(countyMaskRef.current){map?.remove(countyMaskRef.current);countyMaskRef.current=null;}
    if(!center||!map||!AMap?.Polygon)return;
    const outer=[[60,-5],[150,-5],[150,65],[60,65],[60,-5]];
    const polygon=new AMap.Polygon({path:[outer,radiusRing(center,radius).reverse()],fillColor:'#F9F7E9',fillOpacity:1,strokeWeight:0,strokeOpacity:0,zIndex:950,bubble:true});
    map.add(polygon);countyMaskRef.current=polygon;
  };

  const [gameTimeLeft, setGameTimeLeft] = useState<number | null>(null);
  const [contestTimeLeft, setContestTimeLeft] = useState<number | null>(null);
  const [gameTimedOut, setGameTimedOut] = useState(false);
  const gameTimeRemainingMsRef = useRef<number | null>(null);
  const gameDeadlineRef = useRef<number | null>(null);
  const contestDeadlineRef = useRef<number | null>(null);
  const gameTimedOutRef = useRef(false);
  const questionShownAtRef = useRef<number | null>(null);
  const [gameElapsedMs, setGameElapsedMs] = useState(0);
  const [playedContestTags, setPlayedContestTags] = useState<ReturnType<typeof contestTagGroups>[number]['tags']>([]);
  const totalTimeLimitRef = useRef<number | null>(null);
  const recordQuestionTime = useCallback((submittedAt: number, deadline: number | null) => {
    const shownAt = questionShownAtRef.current;
    questionShownAtRef.current = null;
    const contestDeadline = contestDeadlineRef.current;
    if (contestDeadline !== null && totalTimeLimitRef.current !== null) {
      const endedAt = Math.min(submittedAt, deadline ?? submittedAt, contestDeadline);
      setGameElapsedMs(Math.max(0, endedAt - (contestDeadline - totalTimeLimitRef.current * 1000)));
      return;
    }
    if (shownAt === null) return;
    const elapsed = Math.max(0, Math.min(submittedAt, deadline ?? submittedAt) - shownAt);
    setGameElapsedMs(total => total + elapsed);
  }, []);
  const gameScoreRef = useRef(0);
  const [gameHints, setGameHints] = useState({ remaining: 7, usedOnQuestion: 0 });
  const gameRulesRef = useRef<ContestRules | null>(null);
  const questionAbortRef = useRef<AbortController | null>(null);
  const gameRunDataRef = useRef<{
    catalog?: PublishedCity[];
    snapshot?: { city: string; data: CityDataset };
  } | null>(null);
  const [localGameDrawing, setLocalGameDrawing] = useState<RankedPuzzle['drawing'] | null>(null);
  const [amapGameDrawing, setAmapGameDrawing] = useState<RankedPuzzle['drawing'] | null>(null);
  const gameAnswerPanelRef = useRef<HTMLDivElement>(null);
  const accessibilityContextRef = useRef<OfflineQuestion['contextPaths']>(undefined);
  const [gameHint, setGameHint] = useState<{ text: string; complete: boolean } | null>(null);
  const [adminQuizAnswer, setAdminQuizAnswer] = useState('');
  const handleGameHint = () => {
    const question = currentGameQuestionRef.current;
    if (!question || gameState !== 'playing' || gameLoading || gameFeedback
      || gameHints.remaining <= 0 || gameHint?.complete || gameTimedOutRef.current) return;
    const used = gameHints.usedOnQuestion + 1;
    if (question.mode === 'accessibility') {
      if (used === 1) {
        setLocalGameDrawing(drawContestQuestion({
          ...question, options: [], isFillIn: false, showStops: gameRulesRef.current?.showStops,
          contextPaths: accessibilityContextRef.current,
        }, question.mode));
      } else {
        setMapMode('normal');
      }
      setGameHint({ text: used === 1 ? '已显示周边线路图' : '已显示完整地图底图', complete: used === 2 });
    } else {
      setGameHint({ text: getGameHint(question.correctAnswer, used), complete: isGameHintComplete(question.correctAnswer, used) });
    }
    setGameHints({ remaining: gameHints.remaining - 1, usedOnQuestion: used });
  };
  const [gameQuestionNum, setGameQuestionNum] = useState(1);
  const [gameQuestionData, setGameQuestionData] = useState<{
    options?: string[];
    isFillIn: boolean;
    promptText: string;
  } | null>(null);
  const [gameUserInput, setGameUserInput] = useState('');
  const [gameFeedback, setGameFeedback] = useState<{ correct: boolean; msg: string } | null>(null);
  type GameHistoryItem = {
    questionNum: number;
    mode: GameMode;
    targetCity: string;
    province?: string;
    promptText: string;
    correctAnswer: string;
    userAnswer: string;
    isCorrect: boolean;
    timedOut?: boolean;
    lineInfos?: any[];
    networkPaths?: Array<[number, number][]>;
    networkStops?: OfflineQuestion['networkStops'];
    targetPoint?: { name: string; lngLat: [number, number] };
    fallbackCenter?: [number, number];
    countyWindow?: {center: Point; radius:number};
  };
  const [gameHistory, setGameHistory] = useState<GameHistoryItem[]>([]);
  type UnansweredQuestion = Omit<GameHistoryItem, 'userAnswer' | 'isCorrect' | 'timedOut'>;
  const currentGameQuestionRef = useRef<UnansweredQuestion | null>(null);
  const [reviewIndex, setReviewIndex] = useState(0);
  const [reviewShowBasemap, setReviewShowBasemap] = useState(true);
  const [reviewShowStops, setReviewShowStops] = useState(true);
  const [reviewAutoPlay, setReviewAutoPlay] = useState(false);
  const [reviewNetworkStatus, setReviewNetworkStatus] = useState('');
  const [reviewHoveredStop, setReviewHoveredStop] = useState<string | null>(null);
  const prevMapModeBeforeGameRef = useRef<'normal' | 'satellite' | 'blank' | null>(null);
  const gameSessionIdRef = useRef(0);
  const activeContestRef = useRef<{
    game: GameHistoryItem['mode']; scope: string; tags: string[]; correctCount: number; submitting: boolean; saved: boolean;
  } | null>(null);
  const contestResultLocked = gameState === 'gameover' && activeContestRef.current !== null && !activeContestRef.current.saved;
  const [contestSubmissionFailed, setContestSubmissionFailed] = useState(false);
  const [contestBoardRevision, setContestBoardRevision] = useState(0);
  const isMinigameActiveRef = useRef(false);
  const saveContestResult = useCallback(() => {
    const contest = activeContestRef.current;
    if (!contest || contest.submitting || contest.saved) return;
    contest.submitting = true;
    setContestSubmissionFailed(false);
    setGameAuthMessage('正在记录排行榜成绩…');
    void submitContestResult(contest.game, contest.scope, contest.tags, contest.correctCount, gameAccessToken)
      .then(() => {
        contest.saved = true;
        setContestBoardRevision(revision => revision + 1);
        if (activeContestRef.current === contest) setGameAuthMessage('成绩已记录到排行榜。');
      }, (error: Error) => {
        if (activeContestRef.current !== contest) return;
        setGameAuthMessage(error.message);
        setContestSubmissionFailed(true);
      }).finally(() => { contest.submitting = false; });
  }, [gameAccessToken]);

  useEffect(() => {
    if (gameState !== 'playing') gameRunDataRef.current = null;
    if (gameState === 'gameover') saveContestResult();
  }, [gameState, saveContestResult]);

  const finishGameOnTimeout = useCallback((contestExpired = false) => {
    if (gameTimedOutRef.current) return;
    const question = currentGameQuestionRef.current;
    if (!question && !contestExpired) return;
    currentGameQuestionRef.current = null;
    recordQuestionTime(Date.now(), contestExpired ? contestDeadlineRef.current : gameDeadlineRef.current);
    if (question) setGameHistory(previous => [...previous, { ...question, userAnswer: '', isCorrect: false, timedOut: true }]);
    gameTimedOutRef.current = true;
    questionAbortRef.current?.abort();
    gameTimeRemainingMsRef.current = 0;
    gameDeadlineRef.current = null;
    gameSessionIdRef.current++;
    setGameTimeLeft(0);
    if (contestExpired) setContestTimeLeft(0);
    setGameTimedOut(true);
    setGameLoading(false);
    setGameFeedback(null);
    setConfirmQuitGame(false);
    setGameState('gameover');
  }, [recordQuestionTime]);

  useEffect(() => {
    if (gameState !== 'playing' || totalTimeLimitRef.current === null || gameFeedback?.correct === false) return;
    const tick = () => {
      const deadline = contestDeadlineRef.current;
      if (deadline === null || gameTimedOutRef.current) return;
      const remaining = Math.max(0, deadline - Date.now());
      setContestTimeLeft(Math.ceil(remaining / 1000));
      if (remaining === 0) finishGameOnTimeout(true);
    };
    tick();
    const interval = window.setInterval(tick, 200);
    return () => window.clearInterval(interval);
  }, [gameState, gameFeedback?.correct, finishGameOnTimeout]);

  // Use a deadline so background-tab throttling cannot extend the challenge.
  // Loading questions pauses the clock; each new question keeps the same budget.
  useEffect(() => {
    const budget = gameTimeRemainingMsRef.current;
    if (gameState !== 'playing' || gameLoading || !gameQuestionData || budget === null || gameTimedOutRef.current) return;
    const deadline = (questionShownAtRef.current ?? Date.now()) + budget;
    gameDeadlineRef.current = deadline;
    const tick = () => {
      if (questionShownAtRef.current === null) return;
      const remaining = Math.max(0, deadline - Date.now());
      setGameTimeLeft(Math.ceil(remaining / 1000));
      if (remaining === 0) finishGameOnTimeout();
    };
    tick();
    const interval = window.setInterval(tick, 200);
    return () => {
      window.clearInterval(interval);
      gameDeadlineRef.current = null;
    };
  }, [gameState, gameLoading, gameQuestionData, finishGameOnTimeout]);

  const [confirmQuitGame, setConfirmQuitGame] = useState(false);
  const [bestRecords, setBestRecords] = useState<Record<string, number>>(() => {
    try {
      return JSON.parse(localStorage.getItem('busline_simulation_tag_records') ?? '{}') ?? {};
    } catch {
      return {};
    }
  });
  const simulationKey = JSON.stringify([
    simulationMode, simulationMode === 'county' ? gameCountyProvince : simulationMode === 'city' ? '全国' : gameCity,
    [...simulationTags].sort(),
  ]);

  const restoreMapAfterMinigame = () => {
    setCountyGameMask();
    if (prevMapModeBeforeGameRef.current) {
      setMapMode(prevMapModeBeforeGameRef.current);
      prevMapModeBeforeGameRef.current = null;
    }
    if (lineGroupRef.current) lineGroupRef.current.clearOverlays();
    if (markerGroupRef.current) clearStopMarkerGroup(markerGroupRef.current);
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

  const returnToMinigameMenu = () => {
    if (contestResultLocked) return;
    questionAbortRef.current?.abort();
    gameRunDataRef.current = null;
    currentGameQuestionRef.current = null;
    setAdminQuizAnswer('');
    setLocalGameDrawing(null);
    gameSessionIdRef.current++;
    activeContestRef.current = null;
    contestDeadlineRef.current = null;
    setGameHint(null);
    isMinigameActiveRef.current = false;
    setConfirmQuitGame(false);
    setGameState('menu');
    setGameLoading(false);
    setGameQuestionData(null);
    setGameFeedback(null);
    setGameUserInput('');
    setReviewAutoPlay(false);
    setReviewHoveredStop(null);
    restoreMapAfterMinigame();
  };

  const startMinigameReview = () => {
    if (contestResultLocked || gameHistory.length === 0) return;
    isMinigameActiveRef.current = true;
    clearMapStateForMinigame();
    if (!prevMapModeBeforeGameRef.current) {
      prevMapModeBeforeGameRef.current = mapMode;
    }
    setConfirmQuitGame(false);
    setReviewIndex(0);
    setReviewAutoPlay(false);
    setReviewHoveredStop(null);
    setGameState('review');
  };

  useEffect(() => {
    isMinigameActiveRef.current = showMinigameModal && (gameState === 'playing' || gameState === 'review');
  }, [showMinigameModal, gameState]);

  useEffect(() => {
    if (!showMinigameModal || gameState !== 'review' || !reviewAutoPlay) return;
    if (reviewIndex >= gameHistory.length - 1) {
      setReviewAutoPlay(false);
      return;
    }
    const timer = setTimeout(() => {
      setReviewIndex(idx => Math.min(gameHistory.length - 1, idx + 1));
    }, 3500);
    return () => clearTimeout(timer);
  }, [showMinigameModal, gameState, reviewAutoPlay, reviewIndex, gameHistory.length]);

  const startMinigame = (
    mode: GameMode,
    city: string,
    province?: string,
    competitive = false,
  ) => {
    if (contestResultLocked || gameLoading || (gameState === 'playing' && isMinigameActiveRef.current)) return;
    const tags = competitive ? contestTags : simulationTags;
    const rules = contestRules(mode, tags);
    const activeProv = province ?? (mode === 'county' ? gameCountyProvince : gameProvince);
    if (competitive && (!gameAccountEnabled || !gameAccount || !gameAccessToken)) {
      setSettingsTab('profile');
      setShowSettings(true);
      return;
    }
    gameSessionIdRef.current++;
    gameRunDataRef.current = {
      catalog: !gameCatalogLoading && !gameCatalogError && gameCatalog.length ? gameCatalog : undefined,
    };
    activeContestRef.current = competitive ? {
      game: mode, scope: mode === 'county' ? activeProv : mode === 'city' ? '全国' : city,
      tags: rules.tags, correctCount: 0, submitting: false, saved: false,
    } : null;
    setGameDataError('');
    setGameHint(null);
    setContestSubmissionFailed(false);
    setGameAuthMessage(competitive ? '' : '本局成绩仅保存在本机。');
    setGameLaunchAnimation(true);
    window.setTimeout(() => setGameLaunchAnimation(false), 1150);
    isMinigameActiveRef.current = true;
    if (!prevMapModeBeforeGameRef.current) prevMapModeBeforeGameRef.current = mapMode;
    clearMapStateForMinigame();
    setGameMode(mode);
    gameRulesRef.current = rules;
    setLocalGameDrawing(null);
    if (!competitive) setGameCity(city);
    const timeLimit = rules.timeLimit;
    contestDeadlineRef.current = null;
    totalTimeLimitRef.current = getContestTotalTime(mode, competitive);
    setContestTimeLeft(totalTimeLimitRef.current);
    gameTimeRemainingMsRef.current = competitive && !rules.perQuestion ? null : timeLimit * 1000;
    gameDeadlineRef.current = null;
    gameTimedOutRef.current = false;
    setGameTimedOut(false);
    setGameTimeLeft(gameTimeRemainingMsRef.current === null ? null : timeLimit);
    setGameState('playing');
    gameScoreRef.current = 0;
    questionShownAtRef.current = null;
    setGameElapsedMs(0);
    setPlayedContestTags(contestTagGroups(mode).flatMap(group => group.tags.filter(tag => tags.includes(tag.id))));
    setGameScore(0);
    setGameHints({ remaining: rules.hintLimit, usedOnQuestion: 0 });
    setGameQuestionNum(1);
    setGameFeedback(null);
    setGameUserInput('');
    setGameQuestionData(null);
    setGameHistory([]);
    currentGameQuestionRef.current = null;
    setReviewIndex(0);
    setReviewAutoPlay(false);
    setReviewHoveredStop(null);
    setMapMode(rules.showBasemap ? 'normal' : 'blank');
    void generateQuestion(mode, city, 1, undefined, activeProv);
  };

  const generateQuestion = async (
    mode: GameMode, city: string,
    qNum: number, prevAnswer?: string, provinceOverride?: string
  ) => {
    const rules = gameRulesRef.current;
    const runData = gameRunDataRef.current;
    if (!rules || !runData) return;
    const contestExpired = () => contestDeadlineRef.current !== null && Date.now() >= contestDeadlineRef.current;
    if (contestExpired()) {
      finishGameOnTimeout(true);
      return;
    }
    questionAbortRef.current?.abort();
    const controller = new AbortController();
    questionAbortRef.current = controller;
    const sessionId = ++gameSessionIdRef.current;
    setGameHints(prev => ({ ...prev, usedOnQuestion: 0 }));
    accessibilityContextRef.current = undefined;
    if (mode === 'accessibility') setMapMode('blank');
    setGameHint(null);
    setAdminQuizAnswer('');
    setConfirmQuitGame(false);setGameLoading(true);
    setActiveBusLine(null);setSelectedStop(null);setSelectedSegmentLines(null);setStationConnectivityCard(null);setSelectionPos(null);
    roadViewportCleanupRef.current?.();roadViewportCleanupRef.current=null;
    activeRawMarkersRef.current=[];roadStopMarkersRef.current=[];allMapStopsRef.current.clear();roadStopsDataRef.current.clear();
    lineGroupRef.current?.clearOverlays();if(markerGroupRef.current)clearStopMarkerGroup(markerGroupRef.current);
    setCountyGameMask();
    try {
      const contest = activeContestRef.current;
      const catalog = runData.catalog ?? await loadPublishedCities();
      controller.signal.throwIfAborted();
      runData.catalog = catalog;
      const province = mode === 'county' ? contest?.scope ?? provinceOverride ?? gameCountyProvince : gameProvince;
      const question = await createSimulationQuestion(mode, contest?.scope ?? city, province, rules, prevAnswer ?? '', catalog,
        async targetCity => {
          // Large snapshots can exceed the shared map cache budget. Keep only
          // the most recent city for this run so consecutive questions can reuse it.
          if (runData.snapshot?.city === targetCity) return runData.snapshot.data;
          runData.snapshot = undefined;
          const data = await loadGameCity(targetCity);
          controller.signal.throwIfAborted();
          runData.snapshot = { city: targetCity, data };
          return data;
        }, controller.signal, Math.random,
        mode === 'city' ? item => loadGameCityImage(item, controller.signal) : undefined);
      if (gameSessionIdRef.current !== sessionId) return;
      const { contextPaths, networkImage, sourceRevision, options, isFillIn, ...review } = question;
      if (mode === 'accessibility') accessibilityContextRef.current = contextPaths;
      const drawing = drawContestQuestion(mode === 'accessibility' ? { ...question, contextPaths: undefined } : question, mode);
      if (contestExpired()) {
        finishGameOnTimeout(true);
        return;
      }
      const shownAt = Date.now();
      if (totalTimeLimitRef.current !== null && contestDeadlineRef.current === null) {
        contestDeadlineRef.current = shownAt + totalTimeLimitRef.current * 1000;
      }
      setLocalGameDrawing(drawing);
      currentGameQuestionRef.current = { ...review, questionNum: qNum, mode, province };
      if (rules.perQuestion) gameTimeRemainingMsRef.current = rules.timeLimit * 1000;
      const budget = gameTimeRemainingMsRef.current;
      setGameTimeLeft(budget === null ? null : Math.ceil(budget / 1000));
      questionShownAtRef.current = shownAt;
      setGameQuestionData({ options, isFillIn, promptText: contestPrompts[mode] });
    } catch(error:any) {
      if (gameSessionIdRef.current === sessionId) {
        if (contestExpired()) finishGameOnTimeout(true);
        else {
          controller.abort();
          activeContestRef.current = null;
          contestDeadlineRef.current = null;
          setGameState('menu');
          isMinigameActiveRef.current = false;
          restoreMapAfterMinigame();
          setGameDataError(error.message || '读取题目失败，请稍后重试。');
        }
      }
    } finally {if(gameSessionIdRef.current===sessionId)setGameLoading(false);}
  };

  const handleMinigameSubmit = (answer: string) => {
    if (!gameQuestionData || gameState !== 'playing' || gameLoading || gameFeedback !== null || gameTimedOutRef.current) return;
    const submittedAt = Date.now();
    if (contestDeadlineRef.current !== null && submittedAt >= contestDeadlineRef.current) {
      finishGameOnTimeout(true);
      return;
    }
    if (gameDeadlineRef.current !== null && submittedAt >= gameDeadlineRef.current) {
      finishGameOnTimeout();
      return;
    }
    const question = currentGameQuestionRef.current;
    if (!question) return;
    const submittedSessionId = gameSessionIdRef.current;
    currentGameQuestionRef.current = null;
    const rawUser = answer.trim();
    const rawCorrect = question.correctAnswer.trim();
    const isCorrect = isGameAnswerCorrect(rawUser, rawCorrect, gameQuestionData.isFillIn, gameMode, gameRulesRef.current?.range === 'unlimited');
    const recorded = { ...question, userAnswer: rawUser, isCorrect };
    if (gameDeadlineRef.current !== null) gameTimeRemainingMsRef.current = Math.max(0, gameDeadlineRef.current - submittedAt);
    recordQuestionTime(submittedAt, gameDeadlineRef.current);
    setGameHistory(previous => [...previous, recorded]);

    if (isCorrect) {
      const newScore = gameScoreRef.current + (gameRulesRef.current?.multiplier ?? 1);
      gameScoreRef.current = newScore;
      setGameScore(newScore);

      if (activeContestRef.current) activeContestRef.current.correctCount++;
      else setBestRecords(previous => {
        if (newScore <= (previous[simulationKey] ?? 0)) return previous;
        const updated = { ...previous, [simulationKey]: newScore };
        try { localStorage.setItem('busline_simulation_tag_records', JSON.stringify(updated)); } catch {}
        return updated;
      });

      setGameFeedback({ correct: true, msg: '回答正确！即将进入下一题...' });
      setTimeout(() => {
        if (gameSessionIdRef.current !== submittedSessionId || gameTimedOutRef.current) return;
        setGameFeedback(null);
        setGameUserInput('');
        const nextNum = gameQuestionNum + 1;
        setGameQuestionNum(nextNum);
        generateQuestion(gameMode!, gameCity, nextNum, rawCorrect);
      }, 450);
    } else {
      setGameFeedback({ correct: false, msg: `回答错误！正确答案是：${rawCorrect}` });
      setTimeout(() => {
        if (gameSessionIdRef.current !== submittedSessionId || gameTimedOutRef.current) return;
        setGameState('gameover');
      }, 1500);
    }
  };

  const [isSearching, setIsSearching] = useState(false);
  const customApiSectionRef = useRef<HTMLDivElement>(null);
  const focusCustomApiRef = useRef(false);
  const [publishedCitySummary, setPublishedCitySummary] = useState<PublishedCity | null>(null);
  const [cityDataNotice, setCityDataNotice] = useState<string | null>(null);
  const pickViewportRef = useRef<(point: [number, number]) => boolean>(() => false);
  const selectedViewportRoutesRef = useRef<ViewportRoute[]>([]);
  const viewportSelectionRef = useRef<ViewportTransitSelection | null>(null);
  const [viewportDetailReady, setViewportDetailReady] = useState(false);
  const [viewportStats, setViewportStats] = useState({ lines: 0, stops: 0 });
  const priorityCoverageRef = useRef<any>(null);
  const coveragePolylinesRef = useRef<{ overlay: any; depth: StationCoverageDepth }[]>([]);
  const coverageLayersRef = useRef<BusLine[][]>([]);
  const coverageOriginRef = useRef<{ name: string; city: string; location: Point } | null>(null);
  const coverageStopsMassRef = useRef<any>(null);
  const coverageStopsRef = useRef<CoverageReachableStop[]>([]);
  const coverageBubbleRef = useRef<any>(null);
  const coveragePathGroupRef = useRef<any>(null);
  const coverageVersionRef = useRef(0);
  const [coverageActive, setCoverageActive] = useState(false);
  const [coverageBusy, setCoverageBusy] = useState(false);
  const [coverageStopCount, setCoverageStopCount] = useState(0);
  const [coverageRoutePlan, setCoverageRoutePlan] = useState<{ target: string; legs: CoveragePathLeg[] } | null>(null);
  const setCoverageDimmed = (dimmed: boolean) => {
    for (const { overlay, depth } of coveragePolylinesRef.current) {
      try {
        overlay.setOptions({
          strokeColor: dimmed ? '#94A3B8' : COVERAGE_COLORS[depth],
          strokeOpacity: dimmed ? 0.06 : COVERAGE_OPACITIES[depth],
          isOutline: dimmed ? false : depth === 0,
        });
      } catch {}
    }
    try {
      coverageStopsMassRef.current?.setOpacity?.(dimmed ? 0.12 : 1);
    } catch {}
  };
  const clearCoveragePathOverlay = () => {
    coveragePathGroupRef.current?.clearOverlays();
    setCoverageRoutePlan(null);
    setCoverageDimmed(false);
  };
  const clearPriorityCoverage = () => {
    coverageVersionRef.current++;
    priorityCoverageRef.current?.clearOverlays();
    coveragePolylinesRef.current = [];
    coverageLayersRef.current = [];
    coverageStopsRef.current = [];
    coverageOriginRef.current = null;
    if (coverageStopsMassRef.current) {
      try { coverageStopsMassRef.current.setMap(null); } catch {}
      coverageStopsMassRef.current = null;
    }
    if (coverageBubbleRef.current) {
      try { coverageBubbleRef.current.close(); } catch {}
      coverageBubbleRef.current = null;
    }
    coveragePathGroupRef.current?.clearOverlays();
    setCoverageRoutePlan(null);
    setCoverageStopCount(0);
    setCoverageActive(false);
    setCoverageBusy(false);
  };
  const [stats, setStats] = useState({ stops: 0, lines: 0 });
  const [cacheUpdateTick, setCacheUpdateTick] = useState(0);
  type MapMode = 'normal' | 'satellite' | 'blank';
  type StationDisplayMode = 'all' | 'terminal' | 'none';

  const [mapMode, setMapMode] = useState<MapMode>(() => {
    const saved = localStorage.getItem('app_map_mode');
    if (saved === 'normal' || saved === 'satellite' || saved === 'blank') return saved;
    if (localStorage.getItem('app_use_satellite_map') === 'true') return 'satellite';
    if (localStorage.getItem('app_show_basemap') === 'false') return 'blank';
    return 'normal';
  });

  const [stationMode, setStationMode] = useState<StationDisplayMode>(() => {
    const saved = localStorage.getItem('app_station_mode');
    if (saved === 'all' || saved === 'terminal' || saved === 'none') return saved;
    if (localStorage.getItem('app_show_stations') === 'false') return 'none';
    return 'all';
  });

  const showBaseMap = mapMode !== 'blank';
  const setShowBaseMap = (val: boolean | ((p: boolean) => boolean)) => {
    setMapMode(prev => {
      const nextBool = typeof val === 'function' ? val(prev !== 'blank') : val;
      return nextBool ? (prev === 'satellite' ? 'satellite' : 'normal') : 'blank';
    });
  };

  const useSatelliteMap = mapMode === 'satellite';
  const setUseSatelliteMap = (val: boolean | ((p: boolean) => boolean)) => {
    setMapMode(prev => {
      const nextBool = typeof val === 'function' ? val(prev === 'satellite') : val;
      return nextBool ? 'satellite' : 'normal';
    });
  };

  const showStations = stationMode !== 'none';
  const setShowStations = (val: boolean | ((p: boolean) => boolean)) => {
    setStationMode(prev => {
      const nextBool = typeof val === 'function' ? val(prev !== 'none') : val;
      return nextBool ? 'all' : 'none';
    });
  };

  const satelliteLayerRef = useRef<any>(null);
  const roadNetLayerRef = useRef<any>(null);

  useEffect(() => {
    if (gamePage) return;
    localStorage.setItem('app_map_mode', mapMode);
    localStorage.setItem('app_show_basemap', String(mapMode !== 'blank'));
    localStorage.setItem('app_use_satellite_map', String(mapMode === 'satellite'));
  }, [gamePage, mapMode]);

  useEffect(() => {
    localStorage.setItem('app_station_mode', stationMode);
    localStorage.setItem('app_show_stations', String(stationMode !== 'none'));
    const isTerm = stationMode === 'terminal';
    setFilterTerminalOnly(isTerm);
    filterTerminalOnlyRef.current = isTerm;
    if (!isMinigameActiveRef.current && mapRef.current && (window as any).AMap) {
      syncStopMarkersToMap(mapRef.current, (window as any).AMap);
    }
  }, [stationMode]);
  const showMoreInfo = false;
  const [stationLineStats, setStationLineStats] = useState(() => {
    const saved = localStorage.getItem('app_station_line_stats');
    return saved === null ? true : saved === 'true';
  });
  const stationLineStatsRef = useRef(stationLineStats);
  useEffect(() => { stationLineStatsRef.current = stationLineStats; }, [stationLineStats]);

  const stopCountCacheRef = useRef<Map<string, number>>(new Map());

  const [showSettings, setShowSettings] = useState(() => Boolean(getWechatRegistrationToken()));
  const [showFeedback, setShowFeedback] = useState(false);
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
  const [adminSessionToken, setAdminSessionToken] = useState('');
  const [wechatQRImg, setWechatQRImg] = useState(() => {
    return localStorage.getItem('app_wechat_qr_img') || '';
  });
  const [wechatUploadTime, setWechatUploadTime] = useState(() => {
    const saved = localStorage.getItem('app_wechat_qr_upload_time');
    return saved ? parseInt(saved, 10) : Date.now();
  });
  const wechatFileInputRef = useRef<HTMLInputElement>(null);

  // Load WeChat QR from server database on component mount
  useEffect(() => {
    // The legacy group-QR admin endpoint is not part of the static site.
    // Avoid a noisy same-origin 404 when no separate API server is configured.
    if (!API_BASE_URL) return;
    const loadWeChatQR = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/settings/wechat_qr`);
        if (res.ok) {
          const data = await res.json();
          if (data && data.value) {
            if (data.value === 'DEFAULT_PLACEHOLDER') {
              setWechatQRImg('');
            } else {
              setWechatQRImg(data.value);
              if (data.updatedAt) {
                setWechatUploadTime(data.updatedAt);
                localStorage.setItem('app_wechat_qr_upload_time', data.updatedAt.toString());
                localStorage.setItem('app_wechat_qr_img', data.value);
              }
            }
          }
        }
      } catch (err) {
        console.error('Failed to load WeChat QR from database:', err);
      }
    };
    loadWeChatQR();
  }, []);

  const handleWeChatQRUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (event) => {
      const base64 = event.target?.result as string;
      if (base64) {
        try {
          const response = await fetch(`${API_BASE_URL}/api/settings/wechat_qr`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-admin-session': adminSessionToken },
            body: JSON.stringify({
              value: base64,
            }),
          });

          if (response.ok) {
            localStorage.setItem('app_wechat_qr_img', base64);
            const now = Date.now();
            localStorage.setItem('app_wechat_qr_upload_time', now.toString());
            setWechatQRImg(base64);
            setWechatUploadTime(now);
            alert('微信群二维码图已成功保存至服务器云端数据库！');
          } else {
            const errData = await response.json();
            alert(`上传失败：${errData.error || '服务器拒绝请求'}`);
          }
        } catch (err) {
          console.error('Upload wechat QR error:', err);
          alert('上传失败，无法连接到服务器数据库。');
        }
      }
    };
    reader.readAsDataURL(file);
  };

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
  const [lineThickness] = useState<'thick' | 'thin'>('thick');








  const [showToolbox, setShowToolbox] = useState(false);
  const [mapInstance, setMapInstance] = useState<any>(null);
  const [activeBusLine, setActiveBusLine] = useState<any | null>(null);
  const [routeFamily, setRouteFamily] = useState<RouteFamily>();
  const [topCard, setTopCard] = useState<'stop' | 'line'>('stop');

  const reviewItem = gameHistory[reviewIndex];
  useEffect(() => {
    setReviewNetworkStatus('');
    if (gameState !== 'review' || reviewItem?.mode !== 'city' || reviewItem.networkPaths) return;
    let active = true;
    setReviewNetworkStatus('正在读取复盘线网…');
    void loadGameCity(reviewItem.targetCity).then(data => {
      if (!active) return;
      const { networkPaths, networkStops } = createNetworkContestQuestion('city', data, contestRules('city', ['fill']), [], '');
      setGameHistory(items => items.map(item => item === reviewItem ? { ...item, networkPaths, networkStops } : item));
    }).catch(() => {
      if (active) setReviewNetworkStatus('暂时无法读取复盘线网。');
    });
    return () => { active = false; };
  }, [gameState, reviewItem]);

  useEffect(() => {
    if (!showMinigameModal || gameState !== 'review') return;
    const item = gameHistory[reviewIndex];
    const AMap = (window as any).AMap;
    if (!item || !AMap || !mapInstance) return;

    setCountyGameMask(item.countyWindow?.center,item.countyWindow?.radius);
    setMapMode(reviewShowBasemap ? 'normal' : 'blank');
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

    if (item.mode === 'line' && item.lineInfos && item.lineInfos.length > 0) {
      const chosenLine = item.lineInfos[0];
      if (chosenLine.path?.length > 1) {
        lineGroupRef.current?.addOverlay(new AMap.Polyline({
          path: chosenLine.path, strokeColor: '#346DB3', strokeWeight: 7, showDir: true, lineJoin: 'round', lineCap: 'round', zIndex: 45,
        }));
      }
      const validStops = (chosenLine.via_stops || []).filter((st: any) => st?.location);
      if (reviewShowStops && validStops.length > 2 && markerGroupRef.current) {
        const midStops = validStops.slice(1, validStops.length - 1);
        const stopMarkers = midStops.map((st: any) => {
          const m = new AMap.CircleMarker({
            center: [st.location.lng, st.location.lat],
            radius: 5,
            fillColor: '#3b82f6',
            strokeColor: '#ffffff',
            strokeWeight: 1.5,
            bubble: true,
            zIndex: 65
          });
          if (st.name) {
            m.on('mouseover', () => setReviewHoveredStop(st.name));
            m.on('click', () => setReviewHoveredStop(st.name));
          }
          return m;
        });
        if (stopMarkers.length > 0) {
          markerGroupRef.current.addOverlays(stopMarkers);
        }
      }

      if (markerGroupRef.current) {
        const linePath = (chosenLine.path || []).map((p: any) => Array.isArray(p) ? p : [p.lng, p.lat] as [number, number]);
        const startPos: [number, number] | null = validStops.length > 0
          ? [validStops[0].location.lng, validStops[0].location.lat]
          : (linePath.length > 0 ? linePath[0] : null);
        const endPos: [number, number] | null = validStops.length > 1
          ? [validStops[validStops.length - 1].location.lng, validStops[validStops.length - 1].location.lat]
          : (linePath.length > 1 ? linePath[linePath.length - 1] : null);
        const isLoopOverlap = !!(
          startPos &&
          endPos &&
          Math.abs(startPos[0] - endPos[0]) < 1e-4 &&
          Math.abs(startPos[1] - endPos[1]) < 1e-4
        );
        const terminalMarkers: any[] = [];
        if (startPos) {
          const sm = new AMap.CircleMarker({
            center: startPos,
            radius: isLoopOverlap ? 9.5 : 7.5,
            fillColor: '#16a34a',
            fillOpacity: 1,
            strokeColor: '#ffffff',
            strokeWeight: 2.2,
            bubble: true,
            zIndex: 90
          });
          if (validStops[0]?.name) {
            sm.on('mouseover', () => setReviewHoveredStop(`始发站：${validStops[0].name}`));
            sm.on('click', () => setReviewHoveredStop(`始发站：${validStops[0].name}`));
          }
          terminalMarkers.push(sm);
        }
        if (endPos) {
          const em = new AMap.CircleMarker({
            center: endPos,
            radius: isLoopOverlap ? 5.5 : 7.5,
            fillColor: '#ef4444',
            fillOpacity: 1,
            strokeColor: '#ffffff',
            strokeWeight: 2,
            bubble: true,
            zIndex: 92
          });
          const lastName = validStops[validStops.length - 1]?.name;
          if (lastName) {
            em.on('mouseover', () => setReviewHoveredStop(`终点站：${lastName}`));
            em.on('click', () => setReviewHoveredStop(`终点站：${lastName}`));
          }
          terminalMarkers.push(em);
        }
        if (terminalMarkers.length > 0) {
          markerGroupRef.current.addOverlays(terminalMarkers);
        }
      }
      const overlays = lineGroupRef.current?.getOverlays?.() || [];
      if (overlays.length > 0) {
        mapInstance.setFitView(overlays, false, [48, 170, 36, 36]);
      }
    } else if (item.mode === 'station' || item.mode === 'accessibility') {
      const lines = item.lineInfos ?? [];
      const colors = item.mode === 'accessibility' ? contestRouteColors(lines) : [];
      lines.forEach((info, index) => {
        renderBusLine(info, AMap, mapInstance, false, false, false, colors[index]);
      });
      if (reviewShowStops && item.networkStops && item.networkStops.length > 0 && markerGroupRef.current) {
        const otherMarkers = item.networkStops.map((st) => {
          const m = new AMap.CircleMarker({
            center: st.lngLat,
            radius: 4.5,
            fillColor: '#346DB3',
            strokeColor: '#ffffff',
            strokeWeight: 1.5,
            bubble: true,
            zIndex: 60
          });
          if (st.name) {
            m.on('mouseover', () => setReviewHoveredStop(st.name!));
            m.on('click', () => setReviewHoveredStop(st.name!));
          }
          return m;
        });
        markerGroupRef.current.addOverlays(otherMarkers);
      }
      if (item.targetPoint && markerGroupRef.current) {
        const tm = new AMap.CircleMarker({
          center: item.targetPoint.lngLat,
          radius: 10,
          fillColor: '#ef4444',
          strokeColor: '#ffffff',
          strokeWeight: 3,
          zIndex: 95
        });
        tm.on('mouseover', () => setReviewHoveredStop(`目标站：${item.targetPoint!.name}`));
        tm.on('click', () => setReviewHoveredStop(`目标站：${item.targetPoint!.name}`));
        markerGroupRef.current.addOverlay(tm);
      }
      const overlays = lineGroupRef.current?.getOverlays?.() || [];
      if (overlays.length > 0) {
        mapInstance.setFitView(overlays, false, [48, 170, 36, 36]);
      } else if (item.fallbackCenter) {
        mapInstance.setCenter(item.fallbackCenter);
        mapInstance.setZoom(14);
      }
    } else {
      if (item.networkPaths && item.networkPaths.length > 0 && lineGroupRef.current) {
        const netOverlay = new AMap.Polyline({
          path: item.networkPaths,
          strokeColor: '#346DB3',
          strokeWeight: lineThickness === 'thin' ? (item.mode === 'city' ? 2 : 2.5) : (item.mode === 'city' ? 3.2 : 3.8),
          strokeOpacity: 0.85,
          lineJoin: 'round',
          lineCap: 'round',
          isOutline: true,
          outlineColor: '#ffffff',
          borderWeight: 0.5,
          zIndex: 45
        });
        lineGroupRef.current.addOverlay(netOverlay);
        if (reviewShowStops && item.networkStops && item.networkStops.length > 0 && markerGroupRef.current) {
          const netStopMarkers = item.networkStops.map((st) => {
            const m = new AMap.CircleMarker({
              center: st.lngLat,
              radius: 3.5,
              fillColor: '#3b82f6',
              fillOpacity: 0.85,
              strokeColor: '#ffffff',
              strokeWeight: 1,
              bubble: true,
              zIndex: 60
            });
            if (st.name) {
              m.on('mouseover', () => setReviewHoveredStop(st.name!));
              m.on('click', () => setReviewHoveredStop(st.name!));
            }
            return m;
          });
          markerGroupRef.current.addOverlays(netStopMarkers);
        }
        mapInstance.setFitView([netOverlay], false, [48, 170, 36, 36]);
      } else if (item.fallbackCenter) {
        mapInstance.setZoomAndCenter(13, item.fallbackCenter);
      } else if (item.targetCity) {
        try {
          const city=gameCatalog.find(city=>city.city===item.targetCity);if(city)mapInstance.setZoomAndCenter(11,city.center);
        } catch (e) {}
      }
    }
  }, [showMinigameModal, gameState, reviewIndex, reviewShowBasemap, reviewShowStops, gameHistory, mapInstance, lineThickness]);

  const accessibilityMapRevealed = gameMode === 'accessibility' && gameHints.usedOnQuestion === 2;
  useEffect(() => {
    const rules = gameRulesRef.current;
    const question = currentGameQuestionRef.current;
    const AMap = (window as any).AMap;
    if (gameState !== 'playing' || gameLoading || !rules || !question || !AMap || !mapInstance || !localGameDrawing
      || (gameMode !== 'line' && gameMode !== 'station' && gameMode !== 'accessibility')) return;
    if (!rules.showBasemap && !accessibilityMapRevealed) return;
    const cleanup = mountContestMap(mapInstance, AMap, question, gameMode, rules.showStops, gameAnswerPanelRef.current);
    if (!cleanup) return;
    setAmapGameDrawing(localGameDrawing);
    return () => {
      cleanup();
      setAmapGameDrawing(null);
    };
  }, [gameState, gameLoading, gameMode, accessibilityMapRevealed, localGameDrawing, mapInstance]);

  // --- USER DEFINED DRAWING AND ADMIN STATES ---
  // Switch to show user submitted data (defaults to false / disabled)
  const [showUserSubmittedData, setShowUserSubmittedData] = useState<boolean>(false);
  const [isDrawingMode, setIsDrawingMode] = useState(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const isDrawingModeRef = useRef(isDrawingMode);
  useEffect(() => {
    isDrawingModeRef.current = isDrawingMode && !reviewing;
  }, [isDrawingMode, reviewing]);

  const [drawnPoints, setDrawnPoints] = useState<any[]>([]);
  const foregroundTransit = plannerRouteVisible || Boolean(activeBusLine) || coverageActive
    || (isDrawingMode && !reviewing && drawnPoints.length > 0);
  const foregroundTransitRef = useRef(foregroundTransit);
  foregroundTransitRef.current = foregroundTransit;
  useEffect(() => {
    const paint = roadNetworkStyle(foregroundTransit, lineThickness === 'thin');
    for (const overlay of roadOverlaysRef.current) overlay.setOptions(paint);
    communityRoutesRef.current?.setOptions({ strokeOpacity: paint.strokeOpacity });
  }, [foregroundTransit, lineThickness]);
  const [editorTarget, setEditorTarget] = useState<(Omit<EditableLine, 'target' | 'revision'> & { target?: string; revision?: string; base?: string; draft?: EditorDraft; originalPoints: DrawnNode[]; originalEdges: DrawnEdge[] }) | null>(null);
  const [editorLineStatus, setEditorLineStatus] = useState<'normal' | 'suspended' | 'deleted'>('normal');
  const [applyToAllDirections, setApplyToAllDirections] = useState(true);
  const editorLineStatusRef = useRef(editorLineStatus);
  editorLineStatusRef.current = editorLineStatus;
  const [editorVersion, setEditorVersion] = useState(0);
  const nextNewLineNumber = useRef(1);
  const restoreEditorInfo = useRef<(() => void) | null>(null);
  const [editorDrafts, setEditorDrafts] = useState<EditorDraft[]>([]);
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
  const [editorFirst, setEditorFirst] = useState('');
  const [editorLast, setEditorLast] = useState('');
  const [editorScheduleType, setEditorScheduleType] = useState<'frequency' | 'fixed'>('frequency');
  const [editorDepartures, setEditorDepartures] = useState<string[]>([]);
  const [editorDatedSchedule, setEditorDatedSchedule] = useState(false);
  const [editorServicePlans, setEditorServicePlans] = useState<ServicePlanDraft[]>([]);

  const loadEditorSchedule = (line: BusLine, unfinished?: ServiceCalendarDraft) => {
    const calendar = line.serviceCalendar;
    setEditorFirst(line.stime || '');
    setEditorLast(line.etime || '');
    setEditorScheduleType(unfinished?.mode ?? calendar?.mode ?? (line.departures?.length ? 'fixed' : 'frequency'));
    setEditorDepartures(line.departures ?? []);
    setEditorDatedSchedule(Boolean(calendar || unfinished));
    setEditorServicePlans(unfinished?.plans ?? calendar?.plans.map(plan => ({
      ...newServicePlan(), ...plan,
    })) ?? []);
  };
  const [drawnEdges, setDrawnEdges] = useState<DrawnEdge[]>([]);
  const drawnPointsRef = useRef<DrawnNode[]>(drawnPoints);
  const drawnEdgesRef = useRef<DrawnEdge[]>(drawnEdges);
  useEffect(() => {
    drawnPointsRef.current = drawnPoints;
  }, [drawnPoints]);
  useEffect(() => {
    drawnEdgesRef.current = drawnEdges;
  }, [drawnEdges]);

  const [undoStack, setUndoStack] = useState<{ points: DrawnNode[]; edges: DrawnEdge[]; selectedIdx: number | null }[]>([]);
  const [redoStack, setRedoStack] = useState<{ points: DrawnNode[]; edges: DrawnEdge[]; selectedIdx: number | null }[]>([]);
  const [selectedPointIdx, setSelectedPointIdx] = useState<number | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [drawingMenu, setDrawingMenu] = useState<(
    { nodeId: string } | { edge: DrawingEdgePosition }
  ) & { x: number; y: number }>();
  const [stationInsertion, setStationInsertion] = useState<DrawingEdgePosition>();
  const [holdingStation, setHoldingStation] = useState<DrawingPixel>();
  const [movingStation, setMovingStation] = useState<string>();
  const stationMoveMarker = useRef<HTMLDivElement>(null);
  const stationMoveId = useRef<string | undefined>(undefined);
  const stationHold = useRef<{
    pointerId: number; origin: DrawingPixel; timer: number; revealTimer: number; dragging: boolean;
    lockedMap?: { setStatus: (status: { dragEnable: boolean }) => void }; wasDraggable?: boolean;
  } | undefined>(undefined);
  const suppressStationMoveClick = useRef(0);
  const stationMoveFrame = useRef(0);
  const stationMoveProjection = useRef(new WeakMap<LatLngPoint, DrawingPixel>());
  const drawingMenuRef = useRef<HTMLDivElement>(null);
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

  const [drawingSubMode, setDrawingSubMode] = useState<'snap' | 'straight' | 'select' | 'cut'>('snap');
  const drawingSubModeRef = useRef(drawingSubMode);
  useEffect(() => {
    drawingSubModeRef.current = drawingSubMode;
    if (drawingSubMode !== 'cut') setCutStartIdx(null);
    if (drawingSubMode !== 'select') setSelectedEdgeId(null);
  }, [drawingSubMode]);

  useEffect(() => {
    if (!drawingMenu) return;
    const dismiss = (event: PointerEvent) => {
      if (!drawingMenuRef.current?.contains(event.target as Node)) setDrawingMenu(undefined);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawingMenu(undefined);
    };
    window.addEventListener('pointerdown', dismiss, true);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('pointerdown', dismiss, true);
      window.removeEventListener('keydown', escape);
    };
  }, [drawingMenu]);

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
  const [submitUserNickname, setSubmitUserNickname] = useState('');
  const [submitDataSourceText, setSubmitDataSourceText] = useState('');
  const [submitDataSourceImages, setSubmitDataSourceImages] = useState<string[]>([]);
  const [rejectingSubId, setRejectingSubId] = useState<string | null>(null);
  const [rejectReasonValue, setRejectReasonValue] = useState('');
  const [notification, setNotification] = useState<{ show: boolean, approved: number, rejected: number, timeStr: string } | null>(null);
  const [collapsedCities, setCollapsedCities] = useState<Record<string, boolean>>({});

  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [historicalSubmissions, setHistoricalSubmissions] = useState<any[]>(() => {
    const saved = localStorage.getItem('user_drawn_lines_history');
    return saved ? JSON.parse(saved) : [];
  });

  const [approvedUserLines, setApprovedUserLines] = useState<any[]>([]);
  const [submissionStatuses, setSubmissionStatuses] = useState<Record<string, string>>({});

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
  const [adminMode, setAdminMode] = useState(false); // keep for compatibility or reference if needed
  const [showAuditModal, setShowAuditModal] = useState(false);
  const [showManageModal, setShowManageModal] = useState(false);
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [deletingLineId, setDeletingLineId] = useState<string | null>(null);
  const [editingLineName, setEditingLineName] = useState('');
  const [pendingSubmissions, setPendingSubmissions] = useState<any[]>([]);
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

  const drawingGroupRef = useRef<any>(null);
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

  // Helper SHA-256 for browser hashing
  const sha256 = async (message: string) => {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      try {
        const msgBuffer = new TextEncoder().encode(message);
        const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
      } catch (e) {
        console.warn("Subtle crypto failed, falling back to JS-based SHA-256", e);
      }
    }

    // Pure JavaScript SHA-256 implementation fallback
    function rotr(n: number, x: number) {
      return (x >>> n) | (x << (32 - n));
    }
    const hash = [
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
    ];
    const k = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];

    const bytes = new TextEncoder().encode(message);
    const words: number[] = [];
    for (let i = 0; i < bytes.length; i++) {
      const wIdx = i >> 2;
      if (words[wIdx] === undefined) words[wIdx] = 0;
      words[wIdx] |= bytes[i] << (24 - (i % 4) * 8);
    }
    const len = bytes.length;
    const padIdx = len >> 2;
    if (words[padIdx] === undefined) words[padIdx] = 0;
    words[padIdx] |= 0x80 << (24 - (len % 4) * 8);

    while (((words.length + 2) % 16) !== 0) {
      words.push(0);
    }
    words.push(0, len * 8);

    for (let chunk = 0; chunk < words.length; chunk += 16) {
      const w = words.slice(chunk, chunk + 16);
      while (w.length < 64) {
        const s0 = rotr(7, w[w.length - 15]) ^ rotr(18, w[w.length - 15]) ^ (w[w.length - 15] >>> 3);
        const s1 = rotr(17, w[w.length - 2]) ^ rotr(19, w[w.length - 2]) ^ (w[w.length - 2] >>> 10);
        w.push((w[w.length - 16] + s0 + w[w.length - 7] + s1) | 0);
      }

      let [a, b, c, d, e, f, g, h] = hash;
      for (let i = 0; i < 64; i++) {
        const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
        const ch = (e & f) ^ (~e & g);
        const temp1 = (h + S1 + ch + k[i] + w[i]) | 0;
        const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const temp2 = (S0 + maj) | 0;

        h = g;
        g = f;
        f = e;
        e = (d + temp1) | 0;
        d = c;
        c = b;
        b = a;
        a = (temp1 + temp2) | 0;
      }

      hash[0] = (hash[0] + a) | 0;
      hash[1] = (hash[1] + b) | 0;
      hash[2] = (hash[2] + c) | 0;
      hash[3] = (hash[3] + d) | 0;
      hash[4] = (hash[4] + e) | 0;
      hash[5] = (hash[5] + f) | 0;
      hash[6] = (hash[6] + g) | 0;
      hash[7] = (hash[7] + h) | 0;
    }

    const result: string[] = [];
    for (let i = 0; i < 8; i++) {
      let wordStr = (hash[i] >>> 0).toString(16);
      while (wordStr.length < 8) wordStr = '0' + wordStr;
      result.push(wordStr);
    }
    return result.join('');
  };

  // Status check & approved lines fetch
  const fetchApprovedLines = async () => {
    try {
      let list: any[] = [];
      if (isFirebaseEnabled()) {
        console.log("Server is active, fetching approved lines from backend API...");
        list = await fetchApprovedLinesFromFirebase();
      } else {
        const url = `${API_BASE_URL}/api/submissions/approved`;
        const res = await fetch(url);
        if (!res.ok) {
          throw new Error(`HTTP error! status: ${res.status}`);
        }
        const data = await res.json();
        list = data || [];
      }

      setApprovedUserLines(showUserSubmittedData ? list : []);

      // Load user submitted lines into fetchedLinesCache
      list.forEach((ul: any) => {
        fetchedLinesCache.current.set(ul.name, {
          id: ul.id,
          name: ul.name,
          path: ul.path.map((p: any) => Array.isArray(p) ? p : [p.lng, p.lat]),
          stops: [],
          start_stop: ul.via_stops[0]?.name || '始发站',
          end_stop: ul.via_stops[ul.via_stops.length - 1]?.name || '终点站',
          via_stops: ul.via_stops || [],
          isUserSubmitted: true,
          creatorNickname: ul.creatorNickname
        } as any);
      });
      setCacheUpdateTick(value => value + 1);
    } catch (err) {
      console.error('Failed to fetch approved user lines:', err);
      // Clean fallback from localStorage if backend is purely offline or unreachable
      const localSaved = localStorage.getItem('client_approved_user_lines');
      let list: any[] = [];
      if (localSaved) {
        try {
          list = JSON.parse(localSaved);
        } catch (e) {
          console.error(e);
        }
      }
      setApprovedUserLines(showUserSubmittedData ? list : []);
      list.forEach((ul: any) => {
        fetchedLinesCache.current.set(ul.name, {
          id: ul.id,
          name: ul.name,
          path: ul.path.map((p: any) => Array.isArray(p) ? p : [p.lng, p.lat]),
          stops: [],
          start_stop: ul.via_stops[0]?.name || '始发站',
          end_stop: ul.via_stops[ul.via_stops.length - 1]?.name || '终点站',
          via_stops: ul.via_stops || [],
          isUserSubmitted: true,
          creatorNickname: ul.creatorNickname
        } as any);
      });
      setCacheUpdateTick(value => value + 1);
    }
  };

  const checkSubmissionStatuses = async (historicalList: any[]) => {
    if (!historicalList || !Array.isArray(historicalList) || historicalList.length === 0) return;
    try {
      const validIds = historicalList
        .map((h: any) => h && h.id)
        .filter((id): id is string => typeof id === 'string' && id.trim() !== '');

      if (validIds.length === 0) return;

      let data: Record<string, string> = {};
      if (isFirebaseEnabled()) {
        data = await checkSubmissionStatusFromFirebase(validIds);
      } else {
        const ids = validIds.join(',');
        const url = `${API_BASE_URL}/api/submissions/status?ids=${encodeURIComponent(ids)}`;
        const res = await fetch(url);
        if (!res.ok) {
          throw new Error(`HTTP error! status: ${res.status}`);
        }
        data = await res.json();
      }

      // Compare with existing local statuses to find newly processed items
      let newlyApproved = 0;
      let newlyRejected = 0;
      let transitionTime: number | null = null;

      historicalList.forEach((h: any) => {
        if (h && h.id && data[h.id]) {
          const prevStatus = h.status || 'pending';
          const newStatus = data[h.id];
          if (prevStatus === 'pending' && (newStatus === 'approved' || newStatus === 'rejected')) {
            if (newStatus === 'approved') newlyApproved++;
            if (newStatus === 'rejected') newlyRejected++;
            if (!transitionTime || h.timestamp > transitionTime) {
              transitionTime = h.timestamp;
            }
          }
        }
      });

      if (newlyApproved > 0 || newlyRejected > 0) {
        const d = transitionTime ? new Date(transitionTime) : new Date();
        const timeStr = `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
        setNotification({
          show: true,
          approved: newlyApproved,
          rejected: newlyRejected,
          timeStr
        });
      }

      // Merge with custom statuses of lines locally saved/approved
      const mergedStatuses = { ...data };
      historicalList.forEach((h: any) => {
        if (h && h.id && !mergedStatuses[h.id]) {
          mergedStatuses[h.id] = h.status || 'approved';
        }
      });
      setSubmissionStatuses(mergedStatuses);

      // Save transitions to local storage immediately so notification only triggers once on this page session
      const updatedHistory = historicalList.map((h: any) => {
        if (h && h.id && data[h.id]) {
          const reasonKey = h.id + '_reason';
          const rejectReason = data[reasonKey];
          return {
            ...h,
            status: data[h.id],
            rejectReason: rejectReason || h.rejectReason || undefined
          };
        }
        return h;
      });
      setHistoricalSubmissions(updatedHistory);
      localStorage.setItem('user_drawn_lines_history', JSON.stringify(updatedHistory));
    } catch (err) {
      console.error('Failed to check statuses, using local fallback:', err);
      // Fallback: assume all local history items are 'approved' or keep original status
      const localStatuses: Record<string, string> = {};
      historicalList.forEach((h: any) => {
        if (h && h.id) {
          localStatuses[h.id] = h.status || 'approved';
        }
      });
      setSubmissionStatuses(localStatuses);
    }
  };

  // Periodic triggers or initial trigger
  useEffect(() => {
    void fetchApprovedLines();
  }, [showUserSubmittedData]);

  useEffect(() => {
    if (showUserSubmittedData && historicalSubmissions.length > 0) {
      checkSubmissionStatuses(historicalSubmissions);
    }
  }, [historicalSubmissions, showUserSubmittedData]);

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
  }, [exploreCity, editorPage, editorTab, isDrawingMode, mapInstance]);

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
  const [searchQuery, setSearchQuery] = useState('');
  const [searchScope, setSearchScope] = useState<'city' | 'all'>('city');
  const [suggestions, setSuggestions] = useState<BuslineSearchResult[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const editorSearchContainerRef = useRef<HTMLDivElement>(null);
  const [editorSearchedStop, setEditorSearchedStop] = useState<{ name: string; location: Point } | null>(null);
  const editorSearchedStopMarkerRef = useRef<any>(null);
  const mapDockRef = useRef<HTMLElement>(null);
  const searchActiveRef = useRef(false);
  const searchComposingRef = useRef(false);
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [suggestionsError, setSuggestionsError] = useState('');
  const searchIdRef = useRef(0);
  const dismissSearchSuggestions = () => {
    searchActiveRef.current = false;
    searchIdRef.current++;
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    setSuggestionsLoading(false);
    setShowSuggestions(false);
  };
  useEffect(() => {
    const onOutsidePointer = (event: PointerEvent) => {
      const target = event.target as Node;
      const inHome = searchContainerRef.current?.contains(target);
      const inEditor = editorSearchContainerRef.current?.contains(target);
      if (!inHome && !inEditor) dismissSearchSuggestions();
    };
    document.addEventListener('pointerdown', onOutsidePointer, true);
    return () => {
      document.removeEventListener('pointerdown', onOutsidePointer, true);
      searchIdRef.current++;
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    };
  }, []);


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



  const renderBusLine = (line: any, AMap: any, map: any, clear = true, showMarkers = true, shouldFitView = true, color?: string) => {
    const lineCity = line.city || currentCity;
    const normalizedPath = line.path.map((p: any) => Array.isArray(p) ? p : [p.lng, p.lat]);
    if (!line.isUserSubmitted) line = orientPublishedRoute({ ...line, path: normalizedPath });
    const path = line.isUserSubmitted ? normalizedPath : line.path;
    if (!line.isUserSubmitted) {
      line = { ...line, city: (typeof line.city === 'string' && line.city.trim()) || currentCity, ...getOperatingHours(line) };
      const cachedLine = { ...line, path, stops: [], scheduleFetched: true,
        sourceQueries: [...new Set([...(fetchedLinesCache.current.get(line.name)?.sourceQueries || []), ...(line.sourceQueries || [])])] };
      fetchedLinesCache.current.set(line.name, cachedLine);
      if (enableLineCacheRef.current && line.city) {
        void saveLinesToCache(line.city, [cachedLine], []).then(() => refreshLineCacheStats());
      }
      cachedLinesVersionRef.current++;
      setCacheUpdateTick(value => value + 1);
    }
    displayedLineNamesRef.current = clear ? [line.name] : Array.from(new Set([...displayedLineNamesRef.current, line.name]));
    setTimelineAvailable(true);
    let polylineObj: any = null;

    let displayPaths = [path];

    if (lineGroupRef.current) {
      if (clear) {
        // If there was an active single line polyline, remove it first
        if (activeBusLinePolylineRef.current) {
          lineGroupRef.current.removeOverlay(activeBusLinePolylineRef.current);
          activeBusLinePolylineRef.current = null;
        }
      }

      let polyline: any = null;
      if (displayPaths.length > 0) {
        polyline = new AMap.Polyline({
          path: displayPaths,
          strokeColor: line.suspended ? '#94a3b8' : (color ?? (line.isUserSubmitted ? '#BA55D3' : (clear ? '#EA580C' : getRandomPastelColor()))),
          strokeWeight: lineThickness === 'thin' ? 2.5 : 5,
          strokeOpacity: clear ? 0.95 : 0.8,
          lineJoin: 'round',
          lineCap: 'round',
          isOutline: true,
          outlineColor: '#ffffff',
          borderWeight: lineThickness === 'thin' ? 0.5 : 1.5,
          zIndex: 55
        });
        polylineObj = polyline;
        if (clear) {
          setActiveBusLine(line);
          setTopCard('line');
          activeBusLinePolylineRef.current = polyline;
          polyline.on('click', (e: any) => {
            const clickLngLat = [e.lnglat.getLng(), e.lnglat.getLat()];
            if (handlePlannerMapClick(clickLngLat as Point, map)) return;


            if (!(window as any).AMap.GeometryUtil) return;
            const GeometryUtil = (window as any).AMap.GeometryUtil;

            // Map stops to path indices
            const stopIndices = (line.via_stops || []).map((stop: any) => {
              let minDist = Infinity;
              let minIdx = 0;
              for (let i = 0; i < path.length; i++) {
                const d = GeometryUtil.distance(
                  [stop.location.lng, stop.location.lat],
                  path[i]
                );
                if (d < minDist) {
                  minDist = d;
                  minIdx = i;
                }
              }
              return minIdx;
            });

            // Ensure stopIndices are strictly monotonically increasing to avoid overlapping
            for (let i = 1; i < stopIndices.length; i++) {
              if (stopIndices[i] <= stopIndices[i - 1]) {
                stopIndices[i] = stopIndices[i - 1] + 1;
              }
            }

            // Find the exact snapped projection on the polyline segments
            let bestProjected = clickLngLat as [number, number];
            let bestDistSq = Infinity;
            let bestSegIdx = 0;

            const localGetDistSq = (p1: [number, number], p2: [number, number]) => {
              const dx = p1[0] - p2[0];
              const dy = p1[1] - p2[1];
              return dx * dx + dy * dy;
            };

            const localGetProjection = (p: [number, number], v: [number, number], w: [number, number]): [number, number] => {
              const l2 = localGetDistSq(v, w);
              if (l2 === 0) return v;
              let t = ((p[0] - v[0]) * (w[0] - v[0]) + (p[1] - v[1]) * (w[1] - v[1])) / l2;
              t = Math.max(0, Math.min(1, t));
              return [
                v[0] + t * (w[0] - v[0]),
                v[1] + t * (w[1] - v[1])
              ];
            };

            for (let i = 0; i < path.length - 1; i++) {
              const segStart = path[i];
              const segEnd = path[i+1];
              const proj = localGetProjection(clickLngLat as [number, number], segStart as [number, number], segEnd as [number, number]);
              const dSq = localGetDistSq(clickLngLat as [number, number], proj);
              if (dSq < bestDistSq) {
                bestDistSq = dSq;
                bestProjected = proj;
                bestSegIdx = i;
              }
            }

            const clickMinIdx = bestSegIdx;

            // Find surrounding stops
            let prevStopIdx = 0;
            for (let i = 0; i < stopIndices.length - 1; i++) {
              if (clickMinIdx >= stopIndices[i] && clickMinIdx <= stopIndices[i+1]) {
                prevStopIdx = i;
                break;
              }
            }
            if (clickMinIdx > stopIndices[stopIndices.length - 1]) prevStopIdx = stopIndices.length - 2;

            let nextStopIdx = prevStopIdx + 1;
            if (nextStopIdx >= line.via_stops.length) nextStopIdx = line.via_stops.length - 1;

            setSelectionPos(bestProjected);
            setSelectedSegmentName(null);
            setSelectedSegmentLines(null);

            setSelectedSegmentAddress(null);
            setTopCard('stop');
            setSelectedStop({
              name: '当前路段',
              lines: [],
              city: lineCity,
              isBusStop: false,
              segmentName: `${line.via_stops[prevStopIdx].name} - ${line.via_stops[nextStopIdx].name}`,
            });
          });
        }
        lineGroupRef.current.addOverlay(polyline);
      } else {
        if (clear) {
          setActiveBusLine(line);
          setTopCard('line');
          activeBusLinePolylineRef.current = null;
        }
      }
    }

    if (markerGroupRef.current && showMarkers) {
      if (clear) {
        allMapStopsRef.current.clear();
      }
      const markers = (line.via_stops || []).map((stop: any) => {
        const count = stopCountCacheRef.current.get(`${stop.location.lng},${stop.location.lat}`) || 0;
        const stopKey = `${stop.location.lng},${stop.location.lat}`;
        allMapStopsRef.current.set(stopKey, {
          name: stop.name,
          location: stop.location,
          lines: [line.name],
          city: lineCity
        });

        const marker = lazyStopMarker(AMap, {
          center: [stop.location.lng, stop.location.lat],
          radius: TRANSIT_STOP_RADIUS,
          fillColor: getStopColor(count, '#3b82f6'),
          strokeColor: '#fff',
          strokeWeight: 1.5,
          bubble: false,
          zIndex: 60,
          cursor: 'pointer',
          extData: { key: `${stop.location.lng},${stop.location.lat}`, type: 'busLineStop' }
        });
        marker.on('click', async () => {
          if (isMinigameActiveRef.current) return;
          const stopLatLng = getLatLng(stop.location);
          if (selectPlannerStop({ city: lineCity, name: stop.name, location: stopLatLng }, [line.name]) || handlePlannerMapClick(stopLatLng, map)) return;

          setSelectionPos(stopLatLng);
          setTopCard('stop');
          setSelectedStop({
            name: stop.name,
            address: t('loadingDetails'),
            lines: [],
            city: lineCity
          });

          // Fetch full details to show all lines
          const details = await fetchStopDetails(stop.name, stopLatLng, lineCity, line.buslineOnly ? line : undefined);
          if (plannerMapModeRef.current) return;
          if (details) {
            setSelectedStop({ ...details, city: lineCity });
          } else {
             setSelectedStop({
               name: stop.name,
               address: '',
               lines: [line.name.split('(')[0]], // Fallback to current line if data missing
               city: lineCity
             });
          }
        });
        return marker;
      });
      activeRawMarkersRef.current = markers;
      syncStopMarkersToMap(map, AMap);
    }
    if (shouldFitView && polylineObj) {
      if (window.innerWidth < 768) map.setFitView([polylineObj], false, [44, 24, 240, 24]);
      else map.setFitView(polylineObj);
    }

  };

  const COVERAGE_COLORS = ['#2563EB', '#0D9488', '#D97706'] as const;
  const COVERAGE_WEIGHTS = [4.5, 3.5, 2.8] as const;
  const COVERAGE_OPACITIES = [0.94, 0.84, 0.72] as const;

  const drawPriorityRoutes = async (lines: BusLine[], AMap: any, depth: StationCoverageDepth, cancelled: () => boolean) => {
    const drawable = lines.filter(line => line.path.length >= 2);
    const color = COVERAGE_COLORS[depth];
    const baseWeight = COVERAGE_WEIGHTS[depth];
    for (let offset = 0; offset < drawable.length && !cancelled(); offset += 80) {
      const path = drawable.slice(offset, offset + 80).map(line => line.path);
      const overlay = new AMap.Polyline({
        path, strokeColor: color,
        strokeWeight: lineThickness === 'thin' ? Math.max(2, baseWeight - 1.2) : baseWeight,
        strokeOpacity: COVERAGE_OPACITIES[depth],
        lineJoin: 'round', lineCap: 'round', isOutline: depth === 0, outlineColor: '#ffffff',
        borderWeight: depth === 0 ? 1.5 : 0, zIndex: 78 - depth * 2, bubble: true,
      });
      priorityCoverageRef.current?.addOverlay(overlay);
      coveragePolylinesRef.current.push({ overlay, depth });
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  };

  const drawCoveragePlannedRoute = (target: CoverageReachableStop) => {
    const AMap = (window as any).AMap;
    const map = mapRef.current;
    const origin = coverageOriginRef.current;
    if (!AMap || !map || !origin) return;
    if (!coveragePathGroupRef.current) {
      coveragePathGroupRef.current = new AMap.OverlayGroup([]);
      map.add(coveragePathGroupRef.current);
    }
    coveragePathGroupRef.current.clearOverlays();
    const legs = findCoveragePath(origin, { name: target.name, location: target.location }, coverageLayersRef.current);
    if (!legs || !legs.length) {
      setConnectivityToast(`未找到「${origin.name}」到「${target.name}」的连续路径。`);
      setCoverageRoutePlan(null);
      return;
    }
    setConnectivityToast(null);
    setCoverageRoutePlan({ target: target.name, legs });
    setCoverageDimmed(true);
    const legColors = ['#E11D48', '#7C3AED', '#EA580C'];
    legs.forEach((leg, idx) => {
      const strokeColor = legColors[idx % legColors.length];
      coveragePathGroupRef.current.addOverlay(new AMap.Polyline({
        path: leg.path,
        strokeColor,
        strokeWeight: 6,
        strokeOpacity: 0.98,
        lineJoin: 'round',
        lineCap: 'round',
        isOutline: true,
        outlineColor: '#ffffff',
        borderWeight: 2,
        zIndex: 96 + idx,
        bubble: false,
      }));
      if (idx > 0) {
        coveragePathGroupRef.current.addOverlay(new AMap.CircleMarker({
          center: leg.fromStop.location,
          radius: 6,
          fillColor: '#ffffff',
          fillOpacity: 1,
          strokeColor: '#E11D48',
          strokeWeight: 2.5,
          zIndex: 102,
        }));
      }
    });
    coveragePathGroupRef.current.addOverlay(new AMap.CircleMarker({
      center: legs[0].fromStop.location,
      radius: 6.5,
      fillColor: '#2563EB',
      fillOpacity: 1,
      strokeColor: '#ffffff',
      strokeWeight: 2.5,
      zIndex: 103,
    }));
    coveragePathGroupRef.current.addOverlay(new AMap.CircleMarker({
      center: legs[legs.length - 1].toStop.location,
      radius: 6.5,
      fillColor: '#E11D48',
      fillOpacity: 1,
      strokeColor: '#ffffff',
      strokeWeight: 2.5,
      zIndex: 103,
    }));
  };

  const openCoverageStopBubble = (stop: CoverageReachableStop) => {
    const AMap = (window as any).AMap;
    const map = mapRef.current;
    if (!AMap || !map) return;
    if (coverageBubbleRef.current) {
      try { coverageBubbleRef.current.close(); } catch {}
    }
    const depthLabel = stop.depth === 0 ? '直达' : `${stop.depth}次换乘`;
    const depthColor = COVERAGE_COLORS[stop.depth];
    const el = document.createElement('div');
    el.style.cssText = 'background:rgba(255,253,248,0.98);border:1px solid rgba(203,200,186,0.9);border-radius:14px;padding:10px 12px;box-shadow:0 12px 28px -8px rgba(22,39,67,0.28);min-width:148px;max-width:220px;font-family:system-ui,-apple-system,sans-serif;';
    el.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
        <div style="min-width:0;">
          <div style="font-size:13px;font-weight:800;color:#162743;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></div>
          <span style="display:inline-block;margin-top:2px;font-size:10px;font-weight:700;color:${depthColor};">${depthLabel}</span>
        </div>
        <button type="button" data-close style="width:22px;height:22px;border-radius:999px;border:none;background:#f1efe6;color:#64748b;cursor:pointer;font-size:13px;line-height:1;flex-shrink:0;">×</button>
      </div>
      <button type="button" data-route style="margin-top:8px;width:100%;border:none;border-radius:10px;background:#2563EB;color:#fff;font-size:12px;font-weight:700;padding:6px 10px;cursor:pointer;">查看路径</button>
    `;
    const titleEl = el.querySelector('div > div > div');
    if (titleEl) titleEl.textContent = stop.name;
    const closeBtn = el.querySelector('[data-close]');
    closeBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      try { coverageBubbleRef.current?.close(); } catch {}
    });
    const routeBtn = el.querySelector('[data-route]');
    routeBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      drawCoveragePlannedRoute(stop);
      try { coverageBubbleRef.current?.close(); } catch {}
    });

    const infoWindow = new AMap.InfoWindow({
      isCustom: true,
      content: el,
      anchor: 'bottom-center',
      offset: new AMap.Pixel(0, -10),
      zIndex: 120,
    });
    infoWindow.open(map, stop.location);
    coverageBubbleRef.current = infoWindow;
  };

  const pickCoverageStopAt = (point: Point): boolean => {
    const map = mapRef.current;
    const stops = coverageStopsRef.current;
    if (!map || !stops.length) return false;
    const clickPx = map.lngLatToContainer(point);
    const zoom = map.getZoom?.() ?? 14;
    // Rough degree pre-filter (~50px radius at current zoom) so 16k stops scan in <0.3ms
    const degPad = Math.min(0.15, 22 / Math.pow(2, zoom));
    let best: CoverageReachableStop | null = null;
    let bestDist = 18;
    for (let i = 0; i < stops.length; i++) {
      const stop = stops[i];
      if (Math.abs(stop.location[0] - point[0]) > degPad || Math.abs(stop.location[1] - point[1]) > degPad) continue;
      const px = map.lngLatToContainer(stop.location);
      const d = Math.hypot(px.x - clickPx.x, px.y - clickPx.y);
      if (d < bestDist) {
        bestDist = d;
        best = stop;
      }
    }
    if (!best) return false;
    openCoverageStopBubble(best);
    return true;
  };

  const renderCoverageStops = (stops: CoverageReachableStop[], AMap: any) => {
    const map = mapRef.current;
    coverageStopsRef.current = stops;
    if (!map || !AMap || !stops.length) return;
    if (coverageStopsMassRef.current) {
      try { coverageStopsMassRef.current.setMap(null); } catch {}
      coverageStopsMassRef.current = null;
    }
    if (typeof AMap.MassMarks === 'function') {
      const makeDot = (fill: string) =>
        `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28"><circle cx="14" cy="14" r="11" fill="#ffffff" stroke="rgba(15,23,42,0.28)" stroke-width="1.5"/><circle cx="14" cy="14" r="7.2" fill="${fill}"/></svg>`)}`;
      const styles = COVERAGE_COLORS.map(color => ({
        url: makeDot(color),
        anchor: new AMap.Pixel(7, 7),
        size: new AMap.Size(14, 14),
        zIndex: 82,
      }));
      const mass = new AMap.MassMarks(
        stops.map(stop => ({ lnglat: stop.location, name: stop.name, style: stop.depth, stop })),
        { zIndex: 82, cursor: 'pointer', style: styles },
      );
      mass.on('click', (event: any) => {
        const stop = event?.data?.stop as CoverageReachableStop | undefined;
        if (stop) openCoverageStopBubble(stop);
      });
      mass.setMap(map);
      coverageStopsMassRef.current = mass;
    }
  };

  const coverageLines = async (city: string, names: string[], cancelled: () => boolean) => {
    const published = await cityDataCache.get(city).catch(() => null);
    if (cancelled()) return [];
    const found = new Map<string, BusLine>();
    for (const name of names) {
      for (const line of published?.lines ?? []) {
        if (line.name === name || matchesReturnedLine(name, line)) found.set(line.id || line.name, line);
      }
    }
    return [...found.values()];
  };

  const showStopConnectivity = async (stopLines: string[]) => {
    const AMap = (window as any).AMap;
    if (!priorityCoverageRef.current || !AMap || !stopLines.length) return;
    clearPriorityCoverage();
    const version = coverageVersionRef.current, search = searchVersionRef.current;
    const cancelled = () => version !== coverageVersionRef.current || search !== searchVersionRef.current || isMinigameActiveRef.current;
    const cities = new Map<string, Set<string>>();
    const names = new Set(stopLines);
    for (const stop of boxSelectedStops) {
      const city = stop.city || currentCity;
      const lines = cities.get(city) ?? new Set<string>();
      for (const name of stop.lines || []) if (names.has(name)) lines.add(name);
      cities.set(city, lines);
    }
    if (!cities.size) cities.set(currentCity, names);
    let count = 0;
    setCoverageBusy(true);
    try {
      const entries = [...cities].filter(([, lines]) => lines.size);
      for (let i = 0; i < entries.length && !cancelled(); i += 3) {
        await Promise.all(entries.slice(i, i + 3).map(async ([city, lines]) => {
          const routes = await coverageLines(city, [...lines], cancelled);
          if (cancelled() || !routes.length) return;
          count += routes.length;
          setCoverageActive(true);
          await drawPriorityRoutes(routes, AMap, 0, cancelled);
        }));
      }
      if (!cancelled() && !count) setApiErrorNotification('已收录线网中暂无所选站点的线路。');
    } catch {
      if (!cancelled()) setApiErrorNotification('部分通达线路暂时无法读取，可稍后重试。');
    } finally {
      if (!cancelled()) setCoverageBusy(false);
    }
  };

  const executeStationConnectivity = async (stop: { name: string; city: string; location: Point }, depth: StationCoverageDepth) => {
    const AMap = (window as any).AMap;
    if (!priorityCoverageRef.current || !AMap) return;
    clearPriorityCoverage();
    const version = coverageVersionRef.current, search = searchVersionRef.current;
    const cancelled = () => version !== coverageVersionRef.current || search !== searchVersionRef.current || isMinigameActiveRef.current;
    setCoverageBusy(true);
    setConnectivityToast('正在读取已收录线路…');

    try {
      coverageOriginRef.current = stop;
      coverageLayersRef.current = [];
      const seenStops = new Map<string, CoverageReachableStop>();
      const catalog = await loadPublishedCities().catch(() => null);
      if (cancelled()) return;
      const { count, unavailable } = await expandSavedStationCoverage(stop, depth, catalog ?? [],
        city => cityDataCache.get(city), cancelled, async (lines, layer) => {
          if (cancelled() || !lines.length) return;
          coverageLayersRef.current[layer] = [...(coverageLayersRef.current[layer] ?? []), ...lines];
          extractCoverageStops(lines, layer, seenStops);
          setCoverageActive(true);
          await drawPriorityRoutes(lines, AMap, layer, cancelled);
        });
      if (cancelled()) return;
      const allStops = [...seenStops.values()];
      setCoverageStopCount(allStops.length);
      renderCoverageStops(allStops, AMap);
      setConnectivityToast(unavailable || !catalog ? '部分已收录线路暂时无法读取。'
        : count ? null : '已收录线网中暂无该站的线路。');
    } catch {
      if (!cancelled()) setConnectivityToast('暂时无法读取通达线路，可稍后重试。');
    } finally {
      if (!cancelled()) setCoverageBusy(false);
    }
  };

  const fetchStopDetails = async (name: string, location: [number, number], city: string, publishedOnly: boolean | BusLine = false): Promise<any> => {
    const cleanStopName = stopNameKey(name);
    const matchesStop = (stop: any) => stopNameKey(stop?.name) === cleanStopName
      && distanceMeters(getLatLng(stop.location), location) <= stationGroupRadius;

    // A viewport tile can contain only the routes available in its currently
    // loaded area. Always consult the complete saved city snapshot as well,
    // otherwise clicking a stop may show merely a subset of its routes.
    const savedCity = await cityDataCache.get(city || currentCity).catch(() => null);
    if (typeof publishedOnly === 'object') {
      const buslineSearchLines = new Map([[publishedOnly.name, publishedOnly]]);
      const cardRoutes: BusLine[] = [publishedOnly];
      for (const line of savedCity?.lines ?? []) {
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
        publishedRoutes, buslineSearchLines, cardRoutes, key: `tile:search:${city}:${location.join(',')}`,
      };
    }
    const localLines = new Set<string>();
    const publishedRoutes = new Map<string, ViewportRoute>();
    const cardRoutes: BusLine[] = [];
    for (const line of fetchedLinesCache.current.values()) {
      if (!isLineNameBlockedRef(line.name) && line.via_stops?.some(matchesStop)) localLines.add(line.name);
    }
    for (const line of savedCity?.lines || []) {
      if (isLineNameBlockedRef(line.name) || !line.via_stops?.some(matchesStop)) continue;
      localLines.add(line.name);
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
        if (!isLineNameBlockedRef(line.name) && line.via_stops?.some(matchesStop)) localLines.add(line.name);
      }
    }
    return localLines.size ? { name, address: '', lines: [...localLines], isBusStop: true, publishedRoutes, cardRoutes } : null;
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
    for (const stop of layer.stops()) {
      const where = map.lngLatToContainer(getLatLng(stop.location));
      const distance = Math.hypot(pixel.x - where.x, pixel.y - where.y);
      if (distance < nearest) { nearest = distance; selected = stop; }
    }
    if (selected) {
      const selectedLocation = getLatLng(selected.location);
      const targetName = stopNameKey(selected.name);
      const mergedTileLines = new Set<string>(selected.lines || []);
      for (const candidate of layer.stops()) {
        if (stopNameKey(candidate.name) !== targetName) continue;
        if (distanceMeters(getLatLng(candidate.location), selectedLocation) > stationGroupRadius) continue;
        for (const routeName of candidate.lines || []) mergedTileLines.add(routeName);
      }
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
              publishedRoutes: details.publishedRoutes, cardRoutes: details.cardRoutes,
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
      else next = 'all';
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

  const resetStationHold = useCallback(() => {
    const hold = stationHold.current;
    stationHold.current = undefined;
    if (hold) {
      window.clearTimeout(hold.timer);
      window.clearTimeout(hold.revealTimer);
      hold.lockedMap?.setStatus({ dragEnable: hold.wasDraggable ?? true });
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
    if (!editorPage || !isDrawingMode || reviewing || editorLineStatus === 'deleted' || drawingSubMode !== 'select') {
      cancelStationMove();
    }
  }, [editorPage, isDrawingMode, reviewing, editorLineStatus, drawingSubMode, cancelStationMove]);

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

  const startStationHold = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!editorPage || !isDrawingMode || reviewing || editorLineStatus === 'deleted' || drawingSubMode !== 'select'
      || event.button !== 0 || !event.isPrimary || stationMoveId.current || isRoutingRef.current) return;
    const target = event.target instanceof Element ? event.target.closest('[data-drawing-point]') : null;
    const point = drawnPointsRef.current[Number(target?.getAttribute('data-drawing-point') ?? -1)];
    if (!point?.isStop || !nodeDegree(drawnEdgesRef.current, point.id)) return;
    const origin = { x: event.clientX, y: event.clientY };
    const container = event.currentTarget;
    const pointerId = event.pointerId;
    const hold = { pointerId, origin, timer: 0, revealTimer: 0, dragging: false } as NonNullable<typeof stationHold.current>;
    hold.revealTimer = window.setTimeout(() => {
      if (stationHold.current === hold) setHoldingStation(origin);
    }, 200);
    hold.timer = window.setTimeout(() => {
      if (stationHold.current !== hold) return;
      setHoldingStation(undefined);
      beginStationMove(point.id);
      if (!stationMoveId.current) { resetStationHold(); return; }
      hold.dragging = true;
      const map = mapRef.current;
      if (map?.setStatus) {
        hold.lockedMap = map;
        hold.wasDraggable = map.getStatus?.()?.dragEnable ?? true;
        map.setStatus({ dragEnable: false });
      }
      try { container.setPointerCapture(pointerId); } catch { /* pointer already released */ }
    }, 720);
    stationHold.current = hold;
  };

  const trackStationPointer = (event: React.PointerEvent<HTMLDivElement>) => {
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

  const finishStationHold = (event: React.PointerEvent<HTMLDivElement>) => {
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

  const handleStationPlacementClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!stationMoveId.current && Date.now() >= suppressStationMoveClick.current) return;
    event.preventDefault();
    event.stopPropagation();
    if (Date.now() >= suppressStationMoveClick.current) placeMovingStation(event.clientX, event.clientY);
  };

  const openDrawingContextMenu = (event: React.MouseEvent<HTMLDivElement>) => {
    const map = mapRef.current;
    if (!editorPage || !isDrawingMode || reviewing || !map || editorLineStatus === 'deleted' || isRoutingRef.current) return;
    if (stationHold.current || stationMoveId.current) {
      event.preventDefault();
      event.stopPropagation();
      if (!stationHold.current) cancelStationMove();
      return;
    }
    const bounds = event.currentTarget.getBoundingClientRect();
    const pixel = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    const target = event.target instanceof Element ? event.target.closest('[data-drawing-point]') : null;
    let node = drawnPoints[Number(target?.getAttribute('data-drawing-point') ?? -1)];
    if (!node) {
      let nearest = 9;
      for (const candidate of drawnPoints) {
        const projected = map.lngLatToContainer([candidate.lng, candidate.lat]);
        const distance = Math.hypot(projected.x - pixel.x, projected.y - pixel.y);
        if (distance < nearest) { nearest = distance; node = candidate; }
      }
    }
    const edge = node ? undefined : findDrawingEdge(map, pixel);
    if (!node && !edge) return;
    event.preventDefault();
    event.stopPropagation();
    const location = { x: Math.max(8, Math.min(event.clientX, window.innerWidth - 170)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - (node?.isStop ? 160 : 100))) };
    if (edge) setDrawingMenu({ ...location, edge });
    else if (node) setDrawingMenu({ ...location, nodeId: node.id });
  };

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
      if (edge) setSelectedPointIdx(null);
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

  const handleUndo = () => {
    if (isRoutingRef.current || undoStack.length === 0) return;
    cancelStationMove();
    const prev = undoStack[undoStack.length - 1];
    setUndoStack(u => u.slice(0, -1));
    setRedoStack(r => [...r, { points: drawnPoints, edges: drawnEdges, selectedIdx: selectedPointIdx }]);
    setSelectedEdgeId(null);
    setCutStartIdx(null);
    setDrawnPoints(prev.points);
    setDrawnEdges(prev.edges);
    setSelectedPointIdx(prev.selectedIdx);
  };

  const handleRedo = () => {
    if (isRoutingRef.current || redoStack.length === 0) return;
    cancelStationMove();
    const next = redoStack[redoStack.length - 1];
    setRedoStack(r => r.slice(0, -1));
    setUndoStack(u => [...u, { points: drawnPoints, edges: drawnEdges, selectedIdx: selectedPointIdx }]);
    setSelectedEdgeId(null);
    setCutStartIdx(null);
    setDrawnPoints(next.points);
    setDrawnEdges(next.edges);
    setSelectedPointIdx(next.selectedIdx);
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
    setDrawingSubMode('snap');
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
  const serviceCalendarDraft: ServiceCalendarDraft = { mode: editorScheduleType, plans: editorServicePlans };
  const editorCalendar = editorDatedSchedule ? normalizeServiceCalendar(serviceCalendarDraft) : undefined;
  const workspaceRouteChanged = Boolean(isDrawingMode && editorTarget && (
    editorTarget.originalPoints !== drawnPoints || editorTarget.originalEdges !== drawnEdges
    || (editorDatedSchedule ? !editorCalendar || JSON.stringify(editorTarget.line.serviceCalendar) !== JSON.stringify(editorCalendar)
      : Boolean(editorTarget.line.serviceCalendar) || (editorScheduleType === 'fixed'
        ? JSON.stringify(editorTarget.line.departures ?? []) !== JSON.stringify(normalizeRouteDepartures(editorDepartures))
        : Boolean(editorTarget.line.departures?.length) || (editorTarget.line.stime || '').trim() !== editorFirst.trim()
          || (editorTarget.line.etime || '').trim() !== editorLast.trim()))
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
    const name = editQuery.get('name');
    if (!editorPage || reviewing || !gameAccount || !mapInstance || !name || openedEditorLine.current === editorSearch) return;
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
  }, [editorPage, reviewing, gameAccount, mapInstance, editorSearch, editQuery]);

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

  const drawingCompleteError = useMemo(() => {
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
    if (res.stops.length < 2) return '请至少设置两个站点后再提交。';
    if (res.polyline.length < 2) return '请绘制连接站点的线路后再提交。';
    return '';
  }, [editorLineStatus, editorPage, editorTarget, drawnPoints, drawnEdges, selectedPointIdx]);

  const editorScheduleIncomplete = editorDatedSchedule ? !editorCalendar : editorScheduleType === 'fixed' &&
    (!editorDepartures.length || editorDepartures.some(time => !normalizeRouteDepartures([time]).length));
  const editedSchedule = (original: BusLine): Pick<BusLine, 'departures' | 'stime' | 'etime' | 'scheduleDescription' | 'serviceCalendar'> => {
    if (editorDatedSchedule || editorScheduleType === 'fixed') return {
      serviceCalendar: editorCalendar,
      departures: editorDatedSchedule ? undefined : normalizeRouteDepartures(editorDepartures),
      stime: undefined, etime: undefined, scheduleDescription: undefined,
    };
    const stime = editorFirst.trim(), etime = editorLast.trim();
    return { serviceCalendar: undefined, departures: undefined, stime, etime,
      scheduleDescription: (original.stime || '') === stime && (original.etime || '') === etime ? original.scheduleDescription : undefined };
  };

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
    }
    const changed = (entry.workspace?.changed ?? true) || workspaceRouteChanged;
    return { ...entry, action, line, city: line.city || '', reason: submitDataSourceText, photos: submitDataSourceImages,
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

  const openWorkspaceDraft = (draft: EditorDraft, info = false) => {
    if (isRoutingRef.current || editorSubmitting) return;
    if (!isDrawingMode || editorTarget?.draft?.localId !== draft.localId) {
      saveActiveWorkspace();
      startEditorDrawing(undefined, undefined, draft);
      restoreEditorInfo.current = null;
    } else if (info) {
      const before = { submitCity, submitLineName, editorFirst, editorLast, editorScheduleType, editorDepartures, editorDatedSchedule, editorServicePlans,
        submitDataSourceText, submitDataSourceImages, applyToAllDirections };
      restoreEditorInfo.current = () => {
        setSubmitCity(before.submitCity); setSubmitLineName(before.submitLineName);
        setEditorFirst(before.editorFirst); setEditorLast(before.editorLast);
        setEditorScheduleType(before.editorScheduleType); setEditorDepartures(before.editorDepartures);
        setEditorDatedSchedule(before.editorDatedSchedule); setEditorServicePlans(before.editorServicePlans);
        setSubmitDataSourceText(before.submitDataSourceText);
        setSubmitDataSourceImages(before.submitDataSourceImages); setApplyToAllDirections(before.applyToAllDirections);
      };
    }
    if (info && !restoreEditorInfo.current) restoreEditorInfo.current = () => {
      setSubmitCity(draft.city); setSubmitLineName(draft.line.name);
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
    if (editorDrafts.some(draft => draft.localId !== editorTarget?.draft?.localId && !draft.target && !editorTarget?.target
      && draft.city === submitCity.trim() && draft.line.name === submitLineName.trim())) {
      alert('工作区已有同名的新线路。');
      return;
    }
    saveActiveWorkspace();
    restoreEditorInfo.current = null;
    setShowSubmitModal(false);
  };

  const handleOpenSubmitDialog = () => {
    if (editorPage && editorTarget?.draft) { openWorkspaceDraft(editorTarget.draft, true); return; }
    if (drawingCompleteError) {
      showDrawingHint(drawingCompleteError);
      return;
    }
    if (drawnPoints.length < 2 && editorLineStatus !== 'deleted') return;
    if (editorPage && editorTarget) {
      setSubmitCity(editorTarget.line.city || editQuery.get('city') || currentCity);
      setShowSubmitModal(true);
      return;
    }

    const AMap = (window as any).AMap;
    if (AMap && AMap.Geocoder) {
      const geocoder = new (amapSearch(AMap).Geocoder)();
      setLoading(true);
      geocoder.getAddress([drawnPoints[0].lng, drawnPoints[0].lat], (status: string, result: any) => {
        setLoading(false);
        if (status === 'complete' && result.regeocode) {
          const ac = result.regeocode.addressComponent;
          setSubmitCity(ac.city || ac.province || currentCity || '未知城市');
        } else {
          setSubmitCity(currentCity || '未知城市');
        }
        setShowSubmitModal(true);
      });
    } else {
      setSubmitCity(currentCity || '未知城市');
      setShowSubmitModal(true);
    }
  };

  const handleSubmitSubmission = async () => {
    const lineName = submitLineName.trim();
    const nickname = editorPage ? gameAccount?.displayName || gameAccount?.id || '' : submitUserNickname.trim();

    if (editorPage) { saveWorkspaceInfo(); return; }
    if (!lineName || !nickname) {
      alert('全部文本字段（线路名称、绘图者昵称）均为必填项！');
      return;
    }

    const preserveGeometry = Boolean(
      editorPage && editorTarget && editorTarget.originalPoints === drawnPoints && editorTarget.originalEdges === drawnEdges,
    );
    const serialized = preserveGeometry && editorTarget
      ? {
          polyline: editorTarget.line.path.map(([lng, lat]) => ({ lng, lat })),
          stops: editorTarget.line.via_stops.map(s => ({ name: s.name, location: s.location })),
        }
      : serializeDrawingGraph({
          nodes: drawnPoints,
          edges: drawnEdges,
          startNodeId: selectedPointIdx !== null ? drawnPoints[selectedPointIdx]?.id ?? null : null,
        });

    if ('error' in serialized) {
      alert(serialized.error);
      return;
    }

    const fullPolyline = serialized.polyline;
    const stops = serialized.stops;

    const submissionId = 'line_' + Date.now() + '_' + Math.floor(Math.random() * 1000);

    const submissionData = {
      id: submissionId,
      name: lineName,
      creatorNickname: nickname,
      city: submitCity,
      district: '',
      path: fullPolyline,
      via_stops: stops,
      status: 'pending',
      dataSourceText: submitDataSourceText || '',
      dataSourceImage: submitDataSourceImages.length > 0 ? JSON.stringify(submitDataSourceImages) : null,
      timestamp: Date.now()
    };

    // Save locally
    const updatedHistory = [submissionData, ...historicalSubmissions];
    setHistoricalSubmissions(updatedHistory);
    localStorage.setItem('user_drawn_lines_history', JSON.stringify(updatedHistory));

    // Submit to Firebase or Express backend folder
    try {
      setLoading(true);
      if (isFirebaseEnabled()) {
        const result = await submitLineToFirebase(submissionData);
        setLoading(false);
        if (result.success) {
          alert('您的自绘线路已成功通过服务器提交至审核列表中！后续可在“查看历史提交”中跟踪动态审核结果。');
          setDrawnPoints([]);
          setUndoStack([]);
          setRedoStack([]);
          setSelectedPointIdx(null);
          setIsDrawingMode(false);
          setShowSubmitModal(false);
          setSubmitLineName('');
          setSubmitDataSourceText('');
          setSubmitDataSourceImages([]);
          checkSubmissionStatuses(updatedHistory);
        } else {
          alert(`提交失败：${result.error || '无法保存该路线到服务器，请检查网络后重试。'}`);
        }
      } else {
        const res = await fetch(`${API_BASE_URL}/api/submissions/submit`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(submissionData)
        });
        const resData = await res.json();
        setLoading(false);

        if (resData.success) {
          alert('您的自绘线路已成功提交至“审核”文件夹！后续可在“查看历史提交”中查看审核结果状态。');
          setDrawnPoints([]);
          setUndoStack([]);
          setRedoStack([]);
          setSelectedPointIdx(null);
          setIsDrawingMode(false);
          setShowSubmitModal(false);
          setSubmitLineName('');
          setSubmitDataSourceText('');
          setSubmitDataSourceImages([]);
        } else {
          alert('提交失败: ' + (resData.error || '未知错误'));
        }
      }
    } catch (err: any) {
      setLoading(false);
      console.error('Submission error:', err);
      alert('提交失败，无法连接到服务器进行审核提交，请稍后再试。');
    }
  };

  const handleFooterClick = () => {
    const now = Date.now();
    // Use a tighter interval (600ms instead of 800ms) to ensure accidental clicks don't chain easily
    if (now - lastFooterClickTime < 600) {
      const nextCount = footerClickCount + 1;
      if (nextCount >= 3) {
        if (isAdminVerified) {
          setIsAdminVerified(false);
          setAdminSessionToken('');
          setShowAuditModal(false);
          setShowManageModal(false);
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
        setAdminSessionToken(payload.sessionToken);
        setShowAdminLogin(false);
        setAdminPassword('');
        fetchPendingSubmissions(payload.sessionToken);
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

  const fetchPendingSubmissions = async (customSession?: string) => {
    try {
      const session = customSession || adminSessionToken;
      if (!session) return;

      if (isFirebaseEnabled()) {
        const data = await getPendingSubmissionsFromFirebase(session);
        setPendingSubmissions(data || []);
      } else {
        const res = await fetch(`${API_BASE_URL}/api/admin/pending`, {
          headers: { 'x-admin-session': session }
        });
        const data = await res.json();
        setPendingSubmissions(data || []);
      }
    } catch (err) {
      console.error('Failed to query pending registrations:', err);
    }
  };

  const handleAdminAction = async (id: string, action: 'approve' | 'reject', rejectReason?: string) => {
    try {
      setLoading(true);
      if (isFirebaseEnabled()) {
        const success = await updateSubmissionStatusInFirebase(id, action === 'approve' ? 'approved' : 'rejected', rejectReason, adminSessionToken);
        setLoading(false);
        if (success) {
          alert(action === 'approve' ? '审核通过，已将该线路设置为正式发布状态！所有人现在都可以实时看到了！' : '线路已被拒绝，其退回原因已记录。');
          fetchPendingSubmissions();
          fetchApprovedLines();
          checkSubmissionStatuses(historicalSubmissions);
        } else {
          alert('管理员执行操作发生服务器数据库错误，请检查服务器日志后重试。');
        }
      } else {
        const pathUrl = action === 'approve' ? `${API_BASE_URL}/api/admin/approve` : `${API_BASE_URL}/api/admin/reject`;
        const res = await fetch(pathUrl, {
          method: 'POST',
          headers: { 
            'Content-Type': 'application/json',
            'x-admin-session': adminSessionToken
          },
          body: JSON.stringify({ id, rejectReason })
        });
        const data = await res.json();
        setLoading(false);

        if (data.success) {
          alert(action === 'approve' ? '审核通过，已将该线路从“审核”文件夹移至正式发布的“用户提交”文件夹！' : '线路已被拒绝，其退回原因已记录。');
          fetchPendingSubmissions();
          fetchApprovedLines();
          checkSubmissionStatuses(historicalSubmissions);
        } else {
          alert('管理员执行操作发生错误: ' + (data.error || '未知错误'));
        }
      }
    } catch (err: any) {
      setLoading(false);
      alert('请求网络发生网络错误: ' + err.message);
    }
  };

  const handleEditApprovedLine = async (id: string, newName: string) => {
    if (!newName.trim()) {
      alert('线路名称不能为空！');
      return;
    }
    try {
      setLoading(true);
      if (isFirebaseEnabled()) {
        const success = await editApprovedLineInFirebase(id, newName.trim(), adminSessionToken);
        setLoading(false);
        if (success) {
          alert('线路名称在云数据库中更新成功！');
          setEditingLineId(null);
          fetchApprovedLines();
        } else {
          alert('修改名称失败：云数据库写入异常。');
        }
      } else {
        const res = await fetch(`${API_BASE_URL}/api/admin/edit-approved`, {
          method: 'POST',
          headers: { 
            'Content-Type': 'application/json',
            'x-admin-session': adminSessionToken
          },
          body: JSON.stringify({ id, name: newName.trim() })
        });
        const data = await res.json();
        setLoading(false);
        if (data.success) {
          alert('线路名称已更新成功！');
          setEditingLineId(null);
          fetchApprovedLines();
        } else {
          alert('修改名称失败: ' + (data.error || '未知错误'));
        }
      }
    } catch (err: any) {
      setLoading(false);
      console.warn('Backend unavailable, falling back to local edit:', err);
      const localSaved = localStorage.getItem('client_approved_user_lines');
      if (localSaved) {
        try {
          let list = JSON.parse(localSaved);
          list = list.map((item: any) => item.id === id ? { ...item, name: newName.trim() } : item);
          localStorage.setItem('client_approved_user_lines', JSON.stringify(list));

          // Also edit history if it exists
          const histSaved = localStorage.getItem('user_drawn_lines_history');
          if (histSaved) {
            let hist = JSON.parse(histSaved);
            hist = hist.map((item: any) => item.id === id ? { ...item, name: newName.trim() } : item);
            localStorage.setItem('user_drawn_lines_history', JSON.stringify(hist));
            setHistoricalSubmissions(hist);
          }

          alert('【本地修改成功】线路名已在本地缓存中更新！');
          setEditingLineId(null);
          fetchApprovedLines();
        } catch (e) {
          console.error(e);
        }
      } else {
        alert('网络连接错误: ' + err.message);
      }
    }
  };

  const handleDeleteApprovedLine = async (id: string) => {
    try {
      setLoading(true);
      if (isFirebaseEnabled()) {
        const success = await deleteApprovedLineInFirebase(id, adminSessionToken);
        setLoading(false);
        if (success) {
          alert('线路从云数据库中删除成功！');
          setDeletingLineId(null);
          fetchApprovedLines();
          checkSubmissionStatuses(historicalSubmissions);
        } else {
          alert('删除线路失败：云数据库删除操作异常。');
        }
      } else {
        const res = await fetch(`${API_BASE_URL}/api/admin/delete-approved`, {
          method: 'POST',
          headers: { 
            'Content-Type': 'application/json',
            'x-admin-session': adminSessionToken
          },
          body: JSON.stringify({ id })
        });
        const data = await res.json();
        setLoading(false);
        if (data.success) {
          setDeletingLineId(null);
          fetchApprovedLines();
          checkSubmissionStatuses(historicalSubmissions);
        } else {
          alert('删除线路失败: ' + (data.error || '未知错误'));
        }
      }
    } catch (err: any) {
      setLoading(false);
      console.warn('Backend unavailable, falling back to local delete:', err);
      const localSaved = localStorage.getItem('client_approved_user_lines');
      const histSaved = localStorage.getItem('user_drawn_lines_history');

      let deletedFromLocal = false;
      if (localSaved) {
        try {
          let list = JSON.parse(localSaved);
          const initialLength = list.length;
          list = list.filter((item: any) => item.id !== id);
          if (list.length !== initialLength) {
            localStorage.setItem('client_approved_user_lines', JSON.stringify(list));
            deletedFromLocal = true;
          }
        } catch (e) {
          console.error(e);
        }
      }

      if (histSaved) {
        try {
          let hist = JSON.parse(histSaved);
          hist = hist.filter((item: any) => item.id !== id);
          localStorage.setItem('user_drawn_lines_history', JSON.stringify(hist));
          setHistoricalSubmissions(hist);
          deletedFromLocal = true;
        } catch (e) {
          console.error(e);
        }
      }

      if (deletedFromLocal) {
        setDeletingLineId(null);
        fetchApprovedLines();
        checkSubmissionStatuses(historicalSubmissions);
      } else {
        alert('网络连接错误: ' + err.message);
      }
    }
  };

  const handlePreviewLineOnMap = (line: any) => {
    const AMap = (window as any).AMap;
    if (AMap && mapInstance) {
      const lineToRender = {
        ...line,
        isUserSubmitted: true
      };
      renderBusLine(lineToRender, AMap, mapInstance, true, true, true);
    }
  };

  // Synchronize drawn points on active map instance
  useEffect(() => {
    const map = mapInstance;
    if (!map) return;
    const AMap = (window as any).AMap;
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
    const polylines: any[] = [];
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
    const markers: any[] = [];
    drawnPoints.forEach((pt, idx) => {
      const isSelected = selectedPointIdx === idx;
      const isCutPicked = isCutMode && cutStartIdx === idx;
      const connectable = !isCutMode && drawingSubMode !== 'select' && canConnectNodes({ nodes: drawnPoints, edges: drawnEdges, startNodeId: activeStartId }, activeStartId, pt.id);

      if (pt.isStop) {
        const nameLabel = (pt.name || '未命名站点').replace(/&/g, '&amp;').replace(/</g, '&lt;');
        const marker = new AMap.Marker({
          position: [pt.lng, pt.lat],
          anchor: 'center',
          offset: new AMap.Pixel(0, 0),
          content: `
            <div data-drawing-point="${idx}" class="relative flex items-center justify-center cursor-pointer ${drawingSubMode === 'select' ? 'editor-stop-hold-target' : ''}" style="width: ${isCutPicked || isSelected ? 15 : 12}px; height: ${isCutPicked || isSelected ? 15 : 12}px;">
              <div class="absolute bottom-full mb-1.5 left-1/2 transform -translate-x-1/2 px-2 py-0.5 ${isCutPicked ? 'bg-red-600 border-red-400' : isSelected ? 'bg-blue-600 border-blue-400' : 'bg-emerald-600 border-emerald-500'} text-white font-bold text-[9px] rounded-lg shadow-xl whitespace-nowrap border z-10">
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

  }, [drawnPoints, drawnEdges, isDrawingMode, selectedPointIdx, selectedEdgeId, cutStartIdx, mapInstance, reviewing, editorPage, editorLineStatus, drawingSubMode, handleDrawingNodeClick]);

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

  const lookupBuslineSearch = async (value: string, scopeOverride?: 'city' | 'all') => {
    const center = mapRef.current ? getLatLng(mapRef.current.getCenter()) : [116.4, 39.9] as Point;
    const rawQuery = value.trim();
    const activeScope = scopeOverride ?? searchScope;
    const cityHint = currentCity === '全国' ? '' : currentCity;

    // 1. Primary path: lightweight server-side national SQLite index (no multi-MB city download)
    try {
      const qs = new URLSearchParams({
        q: rawQuery,
        scope: activeScope,
        lng: center[0].toFixed(4),
        lat: center[1].toFixed(4),
      });
      if (cityHint) qs.set('city', cityHint);
      const res = await fetch(`/route-editor/search?${qs}`, { signal: AbortSignal.timeout(6000) });
      if (res.ok) {
        const data = (await res.json()) as { results?: any[] };
        if (Array.isArray(data.results)) {
          const mapped: BuslineSearchResult[] = data.results
            .filter(item => !editorPageRef.current || item.type === 'busstop' || item.type === 'busline')
            .map(item => {
            if (item.type === 'city') {
              return {
                type: 'city',
                name: item.city,
                city: item.city,
                shortName: item.shortName || item.city,
                lineCount: Number(item.lineCount) || 0,
                stopCount: Number(item.stopCount) || 0,
                center: item.center as Point,
                bounds: item.bounds,
              };
            }
            if (item.type === 'busstop') {
              return {
                type: 'busstop',
                name: item.name,
                city: item.city,
                location: item.location as Point,
                lineCount: Number(item.lineCount) || 0,
                sampleLines: item.sampleLines || '',
              };
            }
            return {
              type: 'busline',
              name: item.name,
              city: item.city,
              id: item.id,
              startStop: item.startStop || '',
              endStop: item.endStop || '',
              stime: item.stime || '',
              etime: item.etime || '',
              suspended: Boolean(item.suspended),
            };
          });
          return mapped;
        }
      }
    } catch {
      /* fall through to local cache search when offline or index unavailable */
    }

    // 2. Fallback path: local city cache search
    let query = rawQuery;
    let city = cityHint;
    const qualified = query.match(/^([^\s:：]+)[\s:：]+(.+)$/);
    if (qualified || !city) {
      const catalog = await loadPublishedCities().catch(() => []);
      const namedCity = qualified && catalog.find(entry =>
        entry.city.replace(/市$/, '') === qualified[1].replace(/市$/, ''));
      if (namedCity && qualified) {
        city = namedCity.city;
        query = qualified[2];
      } else if (!city) {
        const boundaries = await loadMapCityBoundaries().catch(() => []);
        city = findMapCity(boundaries, center)?.name ?? '';
      }
    }
    const shared = city ? await cityDataCache.get(city) : null;
    const userLines = showUserSubmittedData && localStorage.getItem('app_filter_user_submissions') !== 'true'
      ? approvedUserLines.filter(line => !line.city || !city || line.city.replace(/市$/, '') === city.replace(/市$/, ''))
        .map(line => ({ ...line, isUserSubmitted: true }))
      : [];
    const fallback = searchBuslineData(query, city, shared ? [shared] : [], userLines, isLineNameBlockedRef, center);
    return editorPageRef.current ? fallback.filter(item => item.type !== 'city') : fallback;
  };

  const selectBuslineSearchResult = async (result: BuslineSearchResult) => {
    searchContainerRef.current?.querySelector('input')?.blur();
    editorSearchContainerRef.current?.querySelector('input')?.blur();
    if (editorPageRef.current) {
      dismissSearchSuggestions();
      setSearchQuery(result.name);
      const map = mapRef.current;
      if (!map) return;
      if (result.type === 'busstop') {
        setEditorSearchedStop({ name: result.name, location: result.location });
        map.setZoomAndCenter(17, result.location);
      }
      if (result.type === 'busline') {
        await openWorkspaceDirection({ city: result.city || currentCity, id: result.id || result.line?.id || '', name: result.name });
      }
      return;
    }
    void handleManualSearch({ name: result.name, buslineSearchResult: result });
  };

  const runBuslineSearch = async (query: string, requestId: number, selectFirst: boolean, scopeOverride?: 'city' | 'all') => {
    try {
      const results = await lookupBuslineSearch(query, scopeOverride);
      if (requestId !== searchIdRef.current || !searchActiveRef.current) return;
      if (selectFirst && results[0]) selectBuslineSearchResult(results[0]);
      else setSuggestions(results);
    } catch {
      if (requestId === searchIdRef.current && searchActiveRef.current) setSuggestionsError('暂时无法读取已收录线路，请稍后重试。');
    } finally {
      if (requestId === searchIdRef.current) setSuggestionsLoading(false);
    }
  };

  const onSearchInputChange = (value: string, selectFirst = false, scopeOverride?: 'city' | 'all') => {
    const requestId = ++searchIdRef.current;
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    setSearchQuery(value);
    if (searchComposingRef.current) return;
    const query = value.trim();
    searchActiveRef.current = true;
    setSuggestionsLoading(!!query);
    setShowSuggestions(!!query);
    setSuggestions([]);
    setSuggestionsError('');
    if (!query) return;
    if (selectFirst) void runBuslineSearch(query, requestId, true, scopeOverride);
    else searchDebounceRef.current = setTimeout(() => void runBuslineSearch(query, requestId, false, scopeOverride), 160);
  };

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
    if (!map || !(window as any).AMap) return;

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
        selectionMarkerRef.current = new (window as any).AMap.Marker({
          position: selectionPos,
          content: content,
          offset: new (window as any).AMap.Pixel(-20, -40),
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
    let map: any;
    let disposed = false;
    let watchdogTimer: any = null;

    const configController = new AbortController();
    const configTimeout = window.setTimeout(() => configController.abort(), 2500);
    void mapKeyForPage(configController.signal).then(key => {
      window.clearTimeout(configTimeout);
      if (disposed) return null;
      return AMapLoader.load({
        key,
        version: '2.0',
        plugins: gamePage ? [] : ['AMap.Scale', 'AMap.ToolBar', 'AMap.Geocoder', 'AMap.Geolocation', 'AMap.Driving', 'AMap.Walking'],
      });
    }).then((AMap) => {
      if (disposed) return;
      if (watchdogTimer) clearTimeout(watchdogTimer);
      const savedCenter = localStorage.getItem('map_center');
      let initialCenter = [116.331398, 39.717646];
      if (savedCenter) {
        try {
          initialCenter = JSON.parse(savedCenter);
          if (!Array.isArray(initialCenter) || initialCenter.length < 2) {
            initialCenter = [116.331398, 39.717646];
          }
        } catch (e) {
          console.error('Invalid saved map center', e);
        }
      }
      const savedZoom = localStorage.getItem('map_zoom');
      const initialZoom = savedZoom ? parseFloat(savedZoom) : zoomLevel;

      map = new AMap.Map(containerRef.current, {
        center: initialCenter, 
        zoom: initialZoom,
        viewMode: '2D',
        mapStyle: 'amap://styles/light', 
        features: ['bg', 'point', 'road', 'building'],
        lang: 'zh_cn'
      });

      mapRef.current = map;
      setMapInstance(map);

      let boundaries: Awaited<ReturnType<typeof loadMapCityBoundaries>> | undefined;
      const updateMapCity = () => {
        if (!boundaries) return;
        const city = findMapCity(boundaries, getLatLng(map.getCenter()));
        setCurrentCity(city?.name ?? '全国');
      };
      if (!gamePage) {
        void loadMapCityBoundaries().then(data => {
          if (disposed) return;
          boundaries = data;
          updateMapCity();
        }).catch(() => {});
      }
      // Initialize groups for high performance clearing/adding
      markerGroupRef.current = new AMap.OverlayGroup();
      lineGroupRef.current = new AMap.OverlayGroup();
      priorityCoverageRef.current = new AMap.OverlayGroup();
      map.add([markerGroupRef.current, lineGroupRef.current, priorityCoverageRef.current]);

      setLoading(false);

      const saveMapState = () => {
        if (gamePage || !map) return;
        const center = map.getCenter();
        const zoom = map.getZoom();
        localStorage.setItem('map_center', JSON.stringify([center.lng, center.lat]));
        localStorage.setItem('map_zoom', zoom.toString());
      };

      map.on('moveend', () => {
        syncVisibleStopsRef.current();
        updateMapCity();
        saveMapState();
      });

      map.on('zoomend', () => {
        syncVisibleStopsRef.current();
        updateMapCity();
        const newZoom = map.getZoom();
        setZoomLevel((prevZoom) => {
          return newZoom;
        });
        saveMapState();
      });

      const defaultClickHandler = (e: any) => {
        if (gamePage || isMinigameActiveRef.current) return;
        if (isDrawingModeRef.current) {
          handleDrawingMapClick(e);
          return;
        }
        if (editorPageRef.current) return;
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
      };

      defaultMapClickHandlerRef.current = defaultClickHandler;
      mapClickHandlerRef.current = defaultClickHandler;
      map.on('click', defaultClickHandler);
    }).catch(e => {
      if (disposed) return;
      if (watchdogTimer) clearTimeout(watchdogTimer);
      console.error('AMapLoader load error:', e);
      setLoading(false);
      setApiErrorNotification('公共高德地图服务暂时不可用，请稍后刷新。');
    });

    return () => {
      disposed = true;
      configController.abort();
      window.clearTimeout(configTimeout);
      if (watchdogTimer) clearTimeout(watchdogTimer);
      if (map) {
        if (satelliteLayerRef.current) {
          try { satelliteLayerRef.current.setMap(null); } catch (e) {}
          satelliteLayerRef.current = null;
        }
        if (roadNetLayerRef.current) {
          try { roadNetLayerRef.current.setMap(null); } catch (e) {}
          roadNetLayerRef.current = null;
        }
        if (mapClickHandlerRef.current) map.off('click', mapClickHandlerRef.current);
        roadViewportCleanupRef.current?.();
        timelineOverlaysRef.current.forEach(entry => (entry.overlay as any).destroy?.());
        timelineOverlaysRef.current = [];
        map.destroy();
        if (mapRef.current === map) mapRef.current = null;
      }
    };
  }, []);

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

  // Handle Base Map Visibility and Satellite Layer
  useEffect(() => {
    if (!mapInstance) return;
    try {
      const AMap = (window as any).AMap;
      const layers = mapInstance.getLayers();

      if (AMap && AMap.TileLayer) {
        if (!satelliteLayerRef.current && AMap.TileLayer.Satellite) {
          satelliteLayerRef.current = new AMap.TileLayer.Satellite({ zIndex: 1 });
        }
        if (!roadNetLayerRef.current && AMap.TileLayer.RoadNet) {
          roadNetLayerRef.current = new AMap.TileLayer.RoadNet({ zIndex: 2 });
        }
      }

      const satLayer = satelliteLayerRef.current;
      const roadNetLayer = roadNetLayerRef.current;

      if (!showBaseMap) {
        // Completely hidden: hide satellite, hide vector tiles
        if (satLayer) {
          try { satLayer.setMap(null); } catch (e) {}
        }
        if (roadNetLayer) {
          try { roadNetLayer.setMap(null); } catch (e) {}
        }
        if (layers[0]) layers[0].setOpacity(0);
        mapInstance.setFeatures([]);
        mapInstance.setMapStyle('amap://styles/whitesmoke');
      } else if (useSatelliteMap) {
        // Satellite mode: show satellite and roadnet layers
        if (layers[0]) layers[0].setOpacity(0);
        mapInstance.setFeatures([]);
        if (satLayer) {
          try { satLayer.setMap(mapInstance); } catch (e) {}
        }
        if (roadNetLayer) {
          try { roadNetLayer.setMap(mapInstance); } catch (e) {}
        }
      } else {
        // Standard vector base map
        if (satLayer) {
          try { satLayer.setMap(null); } catch (e) {}
        }
        if (roadNetLayer) {
          try { roadNetLayer.setMap(null); } catch (e) {}
        }
        if (layers[0]) layers[0].setOpacity(1);
        const hideMapLabels = gamePage && gameState === 'playing' && gameMode !== 'accessibility';
        mapInstance.setFeatures(hideMapLabels ? ['bg', 'road', 'building'] : ['bg', 'point', 'road', 'building']);
        mapInstance.setMapStyle('amap://styles/light');
      }
    } catch (e) {
      // Ignore errors if map is being destroyed
    }
  }, [showBaseMap, useSatelliteMap, mapInstance, gamePage, gameState, gameMode]);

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
        handleDrawingMapClick(e);
        return;
      }
      if (!e?.lnglat) return;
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
          const closestSegmentProjectedVisual = getProjection(clickLngLat, closest.data.offsetStart, closest.data.offsetEnd);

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

  useEffect(() => {
    if (!showTimeline || !mapRef.current || !(window as any).AMap) return;
    const map = mapRef.current;
    lineGroupRef.current?.hide();
    markerGroupRef.current?.hide();
    const oldClick = mapClickHandlerRef.current;
    if (oldClick) map.off('click', oldClick);
    return () => {
      lineGroupRef.current?.show();
      markerGroupRef.current?.show();
      if (oldClick) map.on('click', oldClick);
    };
  }, [showTimeline]);

  useEffect(() => {
    if (!showTimeline || !mapInstance || !(window as any).AMap) return;
    const map = mapInstance;
    const AMap = (window as any).AMap;
    if (tiledTimeline) {
      const selectTileRoad = (event: any) => {
        if (!event?.lnglat) return;
        const point = getLatLng(event.lnglat);
        const routes = viewportSelectionRef.current?.routesAt(point) ?? [];
        if (!routes.some(route => isLineOperating(route, timelineMinuteRef.current) === true)) return;
        selectedViewportRoutesRef.current = routes;
        setSelectedStop(null);
        setSelectionPos(point);
        setTopCard('stop');
        setSelectedSegmentName('当前路段');
        setSelectedSegmentAddress(null);
        setSelectedSegmentLines([...new Set(routes.map(route => route.name))]);
      };
      map.on('click', selectTileRoad);
      return () => { map.off('click', selectTileRoad); };
    }
    const indexedRoutes = timelineLines.filter(line => line.path?.length > 1).map(line => {
      const path = line.path.map(getLatLng);
      return { name: line.name, path, displayPath: path };
    });
    const routeIndex = new RouteRenderIndex(indexedRoutes);
    const linesByName = new Map(timelineLines.map(line => [line.name, line]));
    const selectTimelineRoad = (event?: any) => {
      const lnglat = event?.lnglat;
      if (!lnglat) return;
      const point: [number, number] = [lnglat.getLng(), lnglat.getLat()];
      if (pickPlannerMapStop(point, map)) return;
      const names = [...new Set(routeIndex.query(point, 0.00018).flatMap(hit => [...hit.lines]))];
      if (!names.length) return;
      selectedViewportRoutesRef.current = [];
      setSelectedStop(null);
      setActiveBusLine(null);
      setSelectionPos(point);
      setSelectedSegmentName('当前路段');
      setSelectedSegmentAddress(null);
      setSelectedSegmentLines(names);
      setTopCard('stop');
    };
    const entries = new Map<string, TimelineOverlayEntry & { overlay: ReturnType<typeof lazyTimelineRoute> }>();
    let frame = 0;
    const updateViewport = () => {
      if (frame) cancelAnimationFrame(frame);
      const bounds = map.getBounds();
      if (!bounds) return;
      const sw = bounds.getSouthWest(), ne = bounds.getNorthEast();
      const lngPad = (ne.lng - sw.lng) * .08, latPad = (ne.lat - sw.lat) * .08;
      const paths = routeIndex.visiblePaths({
        minLng: sw.lng - lngPad, maxLng: ne.lng + lngPad,
        minLat: sw.lat - latPad, maxLat: ne.lat + latPad,
      });
      // One SDK object can draw every visible direction with the same hours
      // and color. Keep individual paths in the road index for hit testing.
      const groups = new Map<string, { line: BusLine; segments: [number, number][][] }>();
      for (const [name, segments] of paths) {
        const line = linesByName.get(name)!;
        const key = JSON.stringify([line.stime, line.etime, !!line.isUserSubmitted]);
        const group = groups.get(key);
        if (group) segments.forEach(segment => group.segments.push(segment));
        else groups.set(key, { line, segments });
      }
      for (const [name, entry] of entries) {
        if (groups.has(name)) continue;
        entry.overlay.destroy();
        entries.delete(name);
      }
      const pending = groups.entries();
      const addVisible = () => {
        frame = 0;
        const deadline = performance.now() + 8;
        for (let next = pending.next(); !next.done; next = pending.next()) {
          const [name, { line, segments }] = next.value;
          let entry = entries.get(name);
          if (!entry) {
            const overlay = lazyTimelineRoute(map, AMap, {
              strokeColor: line.suspended ? '#94a3b8' : line.isUserSubmitted ? '#BA55D3' : '#346DB3',
              strokeWeight: lineThickness === 'thin' ? 3 : 6,
              strokeOpacity: 0.9, lineJoin: 'round', lineCap: 'round',
              isOutline: true, outlineColor: '#ffffff',
              borderWeight: lineThickness === 'thin' ? 0.5 : 1.5,
              zIndex: 55, bubble: true,
            }, selectTimelineRoad);
            const visible = isLineOperating(line, timelineMinuteRef.current) === true;
            if (!visible) overlay.hide();
            entry = { line, overlay, visible };
            entries.set(name, entry);
          }
          entry.overlay.setPaths(segments);
          if (performance.now() >= deadline) {
            frame = requestAnimationFrame(addVisible);
            break;
          }
        }
        timelineOverlaysRef.current = [...entries.values()];
      };
      frame = requestAnimationFrame(addVisible);
    };
    const events = ['moveend', 'zoomend', 'resize'];
    events.forEach(event => map.on(event, updateViewport));
    updateViewport();
    return () => {
      cancelAnimationFrame(frame);
      events.forEach(event => map.off(event, updateViewport));
      entries.forEach(entry => entry.overlay.destroy());
      timelineOverlaysRef.current = [];
    };
  }, [showTimeline, tiledTimeline, timelineLines, mapInstance, lineThickness]);

  useEffect(() => {
    if (showTimeline && !tiledTimeline) updateTimelineVisibility(timelineOverlaysRef.current, timelineMinute);
  }, [showTimeline, tiledTimeline, timelineMinute]);

  useEffect(() => {
    if (!showTimeline || !timelinePlaying) return;
    const timer = window.setInterval(() => {
      setTimelineMinute(minute => minute >= 1439 ? 0 : (Math.round(minute * 3) + 1) / 3);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [showTimeline, timelinePlaying]);

  useEffect(() => {
    if (!showTimeline) {
      setTimelinePlaying(false);
      setTimelineLines(previous => previous.length ? [] : previous);
    }
  }, [showTimeline]);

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

  const getDistSq = (p1: [number, number], p2: [number, number]) => {
    const dx = p1[0] - p2[0];
    const dy = p1[1] - p2[1];
    return dx * dx + dy * dy;
  };

  const getProjection = (p: [number, number], v: [number, number], w: [number, number]): [number, number] => {
    const l2 = getDistSq(v, w);
    if (l2 === 0) return v;
    let t = ((p[0] - v[0]) * (w[0] - v[0]) + (p[1] - v[1]) * (w[1] - v[1])) / l2;
    t = Math.max(0, Math.min(1, t));
    return [
      v[0] + t * (w[0] - v[0]),
      v[1] + t * (w[1] - v[1])
    ];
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

  const closeRouteCards = () => {
    closeActiveLine();
    closeStopOrSegment();
  };

  const previewRouteDirection = (line: BusLine) => {
    const map = mapRef.current;
    const AMap = (window as any).AMap;
    if (!map || !AMap) return;
    setShowTimeline(false);
    renderBusLine(line, AMap, map);
  };

  const backFromRouteFamily = () => {
    const initial = routeFamily?.initial;
    if (!initial) {
      closeActiveLine();
      return;
    }
    setRouteFamily(undefined);
    if (initial.id !== activeBusLine?.id || initial.name !== activeBusLine?.name) {
      previewRouteDirection(initial);
    }
  };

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
  };
  const activeWorkspace = editorTarget?.draft?.localId;
  const workspaceRows = editorDrafts.map(draft => draft.localId !== activeWorkspace ? draft : {
    ...draft,
    line: { ...draft.line, ...editedSchedule(draft.line), name: submitLineName, suspended: editorLineStatus === 'suspended' },
    action: editorLineStatus === 'deleted' ? 'delete' as const : undefined,
    workspace: { ...draft.workspace, changed: (draft.workspace?.changed ?? true) || workspaceRouteChanged,
      incomplete: Boolean((editorLineStatus !== 'deleted' && editorScheduleIncomplete) || drawingCompleteError || !submitCity.trim() || submitCity === '全国' || !submitLineName.trim()) },
  });
  const readyWorkspaceRows = workspaceRows.filter(draft => (draft.workspace?.changed ?? true) && !draft.workspace?.incomplete && !draft.missingTarget);
  const beginWorkspaceLine = () => {
    if (isRoutingRef.current || editorSubmitting) return;
    saveActiveWorkspace();
    startEditorDrawing();
  };
  const branchWorkspaceLine = async (draft: EditorDraft) => {
    if (editorSubmitting || !gameAccount || isRoutingRef.current) return;
    const fresh = saveActiveWorkspace();
    const source = fresh?.localId === draft.localId ? fresh : draft;
    const base = workspaceBranchBase(source.line.name);
    if (!base || !source.city.trim() || source.city === '全国') {
      throw Error('请先填写原线路的名称和城市。');
    }
    const query = new URLSearchParams({ city: source.city, name: source.line.name });
    const remote = await routeEditRequest<{ number: number }>('/line/branch-number?' + query);
    if (!editorPageRef.current) return;
    const cityName = source.city.trim().replace(/市$/, '');
    const localId = crypto.randomUUID();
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
  const sendEditorDrafts = async (all: boolean, contribution: Contribution) => {
    if (editorSubmitting || !gameAccount || isRoutingRef.current) return;
    const fresh = saveActiveWorkspace();
    const workspace = editorDrafts.map(draft => draft.localId === fresh?.localId ? fresh : draft);
    const ready = workspace.filter(draft => (draft.workspace?.changed ?? true) && !draft.workspace?.incomplete && !draft.missingTarget);
    const active = ready.find(draft => draft.localId === activeWorkspace);
    const selected = all ? ready : active ? [active] : ready.length === 1 && !activeWorkspace ? ready : [];
    if (!selected.length) return;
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
    const groups = new Map<string, EditorDraft[]>();
    for (const draft of [...selected, ...additions]) {
      const city = draft.city.trim().replace(/市$/, '');
      groups.set(city, [...(groups.get(city) ?? []), draft]);
    }
    const failures: string[] = [];
    let sentCount = 0;
    try {
      for (const [city, drafts] of groups) {
        try {
          const revisions = new Set(drafts.flatMap(draft => draft.revision ? [draft.revision] : []));
          await submitRouteEdit(city, 'mixed', drafts.map(({ line, target, action, base, reason, photos, source }) =>
            ({ line, target, action, base, reason, photos, source })), contribution, revisions.values().next().value);
          const sent = new Set(drafts.map(draft => draft.localId));
          setEditorDrafts(current => current.filter(draft => !sent.has(draft.localId)));
          if (activeWorkspace && sent.has(activeWorkspace)) endEditorDrawing();
          sentCount += sent.size;
          setEditorVersion(value => value + 1);
        } catch (error) {
          failures.push(`${city} · ${error instanceof Error ? error.message : '提交失败。'}`);
        }
      }
      setEditorSubmitNotice(failures.length ? failures.join('；') : `已提交 ${sentCount} 个线路方向审核。`);
    } finally { setEditorSubmitting(false); }
  };
  const isEditorDeleted = editorLineStatus === 'deleted';
  const toolGroup = 'inline-flex items-center gap-1 rounded-xl bg-m3-surface-container/75 p-1 border border-m3-outline-variant/50';
  const segBtn = (active: boolean, danger = false) =>
    `workspace-control inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition disabled:opacity-35 ${
      active
        ? danger
          ? 'bg-red-600 text-white shadow-sm'
          : 'bg-m3-primary text-m3-on-primary shadow-sm'
        : 'text-m3-on-surface hover:bg-m3-primary-container/70'
    }`;
  const groupIconBtn = 'workspace-control inline-flex h-8 w-8 items-center justify-center rounded-lg text-m3-on-surface hover:bg-m3-primary-container/80 disabled:opacity-35';
  const editorTools = isDrawingMode && <>
    <div className="editor-tool-row">
      {/* Group 1: Draw & Select Mode */}
      <div className={toolGroup} role="group" aria-label="绘制模式">
        <button type="button" className={segBtn(!isEditorDeleted && drawingSubMode === 'snap')} onClick={() => setDrawingSubMode('snap')} disabled={isEditorDeleted} aria-pressed={!isEditorDeleted && drawingSubMode === 'snap'} title="智能吸附"><Magnet size={14}/><span>吸附</span></button>
        <button type="button" className={segBtn(!isEditorDeleted && drawingSubMode === 'straight')} onClick={() => setDrawingSubMode('straight')} disabled={isEditorDeleted} aria-pressed={!isEditorDeleted && drawingSubMode === 'straight'} title="直线连接"><GitCommit size={14}/><span>直线</span></button>
        <button type="button" className={segBtn(!isEditorDeleted && drawingSubMode === 'select')} onClick={() => setDrawingSubMode('select')} disabled={isEditorDeleted || !drawnPoints.length} aria-pressed={!isEditorDeleted && drawingSubMode === 'select'} title="选择节点或线段，长按站点可移动"><MousePointer2 size={14}/><span>选择</span></button>
      </div>

      {/* Standalone: Cut Segment */}
      <button
        type="button"
        onClick={() => setDrawingSubMode(m => m === 'cut' ? 'snap' : 'cut')}
        disabled={isEditorDeleted || !drawnEdges.length}
        aria-pressed={!isEditorDeleted && drawingSubMode === 'cut'}
        title="切断两站间线路"
        className={`workspace-control inline-flex items-center gap-1 rounded-xl border px-3 py-2 text-xs font-bold transition disabled:opacity-35 ${
          !isEditorDeleted && drawingSubMode === 'cut'
            ? 'border-red-600 bg-red-600 text-white shadow-sm'
            : 'border-m3-outline-variant/50 bg-m3-surface-container/75 text-m3-on-surface hover:bg-red-50 hover:text-red-700'
        }`}
      ><Scissors size={14}/><span>切断</span></button>

      {/* Group 2: Node & Loop Tools */}
      <div className={toolGroup} role="group" aria-label="节点工具">
        <button type="button" className={groupIconBtn} onClick={handleAddStopAtSelected} disabled={isEditorDeleted || selectedPointIdx === null} aria-label="设置站点" title="设置/命名站点"><MapPin size={16}/></button>
        <button type="button" className={groupIconBtn} onClick={handleCloseLoop} disabled={isEditorDeleted || drawnPoints.length < 3} aria-label="闭合环线" title="闭合环线"><RotateCcw size={16}/></button>
      </div>

      {/* Group 2b: Explicit Delete Stop vs Delete Point */}
      <div className={toolGroup} role="group" aria-label="删除站点或节点">
        <button
          type="button"
          onClick={() => selectedPointIdx !== null && handleClearStopAtIndex(selectedPointIdx)}
          disabled={isEditorDeleted || selectedPointIdx === null || !drawnPoints[selectedPointIdx]?.isStop}
          title="删除站点：仅清空此点的站数据，保留节点和连线"
          className="workspace-control inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-bold text-amber-800 transition hover:bg-amber-100/80 disabled:opacity-35"
        >
          <span>删除站点</span>
        </button>
        <button
          type="button"
          onClick={() => {
            if (selectedEdgeId) handleDeleteDrawingEdge(selectedEdgeId);
            else if (selectedPointIdx !== null) handleDeletePointAtIndex(selectedPointIdx);
          }}
          disabled={isEditorDeleted || (!selectedEdgeId && selectedPointIdx === null)}
          title="删除所选节点或线段"
          className="workspace-control inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-bold text-red-700 transition hover:bg-red-100/80 disabled:opacity-35"
        >
          <Trash2 size={13}/>
          <span>删除</span>
        </button>
      </div>

      {/* Group 3: History */}
      <div className={toolGroup} role="group" aria-label="撤销重做">
        <button type="button" className={groupIconBtn} onClick={handleUndo} disabled={isEditorDeleted || !undoStack.length} aria-label="撤销" aria-keyshortcuts="Control+Z Meta+Z" title="撤销（Ctrl/⌘ + Z）"><Undo size={16}/></button>
        <button type="button" className={groupIconBtn} onClick={handleRedo} disabled={isEditorDeleted || !redoStack.length} aria-label="重做" aria-keyshortcuts="Control+Y Control+Shift+Z Meta+Shift+Z" title="重做（Ctrl + Y 或 Ctrl/⌘ + Shift + Z）"><Redo size={16}/></button>
      </div>

      {/* Group 4: Route Status (existing route only) */}
      {(editorTarget?.target || editorTarget?.draft?.missingTarget) && (
        <div className={toolGroup} role="group" aria-label="线路状态">
          <button
            type="button"
            disabled={isEditorDeleted}
            aria-pressed={editorLineStatus === 'suspended'}
            onClick={() => setEditorLineStatus(s => s === 'suspended' ? 'normal' : 'suspended')}
            className={`workspace-control rounded-lg px-2.5 py-1.5 text-xs font-bold transition disabled:opacity-35 ${
              editorLineStatus === 'suspended'
                ? 'bg-slate-700 text-white shadow-sm'
                : 'text-slate-700 hover:bg-slate-200/80'
            }`}
          >停运线路</button>
          <button
            type="button"
            aria-pressed={isEditorDeleted}
            onClick={() => setEditorLineStatus(s => s === 'deleted' ? (editorTarget?.line.suspended ? 'suspended' : 'normal') : 'deleted')}
            className={`workspace-control rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
              isEditorDeleted
                ? 'bg-red-600 text-white shadow-sm'
                : 'text-red-700 hover:bg-red-100/80'
            }`}
          >不存在线路</button>
        </div>
      )}

      {/* Group 5: Actions */}
      <div className="ml-auto inline-flex items-center gap-1.5">
        <button type="button" className={groupIconBtn + ' bg-m3-surface-container/75 border border-m3-outline-variant/50'} onClick={openNoticeManually} disabled={isEditorDeleted} aria-label="绘制帮助" title="绘制帮助"><Info size={16}/></button>
        <button type="button" className="workspace-control rounded-xl bg-m3-primary px-3.5 py-2 text-xs font-bold text-m3-on-primary shadow-sm disabled:opacity-40"
          onClick={handleOpenSubmitDialog} disabled={editorSubmitting}>线路信息</button>
        {showExitConfirm ? <>
          <button type="button" className={editorControl + ' text-xs py-1.5'} onClick={() => { if (activeWorkspace) removeWorkspaceLine(activeWorkspace); else endEditorDrawing(); }}>放弃</button>
          <button type="button" className={editorControl + ' text-xs py-1.5'} onClick={() => setShowExitConfirm(false)}>继续</button>
        </> : <button type="button" className={groupIconBtn + ' bg-m3-surface-container/75 border border-m3-outline-variant/50'} onClick={() => drawnPoints.length ? setShowExitConfirm(true) : endEditorDrawing()} aria-label="退出编辑" title="退出编辑"><X size={16}/></button>}
      </div>
    </div>
  </>;
  if (!gamePage) return (
    <div className={'busline-map flex h-dvh w-full flex-col overflow-hidden bg-m3-surface-container-low font-sans text-slate-900 relative selection:bg-m3-primary/20' + (editorPage ? ' editor-workspace' : '')}
      data-editor-family={editorPage && !reviewing ? 'true' : undefined}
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
                  onCompositionStart={() => { searchComposingRef.current = true; searchIdRef.current++; if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current); }}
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
              {!routeEditorEnabled && showUserSubmittedData && (
                <div className="pointer-events-auto shrink-0">
                  <button 
                    onClick={() => {
                      setIsDrawingMode(true);
                      setDrawnPoints([]);
                      setUndoStack([]);
                      setRedoStack([]);
                      setSelectedPointIdx(null);
                      setShowExitConfirm(false);
                      setIsBoxSelectMode(false);
                      setBoxSelectedStops([]);
                    }}
                    className="backdrop-blur-md bg-m3-surface/90 border border-m3-outline-variant/30 w-[42px] h-[42px] rounded-2xl shadow-sm flex items-center justify-center text-slate-700 hover:bg-m3-surface-container-high hover:scale-105 transition-all duration-200 active:scale-90 group"
                    title="进入线路绘制模式"
                  >
                    <Paintbrush className="w-4.5 h-4.5 text-slate-700 group-hover:text-m3-primary transition-transform group-hover:scale-110" />
                  </button>
                </div>
              )}

              {/* Admin-only buttons if verified */}
              {isAdminVerified && (
                <>
                  {/* Audit Review FAB */}
                  <div className="pointer-events-auto shrink-0">
                    <button 
                      onClick={() => {
                        setShowAuditModal(p => !p);
                        setShowManageModal(false);
                        fetchPendingSubmissions();
                      }}
                      className={`backdrop-blur-md border border-m3-outline-variant/30 w-[42px] h-[42px] rounded-2xl shadow-sm flex items-center justify-center transition-all duration-200 active:scale-90 group ${showAuditModal ? 'bg-amber-600 text-white hover:scale-105' : 'bg-m3-surface/90 text-amber-700 hover:bg-m3-surface-container-high hover:scale-105'}`}
                      title="自绘线路待审核中心"
                    >
                      <ClipboardCheck className="w-4.5 h-4.5 transition-transform group-hover:scale-110" />
                    </button>
                  </div>

                  {/* Data Management FAB */}
                  <div className="pointer-events-auto shrink-0">
                    <button 
                      onClick={() => {
                        setShowManageModal(p => !p);
                        setShowAuditModal(false);
                        fetchApprovedLines();
                      }}
                      className={`backdrop-blur-md border border-m3-outline-variant/30 w-[42px] h-[42px] rounded-2xl shadow-sm flex items-center justify-center transition-all duration-200 active:scale-90 group ${showManageModal ? 'bg-m3-primary text-m3-on-primary hover:scale-105' : 'bg-m3-surface/90 text-slate-700 hover:bg-m3-surface-container-high hover:scale-105'}`}
                      title="批量管理已发布的用户数据"
                    >
                      <Database className="w-4.5 h-4.5 transition-transform group-hover:scale-110" />
                    </button>
                  </div>
                </>
              )}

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
      {editorPage && <RouteEditPanel signedIn={Boolean(gameAccount)} loading={gameAuthLoading}
        onSignIn={() => { setSettingsTab('profile'); setShowSettings(true); }} onBack={() => { saveActiveWorkspace(); exitEditor(); }} onDraw={beginWorkspaceLine} version={editorVersion}
        tab={editorTab} onTab={setEditorTab} onComparison={pair => { setReviewComparison(pair); setReviewView('both'); }}
        tools={editorTools} editing={isDrawingMode} editorName={submitLineName} familyName={editorFamilyName}
        accountName={gameAccount?.displayName} mapReady={Boolean(mapInstance)} linkedRouteName={editQuery.get('name')}
        accountId={gameAccount?.id} onEditDraft={openWorkspaceDraft}
        drafts={workspaceRows} activeDraftId={activeWorkspace} readyDraftIds={readyWorkspaceRows.map(draft => draft.localId)}
        submitting={editorSubmitting} submitNotice={editorSubmitNotice} onSubmitDrafts={sendEditorDrafts}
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
          <ViewportTransitLayer map={mapInstance}
            enabled={!reviewing && !exploreCity && sharedCityDataEnabled && (!showTimeline || tiledTimeline) && !showMinigameModal}
            timelineMinute={tiledTimeline ? timelineMinute : undefined} onTimelineStats={setTimelineTileStats}
            suspendNeighborPrefetch={plannerPreloading || tiledTimeline}
            stationMode={stationMode} thick={lineThickness === 'thick'} stationLineStats={stationLineStats}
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
          <div ref={containerRef} onContextMenuCapture={openDrawingContextMenu}
            onPointerDownCapture={startStationHold} onPointerMoveCapture={trackStationPointer} onPointerUpCapture={finishStationHold}
            onPointerCancelCapture={cancelStationMove} onLostPointerCapture={event => {
              if (stationHold.current?.pointerId === event.pointerId) cancelStationMove();
            }} onPointerLeave={() => {
              if (stationHold.current && !stationHold.current.dragging) resetStationHold();
              if (!stationHold.current?.dragging && stationMoveMarker.current) stationMoveMarker.current.hidden = true;
            }}
            onClickCapture={handleStationPlacementClick} data-moving-station={Boolean(movingStation)}
            className={`w-full h-full bg-white shadow-inner ${editorPage ? 'overflow-hidden rounded-2xl' : ''}`} id="amap-container" />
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
                  onCompositionStart={() => { searchComposingRef.current = true; searchIdRef.current++; if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current); }}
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
                                    {point.name || `站点${orderPos + 1}`}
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

        {/* Custom Drawing Mode HUD Floating Toolbar Panel */}
        {!editorPage && isDrawingMode && (
          <div className="fixed bottom-12 left-1/2 -translate-x-1/2 z-30 w-[95%] max-w-3xl backdrop-blur-2xl bg-slate-900/95 text-white border border-slate-700/80 rounded-3xl p-4 shadow-[0_20px_50px_rgba(0,0,0,0.5)] flex flex-col md:flex-row items-center justify-between gap-4 pointer-events-auto">
            {/* Left instructions or stats */}
            <div className="flex items-center gap-3">
              <button
                onClick={openNoticeManually}
                className="backdrop-blur-md bg-slate-800 hover:bg-slate-700/80 border border-slate-700/80 p-2 rounded-xl text-emerald-400 hover:text-emerald-300 transition-all active:scale-95 flex items-center justify-center shrink-0"
                title="查看绘制功能提示"
              >
                <Info className="w-3.5 h-3.5" />
              </button>
              <div className="flex flex-col">
                <span className="text-[10px] font-black uppercase text-slate-400 tracking-wider">绘制模式</span>
                <span className="text-xs font-bold text-slate-200">
                  {drawnPoints.length === 0 
                    ? '点击地图即可绘制' 
                    : `已绘: ${drawnPoints.length}点 | 站台: ${drawnPoints.filter(p => p.isStop).length}个`
                  }
                </span>
              </div>
            </div>

            {/* Button groups */}
            <div className="flex items-center flex-wrap gap-2 md:gap-2.5">
              <button
                onClick={() => setShowHistoryModal(true)}
                className="px-3.5 py-2 rounded-xl bg-slate-800 border border-slate-700 text-xs font-bold hover:bg-slate-700 active:scale-95 transition-all text-slate-300"
                title="查看历史提交"
              >
                查看历史提交
              </button>

              {/* Mode Switcher Group */}
              <div className="flex items-center bg-slate-850 border border-slate-800 rounded-xl p-0.5 shadow-inner shrink-0">
                <button
                  type="button"
                  onClick={() => setDrawingSubMode('snap')}
                  className={`px-3 py-1.5 rounded-lg flex items-center gap-1 text-xs font-black transition-all ${
                    drawingSubMode === 'snap'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40'
                  }`}
                  title="智能吸附：沿道路智能寻路吸附"
                >
                  <Magnet className="w-3.5 h-3.5" />
                  <span>智能吸附</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDrawingSubMode('straight')}
                  className={`px-3 py-1.5 rounded-lg flex items-center gap-1 text-xs font-black transition-all ${
                    drawingSubMode === 'straight'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40'
                  }`}
                  title="直线：点击位置直接连直线"
                >
                  <GitCommit className="w-3.5 h-3.5" />
                  <span>直线</span>
                </button>
              </div>

              <button
                onClick={handleAddStopAtSelected}
                disabled={selectedPointIdx === null}
                className="p-2.5 rounded-xl bg-blue-600/95 text-white border border-blue-500 hover:bg-blue-600 disabled:opacity-40 disabled:cursor-not-allowed active:scale-95 transition-all shrink-0"
                title={selectedPointIdx !== null && drawnPoints[selectedPointIdx]?.isStop ? '修改站点名称' : '设为站点并命名'}
              >
                <MapPin className="w-4 h-4" />
              </button>

              <button
                onClick={handleOpenSubmitDialog}
                disabled={drawnPoints.length < 2}
                className="p-2.5 rounded-xl bg-emerald-600 text-white border border-emerald-500 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed active:scale-95 transition-all shrink-0"
                title="提交路线"
              >
                <Check className="w-4 h-4" />
              </button>

              {showExitConfirm ? (
                <div className="flex items-center gap-1 bg-m3-error-container/20 border border-m3-error/20 p-1 rounded-xl shrink-0">
                  <span className="text-[9px] font-black text-m3-error px-1">确认退出?</span>
                  <button
                    onClick={() => {
                      setIsDrawingMode(false);
                      setDrawnPoints([]);
                      setUndoStack([]);
                      setRedoStack([]);
                      setSelectedPointIdx(null);
                      setShowExitConfirm(false);
                    }}
                    className="px-2 py-1 bg-m3-error hover:opacity-90 text-white font-black text-[9px] rounded-lg transition-all text-center leading-none"
                  >
                    确认
                  </button>
                  <button
                    onClick={() => setShowExitConfirm(false)}
                    className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-[9px] rounded-lg transition-all text-center leading-none"
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => {
                    if (drawnPoints.length === 0) {
                      setIsDrawingMode(false);
                      setDrawnPoints([]);
                      setUndoStack([]);
                      setRedoStack([]);
                      setSelectedPointIdx(null);
                    } else {
                      setShowExitConfirm(true);
                    }
                  }}
                  className="p-2.5 rounded-xl bg-m3-error-container/20 text-m3-error border border-m3-error/30 hover:bg-m3-error-container/40 active:scale-95 transition-all shrink-0"
                  title="退出"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              )}

              {/* 上一步和下一步放到最边缘并且为一个模块里 */}
              <div className="flex items-center bg-slate-800 border border-slate-700 rounded-xl divide-x divide-slate-700 overflow-hidden shrink-0 ml-auto select-none">
                <button
                  onClick={handleUndo}
                  disabled={undoStack.length === 0}
                  className="p-2 md:p-2.5 text-slate-300 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
                  title="上一步"
                >
                  <Undo className="w-4 h-4" />
                </button>
                <button
                  onClick={handleRedo}
                  disabled={redoStack.length === 0}
                  className="p-2 md:p-2.5 text-slate-300 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
                  title="下一步"
                >
                  <Redo className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}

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
            <span className="absolute bottom-full left-1/2 mb-2 -translate-x-1/2 whitespace-nowrap rounded-lg bg-m3-primary px-2 py-1 text-xs font-bold text-white shadow group-data-[merge=true]:hidden">移动到这里</span>
            <span className="absolute bottom-full left-1/2 mb-2 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-emerald-700 px-2 py-1 text-xs font-bold text-white shadow group-data-[merge=true]:block">吸附同名站 · 合并</span>
          </div>, document.body)}

        {drawingMenu && editorPage && !reviewing && isDrawingMode && !isEditorDeleted && createPortal((() => {
          const nodeIndex = 'nodeId' in drawingMenu ? drawnPoints.findIndex(node => node.id === drawingMenu.nodeId) : -1;
          const node = drawnPoints[nodeIndex];
          const edge = 'edge' in drawingMenu ? drawingMenu.edge : undefined;
          const action = (run: () => void) => { setDrawingMenu(undefined); run(); };
          const item = 'block w-full rounded-lg px-3 py-2 text-left text-xs font-semibold hover:bg-m3-primary-container';
          return <div ref={drawingMenuRef} aria-label="编辑地图对象" role="group"
            className="fixed z-[205] min-w-40 rounded-xl border border-m3-outline-variant bg-m3-surface p-1 shadow-lg"
            style={{ left: drawingMenu.x, top: drawingMenu.y }}>
            {edge && <button className={item} type="button" onClick={() => action(() => {
              setStationInsertion(edge);
              setNamingValue('');
            })}>在此添加站点</button>}
            {node?.isStop && <>
              <button className={item} type="button" onClick={() => action(() => beginStationMove(node.id))}>移动站点</button>
              <button className={item} type="button" onClick={() => action(() => {
                setNamingStopIdx(nodeIndex);
                setNamingValue(node.name);
              })}>重命名站点</button>
              <button className={item} type="button" onClick={() => action(() => handleClearStopAtIndex(nodeIndex))}>删除站点（保留连线）</button>
            </>}
            <button className={item + ' text-red-700'} type="button" onClick={() => action(() => {
              if (edge) handleDeleteDrawingEdge(edge.edgeId);
              else handleDeletePointAtIndex(nodeIndex);
            })}>{edge ? '删除线段' : '删除节点'}</button>
          </div>;
        })(), document.body)}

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
                <h3 className="text-base font-black tracking-tight">{editorPage ? '线路信息与证明材料' : '提交线路'}</h3>
                {editorPage && editorLineStatus === 'suspended' && (
                  <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-bold text-slate-700">停运线路</span>
                )}
                {editorPage && editorLineStatus === 'deleted' && (
                  <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-700">不存在线路 · 审核后删除</span>
                )}
              </div>
              {!editorPage && <p className="text-xs text-slate-400">核对线路信息后提交审核。</p>}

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

                {editorPage && <fieldset className="space-y-2">
                  <legend className="text-xs font-bold">运营方式</legend>
                  <div className="flex gap-3 text-xs">
                    <label><input type="radio" name="editor-schedule" checked={editorScheduleType === 'frequency'}
                      onChange={() => setEditorScheduleType('frequency')} /> 定频车</label>
                    <label><input type="radio" name="editor-schedule" checked={editorScheduleType === 'fixed'}
                      onChange={() => setEditorScheduleType('fixed')} /> 定班车</label>
                  </div>
                  <label className="flex items-center gap-1.5 text-xs font-semibold">
                    <input type="checkbox" checked={editorDatedSchedule} onChange={event => {
                      setEditorDatedSchedule(event.target.checked);
                      if (event.target.checked && !editorServicePlans.length) setEditorServicePlans([newServicePlan()]);
                    }} />分日期运营
                  </label>
                  {editorDatedSchedule ? <ServiceCalendarFields fixed={editorScheduleType === 'fixed'} plans={editorServicePlans}
                    onChange={setEditorServicePlans} /> : editorScheduleType === 'frequency' ? <div className="flex gap-2">
                    <label className="flex-1 text-xs">首班时间<input type="text" placeholder="06:00" value={editorFirst}
                      onChange={event => setEditorFirst(event.target.value)} className="w-full rounded-xl border p-2" maxLength={20} /></label>
                    <label className="flex-1 text-xs">末班时间<input type="text" placeholder="21:00" value={editorLast}
                      onChange={event => setEditorLast(event.target.value)} className="w-full rounded-xl border p-2" maxLength={20} /></label>
                  </div> : <DepartureTimeFields times={editorDepartures} onChange={setEditorDepartures} />}
                </fieldset>}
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

                {!editorPage && <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-bold text-slate-400">署名 (必填)</label>
                  <input
                    type="text"
                    placeholder="您的昵称"
                    value={submitUserNickname}
                    onChange={e => setSubmitUserNickname(e.target.value)}
                    className="px-3 py-2.5 bg-slate-800 text-white rounded-xl border border-slate-700 outline-none focus:border-emerald-500 text-xs font-bold placeholder:text-slate-500 w-full"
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
                  onClick={handleSubmitSubmission}
                  className="px-5 py-2 rounded-xl bg-emerald-600 border border-emerald-500 hover:bg-emerald-500 text-xs text-white font-black shadow-lg shadow-emerald-500/15"
                >
                  {editorPage ? '保存' : '提交'}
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

        {/* User Submission Local & Net Status History Modal */}
        {showHistoryModal && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/40 backdrop-blur-sm pointer-events-auto">
            <div className="bg-slate-900 border border-slate-700 px-6 py-6 rounded-[2.5rem] shadow-2xl w-full max-w-lg h-[460px] flex flex-col text-white">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-3">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-blue-500" />
                  <h3 className="text-base font-black tracking-tight">自绘历史提交</h3>
                </div>
                <button 
                  onClick={() => setShowHistoryModal(false)}
                  className="p-1 hover:bg-slate-800 rounded-lg text-slate-400 hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto pr-1 flex flex-col gap-2.5">
                {historicalSubmissions.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-slate-500 py-12 gap-1.5 text-xs">
                    <span>暂无提交记录</span>
                    <span className="text-[10px] text-slate-600">点击画笔按钮可在地图绘制线路。</span>
                  </div>
                ) : (
                  historicalSubmissions.map((hist) => {
                    const status = submissionStatuses[hist.id] || hist.status || 'pending';
                    return (
                      <div key={hist.id} className="p-3.5 bg-slate-800/80 border border-slate-700/50 rounded-xl flex items-center justify-between gap-3 text-xs">
                        <div className="flex flex-col gap-1.5 flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-extrabold text-white text-sm">{hist.name}</span>
                            <span className="text-[10px] text-slate-400">By {hist.creatorNickname}</span>
                          </div>
                          <span className="text-[10px] text-slate-300 font-medium truncate">
                            途经: {(hist.via_stops || []).map((vs: any) => vs.name).join(' → ')}
                          </span>
                          {status === 'rejected' && (hist.rejectReason || submissionStatuses[hist.id + '_reason']) && (
                            <span className="text-[10px] text-m3-error font-bold bg-m3-error-container/20 px-2 py-1 rounded border border-m3-error/25 block mt-0.5 max-w-full break-words">
                              未通过原因: {hist.rejectReason || submissionStatuses[hist.id + '_reason']}
                            </span>
                          )}
                          <span className="text-[9px] text-slate-500">
                            城市: {hist.city} {hist.district} • {new Date(hist.timestamp).toLocaleString()}
                          </span>
                        </div>

                        <div>
                          {status === 'approved' ? (
                            <span className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-400 border border-emerald-500/25 text-[10px] font-black">
                              已通过
                            </span>
                          ) : status === 'rejected' ? (
                            <span className="px-2.5 py-1.5 rounded-lg bg-m3-error-container/20 text-m3-error border border-m3-error/25 text-[10px] font-black">
                              未通过 (已删)
                            </span>
                          ) : (
                            <span className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 text-amber-400 border border-amber-500/25 text-[10px] font-black">
                              待审核
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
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

        {/* Admin Review Dashboard Overlay Panel */}
        {showAuditModal && (
          <div className="fixed top-20 right-4 z-[100] flex flex-col pointer-events-auto w-[400px] h-[550px] max-w-[calc(100vw-32px)]">
            <div className="bg-slate-900/95 backdrop-blur-2xl border border-slate-700/50 p-5 rounded-3xl shadow-2xl flex flex-col text-white h-full">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-3 shrink-0">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                  <h3 className="text-sm font-black tracking-tight">审核</h3>
                </div>
                <div className="flex items-center gap-2">
                  <button 
                    onClick={() => fetchPendingSubmissions()}
                    className="px-2 py-1 bg-slate-800 hover:bg-slate-700 rounded-md text-slate-300 text-[10px] font-bold"
                  >
                    刷新
                  </button>
                  <button 
                    onClick={() => {
                      setShowAuditModal(false);
                      setRejectingSubId(null);
                      setRejectReasonValue('');
                    }}
                    className="p-1 hover:bg-slate-800 rounded-md text-slate-400 hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <p className="text-[10px] text-slate-500 mb-2 shrink-0">
                提示：点击任意卡片即可在地图加载预览。
              </p>

              <div className="flex-1 overflow-y-auto pr-1 flex flex-col gap-2.5">
                {pendingSubmissions.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-slate-500 py-16 gap-2 text-xs">
                    <span>审核队列已全部清空 ✨</span>
                  </div>
                ) : (
                  pendingSubmissions.map((sub) => (
                    <div 
                      key={sub.id} 
                      onClick={() => handlePreviewLineOnMap(sub)}
                      className="p-3 bg-slate-850/80 border border-slate-850 hover:border-amber-500/50 rounded-xl flex flex-col gap-3 text-xs transition-all cursor-pointer hover:bg-slate-800 group relative"
                      title="点击进行地图预览"
                    >
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-extrabold text-blue-400 text-sm truncate max-w-[170px]">{sub.name}</span>
                          <span className="px-1.5 py-0.5 rounded-md bg-slate-700 text-[8px] font-black text-slate-300 shrink-0">
                            {sub.city} • {sub.district || '所有区'}
                          </span>
                        </div>
                        <div className="text-slate-400 text-[9px]">
                          投递：{sub.creatorNickname || '匿名'}
                        </div>
                        <div className="text-slate-300 text-[10px] line-clamp-2 leading-relaxed">
                          <span className="font-bold text-slate-400">途经站点: </span>
                          {sub.via_stops && sub.via_stops.length > 0 ? (
                            (sub.via_stops || []).map((vs: any) => vs.name).join(' → ')
                          ) : (
                            <span className="italic text-slate-500">仅有轨迹</span>
                          )}
                        </div>

                        {sub.dataSourceText && (
                          <div className="mt-1 p-2 rounded bg-slate-800/60 text-slate-300 text-[9px] border border-slate-750">
                            <span className="font-bold text-slate-450">数据来源: </span>
                            {sub.dataSourceText}
                          </div>
                        )}

                        {sub.dataSourceImage && (() => {
                          const imgs = parseDataSourceImages(sub.dataSourceImage);
                          if (imgs.length === 0) return null;
                          return (
                            <div className="mt-1.5" onClick={e => e.stopPropagation()}>
                              <span className="font-bold text-slate-400 block text-[9px] mb-1">照片凭证 ({imgs.length} 张):</span>
                              <div className="flex flex-wrap gap-1.5">
                                {imgs.map((imgSrc, imgIdx) => (
                                  <div key={imgIdx} className="relative group/pic overflow-hidden w-[60px] h-[60px] rounded-lg border border-slate-750 bg-slate-900 transition hover:border-emerald-500/50">
                                    <img 
                                      src={imgSrc} 
                                      alt={`Proof ${imgIdx + 1}`} 
                                      className="w-full h-full object-cover cursor-zoom-in"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        const w = window.open();
                                        w?.document.write(`<html><body style="margin:0;background:#0f172a;display:flex;align-items:center;justify-content:center"><img src="${imgSrc}" style="max-width:100%;max-height:100%;object-fit:contain"/></body></html>`);
                                      }}
                                    />
                                  </div>
                                ))}
                              </div>
                            </div>
                          );
                        })()}
                      </div>

                      {rejectingSubId === sub.id ? (
                        <div className="w-full flex flex-col gap-1.5 mt-1 bg-slate-900/80 p-2.5 rounded-xl border border-m3-error/30" onClick={(e) => e.stopPropagation()}>
                          <span className="text-[9px] text-m3-error font-bold">退回因由 (可选)：</span>
                          <input 
                            type="text"
                            placeholder="请填写原因（例如：部分节点走向不够平滑）"
                            value={rejectReasonValue}
                            onChange={(e) => setRejectReasonValue(e.target.value)}
                            className="w-full px-2 py-1 bg-slate-850 text-white rounded-lg border border-slate-700 outline-none text-[10px] font-bold"
                            autoFocus
                          />
                          <div className="flex justify-end gap-1.5">
                            <button
                              onClick={() => {
                                setRejectingSubId(null);
                                setRejectReasonValue('');
                              }}
                              className="px-2 py-0.5 text-[9px] text-slate-400 hover:text-white"
                            >
                              取消
                            </button>
                            <button
                              onClick={() => {
                                handleAdminAction(sub.id, 'reject', rejectReasonValue);
                                setRejectingSubId(null);
                                setRejectReasonValue('');
                              }}
                              className="px-2 py-0.5 text-[9px] bg-m3-error hover:opacity-90 text-white font-extrabold rounded-md shadow"
                            >
                              确认退回
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 justify-end shrink-0" onClick={(e) => e.stopPropagation()}>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setRejectingSubId(sub.id);
                              setRejectReasonValue('');
                            }}
                            className="px-2.5 py-1.5 border border-m3-error/20 text-m3-error hover:bg-m3-error-container/15 rounded-lg font-bold transition-all text-[10px]"
                          >
                            拒绝
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleAdminAction(sub.id, 'approve');
                            }}
                            className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white border border-emerald-500 rounded-lg font-black transition-all text-[10px]"
                          >
                            批准发布
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* Audit Status Notification Banner */}
        {notification && notification.show && (
          <div className="fixed top-20 right-4 z-[110] w-[320px] bg-slate-900 border border-emerald-500/40 p-4 rounded-2xl shadow-2xl flex flex-col gap-2.5 pointer-events-auto text-white">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2 text-emerald-400 font-extrabold text-xs">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                <span>发布审核结果提醒</span>
              </div>
              <button 
                onClick={() => setNotification(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-300 font-medium">
              您在 <span className="font-bold text-amber-300">{notification.timeStr}</span> 上传的线路：已通过审核 <span className="text-emerald-400 font-extrabold">{notification.approved}</span> 个，不通过 <span className="text-m3-error font-extrabold">{notification.rejected}</span> 个。
            </p>
            <button
              onClick={() => {
                setShowHistoryModal(true);
                setNotification(null);
              }}
              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 hover:border-emerald-400 text-white rounded-xl text-[10px] font-extrabold text-center cursor-pointer transition shadow shadow-emerald-600/20"
            >
              点击以查看详情
            </button>
          </div>
        )}

        {/* Admin Data Management Dashboard Overlay Panel */}
        {showManageModal && (
          <div className="fixed top-20 right-4 z-[100] flex flex-col pointer-events-auto w-[360px] h-[550px] max-w-[calc(100vw-32px)]">
            <div className="bg-slate-900/95 backdrop-blur-2xl border border-slate-700/50 p-5 rounded-3xl shadow-2xl flex flex-col text-white h-full">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-3 shrink-0">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-purple-500 animate-pulse" />
                  <h3 className="text-sm font-black tracking-tight">数据管理</h3>
                </div>
                <div className="flex items-center gap-2">
                  <button 
                    onClick={fetchApprovedLines}
                    className="px-2 py-1 bg-slate-800 hover:bg-slate-700 rounded-md text-slate-300 text-[10px] font-bold"
                  >
                    刷新
                  </button>
                  <button 
                    onClick={() => {
                      setShowManageModal(false);
                      setEditingLineId(null);
                    }}
                    className="p-1 hover:bg-slate-800 rounded-md text-slate-400 hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <p className="text-[10px] text-slate-500 mb-2 shrink-0">
                提示：点击任意卡片加载预览；支持编辑与删除。
              </p>

              <div className="flex-1 overflow-y-auto pr-1 flex flex-col gap-3">
                {approvedUserLines.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-slate-500 py-16 gap-2 text-xs">
                    <span>正式发布的线路列表为空</span>
                  </div>
                ) : (() => {
                  const groups: Record<string, any[]> = {};
                  approvedUserLines.forEach(line => {
                    const city = line.city || '其他城市';
                    if (!groups[city]) groups[city] = [];
                    groups[city].push(line);
                  });

                  return Object.entries(groups).map(([city, lines]) => {
                    const isCollapsed = collapsedCities[city];
                    return (
                      <div key={city} className="flex flex-col gap-2 border border-slate-800/40 p-2.5 rounded-2xl bg-slate-900/45 shrink-0">
                        {/* City Accordion Header */}
                        <div 
                          onClick={() => setCollapsedCities(prev => ({ ...prev, [city]: !prev[city] }))}
                          className="flex items-center justify-between text-[11px] font-extrabold text-blue-400 bg-slate-850 px-3 py-2 rounded-xl cursor-pointer hover:bg-slate-800 select-none"
                        >
                          <span className="flex items-center gap-1.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                            <span>{city} ({lines.length} 个线路)</span>
                          </span>
                          <span className="text-[9px] text-slate-500 font-bold">
                            {isCollapsed ? '展开▼' : '折叠▲'}
                          </span>
                        </div>

                        {/* Collapsible Line Items */}
                        {!isCollapsed && (
                          <div className="flex flex-col gap-2 pl-0.5 mt-0.5">
                            {lines.map((line) => {
                              const isEditing = editingLineId === line.id;
                              return (
                                <div 
                                  key={line.id} 
                                  onClick={() => handlePreviewLineOnMap(line)}
                                  className="p-2.5 bg-slate-850 hover:bg-slate-800 border border-slate-800 hover:border-purple-500/30 rounded-xl flex flex-col gap-2 transition-all cursor-pointer relative"
                                  title="点击进行地图预览"
                                >
                                  <div className="flex flex-col gap-0.5">
                                    {isEditing ? (
                                      <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                                        <input 
                                          type="text"
                                          value={editingLineName}
                                          onChange={(e) => setEditingLineName(e.target.value)}
                                          className="px-2 py-0.5 bg-slate-800 border border-slate-600 rounded text-[11px] text-white max-w-[120px] font-bold"
                                          autoFocus
                                        />
                                        <button
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleEditApprovedLine(line.id, editingLineName);
                                          }}
                                          className="px-1.5 py-0.5 bg-purple-600 hover:bg-purple-500 text-white text-[8px] font-black rounded"
                                        >
                                          保存
                                        </button>
                                        <button
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setEditingLineId(null);
                                          }}
                                          className="px-1.5 py-0.5 bg-slate-700 hover:bg-slate-600 text-slate-300 text-[8px] font-bold rounded"
                                        >
                                          取消
                                        </button>
                                      </div>
                                    ) : (
                                      <div className="flex items-center justify-between gap-1">
                                        <span className="font-extrabold text-white text-[11px] truncate max-w-[150px]">{line.name}</span>
                                        <span className="px-1.5 py-0.5 rounded bg-slate-700 text-[8px] font-black text-slate-400 shrink-0">
                                          {line.district || '全区'}
                                        </span>
                                      </div>
                                    )}
                                    <div className="text-slate-500 text-[8px]">
                                      发布者: {line.creatorNickname || '匿名'}
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-1 justify-end shrink-0 mt-0.5" onClick={(e) => e.stopPropagation()}>
                                    {!isEditing && (
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setEditingLineId(line.id);
                                          setEditingLineName(line.name);
                                        }}
                                        className="px-1.5 py-0.5 border border-slate-700 text-slate-400 hover:text-white hover:bg-slate-700 rounded font-bold transition-all text-[8px] flex items-center gap-0.5"
                                      >
                                        <Edit3 className="w-2 h-2" />
                                        <span>名</span>
                                      </button>
                                    )}
                                    {deletingLineId === line.id ? (
                                      <div className="flex items-center gap-1 shrink-0 bg-m3-error-container/20 p-0.5 rounded border border-m3-error/20">
                                        <button
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleDeleteApprovedLine(line.id);
                                          }}
                                          className="px-1.5 py-0.5 bg-m3-error hover:opacity-90 text-white rounded font-bold text-[8px] transition-colors"
                                        >
                                          确认
                                        </button>
                                        <button
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setDeletingLineId(null);
                                          }}
                                          className="px-1.5 py-0.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded font-bold text-[8px] transition-colors"
                                        >
                                          否
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setDeletingLineId(line.id);
                                        }}
                                        className="px-1.5 py-0.5 border border-m3-error/20 text-m3-error hover:bg-m3-error-container/15 rounded font-bold transition-all text-[8px] flex items-center gap-0.5"
                                      >
                                        <Trash2 className="w-2 h-2" />
                                        <span>删</span>
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  });
                })()}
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
                           <button
                             type="button"
                             onClick={() => { setShowSettings(false); setShowFeedback(true); }}
                             className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-m3-outline-variant/45 bg-white px-3.5 py-1.5 text-xs font-bold text-slate-700 shadow-xs transition hover:border-m3-primary hover:text-m3-primary cursor-pointer"
                           >
                             <MessageSquarePlus size={14} />
                             意见反馈
                           </button>
                        </div>
                      </div>
        </WechatAccountLink>

        <FeedbackModal open={showFeedback} onClose={() => setShowFeedback(false)} />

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

                  {/* Operator Action Buttons */}
                  {isAdminVerified && (
                    <div className="mt-5 w-full flex items-center justify-center gap-2 pb-1">
                      <input 
                        type="file" 
                        ref={wechatFileInputRef} 
                        onChange={handleWeChatQRUpload} 
                        accept="image/*" 
                        className="hidden" 
                      />
                      <button
                        onClick={() => wechatFileInputRef.current?.click()}
                        className="flex-1 py-2.5 px-4 rounded-2xl text-[12px] font-black text-white bg-[#07c160] hover:bg-[#06ae54] transition-all flex items-center justify-center gap-1.5 shadow-md shadow-emerald-500/10 hover:shadow-emerald-500/20 hover:scale-[1.02] active:scale-[0.98] cursor-pointer"
                      >
                        <ImagePlus className="w-3.5 h-3.5" />
                        上传
                      </button>
                    </div>
                  )}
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

        <AnimatePresence>
          {(selectedStop || selectedSegmentLines) && !routeFamily && !plannerMapMode && !isAnswering && !stationConnectivityCard && !activeBusLine && (
            <motion.div
              layout
              transition={{ type: "spring", stiffness: 260, damping: 26 }}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              className={`fixed bottom-[var(--busline-dock-clearance)] left-4 right-4 md:top-[80px] md:bottom-auto md:left-4 md:right-auto ${topCard === 'stop' ? 'z-[55]' : 'z-[45]'} pointer-events-auto`}
              onPointerDown={() => setTopCard('stop')}
            >
              <div className="backdrop-blur-xl bg-m3-surface/98 border border-m3-outline-variant/40 p-3.5 md:p-5 rounded-[1.75rem] shadow-xl w-full max-h-[54dvh] md:w-[340px] md:max-h-[calc(100vh-200px)] overflow-hidden flex flex-col relative select-none">
                <button 
                  onClick={closeStopOrSegment}
                  type="button"
                  className="absolute top-3 right-3 w-7 h-7 flex items-center justify-center rounded-full bg-m3-surface-container text-m3-outline hover:text-m3-primary hover:bg-m3-primary-container transition-all shadow-xs z-10 select-none"
                >
                  <X className="w-3.5 h-3.5 text-m3-outline" />
                </button>

                {routeEditorEnabled && selectedStop && selectedStop.isBusStop !== false
                  && (selectedStop.location || selectionPos) && (selectedStop.city || currentCity) !== '全国' && (
                  <button type="button" aria-label="修改站名" title="修改站名"
                    onClick={() => {
                      if (!gameAccount) { setSettingsTab('profile'); setShowSettings(true); return; }
                      const location = selectedStop.location ? getLatLng(selectedStop.location) : selectionPos;
                      if (!location) return;
                      setStationEditNotice('');
                      setStationRename({ name: selectedStop.name, city: selectedStop.city || currentCity, location });
                    }}
                    className="workspace-control absolute right-11 top-3 z-10 grid h-7 w-7 place-items-center rounded-full bg-m3-primary-container text-m3-on-primary-container hover:bg-m3-primary hover:text-white">
                    <Edit3 size={14} aria-hidden="true" />
                  </button>
                )}

                <div className={`mb-2 md:mb-4 ${routeEditorEnabled && selectedStop?.isBusStop !== false && selectedStop ? 'pr-16' : 'pr-8'}`}>
                  <div className="flex items-center gap-2 mb-1">
                    <h3 className="text-base md:text-xl font-black text-slate-800 tracking-tight truncate">
                      {selectedStop ? selectedStop.name : (selectedSegmentName === "正在获取路段信息..." ? "当前位置" : (selectedSegmentName || "当前位置"))}
                    </h3>
                    {cardLineGroups.length > 0 && (
                      <div className="shrink-0 rounded-full border border-m3-outline-variant/20 bg-m3-primary-container px-2.5 py-0.5 text-[9.5px] font-extrabold text-m3-on-primary-container">
                        {cardLineGroups.length} {t('lines')}
                      </div>
                    )}
                    {selectedStop && (selectedStop.terminal || isTerminalStation(selectedStop)) && (
                      <div className="bg-amber-500/15 text-amber-800 border border-amber-500/30 px-2 py-0.5 rounded-full text-[9.5px]/none font-black tracking-wider shrink-0 select-none flex items-center gap-1">
                        <Flag className="w-2.5 h-2.5 fill-current" />
                        <span>终点站</span>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    {(selectedStop?.address || selectedSegmentAddress) && (
                      <p
                        title={selectedStop?.address || selectedSegmentAddress}
                        className={`text-[9px] md:text-[11px] font-medium text-slate-500 truncate ${selectedStop ? 'max-w-[65%]' : 'max-w-full'}`}
                      >
                        {selectedStop?.address || selectedSegmentAddress}
                      </p>
                    )}
                    {selectionPos && !selectedStop?.address && !selectedSegmentAddress && (
                      <button
                        type="button"
                        className="workspace-control shrink-0 text-[11px] font-semibold text-m3-primary disabled:opacity-50"
                        disabled={addressLookup?.point === selectionPos && addressLookup.status === 'loading'}
                        onClick={lookupSelectionLocation}
                      >
                        {addressLookup?.point !== selectionPos ? '查询地址' : addressLookup.status === 'loading' ? '正在查询地址…' : '查询失败，重试'}
                      </button>
                    )}
                    {selectedStop && (selectedStop.location || selectionPos) && selectedStop.isBusStop !== false && (
                      <button 
                        type="button"
                        onClick={() => {
                          const location = selectedStop.location ? getLatLng(selectedStop.location) : selectionPos;
                          if (!location) return;
                          clearPriorityCoverage();
                          setConnectivityToast(null);
                          setStationConnectivityCard({
                            stop: { name: selectedStop.name, city: selectedStop.city || currentCity, location },
                            depth: 0,
                          });
                        }}
                        className="text-[9.5px] md:text-[11px] font-bold text-m3-primary hover:bg-m3-primary-container hover:text-m3-on-primary-container bg-m3-surface-container-high px-3 py-1 rounded-full border border-m3-outline-variant/30 shadow-xs transition-all shrink-0 cursor-pointer"
                      >
                        {t('connectivity')}
                      </button>
                    )}
                  </div>
                  {selectedStop?.segmentName && (
                    <div className="mt-2 text-[11px] md:text-[12px] font-bold text-slate-700 bg-m3-primary-container/30 border border-m3-outline-variant/30 px-3 py-1.5 rounded-xl flex items-center justify-center truncate select-none">
                      {selectedStop.segmentName}
                    </div>
                  )}
                </div>

                {stationEditNotice && selectedStop && <p role="status" className="mb-2 text-xs text-m3-primary">{stationEditNotice}</p>}
                <div className="custom-scrollbar min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
                  {cardLineGroups.map(group => (
                    <section key={group.key} className="route-family-group overflow-hidden rounded-2xl border bg-m3-surface shadow-xs">
                      <button type="button"
                        className="workspace-control flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left route-family-group-heading"
                        onClick={() => {
                          const city = group.city;
                          const local = group.directions.map(({ route, saved, info, line }) => ({
                            city, id: route?.id || saved?.id || '', name: line, startStop: info.start === '-' ? undefined : info.start,
                            endStop: info.end === '-' ? undefined : info.end, stime: route?.stime || saved?.stime,
                            etime: route?.etime || saved?.etime, fixedSchedule: route?.fixedSchedule || Boolean(saved?.departures?.length || saved?.serviceCalendar?.mode === 'fixed'),
                            datedSchedule: route?.datedSchedule || Boolean(saved?.serviceCalendar), suspended: saved?.suspended,
                          }));
                          setRouteFamily({ city, name: group.name, local });
                        }}>
                        <span className="min-w-0 flex-1 truncate text-sm font-extrabold">{group.name}</span>
                        <ChevronRight size={14} aria-hidden="true" className="shrink-0 text-m3-secondary" />
                      </button>
                      <ul className="divide-y divide-m3-outline-variant/35 border-t border-m3-outline-variant/35 px-2">
                        {group.directions.map(({ key, line, info, route, saved }) => {
                          const schedule = (route && (route.stime || route.etime || route.fixedSchedule || route.datedSchedule) ? route : undefined)
                            || fetchedLinesCache.current.get(line) || route || timelineLines.find(candidate => candidate.name === line);
                          const inactive = showTimeline && !!schedule && isLineOperating(schedule, timelineMinute) === false;
                          const isUserSub = saved?.isUserSubmitted || fetchedLinesCache.current.get(line)?.isUserSubmitted
                            || approvedUserLines.some(userLine => userLine.name === line);
                          return <li key={key}>
                            <button type="button" className={`workspace-control flex min-h-12 w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-m3-surface-container-high ${inactive ? 'opacity-45 grayscale' : ''}`}
                              onClick={() => {
                                if (saved) {
                                  selectBuslineSearchResult({ type: 'busline', name: line, city: saved.city, line: saved });
                                  return;
                                }
                                void handleManualSearch({ name: line, type: 'busline', routeId: route?.id,
                                  sourceCity: route?.city || (selectedStop?.key?.startsWith('tile:') ? selectedStop.city : undefined) });
                              }}>
                              <div className="min-w-0 flex-1">
                                <p className="break-words text-xs font-bold text-slate-700">{info.start === '-' ? t('noDirection') : `${info.start} → ${info.end}`}</p>
                                {isUserSub && <p className="mt-0.5 text-[10px] font-bold text-[#9C7A97]">用户添加</p>}
                              </div>
                              <div className="shrink-0"><OperatingHours compact first={schedule?.stime} last={schedule?.etime} description={schedule?.scheduleDescription} fixedSchedule={schedule && 'fixedSchedule' in schedule ? schedule.fixedSchedule : undefined} departures={schedule && 'departures' in schedule ? schedule.departures : undefined}
                                datedSchedule={schedule && 'datedSchedule' in schedule ? schedule.datedSchedule : undefined}
                                serviceCalendar={schedule && 'serviceCalendar' in schedule ? schedule.serviceCalendar : undefined} /></div>
                            </button>
                          </li>;
                        })}
                      </ul>
                    </section>
                  ))}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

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

        {stationRename && <StationRenameDialog station={stationRename} onClose={() => setStationRename(undefined)}
          onSubmitted={directions => {
            setStationRename(undefined);
            setStationEditNotice(`已提交 ${directions} 个线路方向的站名修改。`);
          }} />}

        <AnimatePresence>
          {stationConnectivityCard && !plannerMapMode && !isAnswering && (
            <motion.div
              layout
              transition={{ type: "spring", stiffness: 260, damping: 26 }}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              className="fixed bottom-[var(--busline-dock-clearance)] left-4 right-4 md:top-[80px] md:bottom-auto md:left-4 md:right-auto z-[70] pointer-events-auto md:w-[340px]"
            >
              <div className="backdrop-blur-xl bg-m3-surface/98 border border-m3-outline-variant/40 p-4 rounded-[1.75rem] shadow-2xl max-h-[calc(100vh-140px)] overflow-hidden flex flex-col relative select-none">
                <button 
                  onClick={() => {
                    setStationConnectivityCard(null);
                    clearPriorityCoverage();
                    setConnectivityToast(null);
                  }}
                  type="button"
                  className="absolute top-3 right-3 w-7 h-7 flex items-center justify-center rounded-full bg-m3-surface-container text-m3-outline hover:text-m3-primary hover:bg-m3-primary-container transition-all shadow-xs z-10"
                >
                  <X className="w-3.5 h-3.5" />
                </button>

                <div className="mb-3 pr-8">
                  <h3 className="text-base font-black text-slate-800 tracking-tight truncate">
                    {stationConnectivityCard.stop.name}的通达度
                  </h3>
                </div>
                <div className="flex-1 overflow-y-auto custom-scrollbar space-y-4 pr-1">
                  <div className="space-y-2">
                    <p className="text-xs font-bold text-slate-700">换乘次数</p>
                    <div role="group" aria-label="换乘次数" className="flex gap-1 rounded-xl bg-m3-surface-container p-1">
                      {([0, 1, 2] as const).map(depth => <button
                        key={depth}
                        type="button"
                        aria-pressed={stationConnectivityCard.depth === depth}
                        disabled={coverageBusy}
                        onClick={() => setStationConnectivityCard({ ...stationConnectivityCard, depth })}
                        className={`flex-1 rounded-lg py-2 text-xs font-bold disabled:opacity-50 ${stationConnectivityCard.depth === depth
                          ? 'bg-m3-surface text-m3-primary shadow-sm' : 'text-slate-600 hover:bg-m3-surface/70'}`}
                      >{depth} 次</button>)}
                    </div>
                    {coverageActive && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] font-semibold text-slate-600">
                        <div className="flex items-center gap-2.5">
                          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#2563EB]" />直达</span>
                          {stationConnectivityCard.depth >= 1 && <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#0D9488]" />1次换乘</span>}
                          {stationConnectivityCard.depth >= 2 && <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#D97706]" />2次换乘</span>}
                        </div>
                        {coverageStopCount > 0 && <span className="tabular-nums text-slate-400">可达 {coverageStopCount} 站</span>}
                      </div>
                    )}
                  </div>

                  {coverageRoutePlan && (
                    <div className="rounded-xl border border-rose-200/80 bg-rose-50/70 p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black text-rose-800 truncate">
                          {stationConnectivityCard.stop.name} → {coverageRoutePlan.target}
                        </span>
                        <button type="button" onClick={clearCoveragePathOverlay} className="shrink-0 text-[11px] font-bold text-rose-600 hover:underline">
                          清除路径
                        </button>
                      </div>
                      <ol className="space-y-1 text-[11px] text-slate-700">
                        {coverageRoutePlan.legs.map((leg, i) => (
                          <li key={i} className="flex items-start gap-1.5">
                            <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-rose-600 text-[9px] font-bold text-white">{i + 1}</span>
                            <span>
                              乘 <strong>{parseLineInfo(leg.line.name).name}</strong>（{leg.stopsCount} 站）至 <strong>{leg.toStop.name}</strong>
                            </span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}

                  {connectivityToast && (
                    <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold">
                      {connectivityToast}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => void executeStationConnectivity(stationConnectivityCard.stop, stationConnectivityCard.depth)}
                    disabled={coverageBusy || isSearching}
                    className="w-full py-3.5 px-6 rounded-2xl bg-slate-800 text-white font-black text-xs shadow-xl hover:bg-slate-900 transition-all flex items-center justify-center gap-3 disabled:opacity-50"
                  >
                    {coverageBusy ? <Loader2 className="w-4 h-4 animate-spin text-m3-primary" /> : <Search className="w-4 h-4 text-white" />}
                    查询通达度
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {!editorPage && activeBusLine && !routeFamily && !plannerMapMode && !isAnswering && !stationConnectivityCard && (() => {
            const lineInfo = parseLineInfo(activeBusLine.name);
            const hasBackList = Boolean(selectedStop || selectedSegmentLines);
            const stopCount = activeBusLine.via_stops?.length ?? 0;
            const editParams = new URLSearchParams({ city: activeBusLine.city || currentCity, id: activeBusLine.id, name: activeBusLine.name });
            const followEditorLink = (event: React.MouseEvent<HTMLAnchorElement>) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
              event.preventDefault();
              enterEditor(event.currentTarget.href);
            };
            return (
            <motion.div
              layout
              transition={{ type: "spring", stiffness: 260, damping: 26 }}
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              onPointerDown={() => setTopCard('line')}
              className="fixed inset-x-3 bottom-[var(--busline-dock-clearance)] md:inset-x-auto md:bottom-auto md:top-[76px] md:left-4 z-[55] md:w-[340px] max-h-[54dvh] md:max-h-[calc(100dvh-6.5rem)] pointer-events-auto flex flex-col"
            >
              <div className="backdrop-blur-xl bg-m3-surface/98 border border-m3-outline-variant/55 rounded-[22px] md:rounded-[20px] shadow-[0_16px_40px_-12px_rgba(22,39,67,0.22)] flex flex-col min-h-0 flex-1 overflow-hidden">
                {/* Mobile sheet handle */}
                <div className="flex justify-center pt-2 md:hidden" aria-hidden="true">
                  <span className="h-1 w-9 rounded-full bg-slate-300/80" />
                </div>

                {/* Header */}
                <div className="px-4 py-3 border-b border-m3-outline-variant/25 shrink-0 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      {hasBackList && (
                        <button
                          type="button"
                          onClick={closeActiveLine}
                          aria-label="返回站点或路段列表"
                          title="返回列表"
                          className="workspace-control grid h-7 w-7 shrink-0 place-items-center rounded-full bg-m3-surface-container text-m3-primary hover:bg-m3-primary-container"
                        >
                          <ChevronLeft className="h-4 w-4" />
                        </button>
                      )}
                      <button type="button" className="workspace-control truncate text-lg font-black tracking-tight text-m3-primary hover:underline"
                        onClick={() => {
                          const city = activeBusLine.city || currentCity;
                          setRouteFamily({ city, name: fullContestRouteName(activeBusLine.name) || lineInfo.name, initial: activeBusLine,
                            local: [{ city, id: activeBusLine.id || '', name: activeBusLine.name,
                              startStop: lineInfo.start === '-' ? undefined : lineInfo.start, endStop: lineInfo.end === '-' ? undefined : lineInfo.end, suspended: activeBusLine.suspended,
                              stime: activeBusLine.stime, etime: activeBusLine.etime }] });
                        }}>
                        {fullContestRouteName(activeBusLine.name) || lineInfo.name}
                      </button>
                      {stopCount > 0 && (
                        <span className="shrink-0 rounded-full bg-m3-surface-container px-2 py-0.5 text-[10px] font-bold text-slate-500 tabular-nums">
                          {stopCount} 站
                        </span>
                      )}
                      {activeBusLine.suspended && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-200/90 text-[10px] font-bold text-slate-600 border border-slate-300 whitespace-nowrap">
                          停运
                        </span>
                      )}
                      {activeBusLine.isUserSubmitted && (
                        <span className="px-1.5 py-0.5 rounded bg-[#F3ECF2] text-[9px] font-bold text-[#9C7A97] border border-[#E2D5E0] whitespace-nowrap">
                          用户添加
                        </span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        aria-label="关闭线路详情"
                        onClick={closeRouteCards}
                        className="workspace-control grid h-7 w-7 place-items-center rounded-full bg-m3-surface-container text-m3-outline hover:bg-m3-surface-container-high hover:text-m3-primary transition"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <p className="text-xs text-slate-600 font-semibold truncate">
                    {lineInfo.start !== '-' ? `${lineInfo.start} → ${lineInfo.end}` : '环线 / 方向未知'}
                  </p>
                  <OperatingHours align="left" first={activeBusLine.stime} last={activeBusLine.etime} description={activeBusLine.scheduleDescription} departures={activeBusLine.departures} serviceCalendar={activeBusLine.serviceCalendar} />
                  <RouteSourceBadge key={editParams.toString()} city={activeBusLine.city || currentCity}
                    id={activeBusLine.id} name={activeBusLine.name} lookup={routeEditorEnabled}
                    legacyCreator={activeBusLine.isUserSubmitted ? activeBusLine.creatorNickname || '线路贡献者' : undefined} />
                  {routeEditorEnabled && (
                    <details key={editParams.toString()} className="group pt-1">
                      <summary className="workspace-control inline-flex min-h-8 cursor-pointer list-none items-center gap-1.5 rounded-full bg-m3-surface-container px-2.5 text-xs font-bold text-m3-secondary hover:bg-m3-primary-container hover:text-m3-primary [&::-webkit-details-marker]:hidden">
                        <MessageSquarePlus size={13} aria-hidden="true" />
                        反馈
                        <ChevronDown size={12} aria-hidden="true" className="group-open:rotate-180" />
                      </summary>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <a href={'/edit/?' + editParams + '&report=suspended'} onClick={followEditorLink}
                          className="workspace-control inline-flex min-h-8 items-center gap-1.5 rounded-full bg-slate-200 px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-300">
                          <Pause size={13} aria-hidden="true" />报告停运
                        </a>
                        <a href={'/edit/?' + editParams + '&report=deleted'} onClick={followEditorLink}
                          className="workspace-control inline-flex min-h-8 items-center gap-1.5 rounded-full bg-red-100 px-2.5 text-xs font-bold text-red-700 hover:bg-red-200">
                          <AlertTriangle size={13} aria-hidden="true" />错误线路（删除）
                        </a>
                      </div>
                    </details>
                  )}
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar px-4 py-3 overscroll-contain">
                  {renderDirectionStops(activeBusLine)}
                </div>
              </div>
            </motion.div>
            );
          })()}
        </AnimatePresence>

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

            {/* 意见反馈圆球 */}
            <button
              type="button"
              aria-label="意见反馈"
              onClick={() => { setMapOrbMenu(null); setShowFeedback(true); }}
              className="backdrop-blur-xl border border-m3-outline-variant/40 bg-m3-surface/95 text-slate-700 hover:text-m3-primary hover:bg-m3-surface-container-high w-11 h-11 sm:w-12 sm:h-12 rounded-full shadow-[0_6px_20px_rgba(28,47,39,0.15)] flex items-center justify-center transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer"
              title="意见反馈"
            >
              <MessageSquarePlus className="w-5 h-5" />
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
                    className="mr-2.5 flex items-center gap-1 rounded-full border border-m3-outline-variant/45 bg-m3-surface/96 p-1 shadow-[0_10px_28px_rgba(22,39,67,0.16)] backdrop-blur-xl"
                  >
                    {([
                      { id: 'all' as const, label: '全部站点' },
                      { id: 'terminal' as const, label: '仅终点站' },
                      { id: 'none' as const, label: '不显示' },
                    ]).map(option => (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => { setStationMode(option.id); setMapOrbMenu(null); }}
                        className={`whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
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
                  mapOrbMenu === 'station' || stationMode !== 'all'
                    ? 'border-m3-primary/50 bg-m3-primary-container text-m3-primary'
                    : 'border-m3-outline-variant/40 bg-m3-surface/95 text-slate-700 hover:text-m3-primary hover:bg-m3-surface-container-high'
                }`}
                title={`站点显示：${stationMode === 'all' ? '全部站点' : stationMode === 'terminal' ? '仅终点站' : '不显示'}`}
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
  const gameDrawing = localGameDrawing;
  const gameHintLimit = gameRulesRef.current?.hintLimit ?? 7;
  return <div className="relative h-dvh w-full overflow-hidden bg-m3-surface-container-low">
    <div ref={containerRef} aria-hidden={gameState === 'menu' || (isAnswering && amapGameDrawing !== gameDrawing)} className="relative isolate h-full w-full bg-white" id="amap-container" />
    {isAnswering && gameDrawing && amapGameDrawing !== gameDrawing && <RankedGameDrawing key={gameQuestionNum} drawing={gameDrawing} />}
    {gameState === 'menu' && <GameLobby
      division={gameDivision} onDivision={next => { setGameDivision(next); setGameDataError(''); }}
      regionId={contestRegion} onRegion={setContestRegion}
      contest={contest} onContest={next => { if (next.id !== contest.id) { setContest(next); setContestTags([]); } setGameDataError(''); }}
      tags={gameDivision === 'contest' ? contestTags : simulationTags}
      onTags={gameDivision === 'contest' ? setContestTags : setSimulationTags}
      mode={simulationMode} onMode={next => { setSimulationMode(next); setSimulationTags([]); setGameDataError(''); }}
      bestScore={bestRecords[simulationKey] ?? 0}
      province={gameProvince} provinces={gameProvinces} onProvince={setGameProvince}
      city={gameCity} cities={gameCities.map(city => city.city)} onCity={setGameCity}
      countyProvince={gameCountyProvince} countyProvinces={countyProvinces} onCountyProvince={setGameCountyProvince}
      catalog={gameCatalog} catalogLoading={gameCatalogLoading} catalogAvailable={!!gameCatalog.length}
      error={gameDataError || ((gameDivision === 'simulation' || contest.game === 'county') ? gameCatalogError : '')}
      accountName={gameAccount?.displayName} accountLoading={gameAuthLoading} accountEnabled={gameAccountEnabled}
      boardRevision={contestBoardRevision}
      onAccount={() => { setSettingsTab('profile'); setShowSettings(true); }}
      onStart={launchSelectedGame} reviewCount={gameHistory.length} onReview={startMinigameReview}
    />}
      <AnimatePresence>
        {(gameState !== 'menu' || gameLoading) && (
          <>
            {(gameState === 'menu' || gameState === 'gameover' || gameLoading) && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={gameLoading || contestResultLocked ? undefined : returnToMinigameMenu}
                className="fixed inset-0 z-[120] bg-slate-950/80 backdrop-blur-md pointer-events-auto flex flex-col items-center justify-center text-white gap-3"
              >
                {gameLoading && (
                  <>
                    {gameLaunchAnimation ? <motion.div initial={{ scale: 0.4, opacity: 0, rotate: -40 }} animate={{ scale: 1, opacity: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 320, damping: 18 }} className="relative flex h-24 w-24 items-center justify-center rounded-[30px] bg-m3-primary text-white shadow-[0_0_70px_rgba(82,121,111,0.8)]"><motion.div animate={{ scale: [1, 1.28, 1], opacity: [0.8, 0.15, 0.8] }} transition={{ duration: 1.05, repeat: Infinity }} className="absolute inset-[-18px] rounded-[40px] border-2 border-m3-primary" /><Route className="h-10 w-10" /></motion.div> : <Loader2 className="w-10 h-10 animate-spin text-m3-primary" />}
                    <motion.p key="loading" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="text-sm font-black tracking-wide">正在出题</motion.p>
                    {contestTimeLeft !== null && contestDeadlineRef.current !== null && (
                      <span role="timer" className="text-xs font-bold tabular-nums">整局 {formatGameTime(contestTimeLeft)}</span>
                    )}
                    <button type="button" onClick={returnToMinigameMenu} className="mt-2 rounded-xl border border-white/35 px-4 py-2 text-xs font-black text-white transition-colors hover:bg-white/10">取消并返回菜单</button>
                  </>
                )}
              </motion.div>
            )}

            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.92, y: 16 }}
              transition={{ type: 'spring', damping: 24, stiffness: 220 }}
              className={
                (gameState === 'playing' || gameState === 'review') && !gameLoading
                  ? "fixed bottom-3 left-1/2 -translate-x-1/2 z-[121] w-[860px] max-w-[96vw] bg-m3-surface/95 backdrop-blur-xl border border-m3-outline-variant/40 rounded-[22px] shadow-2xl overflow-hidden flex flex-col pointer-events-auto"
                  : gameState === 'playing' && gameLoading
                  ? "hidden"
                  : "fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-[121] w-[980px] max-w-[94vw] max-h-[85vh] bg-m3-surface-container-high border border-m3-outline-variant/30 rounded-[32px] shadow-2xl overflow-hidden flex flex-col pointer-events-auto"
              }
            >
              {gameState === 'playing' && gameQuestionData && (
                <div ref={gameAnswerPanelRef} className="px-4 py-3 flex flex-col gap-2 relative bg-m3-surface">
                  <div className="flex items-center justify-between gap-2 border-b border-m3-outline-variant/20 pb-2 flex-wrap">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span className="px-2.5 py-0.5 rounded-full bg-m3-primary-container text-m3-on-primary-container text-[11px] font-black shrink-0">
                        {gameMode && gameNames[gameMode]}
                      </span>
                      <span className="text-[11px] font-bold text-slate-500 shrink-0">
                        第 {gameQuestionNum} 题
                      </span>
                      <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-50/90 border border-amber-200/70 text-amber-900 text-[11px] font-bold min-w-0 truncate">
                        <Shield className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span className="truncate">{gameQuestionData.promptText}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0 ml-auto">
                      {contestTimeLeft !== null && <span
                        role="timer"
                        aria-label={`整局剩余时间 ${formatGameTime(contestTimeLeft)}`}
                        className={`px-2.5 py-1 rounded-full text-xs font-black tabular-nums ${contestTimeLeft <= 30 ? 'bg-red-50 text-red-600' : 'bg-m3-primary-container text-m3-on-primary-container'}`}
                      >
                        整局 {formatGameTime(contestTimeLeft)}
                      </span>}
                      {(contestTimeLeft === null || gameTimeLeft !== null) && <span
                        role="timer"
                        aria-label={gameTimeLeft === null ? '无时间限制' : `${contestTimeLeft === null ? '' : '本题'}剩余时间 ${formatGameTime(gameTimeLeft)}`}
                        className={`px-2.5 py-1 rounded-full text-xs font-black tabular-nums ${gameTimeLeft !== null && gameTimeLeft <= 30 ? 'bg-red-50 text-red-600' : 'bg-m3-primary-container text-m3-on-primary-container'}`}
                      >
                        {contestTimeLeft !== null && '本题 '}
                        {gameTimeLeft === null ? '不限时' : formatGameTime(gameTimeLeft)}
                      </span>}
                      <span className="text-xs font-extrabold text-slate-700">得分: <strong className="text-m3-primary">{gameScore}</strong></span>
                      {confirmQuitGame ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={returnToMinigameMenu}
                            className="text-[11px] font-black text-white bg-red-500 hover:bg-red-600 px-2 py-0.5 rounded-lg transition-colors"
                          >
                            确认退出
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmQuitGame(false)}
                            className="text-[11px] font-bold text-slate-500 hover:text-slate-800 px-1.5 py-0.5"
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmQuitGame(true)}
                          className="text-xs font-bold text-red-500 hover:underline"
                        >
                          退出
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex sm:hidden items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-amber-50/90 border border-amber-200/70 text-amber-900 text-[11px] font-bold">
                    <Shield className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span className="truncate">{gameQuestionData.promptText}</span>
                  </div>

                  {isAdminVerified && !activeContestRef.current && (
                    <div role="status" className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs">
                      <Shield className="w-4 h-4 text-emerald-700 shrink-0" />
                      <span className="font-black">管理员测试答案</span>
                      {adminQuizAnswer ? <strong className="font-black break-all">{adminQuizAnswer}</strong> :
                        <button type="button" onClick={() => {
                          const question = currentGameQuestionRef.current;
                          if (question) setAdminQuizAnswer(question.correctAnswer);
                        }}>显示答案</button>}
                    </div>
                  )}

                  {(gameHintLimit) > 0 && <div className="flex items-center justify-between gap-3 flex-wrap">
                    <span className="text-[11px] font-medium text-slate-500">每局共 {gameHintLimit} 次提示</span>
                    <motion.button
                      type="button"
                      onClick={handleGameHint}
                      disabled={gameLoading || gameFeedback !== null || gameHints.remaining === 0 || gameHint?.complete}
                      whileTap={{ scale: 0.94 }}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-m3-primary-container text-m3-on-primary-container text-xs font-bold transition-colors hover:bg-m3-primary/20 disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {gameHints.remaining === 0 ? '提示已用完' : gameHint?.complete ? (gameMode === 'accessibility' ? '本题地图提示已用完' : '本题已全部揭示') : '提示'}
                      <span className="tabular-nums">{gameHints.remaining}/{gameHintLimit}</span>
                    </motion.button>
                  </div>}
                  <AnimatePresence>
                    {gameHints.usedOnQuestion > 0 && !gameLoading && (
                      <motion.div
                        key={gameQuestionNum}
                        initial={{ opacity: 0, y: 8, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 4 }}
                        transition={{ type: 'spring', damping: 24, stiffness: 260 }}
                        role="status"
                        aria-live="polite"
                        className="px-3 py-2.5 rounded-2xl bg-m3-primary-container/50 border border-m3-outline-variant/40"
                      >
                        <div className="text-[10px] font-bold text-m3-primary mb-1">
                          {gameMode === 'accessibility' ? '地图提示' : `答案提示 · ${Array.from(gameHint?.text ?? '').length} 个字符`}
                        </div>
                        <motion.p
                          key={gameHints.usedOnQuestion}
                          initial={{ opacity: 0, y: 3 }}
                          animate={{ opacity: 1, y: 0 }}
                          className="text-sm font-black tracking-widest text-m3-on-primary-container break-all"
                        >
                          {gameHint?.text}
                        </motion.p>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {gameDataError && <p role="alert" className="text-xs text-red-700">{gameDataError}</p>}
                  {gameFeedback && (
                    <div className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold text-center ${gameFeedback.correct ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-800 border border-red-200'}`}>
                      {gameFeedback.msg}
                    </div>
                  )}

                  {!gameQuestionData.isFillIn && gameQuestionData.options && gameQuestionData.options.length > 0 ? (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {(gameQuestionData.options || []).map((opt, idx) => (
                        <button
                          key={idx}
                          type="button"
                          title={opt}
                          disabled={gameFeedback !== null}
                          onClick={() => handleMinigameSubmit(opt)}
                          className="px-3 py-2 rounded-xl border border-m3-outline-variant/30 bg-m3-surface-container-low hover:bg-m3-primary-container/30 hover:border-m3-primary text-slate-800 font-bold text-xs transition-all shadow-xs text-left truncate flex items-center gap-2"
                        >
                          <span className="w-5 h-5 rounded-full bg-m3-surface-container flex items-center justify-center text-[10px] font-black text-slate-600 shrink-0">
                            {['A', 'B', 'C', 'D'][idx]}
                          </span>
                          <span className="truncate">{opt}</span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <span className="hidden sm:inline text-[11px] font-bold text-slate-500 shrink-0">填空作答:</span>
                      <input
                        type="text"
                        disabled={gameFeedback !== null}
                        placeholder={
                          gameMode === 'county'
                            ? '输入县城名称（如：桐庐 / 桐庐县）'
                            : gameMode === 'city'
                            ? '输入城市名称（如：北京 / 北京市）'
                            : gameMode === 'station' || gameMode === 'accessibility'
                            ? '输入站点名称（如：西单）'
                            : '输入线路名称（如：1路 / 环一线外环）'
                        }
                        value={gameUserInput}
                        onChange={(e) => setGameUserInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && gameUserInput.trim()) {
                            handleMinigameSubmit(gameUserInput);
                          }
                        }}
                        className="flex-1 px-3.5 py-2 rounded-xl bg-m3-surface border border-m3-outline-variant/30 text-xs font-bold text-slate-800 outline-none focus:border-m3-primary"
                      />
                      <button
                        type="button"
                        disabled={gameFeedback !== null || !gameUserInput.trim()}
                        onClick={() => handleMinigameSubmit(gameUserInput)}
                        className="px-5 py-2 rounded-xl bg-m3-primary text-m3-on-primary font-black text-xs shadow-sm hover:opacity-95 transition-all disabled:opacity-50 shrink-0"
                      >
                        提交
                      </button>
                    </div>
                  )}
                </div>
              )}

              {gameState === 'playing' && !gameLoading && !gameQuestionData && (
                <div className="p-6 flex flex-col items-center text-center gap-4 bg-m3-surface">
                  <p className="text-xs font-bold text-slate-600">题目生成遇到网络波动，请重试或返回菜单。</p>
                  <div className="flex gap-2.5">
                    <button
                      type="button"
                      onClick={() => generateQuestion(gameMode!, gameCity, gameQuestionNum)}
                      className="px-4 py-2 rounded-xl bg-m3-primary text-m3-on-primary text-xs font-black shadow-sm"
                    >
                      重新出题
                    </button>
                    <button
                      type="button"
                      onClick={returnToMinigameMenu}
                      className="px-4 py-2 rounded-xl bg-m3-surface-container text-slate-700 text-xs font-black"
                    >
                      返回菜单
                    </button>
                  </div>
                </div>
              )}

              {gameState === 'gameover' && (
                <div className="p-8 flex flex-col items-center text-center gap-5 relative">
                  <button
                    type="button"
                    onClick={returnToMinigameMenu} aria-label="返回游戏大厅"
                    disabled={contestResultLocked}
                    className="absolute top-5 right-5 w-8 h-8 flex items-center justify-center rounded-full bg-m3-surface-container enabled:hover:bg-m3-surface-container-high text-slate-500 enabled:hover:text-slate-800 transition-colors disabled:opacity-45"
                  >
                    <X className="w-5 h-5" />
                  </button>
                  <div className="w-16 h-16 rounded-3xl bg-amber-100 text-amber-600 flex items-center justify-center shadow-lg">
                    <Trophy className="w-8 h-8" />
                  </div>

                  <div>
                    <h2 className="text-xl font-black text-slate-900">{gameTimedOut ? '时间到，挑战结束！' : '挑战结束！'}</h2>
                    <p className="text-xs text-slate-500 font-medium mt-1">本次挑战最终得分</p>
                    <div className="text-4xl font-black text-m3-primary mt-2">{gameScore} <span className="text-sm font-bold text-slate-400">分</span></div>
                  </div>

                  <dl className="w-full space-y-3 rounded-2xl bg-m3-surface p-4 text-left text-sm">
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-slate-600">总用时</dt>
                      <dd className="font-black tabular-nums text-slate-900">{formatGameTime(Math.floor(gameElapsedMs / 1000))}</dd>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-slate-600">答对题数</dt>
                      <dd className="font-black tabular-nums text-slate-900">{gameHistory.filter(item => item.isCorrect).length} 题</dd>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-slate-600">已用提示</dt>
                      <dd className="font-black tabular-nums text-slate-900">{gameHintLimit - gameHints.remaining} 次</dd>
                    </div>
                    <div className="space-y-2">
                      <dt className="text-slate-600">本局标签</dt>
                      <dd className="flex flex-wrap gap-1.5">
                        {playedContestTags.length ? playedContestTags.map(tag => (
                          <span key={tag.id} className="rounded-lg bg-m3-primary-container px-2 py-1 text-xs font-bold text-m3-on-primary-container">
                            {tag.label} {tag.factor}×
                          </span>
                        )) : <span className="text-xs text-slate-500">未添加标签</span>}
                      </dd>
                    </div>
                  </dl>

                  {isAdminVerified && <p className="text-xs font-bold text-m3-primary">管理员模式已启用</p>}
                  {(gameAuthMessage || contestResultLocked) && <p role="status" className="text-xs text-slate-500">
                    {gameAuthMessage || '正在记录排行榜成绩…'}
                  </p>}
                  {contestSubmissionFailed && <button type="button" onClick={saveContestResult}
                    className="rounded-xl bg-m3-primary-container px-3 py-2 text-xs font-bold text-m3-primary">重试提交成绩</button>}
                  <div className="flex gap-2.5 w-full pt-2">
                    {gameHistory.length > 0 && (
                      <button
                        type="button"
                        onClick={startMinigameReview}
                        disabled={contestResultLocked}
                        className="flex-1 py-3 rounded-2xl bg-amber-50 enabled:hover:bg-amber-100 border border-amber-200 text-amber-800 font-black text-xs transition-all flex items-center justify-center gap-1.5 disabled:opacity-45"
                      >
                        <History className="w-4 h-4" />
                        复盘本局 ({gameHistory.length}题)
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={launchSelectedGame}
                      disabled={contestResultLocked}
                      className="flex-1 py-3 rounded-2xl bg-m3-primary text-m3-on-primary font-black text-xs shadow-md enabled:hover:opacity-95 transition-all disabled:opacity-45"
                    >
                      再玩一次
                    </button>
                    <button
                      type="button"
                      onClick={returnToMinigameMenu}
                      disabled={contestResultLocked}
                      className="flex-1 py-3 rounded-2xl bg-m3-surface-container enabled:hover:bg-m3-surface-container-high text-slate-700 font-black text-xs transition-all disabled:opacity-45"
                    >
                      返回菜单
                    </button>
                  </div>
                </div>
              )}

              {gameState === 'review' && gameHistory[reviewIndex] && (() => {
                const item = gameHistory[reviewIndex];
                const reviewedLine = item.mode === 'line' ? item.lineInfos?.[0] : undefined;
                const lineMeta = reviewedLine
                  ? (contestRouteEndpoints(reviewedLine.name) ?? {
                    start: reviewedLine.start_stop || reviewedLine.via_stops?.[0]?.name,
                    end: reviewedLine.end_stop || reviewedLine.via_stops?.at(-1)?.name,
                  })
                  : null;
                const modeLabel = gameNames[item.mode];

                return (
                  <div className="px-4 py-3 flex flex-col gap-2.5 bg-m3-surface">
                    {reviewNetworkStatus && <p role="status" className="text-xs text-slate-500">{reviewNetworkStatus}</p>}
                    {/* Top Header */}
                    <div className="flex items-center justify-between gap-2 border-b border-m3-outline-variant/20 pb-2 flex-wrap">
                      <div className="flex items-center gap-2 min-w-0 flex-wrap">
                        <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-black flex items-center gap-1 shrink-0">
                          <History className="w-3 h-3" />
                          题目复盘
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-m3-primary-container text-m3-on-primary-container text-[11px] font-bold shrink-0">
                          {modeLabel}
                        </span>
                        <span className="text-[11px] font-black text-slate-700 shrink-0">
                          第 {reviewIndex + 1} / {gameHistory.length} 题
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-m3-surface-container text-slate-600 text-[11px] font-bold shrink-0">
                          {item.province ? `${item.province} · ${item.targetCity}` : item.targetCity}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-black shrink-0 ${item.isCorrect ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                          {item.isCorrect ? '回答正确' : '回答错误'}
                        </span>
                        {reviewHoveredStop && (
                          <span className="px-2 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-[11px] font-bold truncate max-w-[200px]">
                            {reviewHoveredStop}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0 ml-auto">
                        <button
                          type="button"
                          onClick={() => {
                            setReviewAutoPlay(false);
                            restoreMapAfterMinigame();
                            setGameState('gameover');
                          }}
                          className="text-xs font-bold text-slate-600 hover:text-slate-900 px-2 py-0.5 rounded-lg hover:bg-m3-surface-container transition-colors"
                        >
                          返回结算
                        </button>
                        <button
                          type="button"
                          onClick={returnToMinigameMenu}
                          className="text-xs font-bold text-red-500 hover:underline"
                        >
                          返回菜单
                        </button>
                      </div>
                    </div>

                    {/* Answer Summary Row */}
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-m3-surface-container-low border border-m3-outline-variant/20 text-xs">
                      <div className="flex flex-wrap items-center gap-3 min-w-0">
                        <span className="font-bold text-slate-600">
                          你的答案：<strong className={item.isCorrect ? 'text-emerald-700' : 'text-red-600'}>{item.timedOut ? '超时未作答' : item.userAnswer || '（未填）'}</strong>
                        </span>
                        <span className="font-bold text-slate-700">
                          正确答案：<strong className="text-m3-primary">{item.correctAnswer}</strong>
                        </span>
                        {lineMeta?.start && lineMeta.end && lineMeta.start !== '-' && lineMeta.end !== '-' && (
                          <span className="text-[11px] font-medium text-slate-500">
                            （<span className="text-emerald-600 font-bold">●</span> {lineMeta.start} → <span className="text-red-500 font-bold">●</span> {lineMeta.end}）
                          </span>
                        )}
                      </div>
                      {item.mode === 'line' && (
                        <div className="flex items-center gap-2.5 text-[11px] font-bold text-slate-500 shrink-0">
                          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-green-600 inline-block" /> 始发站</span>
                          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-red-500 inline-block" /> 终点站</span>
                        </div>
                      )}
                    </div>

                    {/* Controls Row: Sequence Stepper + Basemap & Stops Toggles */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          disabled={reviewIndex <= 0}
                          onClick={() => { setReviewAutoPlay(false); setReviewIndex(i => Math.max(0, i - 1)); }}
                          className="px-2.5 py-1.5 rounded-xl bg-m3-surface-container hover:bg-m3-surface-container-high disabled:opacity-40 text-xs font-bold text-slate-700 flex items-center gap-1 transition-colors"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                          上一题
                        </button>
                        <div className="flex items-center gap-1 overflow-x-auto max-w-[260px] sm:max-w-[340px] py-0.5">
                          {gameHistory.map((h, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => { setReviewAutoPlay(false); setReviewIndex(idx); }}
                              className={`w-6 h-6 rounded-lg text-[11px] font-black transition-all shrink-0 border ${
                                idx === reviewIndex
                                  ? 'bg-m3-primary text-m3-on-primary border-m3-primary shadow-sm'
                                  : h.isCorrect
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                  : 'bg-red-50 text-red-600 border-red-200 hover:bg-red-100'
                              }`}
                            >
                              {idx + 1}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          disabled={reviewIndex >= gameHistory.length - 1}
                          onClick={() => { setReviewAutoPlay(false); setReviewIndex(i => Math.min(gameHistory.length - 1, i + 1)); }}
                          className="px-2.5 py-1.5 rounded-xl bg-m3-surface-container hover:bg-m3-surface-container-high disabled:opacity-40 text-xs font-bold text-slate-700 flex items-center gap-1 transition-colors"
                        >
                          下一题
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                        {gameHistory.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              if (!reviewAutoPlay && reviewIndex >= gameHistory.length - 1) {
                                setReviewIndex(0);
                              }
                              setReviewAutoPlay(v => !v);
                            }}
                            className={`px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 border transition-colors ${
                              reviewAutoPlay
                                ? 'bg-m3-primary text-m3-on-primary border-m3-primary'
                                : 'bg-m3-surface border-m3-outline-variant/30 text-slate-700 hover:bg-m3-surface-container'
                            }`}
                          >
                            {reviewAutoPlay ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                            {reviewAutoPlay ? '暂停播放' : '依次播放'}
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-2 ml-auto">
                        <button
                          type="button"
                          onClick={() => setReviewShowBasemap(v => !v)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-1.5 transition-all ${
                            reviewShowBasemap
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                              : 'bg-m3-surface border-m3-outline-variant/30 text-slate-600 hover:bg-m3-surface-container'
                          }`}
                        >
                          <MapIcon className="w-3.5 h-3.5" />
                          底图：{reviewShowBasemap ? '开' : '关'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setReviewShowStops(v => !v)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-1.5 transition-all ${
                            reviewShowStops
                              ? 'bg-blue-50 text-blue-800 border-blue-300'
                              : 'bg-m3-surface border-m3-outline-variant/30 text-slate-600 hover:bg-m3-surface-container'
                          }`}
                        >
                          <MapPin className="w-3.5 h-3.5" />
                          站点：{reviewShowStops ? '开' : '关'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </motion.div>
          </>
        )}
      </AnimatePresence>
    <WechatAccountLink
      account={gameAccount} accessToken={gameAccessToken} authLoading={gameAuthLoading}
      hideTrigger profileOnly open={showSettings} tab="profile" onTabChange={() => {}}
      onOpen={() => setShowSettings(true)} onClose={() => setShowSettings(false)}
      onSignedIn={(account, token) => { setGameAccount(account); setGameAccessToken(token); setGameAuthLoading(false); }}
      onLogout={() => { setGameAccount(null); setGameAccessToken(''); setGameAuthLoading(false); }}
    >{null}</WechatAccountLink>
  </div>;
}
