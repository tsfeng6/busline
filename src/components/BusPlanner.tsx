import type { createCocomapSearchServices } from '../utils/cocomap';
import React, { useCallback, useEffect, useRef, useState, useMemo } from 'react';
import { motion } from 'motion/react';
import { X, ArrowDownUp, Copy, Plus, Loader2, Footprints, Bus, Search, ChevronUp, ChevronDown } from 'lucide-react';
import { BusPlan, PlannerPoint, plannerBusSequence, plannerDistance, plannerPlanText, plannerTransferMarkers, plannerWalkingLabel, plannerMinimumDuration, plannerLineExcluded, samePlannerMapSelection, type PlannerMapSelection, type PlannerTransferChange } from '../utils/busPlanner';
import { loadGameCity, loadPublishedCities } from '../utils/publishedTransit';
import { LONG_PLANNER_TRIP_METERS, likelyPlannerCities, plannerCityKey, plannerCorridorCities, plannerCorridorWidths, prioritizePlannerCities, preloadPlannerCities } from '../utils/plannerCityCoverage';
import { collectPlannerStations, matchPlannerStations } from '../utils/plannerStops';
import { PlannerStationField, type PlannerStationInput } from './PlannerStationField';
import { busPlanScore, combineBusPlans, hasLongWalking, LONG_WALK_WARNING, minWalkPlanScore, paretoBusPlans, planLongWalkingBus, planSavedBus, recommendedBusPlans, replaceShortTransferRides, transfers, withinMinTransferWalkRatio, type BusPlanPriority } from '../utils/savedBusPlanner';
import { estimateWalking, verifyWalking } from '../utils/plannerWalking';
import { finishPlannerTilePlan, queryPlannerTiles } from '../utils/plannerTileClient';
import { distanceMeters } from '../utils/localTransit';
import type { BusLine } from '../types';
interface Props {
  onClose: () => void;
  hidden?: boolean;
  searchServices?: ReturnType<typeof createCocomapSearchServices> | null;
  disabled: boolean;
  showDetails: boolean;
  currentCity: string;
  onMapPick: (handler: ((station: PlannerPoint) => void) | null) => void;
  onPreload: (active: boolean) => void;
  onSearchStart: () => void;
  mapSelection: PlannerMapSelection | null;
  onDetailSelection: (selection: PlannerMapSelection | null) => void;
  onDiscard: () => void;
  onDraw: (plan: BusPlan) => void;
  onClear: () => void;
}
export function BusPlanner({ onClose, hidden, disabled, showDetails, currentCity, onMapPick, onPreload, onSearchStart, mapSelection, onDetailSelection, onDiscard, onDraw, onClear, searchServices }: Props) {
  const initialCity = currentCity && currentCity !== '全国' ? currentCity : '北京市';
  const [origin, setOrigin] = useState<PlannerStationInput>({ city: initialCity, name: '' });
  const [destination, setDestination] = useState<PlannerStationInput>({ city: initialCity, name: '' });
  const [picking, setPicking] = useState<'起点' | '终点' | number | null>(null);
  const [waypoints, setWaypoints] = useState<{ id: number; value: PlannerStationInput }[]>([]);
  const waypointId = useRef(0);
  const waypointList = useRef<HTMLDivElement>(null);
  const scrollToNewWaypoint = useRef(false);
  useEffect(() => {
    if (!scrollToNewWaypoint.current || !waypointList.current) return;
    waypointList.current.scrollTop = waypointList.current.scrollHeight;
    scrollToNewWaypoint.current = false;
  }, [waypoints]);
  const filterDialog = useRef<HTMLDialogElement>(null);
  const [keywordInput, setKeywordInput] = useState('');
  const [excludedKeywords, setExcludedKeywords] = useState<string[]>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem('busline_planner_excluded_keywords') ?? '[]');
      return Array.isArray(saved) ? saved.filter((value): value is string => typeof value === 'string' && Boolean(value.trim())) : [];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    try { localStorage.setItem('busline_planner_excluded_keywords', JSON.stringify(excludedKeywords)); }
    catch { /* The current planner can still use these tags. */ }
  }, [excludedKeywords]);
  const [preciseWalking, setPreciseWalking] = useState(false);
  const [limitWalking, setLimitWalking] = useState(false);
  const [walkingKilometers, setWalkingKilometers] = useState('10');
  const walkingKm = Number(walkingKilometers);
  const validLimit = !limitWalking || (walkingKilometers.trim() !== '' && Number.isFinite(walkingKm) && walkingKm >= 0);
  const walkingLimit = limitWalking ? walkingKm * 1000 : Infinity;
  const preferredWalking = 10_000;
  const canSearch = validLimit && [origin, ...waypoints.map(point => point.value), destination]
    .every(point => point.city.trim() && point.name.trim());
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [plans, setPlans] = useState<BusPlan[]>([]);
  const [selected, setSelected] = useState(0);
  const [priority, setPriority] = useState<BusPlanPriority>('均衡');
  const [mobileSection, setMobileSection] = useState<'edit' | 'summary' | 'details'>('edit');
  const resultCache = useRef(new Map<BusPlanPriority, { plans: BusPlan[]; points: PlannerPoint[]; status: string }>());
  const searchKey = JSON.stringify([origin, waypoints.map(point => point.value), destination, walkingLimit, preciseWalking, excludedKeywords]);
  const lastSearchKey = useRef('');
  const verifiedWalks = useRef(new Map<string, NonNullable<Awaited<ReturnType<typeof verifyWalking>>>>());
  const [planPoints, setPlanPoints] = useState<PlannerPoint[]>([]);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'manual'>('idle');
  const [resolved, setResolved] = useState<PlannerPoint[]>([]);
  const sessionRef = useRef(0);
  const tileSearch = useRef<AbortController | null>(null);
  const cityReads = useRef(new Map<string, ReturnType<typeof loadGameCity>>());
  const stationData = useRef(new Map<string, Promise<ReturnType<typeof collectPlannerStations>>>());
  const readCity = useCallback((city: string) => {
    const key = plannerCityKey(city);
    let pending = cityReads.current.get(key);
    if (!pending) {
      pending = loadGameCity(city.trim()).finally(() => { cityReads.current.delete(key); });
      cityReads.current.set(key, pending);
    }
    return pending;
  }, []);
  const loadStations = useCallback((city: string) => {
    const key = plannerCityKey(city);
    let pending = stationData.current.get(key);
    if (!pending) {
      const task = readCity(city).then(collectPlannerStations).catch(error => {
        if (stationData.current.get(key) === task) stationData.current.delete(key);
        throw error;
      });
      pending = task;
      stationData.current.set(key, task);
      if (stationData.current.size > 6) {
        const oldest = stationData.current.keys().next().value;
        if (oldest !== undefined) stationData.current.delete(oldest);
      }
    }
    return pending;
  }, [readCity]);
  const stopPicking = useCallback(() => { onMapPick(null); setPicking(null); }, [onMapPick]);
  const changeWaypoint = (id: number, value: PlannerStationInput) => {
    setWaypoints(points => points.map(point => point.id === id ? { ...point, value } : point));
  };
  const pick = (label: '起点' | '终点' | number) => {
    setPicking(label);
    onMapPick(station => {
      const value = { city: station.city, name: station.name, station };
      if (typeof label === 'number') changeWaypoint(label, value);
      else (label === '起点' ? setOrigin : setDestination)(value);
      stopPicking();
    });
  };
  useEffect(() => { if (disabled || hidden) stopPicking(); }, [disabled, hidden, stopPicking]);
  useEffect(() => () => {
    tileSearch.current?.abort();
    onMapPick(null); onPreload(false); sessionRef.current++;
  }, [onMapPick, onPreload]);
  const showResult = (result: { plans: BusPlan[]; points: PlannerPoint[]; status: string }) => {
    onClear();
    onDraw(result.plans[0]);
    setResolved(result.points);
    setPlanPoints(result.points);
    setPlans(result.plans);
    setSelected(0);
    setStatus(result.status);
    setCopyState('idle');
    setMobileSection('summary');
  };
  const search = async () => {
    if (busy || disabled || hidden || picking !== null || !canSearch) return;
    const AMap = searchServices ?? (window as any).AMap;
    if (!AMap) { setError('地图服务尚未就绪，请稍后重试。'); return; }
    const session = ++sessionRef.current;
    const isCurrent = () => session === sessionRef.current;
    onSearchStart();
    if (lastSearchKey.current !== searchKey) {
      resultCache.current.clear();
      verifiedWalks.current = new Map();
      lastSearchKey.current = searchKey;
    }
    const cached = resultCache.current.get(priority);
    if (cached) {
      try { showResult(cached); setError(''); return; }
      catch { resultCache.current.delete(priority); }
    }
    setBusy(true); setError(''); setResolved([]);
    const pointCache = new Map<string, PlannerPoint>();
    const empty: BusPlan = { steps: [], time: 0, distance: 0, walking: 0, buses: 0 };
    const check = () => { if (!isCurrent()) throw new Error('规划已取消。'); };
    const locate = async (request: PlannerStationInput): Promise<PlannerPoint> => {
      check();
      if (request.station) return request.station;
      const key = `${plannerCityKey(request.city)}|${request.name.trim()}`;
      if (pointCache.has(key)) return pointCache.get(key)!;
      const matches = matchPlannerStations(await loadStations(request.city), request.name, true);
      check();
      if (!matches.length) throw new Error(`${request.city}没有收录“${request.name.trim()}”公交站，请检查站名和城市，或在地图上选站。`);
      if (matches.length !== 1) throw new Error(`“${request.name.trim()}”有多个站点，请根据线路从提示中选择，或在地图上选站。`);
      pointCache.set(key, matches[0]);
      return matches[0];
    };
    let catalogTask: Promise<{ cities: Awaited<ReturnType<typeof loadPublishedCities>>; failed: boolean }> | undefined;
    const unavailableCities = new Set<string>();
    let catalogFailed = false;
    const walkingCache = new Map<string, ReturnType<typeof verifyWalking>>();
    const verifiedWalkCache = verifiedWalks.current;
    const trySavedConnection = async (from: PlannerPoint, to: PlannerPoint, remainingWalking: number, onCandidates: () => void) => {
      const resolveWalking = preciseWalking ? (start: PlannerPoint['location'], end: PlannerPoint['location']) => {
        const key = `${start.join(',')}>${end.join(',')}`;
        const verified = verifiedWalkCache.get(key);
        if (verified) return Promise.resolve(verified);
        const cached = walkingCache.get(key);
        if (cached) return cached;
        if (!AMap.Walking) return Promise.resolve(null);
        const pending = verifyWalking(AMap, start, end, 8_000).then(step => {
          if (step) {
            verifiedWalkCache.set(key, step);
            if (verifiedWalkCache.size > 256) verifiedWalkCache.delete(verifiedWalkCache.keys().next().value!);
          }
          return step;
        });
        walkingCache.set(key, pending);
        return pending;
      } : estimateWalking;
      const tripDistance = distanceMeters(from.location, to.location);
      const firstOnly = priority === '均衡' && tripDistance >= LONG_PLANNER_TRIP_METERS;
      if (priority === '均衡') {
        const controller = new AbortController();
        tileSearch.current = controller;
        const base = new URL(import.meta.env.BASE_URL, document.baseURI).href;
        const limit = Math.min(preferredWalking, remainingWalking);
        onPreload(true);
        setStatus('正在按站点和换乘瓦片搜索…');
        setProgress(prev => Math.max(prev, 24));
        let serverAnswered = false;
        const markServer = () => { serverAnswered = true; };
        try {
          const skipShortTilePass = tripDistance >= 500_000 && remainingWalking > limit;
          if (!skipShortTilePass) {
            const rides = await queryPlannerTiles(base, from, to, limit, excludedKeywords, controller.signal, false, markServer);
            check();
            if (rides?.length) {
              setStatus('已找到候选路线，正在核对接驳和绘图数据…');
              setProgress(prev => Math.max(prev, 78));
              const plan = await finishPlannerTilePlan(base, from, to, rides, limit, resolveWalking,
                async city => (await readCity(city)).lines, controller.signal);
              check();
              if (plan) return [plan];
            }
          }
          if (remainingWalking > limit && (tripDistance >= 30_000 || from.city !== to.city)) {
            const bridgeLimit = Number.isFinite(remainingWalking) ? Math.min(remainingWalking, 2_000_000) : 2_000_000;
            setStatus('正在服务端跨城规划路线…');
            setProgress(prev => Math.max(prev, 42));
            const bridgedRides = await queryPlannerTiles(base, from, to, bridgeLimit, excludedKeywords, controller.signal, true, markServer);
            check();
            if (bridgedRides?.length) {
              setStatus('已找到跨城路线，正在核对接驳和绘图数据…');
              setProgress(prev => Math.max(prev, 80));
              const bridgedPlan = await finishPlannerTilePlan(base, from, to, bridgedRides, bridgeLimit, resolveWalking,
                async city => (await readCity(city)).lines, controller.signal);
              check();
              if (bridgedPlan) return [bridgedPlan];
            }
          }
          // For ultra-long trips (>400 km), if the server already completed the search and found no valid route
          // within the walking budget, do not fall back to downloading 30+ full cities locally in the browser.
          if (serverAnswered && tripDistance >= 400_000) return [];
        } catch { check(); /* Older publications and failed reads use the saved city search. */ }
        finally {
          if (tileSearch.current === controller) tileSearch.current = null;
          if (isCurrent()) onPreload(false);
        }
      }
      setStatus('正在查找沿途已收录线网…');
      catalogTask ??= loadPublishedCities().then(cities => ({ cities, failed: false }), () => ({ cities: [], failed: true }));
      const { cities: catalog, failed } = await catalogTask;
      catalogFailed ||= failed;
      const attempted = new Set<string>();
      let corridorLines: BusLine[] = [];
      let knownPlans: BusPlan[] = [];
      // A high-transfer result is still available, but warrants searching the
      // wider corridor for a more practical route before returning it.
      const typicalTransfers = 4 + Math.ceil(tripDistance / 30_000);
      const simplify = async (candidates: BusPlan[]) => {
        if (priority !== '均衡' || firstOnly) return candidates;
        const services = new Map<string, BusLine[]>();
        for (const line of corridorLines) {
          const matching = services.get(line.name) ?? [];
          matching.push(line);
          services.set(line.name, matching);
        }
        const simplified: BusPlan[] = [];
        for (const plan of candidates) {
          check();
          simplified.push(await replaceShortTransferRides(plan, remainingWalking, resolveWalking, () => !isCurrent(), services));
        }
        return paretoBusPlans(simplified);
      };
      const onWalking = () => {
        if (preciseWalking) setStatus('正在核验步行接驳…');
        onCandidates();
      };
      const corridors = plannerCorridorWidths(from, to).map(radius => plannerCorridorCities(catalog, from, to, radius));
      const likelyCities = likelyPlannerCities(catalog, from, to, corridors[0]);
      const stages = likelyCities.length ? [likelyCities, ...corridors] : corridors;
      for (const stage of stages) {
        check();
        const prioritized = stage === likelyCities;
        const pendingCities = stage.filter(city => !attempted.has(plannerCityKey(city)));
        if (!pendingCities.length) continue;
        onPreload(true);
        try {
          setStatus(prioritized ? '已自动选出优先搜索的沿途城市…' : '正在扩展沿途线网搜索范围…');
          const cities = prioritized ? pendingCities : await prioritizePlannerCities(AMap, pendingCities, from, to, () => !isCurrent());
          check();
          const loaded = await preloadPlannerCities(cities, async city => {
            const data = await readCity(city);
            return data.lines.filter(line => !plannerLineExcluded(line.name, excludedKeywords))
              .map(line => line.city ? line : { ...line, city: data.city });
          }, () => !isCurrent(), completed => setStatus(
            `${prioritized ? '正在预载优先城市' : '正在预载沿途线网'}（${completed}/${cities.length}）…`));
          check();
          const added = loaded.flatMap(({ city, data }) => {
            attempted.add(plannerCityKey(city));
            if (data) return data;
            unavailableCities.add(city);
            return [];
          });
          if (!added.length) continue;
          corridorLines = [...corridorLines, ...added];
        } finally {
          if (isCurrent()) onPreload(false);
        }
        check();
        setStatus(firstOnly ? '正在查找可接通的公交方案…' : '正在比较换乘次数与步行距离…');
        const minTransferSearchLimit = Math.min(remainingWalking, Math.max(800, Math.round(tripDistance * 0.28)));
        const legWalkLimit = priority === '均衡'
          ? Math.min(preferredWalking, remainingWalking)
          : priority === '少换乘'
            ? minTransferSearchLimit
            : remainingWalking;
        const results = await planSavedBus(corridorLines, from, to, legWalkLimit, resolveWalking, () => !isCurrent(), onWalking, priority, firstOnly);
        if (firstOnly && results.length) return results;
        knownPlans = paretoBusPlans([...knownPlans, ...results]);
        if (knownPlans.some(plan => priority === '少换乘' ? transfers(plan) === 0 && withinMinTransferWalkRatio(plan)
          : priority === '少步行' ? plan.walking === 0
          : !hasLongWalking(plan, preferredWalking) && transfers(plan) <= typicalTransfers)) return simplify(knownPlans);
      }
      setStatus('正在搜索周边城市的长距离接驳…');
      const baseline = [...knownPlans].sort(comparePlans(priority))[0];
      const longWalkLimit = priority === '少换乘'
        ? Math.min(remainingWalking, Math.max(800, Math.round(tripDistance * 0.28)))
        : remainingWalking;
      const alternatives = await planLongWalkingBus(corridorLines, from, to, resolveWalking, () => !isCurrent(), onWalking, baseline, longWalkLimit, priority, firstOnly);
      return simplify(paretoBusPlans([...knownPlans, ...alternatives]));
    };
    try {
      const requests = [...waypoints.map(point => point.value), destination];
      setStatus('正在确认公交站点…');
      let from = await locate(origin);
      const verifiedPoints = [from];
      let combined = [empty];
      for (const [index, request] of requests.entries()) {
        setStatus(`正在确认第 ${index + 1}/${requests.length} 段的到达站…`);
        const to = await locate(request);
        verifiedPoints.push(to);
        setResolved([...verifiedPoints]);
        if (from.location[0] === to.location[0] && from.location[1] === to.location[1]) {
          from = to;
          continue;
        }
        const remainingWalking = walkingLimit - combined.reduce((best, plan) => Math.min(best, plan.walking), Infinity);
        let hadCandidates = false;
        const savedPlans = await trySavedConnection(from, to, remainingWalking, () => { hadCandidates = true; });
        check();
        if (!savedPlans.length) {
          const reason = catalogFailed || unavailableCities.size
            ? '部分沿途线网暂时无法读取。'
            : limitWalking
              ? preciseWalking ? '未找到符合剩余步行上限且通过道路核验的方案。' : '未找到符合剩余步行上限的方案。'
              : preciseWalking && hadCandidates
                ? '部分道路接驳未能核验，暂时无法组成完整方案。'
                : '沿途和周边已收录的公交线路暂时无法接续。';
          throw new Error(`${from.name} → ${to.name}：${reason}`);
        }
        combined = combineBusPlans(combined, savedPlans, walkingLimit);
        from = to;
      }
      if (!combined.some(plan => plan.buses > 0)) throw new Error('请至少选择两个位置不同的公交站。');
      check();
      const rankedPlans = (() => {
        if (priority === '均衡') return recommendedBusPlans(combined);
        if (priority === '少换乘') {
          const capped = combined.filter(withinMinTransferWalkRatio);
          return [...(capped.length ? capped : combined)].sort(comparePlans(priority));
        }
        return [...combined].sort(comparePlans(priority));
      })();
      const result = {
        plans: rankedPlans,
        points: verifiedPoints,
        status: catalogFailed || unavailableCities.size
          ? '已找到方案，部分沿途线网暂时无法读取。' : '',
      };
      showResult(result);
      resultCache.current.set(priority, result);
    } catch (e: any) { if (isCurrent()) { setError(e.message || '规划失败，请重试。'); setStatus(''); } }
    finally { if (isCurrent()) setBusy(false); }
  };
  useEffect(() => {
    if (!busy) {
      setProgress(0);
      return;
    }
    setProgress(prev => Math.max(prev, 12));
    const timer = window.setInterval(() => {
      setProgress(prev => {
        if (prev >= 92) return prev;
        const step = prev < 45 ? 4 : prev < 75 ? 2 : 0.6;
        return Math.min(92, prev + step);
      });
    }, 350);
    return () => window.clearInterval(timer);
  }, [busy]);

  const cancel = () => {
    sessionRef.current++;
    tileSearch.current?.abort();
    onPreload(false);
    setBusy(false);
    setStatus('已取消规划。');
  };
  const field = 'w-full rounded-lg bg-m3-surface-container/75 px-2 py-2.5 text-xs outline-none focus:ring-1 focus:ring-m3-primary';
  const selectedPlan = plans[selected];
  const resultPanel = useRef<HTMLDivElement>(null);
  const transferRows = useMemo(() => {
    const rows = new Map<number, { index: number; changes: PlannerTransferChange[] }[]>();
    plannerTransferMarkers(selectedPlan?.steps ?? []).forEach(({ changes }, index) => {
      const at = changes[0].stepIndex;
      const row = { index, changes };
      const existing = rows.get(at);
      if (existing) existing.push(row);
      else rows.set(at, [row]);
    });
    return rows;
  }, [selectedPlan]);
  useEffect(() => {
    if (mapSelection && !mapSelection.fromDetails && !hidden && picking === null) setMobileSection('details');
  }, [mapSelection, hidden, picking]);
  useEffect(() => {
    if (!mapSelection || mapSelection.fromDetails || mobileSection !== 'details' || hidden || picking !== null) return;
    const panel = resultPanel.current;
    const row = panel?.querySelector('[data-map-selected="true"]');
    if (panel && row) {
      const offset = row.getBoundingClientRect().top - panel.getBoundingClientRect().top;
      panel.scrollTop += offset - 12;
    }
  }, [mapSelection, mobileSection, hidden, picking]);
  const changeExcludedKeywords = (keywords: string[]) => {
    setExcludedKeywords(keywords);
    setPlans([]);
    setStatus('');
    setError('');
    onDiscard();
  };
  const selectMapDetail = (selection: PlannerMapSelection) => {
    onDetailSelection(samePlannerMapSelection(mapSelection, selection) ? null : { ...selection, fromDetails: true });
  };
  const visibleStatus = status || (busy ? '正在规划…' : '');
  const selectPlan = (index: number) => {
    try { onDraw(plans[index]); setSelected(index); setCopyState('idle'); }
    catch { setError('地图状态已改变，请重新规划。'); }
  };
  const copyPlan = async () => {
    if (!selectedPlan) return;
    try {
      await navigator.clipboard.writeText(plannerPlanText(selectedPlan, planPoints));
      setCopyState('copied');
    } catch {
      setCopyState('manual');
    }
  };
  if (hidden) return null;
  return <motion.aside initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 14 }} transition={{ type: 'spring', damping: 28, stiffness: 280 }}
    aria-label="公交路线规划" className="fixed inset-x-3 bottom-[var(--busline-dock-clearance)] md:inset-x-auto md:left-4 md:top-[76px] md:bottom-auto z-[75] md:w-[340px] max-h-[60dvh] md:max-h-[calc(100dvh-6rem)] flex flex-col gap-2 pointer-events-none">
    <div className={`pointer-events-auto rounded-[22px] md:rounded-[20px] bg-m3-surface/96 backdrop-blur-xl border border-m3-outline-variant/75 shadow-[0_14px_36px_-10px_rgba(22,39,67,0.18),0_2px_6px_rgba(22,39,67,0.05)] ${mobileSection !== 'edit' && picking === null ? 'hidden sm:block' : ''}`}>
    <div className="flex justify-center pt-2 md:hidden" aria-hidden="true">
      <span className="h-1 w-9 rounded-full bg-slate-300/80" />
    </div>
    <div className="flex justify-between items-center gap-2 px-3.5 md:px-4 py-2 md:py-2.5 border-b border-m3-outline-variant/45">
      <h2 className="text-[13px] font-black tracking-tight text-m3-on-surface flex items-center gap-2">
        <span className="grid h-6 w-6 place-items-center rounded-lg bg-m3-primary-container text-m3-primary"><Bus className="w-3.5 h-3.5" /></span>
        公交线路规划
        <span className="rounded-full bg-m3-primary-container/80 px-1.5 py-0.5 text-[10px] font-bold text-m3-primary">Beta</span>
      </h2>
      {selectedPlan && picking === null && <button type="button" disabled={busy} onClick={() => setMobileSection('summary')} className="ml-auto px-2 py-1 text-xs font-bold text-m3-primary sm:hidden">查看方案</button>}
      <button onClick={() => { stopPicking(); onClose(); }} aria-label="关闭公交线路规划" className="workspace-control grid h-7 w-7 place-items-center rounded-full text-m3-secondary hover:bg-m3-surface-container hover:text-m3-on-surface"><X className="w-4 h-4" /></button>
    </div>
    {picking !== null && <div className="flex items-center justify-between gap-3 px-4 py-3 text-xs">
      <p role="status">放大地图后点击公交站圆点，设为{typeof picking === 'number' ? '途经站' : picking}。</p>
      <button type="button" className="shrink-0 font-bold text-m3-primary" onClick={stopPicking}>取消选站</button>
    </div>}
      <form hidden={picking !== null} onSubmit={event => { event.preventDefault(); void search(); }} className="space-y-2 px-3 py-2.5 md:py-3 max-h-[calc(60dvh-3.5rem)] sm:max-h-[min(38dvh,20rem)] overflow-y-auto custom-scrollbar">
        <div className="flex items-center gap-2">
          <button type="button" disabled={busy || disabled} aria-label="交换起点与终点" title="交换起点与终点"
            onClick={() => { setOrigin(destination); setDestination(origin); setWaypoints(points => [...points].reverse()); }} className="shrink-0 rounded-full p-1.5 text-m3-primary hover:bg-m3-primary-container disabled:opacity-40"><ArrowDownUp className="h-4 w-4" /></button>
          <div className="min-w-0 flex-1 space-y-1.5">
            <PlannerStationField label="起点" value={origin} onChange={setOrigin} load={loadStations} onPick={() => pick('起点')} disabled={busy || disabled} fieldClassName={field} />
            {waypoints.length > 0 && <div ref={waypointList} role="region" aria-label="途经站列表" tabIndex={0}
              className="max-h-[clamp(3.25rem,12dvh,6rem)] space-y-1.5 overflow-y-auto overscroll-contain rounded-lg pr-1 custom-scrollbar">
            {waypoints.map(({ id, value }, index) => <div key={id} className="rounded-xl border border-m3-outline-variant/40 px-2 pb-2">
              <div className="flex items-center justify-between py-1 text-xs font-bold text-m3-primary">
                <span>途经站 {index + 1}</span>
                <button type="button" disabled={busy || disabled} aria-label={`移除途经站 ${index + 1}`} onClick={() => setWaypoints(points => points.filter(point => point.id !== id))}
                  className="rounded-full px-2 py-0.5 text-xs hover:bg-m3-primary-container disabled:opacity-40">移除</button>
              </div>
              <PlannerStationField label={`途经站 ${index + 1}`} value={value} onChange={station => changeWaypoint(id, station)}
                load={loadStations} onPick={() => pick(id)} disabled={busy || disabled} fieldClassName={field} />
            </div>)}
            </div>}
            <PlannerStationField label="终点" value={destination} onChange={setDestination} load={loadStations} onPick={() => pick('终点')} disabled={busy || disabled} fieldClassName={field} />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
          <button type="button" disabled={busy || disabled} onClick={() => {
            const id = ++waypointId.current;
            scrollToNewWaypoint.current = true;
            setWaypoints(points => [...points, { id, value: { city: points.at(-1)?.value.city || origin.city, name: '' } }]);
          }} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-m3-primary hover:bg-m3-primary-container disabled:opacity-40">
            <Plus className="h-3.5 w-3.5" />途经站
          </button>
          <div className="flex items-center gap-1.5">
            {excludedKeywords.length > 0 && <span role="status" className="rounded-full bg-amber-100/90 px-2 py-0.5 text-[10px] font-semibold text-amber-900">已筛 {excludedKeywords.length} 项</span>}
            <button type="button" disabled={busy || disabled} onClick={() => filterDialog.current?.showModal()}
              className="workspace-control inline-flex items-center gap-1 rounded-lg border border-m3-outline-variant/65 bg-m3-surface-container/50 px-2.5 py-1 text-[11px] font-bold text-m3-primary hover:bg-m3-primary-container disabled:opacity-50">
              线路筛选
              <ChevronDown className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
          <label className={`workspace-control inline-flex cursor-pointer select-none items-center gap-1.5 rounded-full border px-2.5 py-1 transition ${preciseWalking ? 'border-m3-primary/40 bg-m3-primary-container text-m3-on-primary-container' : 'border-m3-outline-variant/70 bg-m3-surface-container/60 text-m3-secondary hover:bg-m3-surface-container'}`}>
            <input type="checkbox" checked={preciseWalking} disabled={busy} onChange={event => setPreciseWalking(event.target.checked)} className="sr-only" />
            <span className={`h-2 w-2 rounded-full ${preciseWalking ? 'bg-m3-primary' : 'bg-m3-outline/40'}`} aria-hidden="true" />
            精确步行
          </label>
          <label className={`workspace-control inline-flex cursor-pointer select-none items-center gap-1.5 rounded-full border px-2.5 py-1 transition ${limitWalking ? 'border-m3-primary/40 bg-m3-primary-container text-m3-on-primary-container' : 'border-m3-outline-variant/70 bg-m3-surface-container/60 text-m3-secondary hover:bg-m3-surface-container'}`}>
            <input type="checkbox" checked={limitWalking} disabled={busy} onChange={event => setLimitWalking(event.target.checked)} className="sr-only" />
            <span className={`h-2 w-2 rounded-full ${limitWalking ? 'bg-m3-primary' : 'bg-m3-outline/40'}`} aria-hidden="true" />
            限制步行
          </label>
          {limitWalking && <label className="inline-flex items-center gap-1 text-m3-secondary"><input aria-label="总步行上限（公里）" type="number" min={0} step="any" disabled={busy} required value={walkingKilometers}
            onChange={event => setWalkingKilometers(event.target.value)} className="w-14 rounded-lg border border-m3-outline-variant bg-white px-2 py-0.5 text-xs font-bold text-m3-on-surface outline-none focus:border-m3-primary" />km</label>}
        </div>
        {error && <p role="alert" className="rounded-lg bg-amber-50 px-2 py-1.5 text-xs text-amber-900 sm:hidden">{error}</p>}
        <div role="group" aria-label="规划偏好" className="flex gap-1 rounded-xl border border-m3-outline-variant/50 bg-m3-surface-container p-1">
          {(['均衡', '少步行', '少换乘'] as const).map(option => <button key={option} type="button" disabled={busy || disabled}
            aria-pressed={priority === option} onClick={() => setPriority(option)}
            className={`workspace-control flex-1 rounded-lg py-1.5 text-xs font-bold disabled:opacity-50 ${priority === option ? 'bg-m3-surface text-m3-primary shadow-xs' : 'text-m3-secondary hover:text-m3-on-surface'}`}>{option}</button>)}
        </div>
        {busy ? <button type="button" onClick={cancel} title="点击取消规划" aria-label="取消规划" className="workspace-control w-full rounded-xl border border-m3-outline-variant/70 bg-m3-surface-container/65 px-4 py-3.5 flex items-center justify-center hover:bg-m3-surface-container">
          <div className="h-1.5 w-32 overflow-hidden rounded-full bg-m3-primary/15" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)}>
            <div className="h-full rounded-full bg-m3-primary transition-[width] duration-300 ease-out" style={{ width: `${Math.max(10, Math.min(98, progress))}%` }} />
          </div>
        </button>
          : <button type="submit" disabled={disabled || !canSearch} className="workspace-control w-full rounded-xl bg-m3-primary text-white py-2.5 flex items-center justify-center gap-2 text-xs font-bold shadow-[0_6px_14px_-6px_rgba(52,109,179,0.5)] hover:bg-[#285489] disabled:bg-m3-surface-container-highest disabled:text-m3-secondary/75 disabled:shadow-none"><Search className="w-4 h-4" />规划</button>}
      </form>
    </div>
    <dialog ref={filterDialog} aria-labelledby="planner-filter-title" onClose={() => setKeywordInput('')}
      className="pointer-events-auto m-auto w-[min(90vw,25rem)] rounded-2xl bg-m3-surface p-4 text-slate-900 shadow-xl backdrop:bg-black/35">
      <div className="flex items-center justify-between gap-2">
        <h3 id="planner-filter-title" className="font-bold text-m3-primary">规划线路筛选</h3>
        <button type="button" aria-label="关闭规划线路筛选" onClick={() => filterDialog.current?.close()} className="rounded-full p-2 hover:bg-m3-primary-container"><X className="h-4 w-4" /></button>
      </div>
      <form className="mt-2 flex gap-2" onSubmit={event => {
        event.preventDefault();
        const keyword = keywordInput.trim();
        if (!keyword) return;
        if (!excludedKeywords.some(value => value.normalize('NFKC').toLowerCase() === keyword.normalize('NFKC').toLowerCase())) {
          changeExcludedKeywords([...excludedKeywords, keyword]);
        }
        setKeywordInput('');
      }}>
        <input aria-label="线路关键词" placeholder="输入要屏蔽的线路关键词" value={keywordInput} onChange={event => setKeywordInput(event.target.value)} className={field} />
        <button type="submit" disabled={!keywordInput.trim()} className="shrink-0 rounded-lg bg-m3-primary px-3 text-xs font-bold text-white disabled:opacity-50">添加</button>
      </form>
      {excludedKeywords.length > 0 && <ul className="mt-3 flex max-h-[38dvh] flex-wrap gap-2 overflow-y-auto">
        {excludedKeywords.map(keyword => <li key={keyword} className="flex min-w-0 max-w-full items-center gap-1 rounded-full bg-m3-primary-container py-1 pl-2.5 pr-1 text-xs text-m3-primary">
          <span className="break-all">{keyword}</span>
          <button type="button" aria-label={`移除关键词 ${keyword}`} onClick={() => changeExcludedKeywords(excludedKeywords.filter(value => value !== keyword))} className="shrink-0 rounded-full p-1 hover:bg-m3-surface"><X className="h-3 w-3" /></button>
        </li>)}
      </ul>}
    </dialog>
    {picking === null && (error || selectedPlan) && <div ref={resultPanel} className={`pointer-events-auto min-h-0 overflow-y-auto custom-scrollbar rounded-2xl bg-m3-surface border border-m3-outline-variant/50 shadow-lg p-3 space-y-2 ${mobileSection === 'edit' ? 'hidden sm:block' : ''}`}>
      {selectedPlan && mobileSection !== 'edit' && <div className="flex items-center justify-between gap-2 sm:hidden">
        <button type="button" disabled={busy} onClick={() => setMobileSection('edit')} className="rounded-lg px-2 py-1 text-xs font-bold text-m3-primary disabled:opacity-50">修改站点</button>
        <div className="flex items-center gap-1">
          <button type="button" aria-expanded={mobileSection === 'details'} onClick={() => setMobileSection(mobileSection === 'details' ? 'summary' : 'details')} className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-m3-primary">
            {mobileSection === 'details' ? <><ChevronDown className="h-4 w-4" />收起</> : <><ChevronUp className="h-4 w-4" />展开</>}
          </button>
          <button type="button" onClick={onClose} aria-label="关闭公交线路规划" className="rounded-full p-1.5"><X className="h-4 w-4" /></button>
        </div>
      </div>}
      {busy && mobileSection !== 'edit' && <button type="button" onClick={cancel} className="text-xs text-m3-primary sm:hidden">取消规划</button>}
      {error && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900 whitespace-pre-wrap leading-relaxed">{error}</p>}
      {showDetails && !selectedPlan && resolved.length > 0 && <div className="text-[10px] text-slate-500">已定位：{resolved.map(point => `${point.city}·${point.name}`).join(' → ')}</div>}
      {selectedPlan && <>
        <div className="space-y-1.5">{plans.map((plan, index) => <button key={index} type="button" aria-pressed={selected === index} onClick={() => selectPlan(index)} className={`w-full rounded-xl border px-3 py-2.5 text-left ${selected !== index && mobileSection !== 'details' ? 'hidden sm:block' : 'block'} ${selected === index ? 'border-m3-primary/50 bg-m3-primary-container/55' : 'border-m3-outline-variant/40 hover:bg-m3-surface-container'}`}>
          <span className="line-clamp-1 sm:line-clamp-3 text-sm font-bold text-m3-primary">{plannerBusSequence(plan)}</span>
          <span className="mt-1 block text-xs text-slate-600">{plannerDistance(plan.distance)} · 换乘 {transfers(plan)} 次 · {plannerWalkingLabel(plan)} {plannerDistance(plan.walking)}</span>
          <span className="mt-1 block text-xs font-semibold text-m3-primary" title="按参考车速与每小时 4.5 公里的步行速度估算，候车另计">{plannerMinimumDuration(plan)}</span>
          {hasLongWalking(plan, preferredWalking) && <span className="mt-1 block text-[11px] text-amber-800">{LONG_WALK_WARNING}</span>}
        </button>)}</div>
        <p className="text-[11px] text-slate-500">按乘车和步行速度估算，候车另计。</p>
        <div className={`space-y-3 ${mobileSection !== 'details' ? 'hidden sm:block' : ''}`}>
          <div className="flex items-center justify-between gap-3"><h3 className="text-xs font-bold">行程详情</h3>
          <button type="button" onClick={() => void copyPlan()} className="flex items-center gap-1 rounded-lg bg-m3-primary-container px-2.5 py-1.5 text-xs font-bold text-m3-primary"><Copy className="h-3.5 w-3.5" />{copyState === 'copied' ? '已复制' : '复制方案'}</button></div>
        {copyState === 'manual' && <textarea aria-label="方案文本，选中后复制" readOnly rows={5} value={plannerPlanText(selectedPlan, planPoints)} onFocus={event => event.currentTarget.select()} className={field} />}
        <ol className="space-y-2 border-l border-m3-outline-variant/45 pl-3">
          {selectedPlan.steps.map((step, index) => {
            const selectedStep = mapSelection?.kind === 'step' && mapSelection.indices.includes(index);
            return <li key={index} className="space-y-1.5 text-xs leading-relaxed">
              {transferRows.get(index)?.map(marker => {
                const selectedMarker = mapSelection?.kind === 'transfer' && mapSelection.index === marker.index;
                return <button type="button" key={marker.index} data-map-selected={selectedMarker} aria-pressed={selectedMarker}
                  onClick={() => selectMapDetail({ kind: 'transfer', index: marker.index })}
                  className={`flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left ${selectedMarker ? 'bg-red-100 ring-1 ring-red-400' : 'text-slate-600 hover:bg-m3-surface-container'}`}>
                  <span aria-hidden="true" className="mt-1 h-2 w-2 shrink-0 rounded-full bg-red-600" />
                  <span><strong>换乘点 {marker.index + 1}</strong>
                    {marker.changes.map(change => <span className="block" key={`${change.stepIndex}:${change.label}`}>
                      第 {change.stepIndex} 段 → 第 {change.stepIndex + 1} 段 · {change.stopName ? `${change.stopName} · ` : ''}{change.label}
                    </span>)}
                  </span>
                </button>;
              })}
              <button type="button" data-map-selected={selectedStep} aria-pressed={selectedStep}
                onClick={() => selectMapDetail({ kind: 'step', indices: [index] })}
                className={`flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left ${selectedStep ? 'bg-amber-100 ring-1 ring-amber-400' : 'hover:bg-m3-surface-container'}`}>
                {step.mode === 'WALK' ? <Footprints className="h-4 w-4 shrink-0 text-amber-700" /> : <Bus className="h-4 w-4 shrink-0 text-m3-primary" />}
                <span><strong className="mr-1.5">第 {index + 1} 段</strong>
                  {step.instruction} <span className="text-slate-500">· {plannerDistance(step.distance)}</span></span>
              </button>
            </li>;
          })}
        </ol>
        </div>
      </>}
    </div>}
  </motion.aside>;
}

function comparePlans(priority: BusPlanPriority) {
  return (a: BusPlan, b: BusPlan) => priority === '少换乘'
    ? transfers(a) - transfers(b) || a.distance - b.distance || a.walking - b.walking
    : priority === '少步行'
      ? minWalkPlanScore(a) - minWalkPlanScore(b)
      : busPlanScore(a) - busPlanScore(b);
}
