import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import type { CityExplorePanel, ExploreViewMode } from '../../components/CityExplorePanel';
import type { BusLine } from '../../types';
import type { PublishedCity } from '../../utils/localTransit';
import type { TransitSource } from '../../data/transitSource';
import { sharedCityDataEnabled } from '../../utils/sharedCityClient';
import { TRANSIT_STOP_RADIUS } from '../../utils/cityOverview';
import { isLineOperating } from '../../utils/timeline';
import { shortCityName } from '../../utils/geoPolygon';
import type { ExploreChangeRecord, ExploreRouteGroup } from '../../utils/cityExplore';

const flattenLeafGroupsLocal = (groups: ExploreRouteGroup[]): ExploreRouteGroup[] =>
  groups.flatMap(group => (group.subgroups?.length ? group.subgroups : [group]));

const leafGroupIdsLocal = (groups: ExploreRouteGroup[]): string[] =>
  flattenLeafGroupsLocal(groups).map(group => group.id);

type ExploreOptions = {
  transit: TransitSource;
  currentCity: string;
  editorPage: boolean;
  gamePage: boolean;
  mapInstance: any;
};

export function useCityExplore({ transit, currentCity, editorPage, gamePage, mapInstance }: ExploreOptions) {
  const [publishedCities, setPublishedCities] = useState<PublishedCity[]>([]);
  const [exploreCity, setExploreCity] = useState<string | null>(null);
  const [exploreView, setExploreView] = useState<ExploreViewMode>('overview');
  const [exploreDataset, setExploreDataset] = useState<{
    city: string;
    lines: BusLine[];
    capturedAt?: string;
    groups?: ExploreRouteGroup[];
    totalStops?: number;
  } | null>(null);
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
    void transit.listCities().then(list => { if (active) setPublishedCities(list); }).catch(() => {});
    return () => { active = false; };
  }, [editorPage, gamePage, transit]);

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

  const exploreGroups = useMemo(() => exploreDataset?.groups ?? [], [exploreDataset]);

  const exploreTotalRoutes = useMemo(
    () => exploreGroups.reduce((sum, group) => sum + group.routes.length, 0),
    [exploreGroups],
  );

  const exploreTotalStops = exploreDataset?.totalStops ?? 0;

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
    setExploreVisibleGroups(new Set(flattenLeafGroupsLocal(exploreGroups).map(group => group.id)));
  }, [exploreGroups]);

  // Load city lines and public recent history when entering explore mode
  useEffect(() => {
    if (!exploreCity) return;
    let cancelled = false;
    setExploreLoading(true);
    setExploreError('');
    setExploreHistoryLoading(true);
    setExploreHistory([]);
    void Promise.all([transit.loadCity(exploreCity), import('../../utils/cityExplore')]).then(([dataset, exploreMod]) => {
      if (cancelled) return;
      if (!dataset || !dataset.lines.length) {
        setExploreDataset({ city: exploreCity, lines: [], groups: [], totalStops: 0 });
        setExploreError('暂未读取到该城市的线路数据。');
        return;
      }
      setExploreDataset({
        city: dataset.city || exploreCity,
        lines: dataset.lines,
        capturedAt: dataset.capturedAt,
        groups: exploreMod.classifyCityLines(dataset.lines),
        totalStops: exploreMod.countUniqueStops(dataset.lines),
      });
    }).catch(() => {
      if (!cancelled) setExploreError('读取城市线路数据失败，请稍后重试。');
    }).finally(() => {
      if (!cancelled) setExploreLoading(false);
    });

    void transit.recentChanges(exploreCity)
      .then(records => { if (!cancelled) setExploreHistory(records); })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setExploreHistoryLoading(false);
      });

    return () => { cancelled = true; };
  }, [exploreCity, transit]);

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
    const AMap = window.AMap;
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
      } catch {
        // Ignore AMap viewport resize/bounds error if map was unmounted
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [exploreCity, exploreDataset, mapInstance]);

  // Highlight selected line in explore routes view
  useEffect(() => {
    const map = mapInstance;
    const AMap = window.AMap;
    const clearSelected = () => {
      if (map && exploreSelectedOverlaysRef.current.length) {
        try {
          map.remove(exploreSelectedOverlaysRef.current);
        } catch {
          // Ignore overlay removal error during map teardown
        }
      }
      exploreSelectedOverlaysRef.current = [];
    };
    clearSelected();
    if (!exploreCity || exploreView !== 'routes' || !exploreSelectedLine || !map || !AMap) return;

    const group = flattenLeafGroupsLocal(exploreGroups).find(g =>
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
      try {
        map.setFitView([overlays[0]], false, [60, 60, 60, 60]);
      } catch {
        // Ignore fit-view error if map container is hidden or destroyed
      }
    }
    return clearSelected;
  }, [exploreCity, exploreView, exploreSelectedLine, exploreGroups, mapInstance]);

  const panel: Omit<ComponentProps<typeof CityExplorePanel>, 'city' | 'onOpenContributor'> = {
    loading: exploreLoading,
    error: exploreError,
    capturedAt: exploreDataset?.capturedAt,
    groups: exploreGroups,
    totalRoutes: exploreTotalRoutes,
    totalDirections: exploreDataset?.lines.length ?? 0,
    totalStops: exploreTotalStops,
    history: exploreHistory,
    historyLoading: exploreHistoryLoading,
    view: exploreView,
    onViewChange: next => {
      setExploreView(next);
      if (next !== 'routes') setExploreSelectedLine(null);
      if (next !== 'timeline') setExplorePlaying(false);
    },
    onClose: exitExplore,
    visibleGroupIds: exploreVisibleGroups,
    onToggleGroupIds: ids => {
      setExploreVisibleGroups(prev => {
        const next = new Set(prev);
        const anyVisible = ids.some(id => next.has(id));
        if (anyVisible) ids.forEach(id => next.delete(id));
        else ids.forEach(id => next.add(id));
        return next;
      });
    },
    onSoloGroupIds: ids => {
      setExploreVisibleGroups(prev => {
        const isAlreadySolo = prev.size === ids.length && ids.every(id => prev.has(id));
        return isAlreadySolo ? new Set(leafGroupIdsLocal(exploreGroups)) : new Set(ids);
      });
    },
    onShowAllGroups: () => setExploreVisibleGroups(new Set(leafGroupIdsLocal(exploreGroups))),
    selectedLine: exploreSelectedLine,
    onSelectLine: setExploreSelectedLine,
    minute: exploreMinute,
    onMinuteChange: value => { setExplorePlaying(false); setExploreMinute(value); },
    playing: explorePlaying,
    onTogglePlaying: () => setExplorePlaying(p => !p),
    activeTimelineDirections: exploreActiveTimelineCount,
    scheduledTimelineDirections: exploreScheduledLines.length,
  };

  return {
    matchedExploreCity, enterExplore, exitExplore, exploreCity, setExploreCity, exploreDataset,
    exploreGroups, exploreView, exploreVisibleGroups, exploreSelectedLine, exploreMinute, panel,
  };
}
