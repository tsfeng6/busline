import { lineBaseIdentity } from '../../utils/lineIdentity';
import { includeSharedDirections, rankRouteHits, routeNumber } from '../../utils/routeSearchRank';
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { BusLine } from '../../types';
import type { SearchResponse } from '../../server/searchIndex';
import { searchBuslineData, type BuslineSearchResult } from '../../utils/buslineSearch';
import type { Point } from '../../utils/localTransit';
import { findMapCity, loadMapCityBoundaries } from '../../utils/mapCityBoundaries';
import { getLatLng } from '../../utils/mapGeometry';
import type { TransitSource } from '../../data/transitSource';
import type { RouteDirection } from '../../utils/routeEditClient';

interface MapSearchOptions {
  transit: TransitSource;
  mapRef: RefObject<{
    getCenter(): Parameters<typeof getLatLng>[0];
    setZoomAndCenter(zoom: number, center: Point): void;
  } | null>;
  editorPageRef: RefObject<boolean>;
  currentCity: string;
  showUserSubmittedData: boolean;
  approvedUserLines: BusLine[];
  isLineNameBlocked: (name: string) => boolean;
  openWorkspaceDirection: (direction: RouteDirection) => unknown;
  openMapResult: (result: BuslineSearchResult) => void;
}

export function useMapSearch({
  transit,
  mapRef, editorPageRef, currentCity, showUserSubmittedData, approvedUserLines,
  isLineNameBlocked, openWorkspaceDirection, openMapResult,
}: MapSearchOptions) {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchScope, setSearchScope] = useState<'city' | 'all'>('city');
  const [suggestions, setSuggestions] = useState<BuslineSearchResult[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const editorSearchContainerRef = useRef<HTMLDivElement>(null);
  const [editorSearchedStop, setEditorSearchedStop] = useState<{ name: string; location: Point } | null>(null);
  const searchActiveRef = useRef(false);
  const searchComposingRef = useRef(false);
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [suggestionsError, setSuggestionsError] = useState('');
  const searchIdRef = useRef(0);
  const startSearchComposition = () => {
    searchComposingRef.current = true;
    searchIdRef.current++;
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
  };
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
      const number = routeNumber(rawQuery);
      const supplement = async (q: string, scope = activeScope) => {
        const params = new URLSearchParams(qs);
        params.set('q', q);
        params.set('scope', scope);
        try {
          const response = await fetch(`/route-editor/search?${params}`, { signal: AbortSignal.timeout(1500) });
          if (!response.ok) return [];
          const items = (await response.json() as SearchResponse).results;
          return Array.isArray(items) ? items : [];
        } catch { return []; }
      };
      const bare = number ? supplement(number + '路') : [];
      const res = await fetch(`/route-editor/search?${qs}`, { signal: AbortSignal.timeout(6000) });
      if (res.ok) {
        const data = (await res.json()) as Partial<SearchResponse>;
        if (Array.isArray(data.results)) {
          const toHits = (items: SearchResponse['results']): BuslineSearchResult[] => items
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
          const hits = data.results;
          const base = lineBaseIdentity(rawQuery);
          const inCity = activeScope === 'city' && cityHint && !/[：:]/.test(rawQuery);
          const exact = inCity && hits.some(item => item.type === 'busline' && lineBaseIdentity(item.name) === base);
          // A busy local result page can suppress cross-city directions in the index.
          const relatedBase = exact ? base : number;
          const nearby = inCity && relatedBase
            ? supplement(exact ? rawQuery : relatedBase + '路', 'all') : [];
          const [extra, national] = await Promise.all([bare, nearby]);
          const ranked = rankRouteHits(rawQuery, toHits(hits), toHits(extra));
          return includeSharedDirections(ranked, toHits(national), cityHint, relatedBase ?? base).slice(0, 15);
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
      const catalog = await transit.listCities().catch(() => []);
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
    const shared = city ? await transit.loadCity(city) : null;
    const userLines = showUserSubmittedData && localStorage.getItem('app_filter_user_submissions') !== 'true'
      ? approvedUserLines.filter(line => !line.city || !city || line.city.replace(/市$/, '') === city.replace(/市$/, ''))
        .map(line => ({ ...line, isUserSubmitted: true }))
      : [];
    const fallback = searchBuslineData(query, city, shared ? [shared] : [], userLines, isLineNameBlocked, center);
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
    openMapResult(result);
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

  return {
    searchQuery, setSearchQuery, searchScope, setSearchScope,
    suggestions, setSuggestions, showSuggestions, setShowSuggestions,
    searchContainerRef, editorSearchContainerRef, editorSearchedStop, setEditorSearchedStop,
    searchActiveRef, searchComposingRef, suggestionsLoading, suggestionsError,
    dismissSearchSuggestions, selectBuslineSearchResult, onSearchInputChange, startSearchComposition,
  };
}
