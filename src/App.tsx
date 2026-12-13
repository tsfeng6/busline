import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { ViewportRoute, ViewportTransitSelection } from './components/ViewportTransitLayer';
import { routeEditorGateway } from './data/routeEditorGateway';
import { publishedTransitSource, type TransitSource } from './data/transitSource';
import { DrawingContextMenu } from './features/editor/DrawingContextMenu';
import type { EditorTab } from './features/editor/RouteEditPanel';
import type { WorkspaceGateway } from './features/editor/submitWorkspace';
import type { DrawingGroup } from './features/editor/useDrawingLayer';
import { useEditorSession } from './features/editor/useEditorSession';
import { useGameAccount } from './features/game/useGameAccount';
import { useGameMap } from './features/game/useGameMap';
import { useGameSession } from './features/game/useGameSession';
import { ADMIN_GATEWAY_URL, amapSearch, buildGameViewProps, mapKeyForPage, t } from './features/map/mapConfig';
import { MapOverlays } from './features/map/MapOverlays';
import { useAccountAndModals } from './features/map/useAccountAndModals';
import { useBaseMapLayers, type BaseTileLayer } from './features/map/useBaseMapLayers';
import { useCityDataState } from './features/map/useCityDataState';
import { useCityExplore } from './features/map/useCityExplore';
import { useMapLifecycle } from './features/map/useMapLifecycle';
import { useMapPreferences } from './features/map/useMapPreferences';
import { useMapSearch } from './features/map/useMapSearch';
import { useRouteSelection } from './features/map/useRouteSelection';
import { useStationCoverage } from './features/map/useStationCoverage';
import { useTransitEmphasis } from './features/map/useTransitEmphasis';
import { isEditPath } from './pages/pagePath';
import type { lazyStopMarker } from './utils/lazyStopMarker';
import type { AMapEvent, AMapMap, AMapMarker, AMapNamespace, AMapOverlay, AMapOverlayGroup } from './types/amap';
import type { BusLine } from './types';
import type { GameViewProps } from './types/gameView';
import { CITY_DETAIL_ZOOM } from './utils/cityOverview';
import { contestRouteEndpoints } from './utils/contestRouteName';
import { clearStopMarkerGroup } from './utils/lazyStopMarker';
import { claimDailyLocation, radiusRing, type Point } from './utils/localTransit';
import { getLatLng } from './utils/mapGeometry';
import { COUNTY_GAME_RADIUS_METERS } from './utils/offlineGame';
import type { DrawnNode } from './utils/routeDrawingGraph';
import { sharedCityDataEnabled } from './utils/sharedCityClient';
import type { StationCoverageDepth } from './utils/stationCoverage';

export default function App({
  GameView,
  transit = publishedTransitSource,
  workspaceGateway = routeEditorGateway,
}: {
  GameView?: React.ComponentType<GameViewProps>;
  transit?: TransitSource;
  workspaceGateway?: WorkspaceGateway;
}) {
  const { listCities: loadPublishedCities } = transit;
  const routeEditorEnabled = import.meta.env.VITE_ROUTE_EDITOR_ENABLED === 'true';
  const gamePage = Boolean(GameView);

  const [editorPage, setEditorPage] = useState(() => isEditPath(window.location.pathname));
  const editorPageRef = useRef(editorPage);
  const [editorTab, setEditorTab] = useState<EditorTab>(() =>
    new URLSearchParams(window.location.search).get('mode') === 'review' ? 'review' : 'draw',
  );
  const reviewing = editorPage && editorTab === 'review';

  const mapRef = useRef<AMapMap | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const mapDockRef = useRef<HTMLElement>(null);
  const [mapInstance, setMapInstance] = useState<AMapMap | null>(null);
  const dailyLocationCheckedRef = useRef(false);

  const markerGroupRef = useRef<AMapOverlayGroup | null>(null);
  const lineGroupRef = useRef<AMapOverlayGroup | null>(null);
  const selectionMarkerRef = useRef<AMapMarker | null>(null);
  const geocoderRef = useRef<NonNullable<AMapNamespace['Geocoder']> extends new (...args: never[]) => infer R ? R | null : null>(null);
  const roadOverlaysRef = useRef<AMapOverlay[]>([]);
  const communityRoutesRef = useRef<AMapOverlay | null>(null);
  const roadStopMarkersRef = useRef<ReturnType<typeof lazyStopMarker>[]>([]);
  const activeRawMarkersRef = useRef<ReturnType<typeof lazyStopMarker>[]>([]);
  const roadStopsDataRef = useRef<Map<string, any>>(new Map());
  const activeBusLinePolylineRef = useRef<AMapOverlay | null>(null);
  const allMapStopsRef = useRef<Map<string, any>>(new Map());
  const fetchedLinesCache = useRef<Map<string, BusLine>>(new Map());
  const stopCountCacheRef = useRef<Map<string, number>>(new Map());
  const searchVersionRef = useRef<number>(0);
  const isClearedRef = useRef<boolean>(false);
  const selectedViewportRoutesRef = useRef<ViewportRoute[]>([]);
  const viewportSelectionRef = useRef<ViewportTransitSelection | null>(null);
  const mapClickHandlerRef = useRef<((e: AMapEvent) => void) | null>(null);
  const defaultMapClickHandlerRef = useRef<((e: AMapEvent) => void) | null>(null);
  const satelliteLayerRef = useRef<BaseTileLayer | null>(null);
  const roadNetLayerRef = useRef<BaseTileLayer | null>(null);
  const drawingGroupRef = useRef<DrawingGroup | null>(null);
  const countyMaskRef = useRef<AMapOverlay | null>(null);

  const [lineThickness] = useState<'thick' | 'thin'>('thick');
  const [activeBusLine, setActiveBusLine] = useState<any | null>(null);
  const [boxSelectedStops, setBoxSelectedStops] = useState<any[]>([]);
  const [isDrawingMode, setIsDrawingMode] = useState(false);
  const isDrawingModeRef = useRef(isDrawingMode);
  const [drawnPoints, setDrawnPoints] = useState<DrawnNode[]>([]);
  const [stationConnectivityCard, setStationConnectivityCard] = useState<{
    stop: { name: string; city: string; location: Point };
    depth: StationCoverageDepth;
  } | null>(null);
  const coverageActiveRef = useRef(false);
  coverageActiveRef.current = Boolean(stationConnectivityCard);

  // Refs bridging cyclic callbacks between hooks
  const setLoadingBridgeRef = useRef<(loading: boolean) => void>(() => {});
  const syncStopMarkersBridgeRef = useRef<(map: AMapMap, AMap: AMapNamespace) => void>(() => {});
  const setFilterTerminalBridgeRef = useRef<(val: boolean) => void>(() => {});
  const clearMapStateForMinigameRef = useRef<() => void>(() => {});
  const resetQuestionMapRef = useRef<() => void>(() => {});
  const readCurrentCityRef = useRef<() => string>(() => '全国');
  const foregroundTransitRefBridge = useRef(false);

  const modals = useAccountAndModals({
    adminGatewayUrl: ADMIN_GATEWAY_URL,
    setLoading: value => setLoadingBridgeRef.current(value),
  });

  const {
    gameAccount, setGameAccount, gameAccessToken, setGameAccessToken, gameAuthLoading, setGameAuthLoading,
  } = useGameAccount(message => game.setGameDataError(message));

  const setCountyGameMask = (center?: Point, radius = COUNTY_GAME_RADIUS_METERS) => {
    const map = mapRef.current;
    const AMap = window.AMap;
    if (countyMaskRef.current) { map?.remove(countyMaskRef.current); countyMaskRef.current = null; }
    if (!center || !map || !AMap?.Polygon) return;
    const outer = [[60, -5], [150, -5], [150, 65], [60, 65], [60, -5]];
    const polygon = new AMap.Polygon({
      path: [outer, radiusRing(center, radius).reverse()],
      fillColor: '#F9F7E9', fillOpacity: 1, strokeWeight: 0, strokeOpacity: 0, zIndex: 950, bubble: true,
    });
    map.add(polygon);
    countyMaskRef.current = polygon;
  };

  const prefs = useMapPreferences(gamePage, mode => {
    setFilterTerminalBridgeRef.current(mode === 'terminal');
    const AMap = (window as Window & { AMap?: unknown }).AMap;
    if (!game.isMinigameActiveRef.current && mapRef.current && AMap) {
      syncStopMarkersBridgeRef.current(mapRef.current, AMap);
    }
  });

  const game = useGameSession({
    gamePage, gameAccount, gameAccessToken,
    readMapMode: () => prefs.mapMode, setMapMode: next => prefs.setMapMode(next),
    clearMapStateForMinigame: () => clearMapStateForMinigameRef.current(),
    resetCountyMask: () => setCountyGameMask(),
    clearGameOverlays: () => {
      if (lineGroupRef.current) lineGroupRef.current.clearOverlays();
      if (markerGroupRef.current) clearStopMarkerGroup(markerGroupRef.current);
    },
    resetQuestionMap: () => resetQuestionMapRef.current(),
    openSignIn: modals.openSignIn,
  });

  const cityData = useCityDataState({
    transit, editorPage, gamePage, mapRef, mapInstance, markerGroupRef, communityRoutesRef, allMapStopsRef,
    fetchedLinesCache, activeRawMarkersRef, roadStopsDataRef, isMinigameActiveRef: game.isMinigameActiveRef,
    foregroundTransitRef: foregroundTransitRefBridge, showMinigameModal: game.showMinigameModal,
    showStations: prefs.showStations, activeBusLine, lineThickness,
    setGameCity: game.setGameCity, setGameProvince: game.setGameProvince, setGameCountyProvince: game.setGameCountyProvince,
  });
  setLoadingBridgeRef.current = cityData.setLoading;
  syncStopMarkersBridgeRef.current = cityData.syncStopMarkersToMap;
  setFilterTerminalBridgeRef.current = value => {
    cityData.setFilterTerminalOnly(value);
    cityData.filterTerminalOnlyRef.current = value;
  };
  readCurrentCityRef.current = () => cityData.currentCity;

  const {
    loading, locateAndReadNearby, currentCity, zoomLevel, setCityDataNotice, showUserSubmittedData, approvedUserLines,
  } = cityData;
  const { showMinigameModal } = game;

  useEffect(() => {
    if (editorPage || gamePage || dailyLocationCheckedRef.current || !mapInstance || loading || showMinigameModal) return;
    dailyLocationCheckedRef.current=true;
    const locate = async () => { if (claimDailyLocation(localStorage)) await locateAndReadNearby(); };
    if (navigator.locks) void navigator.locks.request('busline-daily-location', { ifAvailable: true }, async lock => { if (lock) await locate(); }).catch(() => locate());
    else void locate();
  }, [editorPage, gamePage, mapInstance, loading, showMinigameModal]);

  useEffect(() => {
    if (!mapInstance || !sharedCityDataEnabled || !currentCity || currentCity === '全国' || showMinigameModal
      || zoomLevel < CITY_DETAIL_ZOOM) {
      setCityDataNotice(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void loadPublishedCities().then(cities => {
        if (cancelled) return;
        const city = cities.find(entry => entry.city.replace(/市$/, '') === currentCity.replace(/市$/, ''));
        setCityDataNotice(city ? null : currentCity);
      }).catch(() => {});
    }, 700);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [mapInstance, currentCity, zoomLevel >= CITY_DETAIL_ZOOM, showMinigameModal]);

  const parseLineInfo = (lineStr: string) => {
    const userLine = showUserSubmittedData ? approvedUserLines.find(ul => ul.name === lineStr) : null;
    if (userLine) {
      return {
        name: userLine.name,
        start: userLine.via_stops[0]?.name || '始发站',
        end: userLine.via_stops[userLine.via_stops.length - 1]?.name || '终点站',
      };
    }
    const direction = contestRouteEndpoints(lineStr);
    if (direction) return { name: lineStr.split(/[（(]/, 1)[0].trim(), ...direction };
    let info = fetchedLinesCache.current.get(lineStr);
    if (!info) {
      const cleanLineStr = lineStr.replace('路', '').trim();
      const baseName = cleanLineStr.split('(')[0].trim();
      const bracketMatch = cleanLineStr.match(/\((.+?)\)/);
      const bracketText = bracketMatch ? bracketMatch[1].trim() : '';
      for (const [key, value] of fetchedLinesCache.current.entries()) {
        const cleanKey = key.replace('路', '').trim();
        if (cleanKey.split('(')[0].trim() === baseName) {
          if (bracketText && !cleanKey.includes(bracketText)) continue;
          info = value;
          break;
        }
      }
    }
    if (info) {
      return {
        name: info.name.split('(')[0].trim(),
        start: (info.start_stop || info.via_stops?.[0]?.name || '始发站').trim(),
        end: (info.end_stop || info.via_stops?.[info.via_stops.length - 1]?.name || '终点站').trim(),
      };
    }
    return { name: lineStr.trim(), start: '-', end: '-' };
  };

  const coverage = useStationCoverage({
    mapRef, lineThickness, searchVersionRef, isMinigameActiveRef: game.isMinigameActiveRef, boxSelectedStops,
    readCurrentCity: () => readCurrentCityRef.current(),
    setConnectivityToast: message => modals.setConnectivityToast(message),
    setApiErrorNotification: message => modals.setApiErrorNotification(message),
  });

  useEffect(() => {
    if (showMinigameModal) coverage.priorityCoverageRef.current?.hide();
    else coverage.priorityCoverageRef.current?.show();
  }, [mapInstance, showMinigameModal]);

  const openWorkspaceDirectionRef = useRef<(direction: any) => void>(() => {});
  const handleManualSearchRef = useRef<(item: any) => Promise<void>>(async () => {});

  const search = useMapSearch({
    transit, mapRef, editorPageRef, currentCity, showUserSubmittedData, approvedUserLines,
    isLineNameBlocked: cityData.isLineNameBlockedRef,
    openWorkspaceDirection: direction => openWorkspaceDirectionRef.current(direction),
    openMapResult: result => { void handleManualSearchRef.current({ name: result.name, buslineSearchResult: result }); },
  });

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const updateDockPosition = () => {
      const input = search.searchContainerRef.current?.querySelector('input');
      const offset = input && document.activeElement === input
        ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0;
      mapDockRef.current?.style.setProperty('--busline-keyboard-offset', `${offset}px`);
    };
    viewport.addEventListener('resize', updateDockPosition);
    viewport.addEventListener('scroll', updateDockPosition);
    document.addEventListener('focusin', updateDockPosition);
    const resetDockPosition = () => mapDockRef.current?.style.removeProperty('--busline-keyboard-offset');
    const searchContainer = search.searchContainerRef.current;
    searchContainer?.addEventListener('focusout', resetDockPosition);
    return () => {
      viewport.removeEventListener('resize', updateDockPosition);
      viewport.removeEventListener('scroll', updateDockPosition);
      document.removeEventListener('focusin', updateDockPosition);
      searchContainer?.removeEventListener('focusout', resetDockPosition);
    };
  }, []);

  const routeSel = useRouteSelection({
    transit, editorPage, mapRef, mapInstance, markerGroupRef, lineGroupRef, selectionMarkerRef, geocoderRef,
    roadOverlaysRef, roadStopMarkersRef, activeRawMarkersRef, roadStopsDataRef, activeBusLinePolylineRef,
    allMapStopsRef, fetchedLinesCache, stopCountCacheRef, searchVersionRef, isClearedRef,
    selectedViewportRoutesRef, viewportSelectionRef, mapClickHandlerRef, defaultMapClickHandlerRef,
    isMinigameActiveRef: game.isMinigameActiveRef, showMinigameModal, lineThickness, currentCity,
    setCurrentCity: cityData.setCurrentCity, setLoading: cityData.setLoading, setIsSearching: cityData.setIsSearching,
    setCityDataNotice, hasLocalRoutes: cityData.hasLocalRoutes, setHasLocalRoutes: cityData.setHasLocalRoutes,
    cacheUpdateTick: cityData.cacheUpdateTick, setCacheUpdateTick: cityData.setCacheUpdateTick,
    cachedLinesVersionRef: cityData.cachedLinesVersionRef, enableLineCacheRef: cityData.enableLineCacheRef,
    stationLineStats: cityData.stationLineStats, stationLineStatsRef: cityData.stationLineStatsRef,
    getStopColor: cityData.getStopColor, showUserSubmittedData, approvedUserLines,
    filterUserSubmissions: cityData.filterUserSubmissions, isLineNameBlockedRef: cityData.isLineNameBlockedRef,
    setFilterTerminalOnly: cityData.setFilterTerminalOnly, filterTerminalOnlyRef: cityData.filterTerminalOnlyRef,
    syncStopMarkersToMap: cityData.syncStopMarkersToMap, clearPriorityCoverage: coverage.clearPriorityCoverage,
    setApiErrorNotification: modals.setApiErrorNotification, dismissSearchSuggestions: search.dismissSearchSuggestions,
    setSearchQuery: search.setSearchQuery, setSuggestions: search.setSuggestions, setShowSuggestions: search.setShowSuggestions,
    amapSearch, loadingDetailsText: t('loadingDetails'), activeBusLine, setActiveBusLine,
    stationConnectivityCard, setStationConnectivityCard, boxSelectedStops, setBoxSelectedStops, parseLineInfo,
  });
  handleManualSearchRef.current = routeSel.handleManualSearch;

  const { foregroundTransit, foregroundTransitRef } = useTransitEmphasis(
    routeSel.plannerRouteVisible || Boolean(activeBusLine) || coverage.coverageActive
      || (isDrawingMode && !reviewing && drawnPoints.length > 0),
    lineThickness === 'thin', roadOverlaysRef, communityRoutesRef,
  );
  foregroundTransitRefBridge.current = foregroundTransitRef.current;

  const explore = useCityExplore({ transit, currentCity, editorPage, gamePage, mapInstance });

  const enterExplore = useCallback((cityName: string) => {
    cityData.setNearbyPanel(null);
    routeSel.setSelectedStop(null);
    routeSel.setSelectedSegmentLines(null);
    setActiveBusLine(null);
    routeSel.setRouteFamily(undefined);
    routeSel.setShowBusPlanner(false);
    explore.enterExplore(cityName);
  }, [explore.enterExplore]);

  const clearMapCardsForEditor = useCallback(() => {
    cityData.setNearbyPanel(null);
    routeSel.setSelectedStop(null);
    routeSel.setSelectedSegmentLines(null);
    setActiveBusLine(null);
    routeSel.setRouteFamily(undefined);
    routeSel.setShowBusPlanner(false);
    explore.setExploreCity(null);
  }, []);

  const editor = useEditorSession({
    transit, workspaceGateway, gamePage, gameAccount, currentCity, mapRef, mapInstance, containerRef,
    lineGroupRef, activeBusLinePolylineRef, viewportSelectionRef, drawingGroupRef, editorPage, setEditorPage,
    editorPageRef, editorTab, setEditorTab, reviewing, isDrawingMode, setIsDrawingMode, isDrawingModeRef,
    drawnPoints, setDrawnPoints, showSettings: modals.showSettings, openSignIn: modals.openSignIn,
    setLoading: cityData.setLoading, selectedStop: routeSel.selectedStop, selectionPos: routeSel.selectionPos,
    clearMapCardsForEditor, setActiveBusLine, setIsBoxSelectMode: routeSel.setIsBoxSelectMode, setBoxSelectedStops,
    setViewportDetailReady: routeSel.setViewportDetailReady,
    editorSearchedStop: search.editorSearchedStop, setEditorSearchedStop: search.setEditorSearchedStop,
  });
  openWorkspaceDirectionRef.current = direction => { void editor.openWorkspaceDirection(direction); };

  useEffect(() => {
    const map = mapInstance;
    if (!map) return;
    const timers = [80, 220, 360, 460].map(delay =>
      window.setTimeout(() => { try { map.resize(); } catch { /* ignore */ } }, delay),
    );
    return () => { timers.forEach(id => window.clearTimeout(id)); };
  }, [explore.exploreCity, editorPage, editorTab, isDrawingMode, mapInstance, editor.workspaceCollapsed]);

  clearMapStateForMinigameRef.current = () => {
    setCountyGameMask();
    routeSel.handleClear();
    if (drawingGroupRef.current) { try { drawingGroupRef.current.clearOverlays(); } catch { /* ignore */ } }
    if (cityData.locationMarkerRef.current) {
      try {
        cityData.locationMarkerRef.current.setMap(null);
        if (mapRef.current) mapRef.current.remove(cityData.locationMarkerRef.current);
      } catch { /* ignore */ }
      cityData.locationMarkerRef.current = null;
    }
    setIsDrawingMode(false);
    setStationConnectivityCard(null);
  };

  resetQuestionMapRef.current = () => {
    setActiveBusLine(null);
    routeSel.setSelectedStop(null);
    routeSel.setSelectedSegmentLines(null);
    setStationConnectivityCard(null);
    routeSel.setSelectionPos(null);
    activeRawMarkersRef.current = [];
    roadStopMarkersRef.current = [];
    allMapStopsRef.current.clear();
    roadStopsDataRef.current.clear();
    lineGroupRef.current?.clearOverlays();
    if (markerGroupRef.current) clearStopMarkerGroup(markerGroupRef.current);
    setCountyGameMask();
  };

  useGameMap({
    gameHistory: game.gameHistory, reviewIndex: game.reviewIndex, setReviewNetworkStatus: game.setReviewNetworkStatus,
    gameState: game.gameState, setGameHistory: game.setGameHistory, showMinigameModal, mapInstance,
    setCountyGameMask, setMapMode: prefs.setMapMode, reviewShowBasemap: game.reviewShowBasemap,
    setReviewHoveredStop: game.setReviewHoveredStop, reviewShowStops: game.reviewShowStops, lineGroupRef,
    markerGroupRef, renderBusLine: (...args) => routeSel.renderBusLine(...args), lineThickness,
    gameCatalog: game.gameCatalog, gameMode: game.gameMode, gameHints: game.gameHints,
    gameRulesRef: game.gameRulesRef, currentGameQuestionRef: game.currentGameQuestionRef,
    gameLoading: game.gameLoading, localGameDrawing: game.localGameDrawing,
    gameAnswerPanelRef: game.gameAnswerPanelRef, setAmapGameDrawing: game.setAmapGameDrawing,
    resetReviewMap: () => {
      setActiveBusLine(null);
      routeSel.setSelectedStop(null);
      routeSel.setSelectedSegmentLines(null);
      setStationConnectivityCard(null);
      game.setReviewHoveredStop(null);
      activeBusLinePolylineRef.current = null;
      roadOverlaysRef.current = [];
      if (lineGroupRef.current) lineGroupRef.current.clearOverlays();
      if (markerGroupRef.current) clearStopMarkerGroup(markerGroupRef.current);
    },
  });

  useMapLifecycle({
    gamePage, containerRef, mapRef, initialZoom: zoomLevel, setMapInstance, setLoading: cityData.setLoading,
    setCurrentCity: cityData.setCurrentCity, setZoomLevel: cityData.setZoomLevel, markerGroupRef, lineGroupRef,
    priorityCoverageRef: coverage.priorityCoverageRef, satelliteLayerRef, roadNetLayerRef,
    syncVisibleStopsRef: cityData.syncVisibleStopsRef, defaultMapClickHandlerRef, mapClickHandlerRef,
    mapKeyForPage, setApiErrorNotification: modals.setApiErrorNotification,
    onMapClick: (e, map) => {
      if (gamePage || game.isMinigameActiveRef.current) return;
      if (isDrawingModeRef.current) { editor.setEditorPick(undefined); editor.handleDrawingMapClick(e); return; }
      if (editorPageRef.current) { if (e?.lnglat) editor.pickEditorRef.current(getLatLng(e.lnglat)); return; }
      if (coverageActiveRef.current) { if (e?.lnglat) coverage.pickCoverageStopAt(getLatLng(e.lnglat)); return; }
      if (!e?.lnglat) return;
      const [lng, lat] = getLatLng(e.lnglat);
      if (routeSel.handlePlannerMapClick([lng, lat], map)) return;
      if (map.getZoom() >= CITY_DETAIL_ZOOM && routeSel.pickViewportRef.current([lng, lat])) return;
      if (map.getZoom() < 14) return;
      routeSel.setSelectionPos([lng, lat]);
      routeSel.setTopCard('stop');
      routeSel.setSelectedSegmentName(null);
      routeSel.setSelectedSegmentAddress(null);
      routeSel.setSelectedSegmentLines(null);
      routeSel.setSelectedStop({ name: '当前位置', location: { lng, lat }, lines: [], city: cityData.currentCityRef.current, isBusStop: false });
    },
  });

  useBaseMapLayers({
    mapInstance, showBaseMap: (gamePage && game.gameState === 'menu') || prefs.showBaseMap,
    useSatelliteMap: prefs.useSatelliteMap, gamePage, gameState: game.gameState, gameMode: game.gameMode,
    satelliteLayerRef, roadNetLayerRef,
  });

  const isAnswering = showMinigameModal && game.gameState === 'playing';
  const { stationMoveOverlay } = editor;

  if (!GameView) {
    return (
      <MapOverlays
        mapInstance={mapInstance} mapRef={mapRef} containerRef={containerRef} mapDockRef={mapDockRef}
        editorPage={editorPage} gamePage={gamePage} reviewing={reviewing} editorTab={editorTab} setEditorTab={setEditorTab}
        isDrawingMode={isDrawingMode} isDrawingModeRef={isDrawingModeRef} isAnswering={isAnswering}
        showMinigameModal={showMinigameModal} isMinigameActiveRef={game.isMinigameActiveRef}
        routeEditorEnabled={routeEditorEnabled} searchVersionRef={searchVersionRef}
        viewportSelectionRef={viewportSelectionRef} fetchedLinesCache={fetchedLinesCache}
        stopCountCacheRef={stopCountCacheRef} foregroundTransit={foregroundTransit} lineThickness={lineThickness}
        drawnPoints={drawnPoints} activeBusLine={activeBusLine} boxSelectedStops={boxSelectedStops}
        setBoxSelectedStops={setBoxSelectedStops} stationConnectivityCard={stationConnectivityCard}
        setStationConnectivityCard={setStationConnectivityCard} prefs={prefs} modals={modals} cityData={cityData}
        routeSel={routeSel} coverage={coverage} explore={explore} enterExplore={enterExplore} search={search}
        editor={editor} gameAccount={gameAccount} setGameAccount={setGameAccount} gameAccessToken={gameAccessToken}
        setGameAccessToken={setGameAccessToken} gameAuthLoading={gameAuthLoading} setGameAuthLoading={setGameAuthLoading}
        drawingOverlays={
          <>
            {stationMoveOverlay}
            {editor.drawingMenu && editorPage && !reviewing && isDrawingMode && editor.editorLineStatus !== 'deleted' && (
              <DrawingContextMenu
                menu={editor.drawingMenu} menuRef={editor.drawingMenuRef} points={drawnPoints}
                onClose={editor.closeDrawingMenu}
                onInsert={edge => { editor.setStationInsertion(edge); editor.setNamingValue(''); }}
                onMove={id => editor.beginStationMove(id)}
                onRename={(index, name) => { editor.setNamingStopIdx(index); editor.setNamingValue(name); }}
                onClearStop={editor.handleClearStopAtIndex}
                onDeleteEdge={editor.handleDeleteDrawingEdge}
                onDeletePoint={editor.handleDeletePointAtIndex}
              />
            )}
          </>
        }
      />
    );
  }

  return (
    <GameView
      {...buildGameViewProps({
        game, modals, mapInstance, containerRef, isAnswering,
        gameAccount, setGameAccount, gameAccessToken, setGameAccessToken, gameAuthLoading, setGameAuthLoading,
      })}
    />
  );
}
