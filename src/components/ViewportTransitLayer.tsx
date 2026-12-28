import type { StationDisplayMode } from '../types/map';
import { createTransitDetails } from '../utils/transitDetails';
import { memo, useEffect, useRef, type MutableRefObject } from 'react';
import { groupTransitPlatforms } from '../utils/transitPlatforms';
import { TransitTileCache } from '../utils/transitTileCache';
import { fetchVersionedIndexJson } from '../utils/indexCache';
import { transitTileTransport } from '../utils/transitTileTransport';
import { isLineOperating, isRangeOperating, parseOperatingRange, type OperatingRange } from '../utils/timeline';
import { createTileCategoryResolver } from '../utils/tileCategory';
import { BUS_CATEGORY_DRAW_ORDER, BUS_CATEGORY_MAP_STYLES, type BusCategory } from '../utils/routeTags';
import { CITY_DETAIL_ZOOM, TRANSIT_STOP_RADIUS, transitStationStyle, transitStrokeWidth } from '../utils/cityOverview';
import {
  TRANSIT_TILE_EXTENT as EXTENT, tileKey, tileLngLat, tileAncestor, tilesInBounds, transitLevel, timelineTransitLevel, TIMELINE_TILE_ZOOM, TIMELINE_OVERVIEW_ZOOM,
  transitTileSource, transitTileIndexed, validTimelineCities, validTransitTileIndex, type TileRoute, type TileStop, type TransitTileData, type TransitBounds, type TransitPoint, type TransitTile, type TransitTileIndex,
} from '../utils/transitTiles';

export type ViewportStop = TileStop & { location: { lng: number; lat: number }; key: string; isBusStop: true };
export type ViewportPlatform = ViewportStop & { members: ViewportStop[] };
export type ViewportRoute = Pick<TileRoute, 'city' | 'id' | 'name' | 'stime' | 'etime' | 'fixedSchedule' | 'datedSchedule'> & { scheduleDescription?: string };
export type ViewportTransitSelection = {
  stops(): ViewportStop[];
  platforms(): ViewportPlatform[];
  routesAt(point: TransitPoint): ViewportRoute[];
};

type Options = {
  map: any;
  enabled: boolean;
  editorPage: boolean;
  stationMode: StationDisplayMode;
  thick: boolean;
  stationLineStats: boolean;
  subdued: boolean;
  lineColorMode?: 'category' | 'single';
  visibleCategories?: BusCategory[] | null;
  suspendNeighborPrefetch?: boolean;
  timelineMinute?: number;
  onTimelineStats?: (stats: { active: number; total: number; overview: boolean }) => void;
  blocked: (name: string) => boolean;
  selection: MutableRefObject<ViewportTransitSelection | null>;
  onDetailReady: (ready: boolean) => void;
};

export const ViewportTransitLayer = memo(function ViewportTransitLayer({ map, enabled, selection, ...style }: Options) {
  const options = useRef(style);
  options.current = style;
  const repaint = useRef<(() => void) | undefined>(undefined);
  const updateTileRequests = useRef<(() => void) | undefined>(undefined);
  useEffect(() => { repaint.current?.(); }, [style.editorPage, style.stationMode, style.thick, style.subdued, style.blocked, style.stationLineStats, style.lineColorMode, style.visibleCategories]);
  const timelineEnabled = style.timelineMinute !== undefined;
  const customStyleEnabled = style.lineColorMode === 'single' || Boolean(style.visibleCategories);
  const timelineFrame = style.timelineMinute === undefined ? undefined : Math.round(style.timelineMinute / 5) * 5;
  useEffect(() => { repaint.current?.(); }, [timelineFrame]);
  useEffect(() => { updateTileRequests.current?.(); }, [style.suspendNeighborPrefetch, timelineEnabled, customStyleEnabled]);

  useEffect(() => {
    const AMap = window.AMap;
    if (!map || !enabled || !AMap?.CustomLayer || typeof Worker === 'undefined') return;
    const controller = new AbortController();
    let cleanup: (() => void) | undefined;
    async function readIndex(file: string) {
      return fetchVersionedIndexJson<any>(import.meta.env.BASE_URL, file, { signal: controller.signal });
    }

    let loadingIndex = false;
    function startIfNeeded() {
      if (controller.signal.aborted || loadingIndex) return;
      const customStyle = options.current.lineColorMode === 'single' || Boolean(options.current.visibleCategories);
      if (options.current.timelineMinute === undefined && !customStyle && map.getZoom() < CITY_DETAIL_ZOOM) return;
      loadingIndex = true;
      void loadLayer().finally(() => { loadingIndex = false; });
    }
    updateTileRequests.current = startIfNeeded;
    map.on('zoomend', startIfNeeded);
    startIfNeeded();

    function loadLayer() {
      const readValidatedIndex = async (file: string) => {
        const index = await readIndex(file);
        if (index?.schemaVersion !== 1 || !validTransitTileIndex(index)) throw Error('Invalid transit index');
        return index;
      };
      return readValidatedIndex('transit-map.json').catch(error => {
        if (controller.signal.aborted) throw error;
        return readValidatedIndex('transit.json');
      }).then(installLayer).catch(() => {});
    }

    function installLayer(index: TransitTileIndex) {
      if (controller.signal.aborted) return;
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      canvas.style.pointerEvents = 'none';
      // Keep both original and display geometry when switching between map and editor.
      const transport = transitTileTransport(index, import.meta.env.BASE_URL, { mergeRoadStrokes: true });
      const indexed = transitTileIndexed(index);
      const hasOverviewTiles = Object.keys(index.groups).some(key => key.startsWith(`${TIMELINE_TILE_ZOOM}/`));
      const lowMemory = ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4) <= 4;
      const cache = new TransitTileCache(transport.load, schedulePaint, (lowMemory ? 12 : 28) * 1024 ** 2, lowMemory ? 3 : 5);
      if (!AMap) return;
      const layer = new AMap.CustomLayer(canvas, { zIndex: 5, zooms: [2, 30] });
      let routePaths = new WeakMap<TransitTileData, { editorPage: boolean; blocked: Options['blocked']; categoryPaths: Partial<Record<BusCategory, Path2D>>; suspendedPath: Path2D | null; names: string[] }>();
      const categoryFor = createTileCategoryResolver(controller.signal, () => {
        routePaths = new WeakMap();
        snapshotBounds = null;
        schedulePaint();
      });
      const stopMetadata = new WeakMap<TransitTileData, { blocked: Options['blocked']; stops: Map<TileStop, ViewportStop | null> }>();
      let timelinePaths = new WeakMap<TransitTileData, { blocked: Options['blocked']; groups: Map<string, { range: OperatingRange; path: Path2D; directions: Set<string> }> }>();
      let timelineCities = index.timelineCities;
      let loadingTimeline = false;
      function requestTimelineSummary() {
        if (options.current.timelineMinute === undefined || map.getZoom() >= TIMELINE_OVERVIEW_ZOOM || timelineCities || loadingTimeline) return;
        loadingTimeline = true;
        void readIndex('transit-timeline.json').then(data => {
          if (!controller.signal.aborted && data.schemaVersion === 1 && validTimelineCities(data.timelineCities)) {
            timelineCities = data.timelineCities;
            schedulePaint();
          }
        }).catch(() => {}).finally(() => { loadingTimeline = false; });
      }
      let lastTimelineStats = '';
      let paintingTimeline = false;
      let settled: ReturnType<typeof setTimeout>, idle: ReturnType<typeof setTimeout>, retry: ReturnType<typeof setTimeout>;
      let frame = 0;
      let paintDirty = true;
      let lastView = '';
      let visibleStops: ViewportStop[] = [];
      let visiblePlatforms: ViewportPlatform[] = [];

      function bounds(): TransitBounds | undefined {
        const b = map.getBounds?.();
        const sw = b?.getSouthWest(), ne = b?.getNorthEast();
        if (sw && ne) return [sw.lng, sw.lat, ne.lng, ne.lat];
      }
      function wantsOverviewVector() {
        return options.current.timelineMinute !== undefined
          || options.current.lineColorMode === 'single'
          || Boolean(options.current.visibleCategories);
      }
      function tileLevel() {
        const zoom = map.getZoom();
        return wantsOverviewVector() ? timelineTransitLevel(zoom, hasOverviewTiles) : transitLevel(zoom);
      }
      function visibleCells() {
        const b = bounds(), z = tileLevel();
        return b && z !== null ? tilesInBounds(b, z).filter(indexed) : [];
      }
      function sources(cells = visibleCells()) {
        return cells.flatMap(cell => {
          const source = transitTileSource(cell, indexed, key => cache.has(key), wantsOverviewVector());
          const data = source && cache.get(tileKey(source));
          return source && data ? [{ cell, source, data }] : [];
        });
      }
      function tilePosition(tile: TransitTile) {
        const origin = map.lngLatToContainer(tileLngLat([tile.x, tile.y], tile.z));
        const east = map.lngLatToContainer(tileLngLat([tile.x + 1, tile.y], tile.z));
        const south = map.lngLatToContainer(tileLngLat([tile.x, tile.y + 1], tile.z));
        return { origin, east, south };
      }
      function schedulePaint() {
        paintDirty = true;
        if (frame) return;
        frame = requestAnimationFrame(() => { frame = 0; paint(); });
      }
      function paint() {
        const context = ctx!;
        const { width, height } = map.getSize();
        const settings = options.current;
        const { editorPage } = settings;
        const timelineMinute = settings.timelineMinute;
        const overviewVector = wantsOverviewVector() && hasOverviewTiles;
        const minVectorZoom = overviewVector ? TIMELINE_OVERVIEW_ZOOM : CITY_DETAIL_ZOOM;
        if (timelineMinute === undefined && map.getZoom() < minVectorZoom && (!interacting || !canvas.width)) {
          if (canvas.width) {
            canvas.width = canvas.height = 0;
            visibleStops = [];
            visiblePlatforms = [];
            settings.onDetailReady(false);
          }
          lastView = '';
          lastTimelineStats = '';
          paintDirty = false;
          return;
        }
        const maxRatio = timelineMinute !== undefined ? (lowMemory ? 1.5 : 2) : (lowMemory ? 1.5 : 2);
        const ratio = Math.min(devicePixelRatio || 1, maxRatio);
        const center = map.getCenter();
        const zoom = map.getZoom();
        const view = `${width}/${height}/${ratio}/${center?.lng}/${center?.lat}/${zoom}/${map.getRotation?.() ?? 0}/${map.getPitch?.() ?? 0}`;
        const w = Math.round(width * ratio), h = Math.round(height * ratio);
        if (!paintDirty && view === lastView && canvas.width === w && canvas.height === h) return;
        paintDirty = false;
        lastView = view;
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w; canvas.height = h;
          canvas.style.width = `${width}px`; canvas.style.height = `${height}px`;
        }
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.clearRect(0, 0, width, height);

        // During active pan/zoom gestures, blit the cached bitmap in ~0.2ms instead of
        // re-stroking thousands of Path2D routes and running platform clustering on every frame.
        if (interacting && snapshotBounds && snapshotCanvas && snapshotCanvas.width > 0 && snapshotCanvas.height > 0) {
          const tl = map.lngLatToContainer(snapshotBounds.nw);
          const br = map.lngLatToContainer(snapshotBounds.se);
          const dw = br.x - tl.x;
          const dh = br.y - tl.y;
          if (Number.isFinite(dw) && Number.isFinite(dh) && dw > 1 && dh > 1) {
            // If panning exposes area outside the cached vector snapshot, reveal the underlying overview tiles immediately.
            const coversViewport = tl.x <= 2 && tl.y <= 2 && br.x >= width - 2 && br.y >= height - 2;
            if (!coversViewport) settings.onDetailReady(false);
            context.globalAlpha = 1;
            context.drawImage(snapshotCanvas, tl.x, tl.y, dw, dh);
            return;
          }
        }
        context.globalAlpha = settings.subdued ? .24 : .93;
        context.strokeStyle = '#346DB3';
        // Butt/bevel avoids CoreGraphics per-vertex round-cap tessellation on Safari/iOS.
        context.lineCap = timelineMinute !== undefined ? 'butt' : 'round';
        context.lineJoin = timelineMinute !== undefined ? 'bevel' : 'round';
        const stops = new Map<string, ViewportStop>();
        const stopPixels = new Map<string, TransitPoint>();
        const activeDirections = new Set<string>(), scheduledDirections = new Set<string>();
        if (paintingTimeline !== (timelineMinute !== undefined)) {
          paintingTimeline = timelineMinute !== undefined;
          // Use one geometry cache at a time on memory-constrained devices.
          if (paintingTimeline) routePaths = new WeakMap();
          else timelinePaths = new WeakMap();
        }
        if (timelineMinute !== undefined && map.getZoom() < TIMELINE_OVERVIEW_ZOOM && timelineCities?.length) {
          let total = 0, active = 0;
          for (const city of timelineCities) {
            const pixel = map.lngLatToContainer(city.center);
            if (pixel.x < 0 || pixel.x > width || pixel.y < 0 || pixel.y > height) continue;
            let running = 0;
            for (const [stime, etime, count] of city.hours) {
              total += count;
              if (isLineOperating({ stime, etime }, timelineMinute)) running += count;
            }
            active += running;
            context.beginPath();
            context.arc(pixel.x, pixel.y, Math.min(9, 3 + Math.sqrt(running) / 4), 0, 2 * Math.PI);
            context.fillStyle = running ? '#346DB3' : '#a9b1ad';
            context.fill();
          }
          visibleStops = [];
          visiblePlatforms = [];
          reportTimeline(active, total, true);
          return;
        }
        const stationPaths = new Map<string, Path2D>();
        const stationRadius = editorPage ? TRANSIT_STOP_RADIUS : transitStationStyle(zoom).radius;
        const strokeWidth = transitStrokeWidth(zoom, map.getZooms?.()?.[1] ?? 20, settings.thick);
        const details = !interacting && zoom >= CITY_DETAIL_ZOOM && settings.stationMode === 'detail' && timelineMinute === undefined && (editorPage || !settings.subdued)
          ? createTransitDetails(context, width, height, zoom, editorPage) : undefined;
        const cells = visibleCells();
        const tiles = sources(cells);
        for (const { cell, source, data } of tiles) {
          const { origin, east, south } = tilePosition(source);
          const scale = Math.hypot(east.x - origin.x, east.y - origin.y) / EXTENT;
          if (!Number.isFinite(scale) || scale <= 0) continue;
          context.save();
          context.transform((east.x - origin.x) / EXTENT, (east.y - origin.y) / EXTENT,
            (south.x - origin.x) / EXTENT, (south.y - origin.y) / EXTENT, origin.x, origin.y);
          const factor = 2 ** (cell.z - source.z);
          const size = EXTENT / factor, x = (cell.x % factor) * size, y = (cell.y % factor) * size;
          context.beginPath();
          context.rect(x, y, size, size);
          context.clip();
          context.lineWidth = strokeWidth / scale;
          if (timelineMinute !== undefined) {
            let geometry = timelinePaths.get(data);
            if (!geometry || geometry.blocked !== settings.blocked) {
              const groups = new Map<string, { range: OperatingRange; path: Path2D; directions: Set<string> }>();
              for (const route of data.routes) {
                if (route.suspended || settings.blocked(route.name)) continue;
                const parsed = parseOperatingRange(route);
                if (!parsed) continue;
                const qStart = Math.round(parsed.start / 5) * 5;
                const qEnd = Math.round(parsed.end / 5) * 5;
                const key = `${qStart}/${qEnd}`;
                let group = groups.get(key);
                if (!group) {
                  group = { range: { start: qStart, end: qEnd }, path: new Path2D(), directions: new Set() };
                  groups.set(key, group);
                }
                group.directions.add(`${route.city}\0${route.id || route.name}`);
                appendRoutePath(group.path, route.paths);
              }
              geometry = { groups, blocked: settings.blocked };
              timelinePaths.set(data, geometry);
            }
            for (const { range, path, directions } of geometry.groups.values()) {
              directions.forEach(direction => scheduledDirections.add(direction));
              if (!isRangeOperating(range, timelineMinute)) continue;
              directions.forEach(direction => activeDirections.add(direction));
              context.stroke(path);
            }
          } else {
            let geometry = routePaths.get(data);
            if (!geometry || geometry.editorPage !== editorPage || geometry.blocked !== settings.blocked) {
              const categoryPaths: Partial<Record<BusCategory, Path2D>> = {};
              const names: string[] = [];
              let suspendedPath: Path2D | null = null;
              for (const route of data.routes) {
                if (settings.blocked(route.name)) continue;
                names.push(`${route.city}\0${route.name.split(/[（(]/)[0]}`);
                const points = editorPage ? route.paths : route.displayPaths ?? route.paths;
                if (route.suspended) {
                  if (!suspendedPath) suspendedPath = new Path2D();
                  appendRoutePath(suspendedPath, points);
                } else {
                  const category: BusCategory = categoryFor(route);
                  let bucket = categoryPaths[category];
                  if (!bucket) {
                    bucket = new Path2D();
                    categoryPaths[category] = bucket;
                  }
                  appendRoutePath(bucket, points);
                }
              }
              geometry = { editorPage, categoryPaths, suspendedPath, names, blocked: settings.blocked };
              routePaths.set(data, geometry);
            }
            const alphaScale = settings.subdued ? 0.28 : 1;
            const singleColor = settings.lineColorMode === 'single';
            const allowedCategories = settings.visibleCategories ? new Set(settings.visibleCategories) : null;
            if (geometry.suspendedPath && !allowedCategories) {
              context.globalAlpha = 0.50 * alphaScale;
              context.strokeStyle = '#94a3b8';
              context.stroke(geometry.suspendedPath);
            }
            for (const category of BUS_CATEGORY_DRAW_ORDER) {
              if (allowedCategories && !allowedCategories.has(category)) continue;
              const bucket = geometry.categoryPaths[category];
              if (!bucket) continue;
              const style = BUS_CATEGORY_MAP_STYLES[category];
              // Slightly narrower top strokes leave the underlying corridor visible.
              context.lineWidth = singleColor
                ? strokeWidth / scale
                : strokeWidth / scale * (1 - BUS_CATEGORY_DRAW_ORDER.indexOf(category) * .045);
              context.globalAlpha = (singleColor ? 0.85 : style.alpha) * alphaScale;
              context.strokeStyle = singleColor ? '#346DB3' : style.color;
              context.stroke(bucket);
            }
            context.globalAlpha = settings.subdued ? .24 : .93;
            context.strokeStyle = '#346DB3';
          }
          context.restore();
          if (timelineMinute !== undefined || settings.stationMode === 'none' || zoom < CITY_DETAIL_ZOOM) continue;
          const dx = east.x - origin.x, dy = east.y - origin.y;
          const sx = south.x - origin.x, sy = south.y - origin.y;
          if (details) {
            const allowedCategories = settings.visibleCategories ? new Set(settings.visibleCategories) : null;
            for (const route of data.routes) {
              if (settings.blocked(route.name)) continue;
              if (allowedCategories && (route.suspended || !allowedCategories.has(categoryFor(route)))) continue;
              details.addRoute(route, (u, v) => [
                origin.x + (dx * u + sx * v) / EXTENT, origin.y + (dy * u + sy * v) / EXTENT,
              ], x, y, size);
            }
          }
          let metadata = stopMetadata.get(data);
          if (!metadata || metadata.blocked !== settings.blocked) {
            metadata = { blocked: settings.blocked, stops: new Map() };
            stopMetadata.set(data, metadata);
          }
          for (const stop of data.stops) {
            if (settings.stationMode === 'terminal' && !stop.terminal) continue;
            if (stop.x < x || stop.x > x + size || stop.y < y || stop.y > y + size) continue;
            const display = editorPage ? undefined : stop.road?.display;
            const u = display?.[0] ?? stop.x, v = display?.[1] ?? stop.y;
            const px = origin.x + (dx * u + sx * v) / EXTENT;
            const py = origin.y + (dy * u + sy * v) / EXTENT;
            if (px < -TRANSIT_STOP_RADIUS || py < -TRANSIT_STOP_RADIUS || px > width + TRANSIT_STOP_RADIUS || py > height + TRANSIT_STOP_RADIUS) continue;
            let station = metadata.stops.get(stop);
            if (station === undefined) {
              const lines = stop.lines.filter(name => !settings.blocked(name));
              if (stop.lines.length && !lines.length) station = null;
              else {
                const [lng, lat] = tileLngLat([source.x + stop.x / EXTENT, source.y + stop.y / EXTENT], source.z);
                const key = `tile:${stop.city}:${stop.id}:${stop.name}:${lng.toFixed(5)},${lat.toFixed(5)}`;
                station = { ...stop, lines, location: { lng, lat }, key, isBusStop: true };
              }
              metadata.stops.set(stop, station);
            }
            if (!station || stops.has(station.key)) continue;
            stops.set(station.key, station);
            stopPixels.set(station.key, [px, py]);
          }
        }
        visibleStops = [...stops.values()];
        const groups = groupTransitPlatforms(visibleStops);
        visiblePlatforms = groups.map(members => ({
          ...members[0], members, terminal: members.some(stop => stop.terminal),
          lines: [...new Set(members.flatMap(stop => stop.lines))],
        }));
        if (details) {
          context.save();
          if (editorPage && settings.subdued) context.globalAlpha = .68;
          details.draw(visiblePlatforms, stopPixels);
          context.restore();
        }
        for (const platform of visiblePlatforms) {
          const [px, py] = stopPixels.get(platform.key)!;
          const count = platform.lines.length;
          const color = settings.stationMode === 'terminal' ? '#52525b'
            : settings.stationLineStats && count ? count <= 2 ? '#5e8271' : count <= 6 ? '#c29b63' : '#b56666' : '#3576bc';
          const path = stationPaths.get(color) ?? new Path2D();
          path.moveTo(px + stationRadius, py);
          path.arc(px, py, stationRadius, 0, 2 * Math.PI);
          stationPaths.set(color, path);
        }
        // Existing stops are clickable drawing targets even when routes are dimmed.
        if (editorPage) {
          context.save();
          context.globalAlpha = 1;
          context.lineWidth = 3;
          context.strokeStyle = '#fff';
          for (const path of stationPaths.values()) context.stroke(path);
        }
        for (const [color, path] of stationPaths) {
          context.fillStyle = color;
          context.fill(path);
        }
        if (editorPage) context.restore();
        // A cached parent already covers the child on screen. Keep the raster
        // fallback hidden while the finer geometry loads.
        settings.onDetailReady(cells.length > 0 && tiles.length === cells.length);
        if (timelineMinute !== undefined) {
          reportTimeline(activeDirections.size, scheduledDirections.size, false);
          return;
        }
        lastTimelineStats = '';
      }

      function reportTimeline(active: number, total: number, overview: boolean) {
        const stats = `${active}/${total}/${overview}`;
        if (lastTimelineStats === stats) return;
        lastTimelineStats = stats;
        options.current.onTimelineStats?.({ active, total, overview });
      }

      function request(allowNeighbors: boolean) {
        const b = bounds(), z = tileLevel();
        if (!b || z === null) { cache.update([], []); return; }
        const foreground = tilesInBounds(b, z).filter(indexed).map(tileKey);
        if (options.current.suspendNeighborPrefetch) {
          cache.update(foreground, []);
          return;
        }
        const candidates = tilesInBounds(b, z, 1);
        const neighbors = new Set(candidates.filter(indexed).map(tileKey));
        if (z === 15) candidates.map(tile => tileAncestor(tile, 13)).filter(indexed).forEach(tile => neighbors.add(tileKey(tile)));
        foreground.forEach(key => neighbors.delete(key));
        cache.update(foreground, [...neighbors].slice(0, lowMemory ? 10 : 20), allowNeighbors);
      }

      let interacting = false;
      let snapshotCanvas: HTMLCanvasElement | null = null;
      let snapshotBounds: { nw: [number, number]; se: [number, number] } | null = null;
      function captureSnapshot() {
        if (canvas.width <= 0 || canvas.height <= 0) return;
        const b = bounds();
        if (!b) return;
        if (!snapshotCanvas) snapshotCanvas = document.createElement('canvas');
        if (snapshotCanvas.width !== canvas.width || snapshotCanvas.height !== canvas.height) {
          snapshotCanvas.width = canvas.width;
          snapshotCanvas.height = canvas.height;
        }
        const sctx = snapshotCanvas.getContext('2d');
        if (!sctx) return;
        sctx.setTransform(1, 0, 0, 1, 0, 0);
        sctx.clearRect(0, 0, snapshotCanvas.width, snapshotCanvas.height);
        sctx.drawImage(canvas, 0, 0);
        snapshotBounds = { nw: [b[0], b[3]], se: [b[2], b[1]] };
      }
      function start() {
        if (!interacting) captureSnapshot();
        interacting = true;
        clearTimeout(settled);
        clearTimeout(idle);
        clearTimeout(retry);
        // Keep the current coverage until the next paint evaluates the viewport.
        cache.pause();
      }
      function end(event?: unknown) {
        interacting = false;
        snapshotBounds = null;
        if (snapshotCanvas && tileLevel() === null) {
          snapshotCanvas.width = snapshotCanvas.height = 0;
          snapshotCanvas = null;
        }
        paintDirty = true;
        requestTimelineSummary();
        schedulePaint();
        clearTimeout(settled);
        clearTimeout(idle);
        clearTimeout(retry);
        if (event) settled = setTimeout(() => request(false), 75);
        else request(false);
        idle = setTimeout(() => request(true), 350);
        const retryVisible = () => { request(false); retry = setTimeout(retryVisible, 11000); };
        if (tileLevel() !== null) retry = setTimeout(retryVisible, 11000);
      }

      selection.current = {
        stops: () => visibleStops,
        platforms: () => visiblePlatforms,
        routesAt(point) {
          const p = map.lngLatToContainer(point), matches = new Map<string, ViewportRoute>();
          const z = tileLevel();
          if (z === null) return [];
          // A small hit box includes the neighboring tile at a seam.
          for (const { source, data } of sources()) {
            const { origin, east, south } = tilePosition(source);
            const dx = east.x - origin.x, dy = east.y - origin.y;
            const sx = south.x - origin.x, sy = south.y - origin.y;
            const determinant = dx * sy - dy * sx;
            if (!determinant) continue;
            const px = p.x - origin.x, py = p.y - origin.y;
            const x = (px * sy - py * sx) * EXTENT / determinant;
            const y = (py * dx - px * dy) * EXTENT / determinant;
            const tolerance = 7 * EXTENT / Math.hypot(dx, dy);
            if (x < -tolerance || y < -tolerance || x > EXTENT + tolerance || y > EXTENT + tolerance) continue;
            const allowedCategories = options.current.visibleCategories ? new Set(options.current.visibleCategories) : null;
            for (const route of data.routes) {
              if (options.current.timelineMinute !== undefined && isLineOperating(route, 0) === null) continue;
              if (allowedCategories && (route.suspended || !allowedCategories.has(categoryFor(route)))) continue;
              const paths = !options.current.editorPage && options.current.timelineMinute === undefined ? route.displayPaths ?? route.paths : route.paths;
              if (!options.current.blocked(route.name) && paths.some(path => pathNear(path, x, y, tolerance))) {
                matches.set(`${route.city}\0${route.id || route.name}`, {
                  city: route.city, id: route.id, name: route.name, stime: route.stime, etime: route.etime, fixedSchedule: route.fixedSchedule, datedSchedule: route.datedSchedule,
                });
              }
            }
          }
          return [...matches.values()];
        },
      };
      repaint.current = schedulePaint;
      updateTileRequests.current = () => {
        requestTimelineSummary();
        if (options.current.suspendNeighborPrefetch) {
          clearTimeout(idle);
          request(false);
        } else end();
      };
      layer.render = paint;
      map.add(layer);
      map.off('zoomend', startIfNeeded);
      const starts = ['movestart', 'zoomstart'];
      const ends = ['moveend', 'zoomend', 'resize'];
      starts.forEach(event => map.on(event, start));
      ends.forEach(event => map.on(event, end));
      end();
      cleanup = () => {
        starts.forEach(event => map.off(event, start));
        ends.forEach(event => map.off(event, end));
        layer.render = () => {};
        map.remove(layer);
        canvas.width = 0;
        canvas.height = 0;
        canvas.remove();
        clearTimeout(settled);
        clearTimeout(idle);
        clearTimeout(retry);
        cancelAnimationFrame(frame);
        cache.dispose();
        transport.stop();
        repaint.current = undefined;
        updateTileRequests.current = undefined;
        selection.current = null;
        options.current.onDetailReady(false);
      };
    }
    return () => {
      controller.abort();
      map.off('zoomend', startIfNeeded);
      cleanup?.();
      if (updateTileRequests.current === startIfNeeded) updateTileRequests.current = undefined;
    };
  }, [map, enabled, selection]);

  return null;
});

function appendRoutePath(path: Path2D, paths: Float32Array[]) {
  for (const points of paths) {
    path.moveTo(points[0], points[1]);
    for (let index = 2; index < points.length; index += 2) path.lineTo(points[index], points[index + 1]);
  }
}

function pathNear(path: Float32Array, x: number, y: number, tolerance: number) {
  for (let i = 2; i < path.length; i += 2) {
    const ax = path[i - 2], ay = path[i - 1], dx = path[i] - ax, dy = path[i + 1] - ay;
    const sq = dx * dx + dy * dy;
    const t = sq ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / sq)) : 0;
    if ((ax + t * dx - x) ** 2 + (ay + t * dy - y) ** 2 <= tolerance ** 2) return true;
  }
  return false;
}
