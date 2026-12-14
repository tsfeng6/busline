import type { GameViewProps } from '../../types/gameView';
import { resolveAmapCredentials } from '../../utils/amapCredentials';
import { createCocomapSearchServices, readCocomapKey } from '../../utils/cocomap';
import { gameAccountEnabled } from '../../utils/gameAccount';
import { gatewayBase } from '../../utils/sharedCityClient';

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

export const ADMIN_GATEWAY_URL = (
  import.meta.env.VITE_GAME_GATEWAY_URL || import.meta.env.VITE_CITY_UPDATE_GATEWAY_URL || ''
).replace(/\/$/, '');

const cocomapGateway = gatewayBase || ADMIN_GATEWAY_URL;
const getSavedCocomapKey = () => {
  try { return readCocomapKey(typeof window === 'undefined' ? undefined : window.localStorage); }
  catch { return ''; }
};
const savedCocomapKey = getSavedCocomapKey();
export const cocomapServices = savedCocomapKey ? createCocomapSearchServices(cocomapGateway, savedCocomapKey) : null;
export const amapSearch = (AMap: any) => cocomapServices ?? AMap;

if (typeof window !== 'undefined') {
  window._AMapSecurityConfig = { securityJsCode: SECURITY_CODE };
}

const MAP_CONFIG_SESSION_KEY = 'busline_amap_web_key_v1';
const MAP_CONFIG_TTL_MS = 10 * 60 * 1000;

let mapConfigTask: Promise<string | null> | undefined;

function readCachedWebKey(): string | null {
  try {
    const raw = window.sessionStorage.getItem(MAP_CONFIG_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { key?: string; at?: number };
    if (typeof parsed?.key === 'string' && /^[a-z0-9]{32}$/i.test(parsed.key) && typeof parsed.at === 'number' && Date.now() - parsed.at < MAP_CONFIG_TTL_MS) {
      return parsed.key;
    }
  } catch {
    // Ignore sessionStorage errors in private browsing
  }
  return null;
}

function writeCachedWebKey(key: string): void {
  try {
    window.sessionStorage.setItem(MAP_CONFIG_SESSION_KEY, JSON.stringify({ key, at: Date.now() }));
  } catch {
    // Ignore sessionStorage write errors
  }
}

function fetchActiveWebKey(signal?: AbortSignal): Promise<string | null> {
  if (!mapConfigTask) {
    mapConfigTask = fetch('/route-editor/map/config', { signal, cache: 'no-store' })
      .then(response => (response.ok ? response.json() : null))
      .then(config => {
        if (typeof config?.key === 'string' && /^[a-z0-9]{32}$/i.test(config.key)) {
          writeCachedWebKey(config.key);
          return config.key as string;
        }
        return null;
      })
      .catch(() => null)
      .finally(() => { mapConfigTask = undefined; });
  }
  return mapConfigTask;
}

export function prefetchMapConfig(): void {
  if (typeof window === 'undefined' || import.meta.env.VITE_TOKYO_SAME_ORIGIN_ACCOUNT !== 'true') return;
  void fetchActiveWebKey();
}

export async function mapKeyForPage(signal: AbortSignal) {
  if (import.meta.env.VITE_TOKYO_SAME_ORIGIN_ACCOUNT !== 'true') return AMAP_KEY;
  const cached = readCachedWebKey();
  if (cached) {
    window._AMapSecurityConfig = {
      serviceHost: window.location.origin + '/route-editor/map/_AMapService',
    };
    // Silently refresh in background so admin key switches propagate on next reload.
    void fetchActiveWebKey();
    return cached;
  }
  const key = await fetchActiveWebKey(signal);
  if (signal.aborted || !key) return AMAP_KEY;
  window._AMapSecurityConfig = {
    serviceHost: window.location.origin + '/route-editor/map/_AMapService',
  };
  return key;
}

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

export const t = (key: string) => translations[key] || key;

export function buildGameViewProps(params: {
  game: any;
  modals: any;
  mapInstance: any;
  containerRef: React.RefObject<HTMLDivElement | null>;
  isAnswering: boolean;
  gameAccount: any;
  setGameAccount: any;
  gameAccessToken: string;
  setGameAccessToken: any;
  gameAuthLoading: boolean;
  setGameAuthLoading: any;
}): GameViewProps {
  const {
    game, modals, mapInstance, containerRef, isAnswering,
    gameAccount, setGameAccount, gameAccessToken, setGameAccessToken, gameAuthLoading, setGameAuthLoading,
  } = params;

  const launchSelectedGame = () => {
    if (game.gameDivision === 'contest') {
      game.startMinigame(game.contest.game, game.contest.scope, game.contest.scope, true);
    } else {
      game.startMinigame(game.simulationMode, game.gameCity);
    }
  };

  const lobby: GameViewProps['lobby'] = {
    division: game.gameDivision,
    onDivision: next => { game.setGameDivision(next); game.setGameDataError(''); },
    regionId: game.contestRegion,
    onRegion: game.setContestRegion,
    contest: game.contest,
    onContest: next => {
      if (next.id !== game.contest.id) { game.setContest(next); game.setContestTags([]); }
      game.setGameDataError('');
    },
    tags: game.gameDivision === 'contest' ? game.contestTags : game.simulationTags,
    onTags: game.gameDivision === 'contest' ? game.setContestTags : game.setSimulationTags,
    mode: game.simulationMode,
    onMode: next => { game.setSimulationMode(next); game.setSimulationTags([]); game.setGameDataError(''); },
    bestScore: game.bestRecords[game.simulationKey] ?? 0,
    province: game.gameProvince,
    provinces: game.gameProvinces,
    onProvince: game.setGameProvince,
    city: game.gameCity,
    cities: game.gameCities.map((city: any) => city.city),
    onCity: game.setGameCity,
    countyProvince: game.gameCountyProvince,
    countyProvinces: game.countyProvinces,
    onCountyProvince: game.setGameCountyProvince,
    catalog: game.gameCatalog,
    catalogLoading: game.gameCatalogLoading,
    catalogAvailable: !!game.gameCatalog.length,
    error: game.gameDataError || ((game.gameDivision === 'simulation' || game.contest.game === 'county') ? game.gameCatalogError : ''),
    accountName: gameAccount?.displayName,
    accountLoading: gameAuthLoading,
    accountEnabled: gameAccountEnabled,
    boardRevision: game.contestBoardRevision,
    onAccount: modals.openSignIn,
    onStart: launchSelectedGame,
    reviewCount: game.gameHistory.length,
    onReview: game.startMinigameReview,
  };

  return {
    lobby,
    mapInstance,
    containerRef,
    gameAnswerPanelRef: game.gameAnswerPanelRef,
    currentGameQuestionRef: game.currentGameQuestionRef,
    gameState: game.gameState,
    isAnswering,
    gameDrawing: game.localGameDrawing,
    amapGameDrawing: game.amapGameDrawing,
    gameQuestionNum: game.gameQuestionNum,
    gameLoading: game.gameLoading,
    contestResultLocked: game.contestResultLocked,
    returnToMinigameMenu: game.returnToMinigameMenu,
    gameLaunchAnimation: game.gameLaunchAnimation,
    contestTimeLeft: game.contestTimeLeft,
    contestStarted: game.contestDeadlineRef.current !== null,
    gameQuestionData: game.gameQuestionData,
    gameMode: game.gameMode,
    gameTimeLeft: game.gameTimeLeft,
    gameScore: game.gameScore,
    confirmQuitGame: game.confirmQuitGame,
    setConfirmQuitGame: game.setConfirmQuitGame,
    isAdminVerified: modals.isAdminVerified,
    isContest: Boolean(game.activeContestRef.current),
    adminQuizAnswer: game.adminQuizAnswer,
    setAdminQuizAnswer: game.setAdminQuizAnswer,
    handleGameHint: game.handleGameHint,
    gameFeedback: game.gameFeedback,
    gameHints: game.gameHints,
    gameHint: game.gameHint,
    gameHintLimit: game.gameRulesRef.current?.hintLimit ?? 7,
    handleMinigameSubmit: game.handleMinigameSubmit,
    gameUserInput: game.gameUserInput,
    setGameUserInput: game.setGameUserInput,
    retryQuestion: () => game.generateQuestion(game.gameMode!, game.gameCity, game.gameQuestionNum),
    gameTimedOut: game.gameTimedOut,
    gameElapsedMs: game.gameElapsedMs,
    gameHistory: game.gameHistory,
    playedContestTags: game.playedContestTags,
    gameAuthMessage: game.gameAuthMessage,
    contestSubmissionFailed: game.contestSubmissionFailed,
    saveContestResult: game.saveContestResult,
    startMinigameReview: game.startMinigameReview,
    reviewIndex: game.reviewIndex,
    reviewNetworkStatus: game.reviewNetworkStatus,
    reviewHoveredStop: game.reviewHoveredStop,
    setReviewAutoPlay: game.setReviewAutoPlay,
    restoreMapAfterMinigame: game.restoreMapAfterMinigame,
    setGameState: game.setGameState,
    setReviewIndex: game.setReviewIndex,
    reviewAutoPlay: game.reviewAutoPlay,
    setReviewShowBasemap: game.setReviewShowBasemap,
    reviewShowBasemap: game.reviewShowBasemap,
    setReviewShowStops: game.setReviewShowStops,
    reviewShowStops: game.reviewShowStops,
    gameAccount,
    gameAccessToken,
    gameAuthLoading,
    gameDataError: game.gameDataError,
    showSettings: modals.showSettings,
    setShowSettings: modals.setShowSettings,
    setGameAccount,
    setGameAccessToken,
    setGameAuthLoading,
  };
}
