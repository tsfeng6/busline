import { useRef, useState, type RefObject } from 'react';
import type { BusLine } from '../../types';
import type { Point } from '../../utils/localTransit';
import { loadPublishedCities } from '../../utils/publishedTransit';
import { matchesReturnedLine } from '../../utils/lineIdentity';
import { cityDataCache } from '../../utils/spatialLoader';
import {
  expandSavedStationCoverage, extractCoverageStops, findCoveragePath,
  type CoveragePathLeg, type CoverageReachableStop, type StationCoverageDepth,
} from '../../utils/stationCoverage';

type CoveragePolyline = { setOptions(options: Record<string, unknown>): void };
type CoverageGroup = { addOverlay(overlay: object): void; clearOverlays(): void; hide(): void; show(): void };
type CoverageMap = {
  add(group: CoverageGroup): void;
  getZoom?(): number;
  lngLatToContainer(point: Point): { x: number; y: number };
};
type CoverageMassMarks = {
  setMap(map: CoverageMap | null): void;
  setOpacity?(opacity: number): void;
  on(event: 'click', listener: (event: { data?: { stop?: CoverageReachableStop } }) => void): void;
};
type CoverageInfoWindow = { close(): void; open(map: CoverageMap, point: Point): void };
type CoverageSdk = {
  Polyline: new (options: Record<string, unknown>) => CoveragePolyline;
  CircleMarker: new (options: Record<string, unknown>) => object;
  OverlayGroup: new (overlays: object[]) => CoverageGroup;
  MassMarks?: new (data: object[], options: Record<string, unknown>) => CoverageMassMarks;
  InfoWindow: new (options: Record<string, unknown>) => CoverageInfoWindow;
  Pixel: new (x: number, y: number) => object;
  Size: new (width: number, height: number) => object;
};

type CoverageOptions = {
  mapRef: RefObject<CoverageMap | null>;
  lineThickness: 'thick' | 'thin';
  searchVersionRef: RefObject<number>;
  isMinigameActiveRef: RefObject<boolean>;
  boxSelectedStops: { city?: string; lines?: Iterable<string> }[];
  readCurrentCity: () => string;
  setConnectivityToast: (message: string | null) => void;
  setApiErrorNotification: (message: string) => void;
};

export function useStationCoverage({
  mapRef, lineThickness, searchVersionRef, isMinigameActiveRef, boxSelectedStops, readCurrentCity,
  setConnectivityToast, setApiErrorNotification,
}: CoverageOptions) {
  const priorityCoverageRef = useRef<CoverageGroup>(null);
  const coveragePolylinesRef = useRef<{ overlay: CoveragePolyline; depth: StationCoverageDepth }[]>([]);
  const coverageLayersRef = useRef<BusLine[][]>([]);
  const coverageOriginRef = useRef<{ name: string; city: string; location: Point } | null>(null);
  const coverageStopsMassRef = useRef<CoverageMassMarks>(null);
  const coverageStopsRef = useRef<CoverageReachableStop[]>([]);
  const coverageBubbleRef = useRef<CoverageInfoWindow>(null);
  const coveragePathGroupRef = useRef<CoverageGroup>(null);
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
      } catch {
        // Ignore AMap overlay update error if overlay was already detached
      }
    }
    try {
      coverageStopsMassRef.current?.setOpacity?.(dimmed ? 0.12 : 1);
    } catch {
      // Ignore MassMarks opacity update error during teardown
    }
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
      try {
        coverageStopsMassRef.current.setMap(null);
      } catch {
        // Ignore MassMarks detach error when map is disposing
      }
      coverageStopsMassRef.current = null;
    }
    if (coverageBubbleRef.current) {
      try {
        coverageBubbleRef.current.close();
      } catch {
        // Ignore InfoWindow close error when already closed or detached
      }
      coverageBubbleRef.current = null;
    }
    coveragePathGroupRef.current?.clearOverlays();
    setCoverageRoutePlan(null);
    setCoverageStopCount(0);
    setCoverageActive(false);
    setCoverageBusy(false);
  };
  const COVERAGE_COLORS = ['#2563EB', '#0D9488', '#D97706'] as const;
  const COVERAGE_WEIGHTS = [4.5, 3.5, 2.8] as const;
  const COVERAGE_OPACITIES = [0.94, 0.84, 0.72] as const;

  const drawPriorityRoutes = async (lines: BusLine[], AMap: CoverageSdk, depth: StationCoverageDepth, cancelled: () => boolean) => {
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
    const AMap = (window as Window & { AMap?: CoverageSdk }).AMap;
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
    const AMap = (window as Window & { AMap?: CoverageSdk }).AMap;
    const map = mapRef.current;
    if (!AMap || !map) return;
    if (coverageBubbleRef.current) {
      try {
        coverageBubbleRef.current.close();
      } catch {
        // Ignore InfoWindow close error before reopening
      }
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
      try {
        coverageBubbleRef.current?.close();
      } catch {
        // Ignore InfoWindow close error if already dismissed
      }
    });
    const routeBtn = el.querySelector('[data-route]');
    routeBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      drawCoveragePlannedRoute(stop);
      try {
        coverageBubbleRef.current?.close();
      } catch {
        // Ignore InfoWindow close error after route draw
      }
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

  const renderCoverageStops = (stops: CoverageReachableStop[], AMap: CoverageSdk) => {
    const map = mapRef.current;
    coverageStopsRef.current = stops;
    if (!map || !AMap || !stops.length) return;
    if (coverageStopsMassRef.current) {
      try {
        coverageStopsMassRef.current.setMap(null);
      } catch {
        // Ignore MassMarks detach error before re-rendering
      }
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
      mass.on('click', event => {
        const stop = event?.data?.stop;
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
    const AMap = (window as Window & { AMap?: CoverageSdk }).AMap;
    if (!priorityCoverageRef.current || !AMap || !stopLines.length) return;
    clearPriorityCoverage();
    const version = coverageVersionRef.current, search = searchVersionRef.current;
    const cancelled = () => version !== coverageVersionRef.current || search !== searchVersionRef.current || isMinigameActiveRef.current;
    const cities = new Map<string, Set<string>>();
    const names = new Set(stopLines);
    const currentCity = readCurrentCity();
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
    const AMap = (window as Window & { AMap?: CoverageSdk }).AMap;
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

  return {
    priorityCoverageRef, coverageActive, coverageBusy, coverageStopCount, coverageRoutePlan, clearPriorityCoverage,
    clearCoveragePathOverlay, pickCoverageStopAt, showStopConnectivity, executeStationConnectivity,
  };
}
