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
import { isValidBusLineName, matchesReturnedLine, routeFamilyIdentity } from '../../utils/lineIdentity';
import { distanceMeters, type Point } from '../../utils/localTransit';
import { findMapCity, loadMapCityBoundaries } from '../../utils/mapCityBoundaries';
import { getLatLng } from '../../utils/mapGeometry';
import { pickPlannerMapSelection } from '../../utils/plannerMapSelection';
import { RouteRenderIndex } from '../../utils/routeRenderIndex';
import type { StationCoverageDepth } from '../../utils/stationCoverage';
import { stationGroupRadius, stopNameKey } from '../../utils/stopIdentity';
import { createRouteHighlight } from './createRouteHighlight';
import { createRouteCardActions } from './routeCardActions';
import type { RouteFamily } from './RouteFamilyWindow';
import { selectStationPlatforms, stationPlatformsAt } from './selectionCards';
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

  const [isBoxSelectMode, setIsBoxSelectMode] = useState(false);
  const [isBoxSelecting, setIsBoxSelecting] = useState(false);
  const [boxSelectStartPos, setBoxSelectStartPos] = useState<{ x: number; y: number } | null>(null);
  const [boxSelectEndPos, setBoxSelectEndPos] = useState<{ x: number; y: number } | null>(null);
  const [isBoxPanelCollapsed, setIsBoxPanelCollapsed] = useState(false);

  const selectionAddressVersionRef = useRef(0);
  const [selectedSegmentLines, setSelectedSegmentLines] = useState<string[] | null>(null);
  useEffect(() => {
    if (!selectedSegmentLines) {
      selectedViewportRoutesRef.current = [];
    }
  }, [selectedSegmentLines]);

  const [selectedStop, setSelectedStop] = useState<any | null>(null);
  const [selectionPos, setSelectionPos] = useState<[number, number] | null>(null);
  const [selectedSegmentName, setSelectedSegmentName] = useState<string | null>(null);
  const [selectedSegmentAddress, setSelectedSegmentAddress] = useState<string | null>(null);
  const [viewportDetailReady, setViewportDetailReady] = useState(false);
  const [routeFamily, setRouteFamily] = useState<RouteFamily>();
  const [topCard, setTopCard] = useState<'stop' | 'line'>('stop');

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

  const pickPlannerMapStop = (point: Point, map: AMapMap): boolean => {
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
    if (selected) {
      selectPlannerStop({ city: selected.city, name: selected.name, location: getLatLng(selected.location) }, selected.lines);
    }
    return true;
  };

  const handlePlannerMapClick = (point: Point, map: AMapMap, fallback?: PlannerMapSelection): boolean => {
    if (!plannerMapModeRef.current) return false;
    const validPoint = point.every(Number.isFinite);
    if (validPoint && pickPlannerMapStop(point, map)) return true;
    if (plannerStopPickerRef.current) return true;
    const selection = (validPoint ? plannerMapHitRef.current?.(point) : null) ?? fallback;
    if (selection) setPlannerMapSelection(selection);
    return true;
  };

  const plannerMapMode = showBusPlanner;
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

  const boxSelectedLines = useMemo(() => {
    const linesSet = new Set<string>();
    boxSelectedStops.forEach(stop => {
      if (stop.lines) {
        stop.lines.forEach((l: string) => {
          if (isValidBusLineName(l)) {
            if (!showUserSubmittedData) {
              const isUserLine = approvedUserLines.some(ul => ul.name === l)
                || fetchedLinesCache.current?.get(l)?.isUserSubmitted;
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
        existing = { name, keys: [], lines: new Set<string>(), locations: [] };
        mapByName.set(name, existing);
      }
      existing.keys.push(stop.key);
      if (stop.location) existing.locations.push(stop.location);
      if (stop.lines) {
        stop.lines.forEach((l: string) => {
          if (isValidBusLineName(l)) existing!.lines.add(l);
        });
      }
    });

    return Array.from(mapByName.values()).map(g => ({
      name: g.name,
      key: g.keys[0],
      keys: g.keys,
      lines: Array.from(g.lines),
      location: g.locations[0],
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
    setBoxSelectEndPos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
  };

  const handleBoxSelectMouseUp = async (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isBoxSelecting || !boxSelectStartPos || !boxSelectEndPos) {
      setIsBoxSelecting(false);
      return;
    }
    setIsBoxSelecting(false);
    const rect = e.currentTarget.getBoundingClientRect();
    const x1 = boxSelectStartPos.x;
    const y1 = boxSelectStartPos.y;
    const x2 = e.clientX - rect.left;
    const y2 = e.clientY - rect.top;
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
      const key = overlay.getExtData?.<{ key?: string }>()?.key;
      const stop = key ? allMapStopsRef.current.get(key) : undefined;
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
    overlays.forEach(o => {
      const ext = o.getExtData ? o.getExtData<{ key?: string; originalColor?: string }>() : null;
      if (ext && ext.key) {
        const isSelected = selectedKeys.has(ext.key);
        if (isSelected) {
          o.setOptions?.({
            strokeColor: '#B56666',
            strokeWeight: 2,
            radius: TRANSIT_STOP_RADIUS,
            fillColor: '#F5DDDD',
          });
          if (o.setZIndex) o.setZIndex(100);
        } else {
          const count = stopCountCacheRef.current.get(ext.key) || 0;
          const originalColor = stationLineStatsRef.current ? getStopColor(count, '#346DB3') : '#346DB3';
          o.setOptions({
            strokeColor: '#fff',
            strokeWeight: 1.5,
            radius: TRANSIT_STOP_RADIUS,
            fillColor: originalColor,
          });
          if (o.setZIndex) o.setZIndex(30);
        }
      }
    });
  }, [boxSelectedStops, cacheUpdateTick, stationLineStats]);

  useEffect(() => {
    const AMap = window.AMap;
    if (!mapInstance || !AMap || showMinigameModal) return;
    const markers = boxSelectedStops.filter(stop => stop.key.startsWith('tile:')).map(stop => new AMap.CircleMarker({
      center: getLatLng(stop.location),
      radius: TRANSIT_STOP_RADIUS,
      fillColor: '#f5dddd',
      strokeColor: '#b56666',
      strokeWeight: 2,
      zIndex: 101,
      bubble: true,
    }));
    if (markers.length) mapInstance.add(markers);
    return () => { if (markers.length) mapInstance.remove(markers); };
  }, [boxSelectedStops, mapInstance, showMinigameModal]);

  const fetchStopDetails = async (
    name: string,
    location: [number, number],
    city: string,
    publishedOnly: boolean | BusLine = false,
  ): Promise<any> => {
    const cleanStopName = stopNameKey(name);
    const matchesStop = (stop: any) => stopNameKey(stop?.name) === cleanStopName
      && distanceMeters(getLatLng(stop.location), location) <= stationGroupRadius;

    const visiblePlatforms = viewportSelectionRef.current?.platforms() ?? [];
    const platforms = stationPlatformsAt(name, location, visiblePlatforms);

    const cityNames = new Set([city || currentCity]);
    if (publishedOnly) {
      for (const candidate of visiblePlatforms) {
        if (
          stopNameKey(candidate.name) !== cleanStopName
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
        if (local.line) {
          fetchedLinesCache.current.set(local.line.name, local.line);
          renderBusLine({ ...local.line, buslineOnly: true }, AMap, map);
          return;
        }
        const targetCity = local.city || currentCity;
        const cachedLocal = fetchedLinesCache.current.get(local.name);
        if (
          cachedLocal
          && (!targetCity || targetCity === '全国' || cachedLocal.city?.replace(/市$/, '') === targetCity.replace(/市$/, ''))
        ) {
          renderBusLine({ ...cachedLocal, buslineOnly: true }, AMap, map);
          return;
        }
        const peekedLocal = transit.peekCity(targetCity);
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
          /* fall back to the city snapshot below */
        } finally {
          setLoading(false);
        }
        const dataset = await transit.loadCity(targetCity).catch(() => null);
        if (version !== searchVersionRef.current || map !== mapRef.current || isMinigameActiveRef.current) return;
        const saved = dataset?.lines.find(line => local.id && line.id === local.id && line.name === local.name)
          || dataset?.lines.find(line => line.name === local.name)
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
            return {
              ...previous,
              lines: Array.from(new Set([...(details.lines || []), ...(previous.lines || [])])),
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
    const findLineInDataset = (dataset: { lines: BusLine[] } | null | undefined) =>
      dataset?.lines.find(line => item.routeId && line.id === item.routeId && line.name === item.name)
      || dataset?.lines.find(line => line.name === item.name)
      || dataset?.lines.find(line => item.routeId && line.id === item.routeId)
      || dataset?.lines.find(line => matchesReturnedLine(item.name, line));

    const cached = fetchedLinesCache.current.get(item.name);
    const instantLine = item.lineData
      || (cached && (!city || city === '全国' || cached.city?.replace(/市$/, '') === city.replace(/市$/, '')) ? cached : undefined)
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

  const drawBusPlan = (plan: BusPlan) => {
    const map = mapRef.current;
    const AMap = window.AMap;
    if (!map || !AMap || isMinigameActiveRef.current || plannerSearchVersionRef.current !== searchVersionRef.current) {
      throw new Error('地图状态已改变，请重新规划。');
    }
    if (plannerOverlaysRef.current.length) map.remove(plannerOverlaysRef.current);
    setPlannerMapSelection(null);
    const overlays: AMapOverlay[] = [];
    const markers = plannerTransferMarkers(plan.steps);
    const stepOverlays = new Map<number, { border: AMapOverlay; line: AMapOverlay; walking: boolean }>();
    const markerOverlays: AMapOverlay[] = [];
    let routeIndex: RouteRenderIndex | undefined;
    plannerMapHitRef.current = point => {
      const project = (coord: Point) => map.lngLatToContainer(coord);
      const pixel = project(point);
      const bounds = map.getBounds();
      const { width, height } = map.getSize();
      const southwest = bounds?.getSouthWest();
      const northeast = bounds?.getNorthEast();
      const searchRadius = southwest && northeast && width > 0 && height > 0
        ? 12 * Math.hypot((northeast.lng - southwest.lng) / width, (northeast.lat - southwest.lat) / height)
        : 0.0002;
      routeIndex ??= new RouteRenderIndex(plan.steps.map(({ path }, index) => ({
        name: String(index),
        path,
        displayPath: path,
      })));
      return pickPlannerMapSelection(point, pixel, project, searchRadius, routeIndex, markers);
    };
    plan.steps.forEach((step, index) => {
      if (step.path.length < 2) return;
      const walking = step.mode === 'WALK';
      const opts = {
        path: step.path,
        strokeStyle: 'solid',
        strokeOpacity: 1,
        lineJoin: 'round',
        lineCap: 'round',
        cursor: 'pointer',
        bubble: false,
      };
      const border = new AMap.Polyline({ ...opts, strokeColor: walking ? '#115e59' : '#775419', strokeWeight: walking ? 6 : 9, zIndex: 80 });
      const line = new AMap.Polyline({ ...opts, strokeColor: walking ? '#14b8a6' : '#FFD43B', strokeWeight: walking ? 4 : 7, zIndex: 81 });
      for (const overlay of [border, line]) {
        overlay.on('click', (event: AMapEvent) => {
          if (event?.lnglat) handlePlannerMapClick(getLatLng(event.lnglat), map, { kind: 'step', indices: [index] });
          else if (plannerMapModeRef.current && !plannerStopPickerRef.current) setPlannerMapSelection({ kind: 'step', indices: [index] });
        });
      }
      stepOverlays.set(index, { border, line, walking });
      overlays.push(border, line);
    });
    markers.forEach(({ center }, index) => {
      const marker = new AMap.CircleMarker({
        center,
        radius: 4,
        fillColor: '#dc2626',
        fillOpacity: 1,
        strokeColor: '#fff',
        strokeWeight: 1.5,
        zIndex: 94,
        cursor: 'pointer',
        bubble: false,
      });
      marker.on('click', () => {
        if (!plannerMapModeRef.current || pickPlannerMapStop(center, map)) return;
        setPlannerMapSelection({ kind: 'transfer', index });
      });
      markerOverlays.push(marker);
      overlays.push(marker);
    });
    plannerMapFocusRef.current = selection => {
      const targets: AMapOverlay[] = [];
      stepOverlays.forEach(({ border, line, walking }, index) => {
        const selected = selection?.kind === 'step' && selection.indices.includes(index);
        border.setOptions?.({
          strokeColor: walking ? (selected ? '#134e4a' : '#115e59') : (selected ? '#9a3412' : '#775419'),
          zIndex: selected ? 82 : 80,
        });
        line.setOptions?.({
          strokeColor: walking ? (selected ? '#0d9488' : '#14b8a6') : (selected ? '#f97316' : '#FFD43B'),
          zIndex: selected ? 83 : 81,
        });
        if (selected) targets.push(line);
      });
      markerOverlays.forEach((marker, index) => {
        const selected = selection?.kind === 'transfer' && selection.index === index;
        marker.setOptions?.({
          radius: selected ? 6 : 4,
          strokeColor: selected ? '#c2410c' : '#fff',
          strokeWeight: selected ? 2 : 1.5,
          fillOpacity: selected ? 0.75 : 1,
          zIndex: selected ? 96 : 94,
        });
        if (selected) targets.push(marker);
      });
      if (selection?.fromDetails && targets.length) {
        const padding = window.innerWidth >= 640 ? [90, 80, 440, 36] : [64, Math.round(window.innerHeight * 0.52) + 12, 20, 20];
        map.setFitView(targets, false, padding, 17);
      }
    };
    plannerOverlaysRef.current = overlays;
    setPlannerRouteVisible(Boolean(overlays.length));
    map.add(overlays);
    if (overlays.length) {
      map.setFitView(overlays, false, window.innerWidth >= 640 ? [100, 50, 120, 440] : [76, 28, 180, 28]);
    }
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
    renderBusLine(line, AMap, map);
  };

  const { backFromRouteFamily, closeRouteCards } = createRouteCardActions({
    initialDirection: routeFamily?.initial,
    activeDirection: activeBusLine,
    clearFamily: () => setRouteFamily(undefined),
    closeActiveLine,
    closeStopOrSegment,
    previewRouteDirection,
  });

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
