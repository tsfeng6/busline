import { preloadMapDirections } from '../../utils/mapDirections';
import { loadSegmentDirections, segmentKey, uniqueCardDirections } from './segmentDirections';
import React, { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import type { ViewportRoute, ViewportStop, ViewportTransitSelection } from '../../components/ViewportTransitLayer';
import type { TransitSource } from '../../data/transitSource';
import type { AMapEvent, AMapMap, AMapMarker, AMapNamespace, AMapOverlay, AMapOverlayGroup } from '../../types/amap';
import type { BusLine } from '../../types';
import { isLocalBusLine, plannerTransferMarkers, type BusPlan, type PlannerMapSelection, type PlannerPoint } from '../../utils/busPlanner';
import type { BuslineSearchResult } from '../../utils/buslineSearch';
import { TRANSIT_STOP_RADIUS } from '../../utils/cityOverview';
import { contestRouteEndpoints, fullContestRouteName } from '../../utils/contestRouteName';
import { clearStopMarkerGroup, type lazyStopMarker } from '../../utils/lazyStopMarker';
import { saveLinesToCache } from '../../utils/lineCache';
import { isValidBusLineName, lineBaseIdentity, matchesReturnedLine, routeFamilyIdentity } from '../../utils/lineIdentity';
import { distanceMeters, type Point } from '../../utils/localTransit';
import { findMapCity, loadMapCityBoundaries } from '../../utils/mapCityBoundaries';
import { getLatLng } from '../../utils/mapGeometry';
import { pickPlannerMapSelection } from '../../utils/plannerMapSelection';
import { RouteRenderIndex } from '../../utils/routeRenderIndex';
import type { StationCoverageDepth } from '../../utils/stationCoverage';
import { stationGroupRadius, platformNameKey } from '../../utils/stopIdentity';
import { createRouteHighlight } from './createRouteHighlight';
import { createRouteCardActions, familyForLine } from './routeCardActions';
import type { RouteFamily } from './RouteFamilyWindow';
import { selectStationPlatforms, stationPlatformsAt } from './selectionCards';
import { useBoxSelection } from './useBoxSelection';
import { usePlannerOverlay } from './usePlannerOverlay';
import { useSelectionPin } from './useSelectionPin';

export interface UseRouteSelectionOptions {
  transit: TransitSource;
  editorPage: boolean;
  mapRef: MutableRefObject<AMapMap | null>;
  mapInstance: AMapMap | null;
  markerGroupRef: MutableRefObject<AMapOverlayGroup | null>;
  lineGroupRef: MutableRefObject<AMapOverlayGroup | null>;
  selectionMarkerRef: MutableRefObject<AMapMarker | null>;
  geocoderRef: MutableRefObject<NonNullable<AMapNamespace['Geocoder']> extends new (...args: never[]) => infer R ? R | null : null>;
  roadOverlaysRef: MutableRefObject<AMapOverlay[]>;
  roadStopMarkersRef: MutableRefObject<ReturnType<typeof lazyStopMarker>[]>;
  activeRawMarkersRef: MutableRefObject<ReturnType<typeof lazyStopMarker>[]>;
  roadStopsDataRef: MutableRefObject<Map<string, any>>;
  activeBusLinePolylineRef: MutableRefObject<AMapOverlay | null>;
  allMapStopsRef: MutableRefObject<Map<string, any>>;
  fetchedLinesCache: MutableRefObject<Map<string, BusLine>>;
  stopCountCacheRef: MutableRefObject<Map<string, number>>;
  searchVersionRef: MutableRefObject<number>;
  isClearedRef: MutableRefObject<boolean>;
  selectedViewportRoutesRef: MutableRefObject<ViewportRoute[]>;
  viewportSelectionRef: MutableRefObject<ViewportTransitSelection | null>;
  mapClickHandlerRef: MutableRefObject<((e: AMapEvent) => void) | null>;
  defaultMapClickHandlerRef: MutableRefObject<((e: AMapEvent) => void) | null>;
  isMinigameActiveRef: MutableRefObject<boolean>;
  isDrawingModeRef?: MutableRefObject<boolean>;
  showMinigameModal: boolean;
  lineThickness: 'thick' | 'thin';
  currentCity: string;
  setCurrentCity: (city: string) => void;
  setLoading: (loading: boolean) => void;
  setIsSearching: (searching: boolean) => void;
  setCityDataNotice: (notice: string | null) => void;
  hasLocalRoutes: boolean;
  setHasLocalRoutes: (value: boolean) => void;
  cacheUpdateTick: number;
  setCacheUpdateTick: React.Dispatch<React.SetStateAction<number>>;
  cachedLinesVersionRef: MutableRefObject<number>;
  enableLineCacheRef: MutableRefObject<boolean>;
  stationLineStats: boolean;
  stationLineStatsRef: MutableRefObject<boolean>;
  getStopColor: (count: number, defaultColor: string) => string;
  showUserSubmittedData: boolean;
  approvedUserLines: BusLine[];
  filterUserSubmissions: boolean;
  isLineNameBlockedRef: (name: string) => boolean;
  setFilterTerminalOnly: (value: boolean) => void;
  filterTerminalOnlyRef: MutableRefObject<boolean>;
  syncStopMarkersToMap: (map: AMapMap, AMap: AMapNamespace) => void;
  clearPriorityCoverage: () => void;
  setApiErrorNotification: (message: string | null) => void;
  dismissSearchSuggestions: () => void;
  setSearchQuery: (query: string) => void;
  setSuggestions: (suggestions: any[]) => void;
  setShowSuggestions: (show: boolean) => void;
  amapSearch: (AMap: AMapNamespace) => any;
  loadingDetailsText: string;
  activeBusLine: (BusLine & { buslineOnly?: boolean }) | null;
  setActiveBusLine: React.Dispatch<React.SetStateAction<any | null>>;
  stationConnectivityCard: {
    stop: { name: string; city: string; location: Point };
    depth: StationCoverageDepth;
  } | null;
  setStationConnectivityCard: React.Dispatch<React.SetStateAction<{
    stop: { name: string; city: string; location: Point };
    depth: StationCoverageDepth;
  } | null>>;
  boxSelectedStops: any[];
  setBoxSelectedStops: React.Dispatch<React.SetStateAction<any[]>>;
  parseLineInfo: (lineStr: string) => { name: string; start: string; end: string };
}

const getRandomPastelColor = () => {
  const h = Math.floor(Math.random() * 360);
  return `hsl(${h}, 70%, 60%)`;
};

export function useRouteSelection(options: UseRouteSelectionOptions) {
  const {
    transit,
    editorPage,
    mapRef,
    mapInstance,
    markerGroupRef,
    lineGroupRef,
    selectionMarkerRef,
    geocoderRef,
    roadOverlaysRef,
    roadStopMarkersRef,
    activeRawMarkersRef,
    roadStopsDataRef,
    activeBusLinePolylineRef,
    allMapStopsRef,
    fetchedLinesCache,
    stopCountCacheRef,
    searchVersionRef,
    isClearedRef,
    selectedViewportRoutesRef,
    viewportSelectionRef,
    mapClickHandlerRef,
    defaultMapClickHandlerRef,
    isMinigameActiveRef,
    isDrawingModeRef,
    showMinigameModal,
    lineThickness,
    currentCity,
    setCurrentCity,
    setLoading,
    setIsSearching,
    setCityDataNotice,
    hasLocalRoutes,
    setHasLocalRoutes,
    cacheUpdateTick,
    setCacheUpdateTick,
    cachedLinesVersionRef,
    enableLineCacheRef,
    stationLineStats,
    stationLineStatsRef,
    getStopColor,
    showUserSubmittedData,
    approvedUserLines,
    filterUserSubmissions,
    isLineNameBlockedRef,
    setFilterTerminalOnly,
    filterTerminalOnlyRef,
    syncStopMarkersToMap,
    clearPriorityCoverage,
    setApiErrorNotification,
    dismissSearchSuggestions,
    setSearchQuery,
    setSuggestions,
    setShowSuggestions,
    amapSearch,
    loadingDetailsText,
    activeBusLine,
    setActiveBusLine,
    stationConnectivityCard,
    setStationConnectivityCard,
    boxSelectedStops,
    setBoxSelectedStops,
    parseLineInfo,
  } = options;

  const selectionAddressVersionRef = useRef(0);
  const segmentDetails = useRef(new Map<string, BusLine>());
  const [selectedSegmentLines, setSelectedSegmentLines] = useState<string[] | null>(null);
  useEffect(() => {
    if (!selectedSegmentLines) {
      segmentDetails.current.clear();
      selectedViewportRoutesRef.current = [];
    }
  }, [selectedSegmentLines]);

  const [selectedStop, setSelectedStop] = useState<any | null>(null);
  const [selectionPos, setSelectionPos] = useState<[number, number] | null>(null);
  const [selectedSegmentName, setSelectedSegmentName] = useState<string | null>(null);
  const [selectedSegmentAddress, setSelectedSegmentAddress] = useState<string | null>(null);
  const [viewportDetailReady, setViewportDetailReady] = useState(false);
  const [openedFamily, setRouteFamily] = useState<RouteFamily>();
  const routeFamily = useMemo(() => openedFamily ?? (activeBusLine ? familyForLine(activeBusLine, currentCity) : undefined),
    [openedFamily, activeBusLine, currentCity]);
  const [topCard, setTopCard] = useState<'stop' | 'line'>('stop');

  const {
    showBusPlanner,
    setShowBusPlanner,
    plannerPreloading,
    setPlannerPreloading,
    plannerRouteVisible,
    plannerMapSelection,
    setPlannerMapSelection,
    plannerMapMode,
    plannerMapModeRef,
    plannerSearchVersionRef,
    setPlannerStopPicker,
    selectPlannerStop,
    handlePlannerMapClick,
    clearBusPlan,
    drawBusPlan,
  } = usePlannerOverlay({
    mapRef,
    viewportSelectionRef,
    isMinigameActiveRef,
    searchVersionRef,
    onEnterPlannerMode: () => {
      selectedViewportRoutesRef.current = [];
      setSelectedStop(null);
      setSelectedSegmentLines(null);
      setSelectedSegmentName(null);
      setSelectedSegmentAddress(null);
      setStationConnectivityCard(null);
      setSelectionPos(null);
    },
  });

  const {
    isBoxSelectMode,
    setIsBoxSelectMode,
    isBoxSelecting,
    boxSelectStartPos,
    boxSelectEndPos,
    isBoxPanelCollapsed,
    setIsBoxPanelCollapsed,
    boxSelectedLines,
    mergedSelectedStops,
    removeBoxStops,
    handleBoxSelectMouseDown,
    handleBoxSelectMouseMove,
    handleBoxSelectMouseUp,
  } = useBoxSelection({
    mapRef,
    mapInstance,
    markerGroupRef,
    allMapStopsRef,
    fetchedLinesCache,
    stopCountCacheRef,
    viewportSelectionRef,
    showMinigameModal,
    showUserSubmittedData,
    approvedUserLines,
    cacheUpdateTick,
    stationLineStats,
    stationLineStatsRef,
    getStopColor,
    boxSelectedStops,
    setBoxSelectedStops,
  });

  const fetchStopDetails = async (
    name: string,
    location: [number, number],
    city: string,
    publishedOnly: boolean | BusLine = false,
  ): Promise<any> => {
    const cleanStopName = platformNameKey(name);
    const matchesStop = (stop: any) => platformNameKey(stop?.name) === cleanStopName
      && distanceMeters(getLatLng(stop.location), location) <= stationGroupRadius;

    const visiblePlatforms = viewportSelectionRef.current?.platforms() ?? [];
    const platforms = stationPlatformsAt(name, location, visiblePlatforms);

    const cityNames = new Set([city || currentCity]);
    if (publishedOnly) {
      for (const candidate of visiblePlatforms) {
        if (
          platformNameKey(candidate.name) !== cleanStopName
          || distanceMeters(getLatLng(candidate.location), location) > stationGroupRadius
        ) continue;
        for (const member of candidate.members) cityNames.add(member.city);
      }
    }
    const savedCities = await Promise.all([...cityNames].map(name => transit.loadCity(name).catch(() => null)));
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
      for (const [routeName, line] of buslineSearchLines) {
        publishedRoutes.set(routeName, {
          city: line.city || city,
          id: line.id,
          name: routeName,
          stime: line.stime,
          etime: line.etime,
          scheduleDescription: line.scheduleDescription,
          fixedSchedule: Boolean(line.departures?.length || line.serviceCalendar?.mode === 'fixed'),
          datedSchedule: Boolean(line.serviceCalendar),
        });
      }
      return {
        name,
        city,
        address: '',
        isBusStop: true,
        lines: [...buslineSearchLines.keys()],
        publishedRoutes,
        buslineSearchLines,
        cardRoutes,
        platforms,
        key: `tile:search:${city}:${location.join(',')}`,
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
          city: line.city || city,
          id: line.id,
          name: line.name,
          stime: line.stime,
          etime: line.etime,
          scheduleDescription: line.scheduleDescription,
          fixedSchedule: Boolean(line.departures?.length || line.serviceCalendar?.mode === 'fixed'),
          datedSchedule: Boolean(line.serviceCalendar),
        });
      }
    }
    if (showUserSubmittedData) {
      for (const line of approvedUserLines) {
        if (isLineNameBlockedRef(line.name) || !line.via_stops?.some(matchesStop)) continue;
        platformRoutes.set(line.name, line);
      }
    }
    return platformRoutes.size
      ? { name, address: '', lines: [...platformRoutes.keys()], isBusStop: true, publishedRoutes, cardRoutes, platforms, platformRoutes }
      : null;
  };

  const renderBusLine = createRouteHighlight({
    currentCity,
    lineThickness,
    lineGroupRef,
    markerGroupRef,
    activeBusLinePolylineRef,
    allMapStopsRef,
    stopCountCacheRef,
    activeRawMarkersRef,
    isMinigameActiveRef,
    isDrawingModeRef,
    plannerMapModeRef,
    getRandomPastelColor,
    getStopColor,
    handlePlannerMapClick,
    selectPlannerStop,
    syncStopMarkersToMap,
    loadStopDetails: (name, point, city, published) => fetchStopDetails(name, point, city, published),
    loadingDetails: () => loadingDetailsText,
    onCache: (line, path) => {
      const cachedLine = {
        ...line,
        path,
        stops: [],
        scheduleFetched: true,
        sourceQueries: [...new Set([...(fetchedLinesCache.current.get(line.name)?.sourceQueries || []), ...(line.sourceQueries || [])])],
      };
      fetchedLinesCache.current.set(line.name, cachedLine);
      if (enableLineCacheRef.current && line.city) void saveLinesToCache(line.city, [cachedLine], []);
      cachedLinesVersionRef.current++;
      setCacheUpdateTick(value => value + 1);
    },
    onDisplayed: () => { setHasLocalRoutes(true); },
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

  const [addressLookup, setAddressLookup] = useState<{ point: Point; status: 'loading' | 'error' } | null>(null);
  const currentSelectionRef = useRef(selectionPos);
  currentSelectionRef.current = selectionPos;

  const lookupSelectionLocation = () => {
    const point = selectionPos;
    const AMap = window.AMap;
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
          ...previous,
          address,
          name: previous.isBusStop === false && road ? road : previous.name,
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

  const pickViewportRef = useRef<(point: [number, number]) => boolean>(() => false);
  pickViewportRef.current = point => {
    const layer = viewportSelectionRef.current;
    const map = mapRef.current;
    if (!layer || !map || hasLocalRoutes) return false;
    const pixel = map.lngLatToContainer(point);
    let nearest = 11;
    let selected;
    for (const stop of layer.platforms()) {
      const where = map.lngLatToContainer(!editorPage && stop.road?.display
        ? stop.road.point
        : getLatLng(stop.location));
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
      const selectedKey = selected.key;
      void fetchStopDetails(selected.name, selectedLocation, selected.city || currentCity, true)
        .then(details => {
          if (!details) return;
          setSelectedStop((previous: any) => {
            if (!previous || previous.key !== selectedKey) return previous;
            return {
              ...previous,
              lines: Array.from(new Set([...(previous.lines || []), ...(details.lines || [])])),
              publishedRoutes: details.publishedRoutes,
              cardRoutes: details.cardRoutes,
              platformRoutes: details.platformRoutes,
            };
          });
        });
      return true;
    }
    const routes = layer.routesAt(point);
    if (!routes.length) return false;
    segmentDetails.current.clear();
    selectedViewportRoutesRef.current = routes;
    setSelectedStop(null);
    setSelectionPos(point);
    setTopCard('stop');
    setSelectedSegmentName('当前路段');
    setSelectedSegmentAddress(null);
    setSelectedSegmentLines([...new Set(routes.map(route => route.name))]);
    return true;
  };

  const onStopClick = async (item: any) => {
    const map = mapRef.current;
    if (!map) return;
    const AMap = window.AMap;
    if (!AMap) return;

    if (item.location) {
      const itemLatLng = getLatLng(item.location);
      map.setCenter(itemLatLng);
      if (map.getZoom() < 16) map.setZoom(16);
      setSelectionPos(itemLatLng);
    }

    setSelectedStop({
      name: item.name,
      address: loadingDetailsText,
      lines: [],
      city: currentCity,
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
          s.length > 0 && !isLineNameBlockedRef(s),
        ).filter(isValidBusLineName),
        city: currentCity,
      });
    }
  };

  // Recover selected stop and lines if map recreates
  useEffect(() => {
    if (mapInstance && selectedStop) {
      const pos = selectedStop.location
        ? (Array.isArray(selectedStop.location) ? { lng: selectedStop.location[0], lat: selectedStop.location[1] } : selectedStop.location)
        : (selectionPos ? { lng: selectionPos[0], lat: selectionPos[1] } : null);

      if (pos) {
        void onStopClick({
          name: selectedStop.name,
          location: pos,
          address: selectedStop.address,
        });
      }
    }
  }, [mapInstance]);

  const handleManualSearch = async (item: any) => {
    setRouteFamily(undefined);
    dismissSearchSuggestions();
    setHasLocalRoutes(false);
    const map = mapRef.current;
    if (!map) return;
    isClearedRef.current = false;
    const version = ++searchVersionRef.current;
    const AMap = window.AMap;
    if (!AMap) return;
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
        preloadMapDirections(local.line?.city || local.city || currentCity, local.line?.name || local.name);
        void import('./RouteFamilyWindow').catch(() => {});
        if (local.line) {
          fetchedLinesCache.current.set(local.line.name, local.line);
          renderBusLine({ ...local.line, buslineOnly: true }, AMap, map);
          return;
        }
        const targetCity = local.city || currentCity;
        const cachedLocal = fetchedLinesCache.current.get(local.name);
        if (
          cachedLocal && (!local.id || cachedLocal.id === local.id)
          && (!targetCity || targetCity === '全国' || cachedLocal.city?.replace(/市$/, '') === targetCity.replace(/市$/, ''))
        ) {
          renderBusLine({ ...cachedLocal, buslineOnly: true }, AMap, map);
          return;
        }
        const peekedLocal = transit.peekCity(targetCity);
        const peekedSaved = peekedLocal?.lines.find(line => local.id && line.id === local.id && line.name === local.name)
          || peekedLocal?.lines.find(line => !local.id && line.name === local.name)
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
          /* fall back to the city snapshot below */
        } finally {
          setLoading(false);
        }
        const dataset = await transit.loadCity(targetCity).catch(() => null);
        if (version !== searchVersionRef.current || map !== mapRef.current || isMinigameActiveRef.current) return;
        const saved = dataset?.lines.find(line => local.id && line.id === local.id && line.name === local.name)
          || dataset?.lines.find(line => !local.id && line.name === local.name)
          || dataset?.lines.find(line => local.id && line.id === local.id);
        if (saved) renderBusLine({ ...saved, buslineOnly: true }, AMap, map);
        else setApiErrorNotification('暂时无法读取所选线路。');
      } else {
        const lineMap = local.lines ?? new Map<string, BusLine>();
        const publishedRoutes = new Map<string, ViewportRoute>();
        for (const [name, line] of lineMap) {
          publishedRoutes.set(name, {
            city: line.city || local.city,
            id: line.id,
            name,
            stime: line.stime,
            etime: line.etime,
            scheduleDescription: line.scheduleDescription,
            fixedSchedule: Boolean(line.departures?.length || line.serviceCalendar?.mode === 'fixed'),
            datedSchedule: Boolean(line.serviceCalendar),
          });
        }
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
          name: local.name,
          location: { lng: local.location[0], lat: local.location[1] },
          city: local.city,
          isBusStop: true,
          lines: initialLines,
          publishedRoutes,
          cardRoutes: [...lineMap.values()],
          buslineSearchLines: lineMap.size > 0 ? lineMap : undefined,
          key: stopKey,
        });
        setSelectionPos(local.location);
        map.setZoomAndCenter(17, local.location);
        void fetchStopDetails(local.name, local.location, local.city, true).then(details => {
          if (!details) return;
          setSelectedStop((previous: any) => {
            if (!previous || previous.key !== stopKey) return previous;
            // Search samples are abbreviated. Keep unmatched hints, not a
            // second directionless card for a resolved route variant.
            const resolved = new Set((details.lines ?? []).map(lineBaseIdentity));
            const remaining = lineMap.size ? previous.lines : initialLines.filter(name => !resolved.has(lineBaseIdentity(name)));
            return {
              ...previous,
              lines: Array.from(new Set([...(details.lines || []), ...remaining])),
              publishedRoutes: details.publishedRoutes,
              cardRoutes: details.cardRoutes,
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
    preloadMapDirections(item.lineData?.city || city, item.lineData?.name || item.name);
    void import('./RouteFamilyWindow').catch(() => {});
    const findLineInDataset = (dataset: { lines: BusLine[] } | null | undefined) =>
      item.routeId?.startsWith('BLD_') ? dataset?.lines.find(line => line.id === item.routeId)
      : dataset?.lines.find(line => item.routeId && line.id === item.routeId && line.name === item.name)
      || dataset?.lines.find(line => item.routeId && line.id === item.routeId)
      || dataset?.lines.find(line => line.name === item.name)
      || dataset?.lines.find(line => matchesReturnedLine(item.name, line));

    const cached = fetchedLinesCache.current.get(item.name);
    const instantLine = item.lineData
      || (cached && (!item.routeId || cached.id === item.routeId) && (!city || city === '全国' || cached.city?.replace(/市$/, '') === city.replace(/市$/, '')) ? cached : undefined)
      || findLineInDataset(transit.peekCity(city));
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
          if (data?.line && (!item.routeId?.startsWith('BLD_') || data.line.id === item.routeId)) {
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

    const dataset = await transit.loadCity(city).catch(() => null);
    if (version !== searchVersionRef.current || map !== mapRef.current || isMinigameActiveRef.current) return;
    const saved = findLineInDataset(dataset);
    if (saved) {
      fetchedLinesCache.current.set(saved.name, saved);
      renderBusLine({ ...saved, buslineOnly: true }, AMap, map);
    } else {
      setApiErrorNotification('暂时无法读取所选线路。');
    }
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

  useSelectionPin({
    mapRef,
    map: mapInstance,
    selectionMarkerRef,
    selectionPos,
    selectedStop,
    platforms: selectedStop?.platforms,
    onSelectPlatform: handleSelectPlatform,
    stationLineStats,
    getStopColor,
  });

  const handleClear = () => {
    clearPriorityCoverage();
    setCityDataNotice(null);
    dismissSearchSuggestions();
    clearBusPlan();
    setHasLocalRoutes(false);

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
      } catch { /* ignore */ }
      selectionMarkerRef.current = null;
    }

    const currentMap = mapRef.current;
    if (currentMap) {
      try {
        const textOverlays = currentMap.getAllOverlays?.('text') || [];
        textOverlays.forEach(overlay => {
          try {
            overlay.setMap(null);
            currentMap.remove(overlay);
          } catch { /* ignore */ }
        });
      } catch { /* ignore */ }
    }

    fetchedLinesCache.current.clear();
    allMapStopsRef.current.clear();
    stopCountCacheRef.current.clear();
    setBoxSelectedStops([]);
    setIsBoxSelectMode(false);
    setSearchQuery('');
    setSuggestions([]);
    setShowSuggestions(false);
    setActiveBusLine(null);
    setFilterTerminalOnly(false);
    filterTerminalOnlyRef.current = false;
    setSelectedSegmentLines(null);
    setSelectedStop(null);
    setSelectionPos(null);
    setSelectedSegmentName(null);
    setSelectedSegmentAddress(null);
    setIsSearching(false);
    roadOverlaysRef.current = [];
    roadStopMarkersRef.current = [];
    activeRawMarkersRef.current = [];
    roadStopsDataRef.current.clear();
    activeBusLinePolylineRef.current = null;
  };

  const closeActiveLine = () => {
    setRouteFamily(undefined);
    setActiveBusLine(null);
    dismissSearchSuggestions();
    setSearchQuery('');
    setSuggestions([]);
    setShowSuggestions(false);
    if (lineGroupRef.current && activeBusLinePolylineRef.current) {
      try { lineGroupRef.current.removeOverlay(activeBusLinePolylineRef.current); } catch { /* ignore */ }
      activeBusLinePolylineRef.current = null;
    }
    if (!roadOverlaysRef.current.length) {
      setHasLocalRoutes(false);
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
      if (mapInstance && window.AMap) {
        syncStopMarkersToMap(mapInstance, window.AMap);
      }
    }
  };

  const previewRouteDirection = (line: BusLine) => {
    const map = mapRef.current;
    const AMap = window.AMap;
    if (!map || !AMap) return;
    // Keep the same window mounted while the map highlight switches directions.
    if (!openedFamily && routeFamily) setRouteFamily(routeFamily);
    renderBusLine(line, AMap, map);
  };

  const { backFromRouteFamily, closeRouteCards } = createRouteCardActions({ closeActiveLine, closeStopOrSegment });

  const routeFamilyMapSelection = JSON.stringify([selectedStop?.key, selectedSegmentLines, selectionPos]);
  useEffect(() => { setRouteFamily(undefined); }, [routeFamilyMapSelection]);

  useEffect(() => {
    if (selectedStop || !selectedSegmentLines) return;
    const controller = new AbortController();
    const cache = segmentDetails.current;
    void loadSegmentDirections(selectedViewportRoutesRef.current, controller.signal,
      route => cache.get(segmentKey(route)) ?? transit.peekCity(route.city)?.lines.find(line => line.id === route.id),
      (key, line) => {
        if (cache.get(key) === line) return;
        cache.set(key, line);
        setCacheUpdateTick(value => value + 1);
      });
    return () => controller.abort();
  }, [selectedStop, selectedSegmentLines, transit, selectedViewportRoutesRef, setCacheUpdateTick]);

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
      for (const route of selectedViewportRoutesRef.current) register(route, segmentDetails.current.get(segmentKey(route)));
    }
    const raw: string[] = selectedStop ? selectedStop.lines || [] : selectedSegmentLines || [];
    const entries = [...new Set([...raw, ...byName.keys()])];
    for (const line of entries) {
      const info = parseLineInfo(line);
      const known = byName.get(line) ?? [{ route: selectedStop?.publishedRoutes?.get(line), saved: selectedStop?.buslineSearchLines?.get(line) }];
      for (const { route, saved } of known) {
        const key = JSON.stringify(route?.id ? [route.city, route.id, line] : [line, info.start, info.end]);
        const fallback = !selectedStop && route?.id ? contestRouteEndpoints(line) ?? { start: '-', end: '-' } : info;
        const start = saved?.start_stop || saved?.via_stops?.[0]?.name || fallback.start;
        const end = saved?.end_stop || saved?.via_stops?.at(-1)?.name || fallback.end;
        directions.set(key, { key, line, info: { ...info, start, end }, route, saved });
      }
    }
    const groups = new Map<string, { key: string; name: string; city: string; directions: Direction[] }>();
    for (const direction of uniqueCardDirections(directions.values(), selectedStop?.city || currentCity)) {
      const name = fullContestRouteName(direction.line) || direction.info.name;
      const city = direction.route?.city || direction.saved?.city || selectedStop?.city || currentCity;
      const key = JSON.stringify([city.trim().replace(/市$/, ''), routeFamilyIdentity(name)]);
      const group = groups.get(key) ?? { key, name, city, directions: [] as Direction[] };
      group.directions.push(direction);
      groups.set(key, group);
    }
    return [...groups.values()]
      .map(group => {
        const resolved = group.directions.filter(direction =>
          direction.route?.id || direction.saved || contestRouteEndpoints(direction.line),
        );
        return resolved.length ? { ...group, directions: resolved } : group;
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true }));
  })();

  const parseLineInfoRef = useRef(parseLineInfo);
  parseLineInfoRef.current = parseLineInfo;
  const directionFetchRef = useRef(new Set<string>());
  useEffect(() => {
    const raw = (selectedStop ? selectedStop.lines : selectedSegmentLines) || [];
    if (!raw.length) return;
    for (const line of raw) {
      if (!selectedStop && selectedViewportRoutesRef.current.some(route => route.name === line && route.id)) continue;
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
  }, [selectedStop, selectedSegmentLines, currentCity, selectedViewportRoutesRef, fetchedLinesCache, setCacheUpdateTick]);

  return {
    isBoxSelectMode,
    setIsBoxSelectMode,
    isBoxSelecting,
    boxSelectStartPos,
    boxSelectEndPos,
    isBoxPanelCollapsed,
    setIsBoxPanelCollapsed,
    boxSelectedLines,
    mergedSelectedStops,
    removeBoxStops,
    handleBoxSelectMouseDown,
    handleBoxSelectMouseMove,
    handleBoxSelectMouseUp,
    selectedSegmentLines,
    setSelectedSegmentLines,
    selectedStop,
    setSelectedStop,
    selectionPos,
    setSelectionPos,
    selectedSegmentName,
    setSelectedSegmentName,
    selectedSegmentAddress,
    setSelectedSegmentAddress,
    viewportDetailReady,
    setViewportDetailReady,
    routeFamily,
    setRouteFamily,
    topCard,
    setTopCard,
    showBusPlanner,
    setShowBusPlanner,
    plannerPreloading,
    setPlannerPreloading,
    plannerRouteVisible,
    plannerMapSelection,
    setPlannerMapSelection,
    plannerMapMode,
    plannerSearchVersionRef,
    clearBusPlan,
    setPlannerStopPicker,
    handlePlannerMapClick,
    drawBusPlan,
    renderBusLine,
    fetchStopDetails,
    addressLookup,
    lookupSelectionLocation,
    pickViewportRef,
    handleManualSearch,
    handleSelectPlatform,
    handleClear,
    parseLineInfo,
    closeActiveLine,
    closeStopOrSegment,
    previewRouteDirection,
    backFromRouteFamily,
    closeRouteCards,
    cardLineGroups,
    stationConnectivityCard,
  };
}
