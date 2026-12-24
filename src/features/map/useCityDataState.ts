import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import type { NearbyState } from '../../components/NearbyRoutes';
import type { TransitSource } from '../../data/transitSource';
import type { AMapMap, AMapMarker, AMapNamespace, AMapOverlay, AMapOverlayGroup } from '../../types/amap';
import type { BusLine } from '../../types';
import { CITY_DETAIL_ZOOM, TRANSIT_STOP_RADIUS } from '../../utils/cityOverview';
import { syncLazyMarkers, viewportStopMarkers, type lazyStopMarker } from '../../utils/lazyStopMarker';
import { APP_LINE_CACHE_ENABLED_KEY, checkAndPurgeIfMonthChanged } from '../../utils/lineCache';
import { cityTouchesRadius, claimDailyLocation, gpsToMap, nearbyLines } from '../../utils/localTransit';
import { findMapCity, loadMapCityBoundaries } from '../../utils/mapCityBoundaries';
import { getLatLng } from '../../utils/mapGeometry';
import { roadNetworkStyle } from '../../utils/mapPerformance';
import { loadNearbyTransitTiles } from '../../utils/nearbyTransitTiles';
import { loadGameCity } from '../../utils/publishedTransit';
import type { LatLngPoint } from '../../utils/routeDrawingGraph';
import { offsetRoutePath, RouteRenderIndex } from '../../utils/routeRenderIndex';
import { sharedCityDataEnabled } from '../../utils/sharedCityClient';
import { platformNameKey } from '../../utils/stopIdentity';

export interface UseCityDataStateOptions {
  transit: TransitSource;
  editorPage: boolean;
  gamePage: boolean;
  mapRef: MutableRefObject<AMapMap | null>;
  mapInstance: AMapMap | null;
  markerGroupRef: MutableRefObject<AMapOverlayGroup | null>;
  communityRoutesRef: MutableRefObject<AMapOverlay | null>;
  allMapStopsRef: MutableRefObject<Map<string, any>>;
  fetchedLinesCache: MutableRefObject<Map<string, BusLine>>;
  activeRawMarkersRef: MutableRefObject<ReturnType<typeof lazyStopMarker>[]>;
  roadStopsDataRef: MutableRefObject<Map<string, any>>;
  isMinigameActiveRef: MutableRefObject<boolean>;
  isDrawingMode?: boolean;
  isDrawingModeRef?: MutableRefObject<boolean>;
  foregroundTransitRef: MutableRefObject<boolean>;
  showMinigameModal: boolean;
  showStations: boolean;
  activeBusLine: (BusLine & { buslineOnly?: boolean }) | null;
  lineThickness: 'thick' | 'thin';
  setGameCity: (city: string) => void;
  setGameProvince: (province: string) => void;
  setGameCountyProvince: (province: string) => void;
}

export function useCityDataState(options: UseCityDataStateOptions) {
  const {
    transit,
    editorPage,
    gamePage,
    mapRef,
    mapInstance,
    markerGroupRef,
    communityRoutesRef,
    allMapStopsRef,
    fetchedLinesCache,
    activeRawMarkersRef,
    roadStopsDataRef,
    isMinigameActiveRef,
    isDrawingMode = false,
    isDrawingModeRef,
    foregroundTransitRef,
    showMinigameModal,
    showStations,
    activeBusLine,
    lineThickness,
    setGameCity,
    setGameProvince,
    setGameCountyProvince,
  } = options;
  const { listCities: loadPublishedCities } = transit;

  const [loading, setLoading] = useState(true);
  const [isSearching, setIsSearching] = useState(false);
  const [cityDataNotice, setCityDataNotice] = useState<string | null>(null);
  const [hasLocalRoutes, setHasLocalRoutes] = useState(false);
  const [cacheUpdateTick, setCacheUpdateTick] = useState(0);
  const [zoomLevel, setZoomLevel] = useState(() => {
    const saved = localStorage.getItem('map_zoom');
    return saved ? parseFloat(saved) : 11;
  });
  const [currentCity, setCurrentCity] = useState<string>('全国');
  const currentCityRef = useRef(currentCity);
  currentCityRef.current = currentCity;

  const [nearbyPanel, setNearbyPanel] = useState<NearbyState | null>(null);
  const locationRequestRef = useRef(0);
  const nearbyRequestRef = useRef<AbortController | null>(null);
  const locationMarkerRef = useRef<AMapMarker | null>(null);

  const [stationLineStats] = useState(() => {
    const saved = localStorage.getItem('app_station_line_stats');
    return saved === null ? true : saved === 'true';
  });
  const stationLineStatsRef = useRef(stationLineStats);
  useEffect(() => { stationLineStatsRef.current = stationLineStats; }, [stationLineStats]);

  const getStopColor = useCallback((count: number, defaultColor: string) => {
    if (!stationLineStatsRef.current || count === 0) return defaultColor;
    if (count <= 2) return '#557EB3'; // Blue for stops served by a few lines
    if (count <= 6) return '#C29B63'; // Morandi Warm Ochre
    return '#B56666'; // Morandi Dusty Terracotta
  }, []);

  const [filterAirportBus] = useState(() => {
    const saved = localStorage.getItem('app_filter_airport_bus');
    return saved === null ? false : saved === 'true';
  });

  const [filterIntervalBus] = useState(() => {
    const saved = localStorage.getItem('app_filter_interval_bus');
    return saved === 'true';
  });

  const [filterTerminalOnly, setFilterTerminalOnly] = useState(false);
  const filterTerminalOnlyRef = useRef(filterTerminalOnly);
  useEffect(() => {
    filterTerminalOnlyRef.current = filterTerminalOnly;
  }, [filterTerminalOnly]);

  const [enableLineCache] = useState(() => {
    return localStorage.getItem(APP_LINE_CACHE_ENABLED_KEY) === 'true';
  });
  const enableLineCacheRef = useRef(enableLineCache);
  useEffect(() => {
    enableLineCacheRef.current = enableLineCache;
  }, [enableLineCache]);
  useEffect(() => { void checkAndPurgeIfMonthChanged(); }, []);

  // Switch to show user submitted data (defaults to false / disabled)
  const [showUserSubmittedData] = useState<boolean>(false);
  const [approvedUserLines, setApprovedUserLines] = useState<any[]>([]);
  const [filterUserSubmissions] = useState(() => {
    const saved = localStorage.getItem('app_filter_user_submissions');
    return saved === 'true';
  });

  // Blocked keywords/routes custom tags state
  const [blockedKeywords] = useState<string[]>(() => {
    const saved = localStorage.getItem('app_blocked_keywords');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        console.error('Error parsing blocked keywords:', e);
      }
    }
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

  const isLineNameBlockedRef = useCallback((name: string) => {
    if (!name) return false;
    return blockedKeywordsRef.current.some(keyword => keyword && name.includes(keyword));
  }, []);

  const viewportLineBlocked = useCallback(
    (name: string) => blockedKeywords.some(keyword => keyword && name.includes(keyword))
      || (filterIntervalBus && name.includes('区间'))
      || (filterAirportBus && /机场(巴士|大巴)|空港/.test(name)),
    [blockedKeywords, filterIntervalBus, filterAirportBus],
  );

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
        path: line.path.map((point: [number, number] | LatLngPoint) =>
          Array.isArray(point) ? point : [point.lng, point.lat]),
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

  const locateAndReadNearby = async (allowLegacy = false) => {
    if (!mapRef.current || !window.AMap) return;
    const request = ++locationRequestRef.current;
    nearbyRequestRef.current?.abort();
    const controller = new AbortController();
    nearbyRequestRef.current = controller;
    setNearbyPanel({ status: 'locating', lines: [] });
    if (!navigator.geolocation) {
      setNearbyPanel({ status: 'error', lines: [], message: '此浏览器不支持定位。' });
      return;
    }
    try {
      const location = await new Promise<GeolocationPosition>((resolve, reject) =>
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          timeout: 12000,
          maximumAge: 60000,
        }),
      );
      if (request !== locationRequestRef.current) return;
      const position = gpsToMap([location.coords.longitude, location.coords.latitude]);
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
      const map = mapRef.current;
      const AMap = window.AMap;
      if (!map || !AMap) return;
      if (!isMinigameActiveRef.current) {
        map.setZoomAndCenter(16, position);
        if (locationMarkerRef.current) {
          locationMarkerRef.current.setPosition(position);
        } else {
          locationMarkerRef.current = new AMap.Marker({
            position,
            content: '<div style="width:14px;height:14px;border:2px solid white;border-radius:50%;background:#3b82f6;box-shadow:0 0 5px #0004"></div>',
            offset: new AMap.Pixel(-7, -7),
            zIndex: 1000,
          });
          locationMarkerRef.current.setMap(map);
        }
      }
      setNearbyPanel({ status: 'loading', lines: [], accuracy: location.coords.accuracy });
      let lines: NearbyState['lines'] = [];
      let failed = 0;
      try {
        ({ lines, failed } = await loadNearbyTransitTiles(position, controller.signal));
      } catch (error) {
        if (!allowLegacy || controller.signal.aborted) throw error;
        // Explicit retries still work on older publications without the tile index.
        const catalog = await loadPublishedCities();
        const candidates = catalog.filter(city => cityTouchesRadius(city, position, 500));
        for (const { city } of candidates) {
          if (request !== locationRequestRef.current) return;
          try {
            const data = await loadGameCity(city);
            lines.push(...nearbyLines(data, position, 500));
          } catch {
            failed++;
          }
        }
        lines.sort((a, b) => a.distance - b.distance);
      }
      if (request !== locationRequestRef.current) return;
      setNearbyPanel({
        status: lines.length ? 'ready' : failed ? 'error' : 'missing',
        lines,
        accuracy: location.coords.accuracy,
        message: failed
          ? '部分附近线路暂时未能读取，可稍后重新定位。'
          : lines.length
            ? undefined
            : '附近500米暂无网站已保存的线路数据。',
      });
    } catch (error: any) {
      if (request !== locationRequestRef.current) return;
      setNearbyPanel({
        status: error?.code === 1 ? 'denied' : 'error',
        lines: [],
        message: error?.code === 1
          ? '未获得定位权限。您可在浏览器设置中允许定位后重试。'
          : '定位或附近线路读取失败，您仍可正常浏览地图。',
      });
    }
  };

  const handleLocate = () => { void locateAndReadNearby(true); };

  useEffect(() => () => {
    locationRequestRef.current++;
    nearbyRequestRef.current?.abort();
  }, []);

  const stopNameNormalizeCache = useMemo(() => new Map<string, string>(), []);
  const normalizeStopName = useCallback((name: string): string => {
    if (!name) return '';
    const cached = stopNameNormalizeCache.get(name);
    if (cached !== undefined) return cached;
    const res = platformNameKey(name);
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

  const isTerminalStation = useCallback((stop: { name?: string } | null | undefined): boolean => {
    if (!stop || !stop.name) return false;
    const sClean = normalizeStopName(stop.name);
    if (!sClean) return false;

    // Direct terminal title in stop name
    if (sClean.endsWith('终点站') || sClean.endsWith('总站')) {
      return true;
    }

    if (
      lastTerminalLinesVersionRef.current !== cachedLinesVersionRef.current
      || terminalCacheSizeRef.current !== fetchedLinesCache.current.size
    ) {
      updateTerminalNamesCache();
      lastTerminalLinesVersionRef.current = cachedLinesVersionRef.current;
    }

    if (terminalNamesCacheRef.current.has(sClean)) {
      return true;
    }

    return false;
  }, [normalizeStopName, updateTerminalNamesCache]);

  function syncStopMarkersToMap(map: AMapMap, _AMap: AMapNamespace) {
    if (!markerGroupRef.current || isMinigameActiveRef.current) return;

    if (isDrawingModeRef?.current || (!showStations && !activeBusLine) || (map.getZoom() < CITY_DETAIL_ZOOM && !activeBusLine)) {
      syncLazyMarkers(markerGroupRef.current, []);
      return;
    }

    const rawMarkers = activeRawMarkersRef.current || [];
    let visibleMarkers = rawMarkers;

    if (allMapStopsRef.current && allMapStopsRef.current.size > 0) {
      visibleMarkers = visibleMarkers.filter(marker => {
        const ext = marker.getExtData ? marker.getExtData() : null;
        if (ext && ext.key) {
          return allMapStopsRef.current.has(ext.key);
        }
        return true;
      });
    }

    const isTerminalMode = filterTerminalOnlyRef.current && !activeBusLine;
    if (isTerminalMode) {
      visibleMarkers = visibleMarkers.filter(marker => {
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

    if (!activeBusLine) visibleMarkers = viewportStopMarkers(visibleMarkers, map);
    if (isTerminalMode) {
      visibleMarkers.forEach(marker => {
        try {
          marker.setOptions?.({
            fillColor: '#52525B',
            strokeColor: '#FFFFFF',
            strokeWeight: 1.5,
            radius: TRANSIT_STOP_RADIUS,
            fillOpacity: 0.95,
            zIndex: 85,
          });
        } catch { /* ignore */ }
      });
    } else {
      visibleMarkers.forEach(marker => {
        try {
          const ext = marker.getExtData ? marker.getExtData() : null;
          marker.setOptions?.({
            fillColor: ext?.originalColor || '#3b82f6',
            strokeColor: '#FFFFFF',
            strokeWeight: 1.5,
            radius: TRANSIT_STOP_RADIUS,
            fillOpacity: 0.9,
            zIndex: 60,
          });
        } catch { /* ignore */ }
      });
    }

    syncLazyMarkers(markerGroupRef.current, visibleMarkers);
  }

  const syncVisibleStopsRef = useRef<() => void>(() => {});
  syncVisibleStopsRef.current = () => {
    if (mapRef.current && window.AMap) syncStopMarkersToMap(mapRef.current, window.AMap);
  };

  useEffect(() => {
    if (mapInstance && window.AMap) syncStopMarkersToMap(mapInstance, window.AMap);
  }, [showStations, mapInstance, activeBusLine, isDrawingMode]);

  useEffect(() => {
    const AMap = window.AMap;
    if (
      !mapInstance || !AMap || !showUserSubmittedData || filterUserSubmissions || !approvedUserLines.length
      || showMinigameModal || hasLocalRoutes
    ) {
      return;
    }
    const routes = approvedUserLines
      .filter(line => !viewportLineBlocked(line.name) && line.path?.length > 1)
      .map(line => {
        const path = line.path.map(getLatLng);
        return { name: line.name, path, displayPath: offsetRoutePath(path) };
      });
    if (!routes.length) return;
    const index = new RouteRenderIndex(routes);
    const overlay = new AMap.Polyline({
      path: [],
      strokeColor: '#9c7a97',
      strokeWeight: lineThickness === 'thin' ? 3 : 6,
      lineCap: 'round',
      lineJoin: 'round',
      bubble: true,
      zIndex: 10,
      strokeOpacity: roadNetworkStyle(foregroundTransitRef.current, lineThickness === 'thin').strokeOpacity,
    });
    const refresh = () => {
      const bounds = mapInstance.getBounds();
      const sw = bounds?.getSouthWest();
      const ne = bounds?.getNorthEast();
      const visible = sw && ne && mapInstance.getZoom() >= CITY_DETAIL_ZOOM
        ? index.visiblePaths({ minLng: sw.lng, minLat: sw.lat, maxLng: ne.lng, maxLat: ne.lat })
        : new Map();
      overlay.setPath?.([...visible.values()].flat());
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
  }, [
    mapInstance,
    showUserSubmittedData,
    filterUserSubmissions,
    approvedUserLines,
    showMinigameModal,
    hasLocalRoutes,
    viewportLineBlocked,
    lineThickness,
  ]);

  return {
    loading,
    setLoading,
    isSearching,
    setIsSearching,
    cityDataNotice,
    setCityDataNotice,
    hasLocalRoutes,
    setHasLocalRoutes,
    cacheUpdateTick,
    setCacheUpdateTick,
    zoomLevel,
    setZoomLevel,
    currentCity,
    setCurrentCity,
    currentCityRef,
    nearbyPanel,
    setNearbyPanel,
    locationRequestRef,
    nearbyRequestRef,
    locationMarkerRef,
    locateAndReadNearby,
    handleLocate,
    stationLineStats,
    stationLineStatsRef,
    getStopColor,
    filterTerminalOnly,
    setFilterTerminalOnly,
    filterTerminalOnlyRef,
    enableLineCacheRef,
    showUserSubmittedData,
    approvedUserLines,
    filterUserSubmissions,
    isLineNameBlockedRef,
    viewportLineBlocked,
    cachedLinesVersionRef,
    isTerminalStation,
    syncStopMarkersToMap,
    syncVisibleStopsRef,
  };
}
