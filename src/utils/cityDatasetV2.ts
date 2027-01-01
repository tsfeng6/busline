import { ROUTE_NOTE_LIMIT } from './textLimits';
import type { BusLine } from '../types';
import {
  isDirectionId,
  isPlatformId,
  isRouteId,
  isStationId,
  type DirectionId,
  type PlatformId,
  type RouteId,
  type StationId,
} from './buslineIds';
import { cityDataKey, type CityDataset } from './cityDataset';
import { normalizeRouteDepartures } from './routeDepartures';
import { normalizeServiceCalendar, type ServiceCalendar } from './routeServiceCalendar';
import { normalizeBusCategory, normalizeStopMode, type BusCategory, type StopMode } from './routeTags';

export const CITY_DATA_V2_SCHEMA = 2;
export const CITY_V2_BR_STORAGE = 'city-v2-br';

export type StopType = 'standard' | 'timed' | 'hail';

export const STOP_TYPES: readonly StopType[] = ['standard', 'timed', 'hail'] as const;

export const STOP_TYPE_LABELS: Record<StopType, string> = {
  standard: '标准站',
  timed: '限时站',
  hail: '招呼站',
};

const STOP_TYPE_ALIASES: Record<string, StopType> = {
  standard: 'standard',
  标准站: 'standard',
  普通站: 'standard',
  timed: 'timed',
  限时站: 'timed',
  hail: 'hail',
  招呼站: 'hail',
};

export function normalizeStopType(value: unknown): StopType | undefined {
  if (typeof value !== 'string') return undefined;
  return STOP_TYPE_ALIASES[value.trim()];
}

export function normalizeTimedNote(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > 60) throw new Error('限时站说明最多 60 字。');
  return trimmed;
}

export type DirectionRoleV2 = 'outbound' | 'inbound' | 'loop' | 'branch' | 'short';
const DIRECTION_ROLES = new Set<DirectionRoleV2>(['outbound', 'inbound', 'loop', 'branch', 'short']);

export interface StationV2 {
  stationId: StationId;
  name: string;
  stopType: StopType;
  timedNote?: string;
  platformIds: PlatformId[];
}

export interface PlatformV2 {
  platformId: PlatformId;
  stationId: StationId;
  location: [number, number];
  side?: string;
  stopType?: StopType;
  timedNote?: string;
}

export interface DirectionStopRefV2 {
  seq: number;
  platformId: PlatformId;
  stopType?: StopType;
  timedNote?: string;
}

export interface DirectionScheduleV2 {
  stime?: string;
  etime?: string;
  description?: string;
  departures?: string[];
  serviceCalendar?: ServiceCalendar;
  dataVersion?: number;
}

export interface DirectionV2 {
  directionId: DirectionId;
  directionNote?: string;
  role: DirectionRoleV2;
  label?: string;
  startPlatformId?: PlatformId;
  endPlatformId?: PlatformId;
  stopRefs: DirectionStopRefV2[];
  path: [number, number][];
  schedule?: DirectionScheduleV2;
  suspended?: boolean;
  source: 'map_base' | 'community';
  sourceQueries?: string[];
  legacyIds?: string[];
}

export interface RouteV2 {
  routeId: RouteId;
  name: string;
  city: string;
  busCategory?: BusCategory;
  stopMode?: StopMode;
  routeNote?: string;
  directions: DirectionV2[];
}

export interface CityDatasetV2 {
  schemaVersion: 2;
  city: string;
  scope: 'city';
  capturedAt: string;
  retrievalComplete: boolean;
  coverage: 'observed';
  filtered: boolean;
  stations: StationV2[];
  platforms: PlatformV2[];
  routes: RouteV2[];
}

export interface CityV2BrManifest {
  storage: typeof CITY_V2_BR_STORAGE;
  schemaVersion: 2;
  snapshotId: string;
  city: string;
  capturedAt: string;
  retrievalComplete: boolean;
  filtered: boolean;
  stats: {
    routes: number;
    directions: number;
    stations: number;
    platforms: number;
  };
  file: string;
  sha256: string;
  bytes: number;
  rawBytes: number;
}

const text = (value: unknown, max = 200): string => (typeof value === 'string' ? value.trim().slice(0, max) : '');

function normalizePoint(point: unknown): [number, number] {
  const lng = Array.isArray(point) ? point[0] : (point as { lng?: unknown } | null)?.lng;
  const lat = Array.isArray(point) ? point[1] : (point as { lat?: unknown } | null)?.lat;
  if (typeof lng !== 'number' || typeof lat !== 'number'
    || !Number.isFinite(lng) || !Number.isFinite(lat)
    || Math.abs(lng) > 180 || Math.abs(lat) > 90) {
    throw new Error('v2 线路或站台坐标无效。');
  }
  return [lng, lat];
}

export function isCityV2BrManifest(value: unknown): value is CityV2BrManifest {
  if (!value || typeof value !== 'object') return false;
  const m = value as Partial<CityV2BrManifest>;
  return m.storage === CITY_V2_BR_STORAGE
    && m.schemaVersion === 2
    && typeof m.snapshotId === 'string'
    && typeof m.city === 'string'
    && typeof m.file === 'string'
    && /^v2\/[a-f0-9]{64}\.json\.br$/.test(m.file)
    && typeof m.sha256 === 'string'
    && /^[a-f0-9]{64}$/.test(m.sha256);
}

/** Validate and normalize a v2 city dataset, enforcing referential integrity across stations, platforms, routes, and directions. */
export function normalizeCityDatasetV2(input: unknown): CityDatasetV2 {
  if (!input || typeof input !== 'object') throw new Error('v2 城市快照格式无效。');
  const raw = input as Record<string, unknown>;
  if (raw.schemaVersion !== CITY_DATA_V2_SCHEMA
    || raw.scope !== 'city'
    || raw.coverage !== 'observed'
    || typeof raw.filtered !== 'boolean'
    || typeof raw.retrievalComplete !== 'boolean') {
    throw new Error('v2 城市快照头部字段无效。');
  }
  const city = typeof raw.city === 'string' ? raw.city.trim() : '';
  cityDataKey(city);
  if (typeof raw.capturedAt !== 'string' || !Number.isFinite(Date.parse(raw.capturedAt))) {
    throw new Error('v2 快照时间无效。');
  }
  if (!Array.isArray(raw.stations) || !Array.isArray(raw.platforms) || !Array.isArray(raw.routes)) {
    throw new Error('v2 城市快照缺少 stations / platforms / routes 数组。');
  }
  if (!raw.routes.length || raw.routes.length > 10000 || raw.platforms.length > 100000 || raw.stations.length > 100000) {
    throw new Error('v2 城市快照规模无效。');
  }

  const stationMap = new Map<StationId, StationV2>();
  for (const item of raw.stations as Record<string, unknown>[]) {
    if (!isStationId(item?.stationId)) throw new Error(`站群 ID 无效：${String(item?.stationId)}`);
    if (stationMap.has(item.stationId)) throw new Error(`重复的站群 ID：${item.stationId}`);
    const name = text(item.name);
    if (!name) throw new Error(`站群缺少名称：${item.stationId}`);
    const stopType = item.stopType === undefined ? 'standard' : normalizeStopType(item.stopType);
    if (!stopType) throw new Error(`站群类型无效：${String(item.stopType)}`);
    const timedNote = normalizeTimedNote(item.timedNote);
    const platformIds = Array.isArray(item.platformIds) ? item.platformIds : [];
    const uniquePlatforms: PlatformId[] = [];
    const seen = new Set<PlatformId>();
    for (const pid of platformIds) {
      if (!isPlatformId(pid)) throw new Error(`站群包含无效站台 ID：${String(pid)}`);
      if (!seen.has(pid)) {
        seen.add(pid);
        uniquePlatforms.push(pid);
      }
    }
    stationMap.set(item.stationId, {
      stationId: item.stationId,
      name,
      stopType,
      ...(timedNote ? { timedNote } : {}),
      platformIds: uniquePlatforms,
    });
  }

  const platformMap = new Map<PlatformId, PlatformV2>();
  for (const item of raw.platforms as Record<string, unknown>[]) {
    if (!isPlatformId(item?.platformId)) throw new Error(`站台 ID 无效：${String(item?.platformId)}`);
    if (platformMap.has(item.platformId)) throw new Error(`重复的站台 ID：${item.platformId}`);
    if (!isStationId(item.stationId) || !stationMap.has(item.stationId)) {
      throw new Error(`站台引用了不存在的站群 ID：${String(item.stationId)}`);
    }
    const location = normalizePoint(item.location);
    const side = text(item.side, 40);
    const stopType = item.stopType === undefined ? undefined : normalizeStopType(item.stopType);
    if (item.stopType !== undefined && !stopType) throw new Error(`站台类型无效：${String(item.stopType)}`);
    const timedNote = normalizeTimedNote(item.timedNote);
    platformMap.set(item.platformId, {
      platformId: item.platformId,
      stationId: item.stationId,
      location,
      ...(side ? { side } : {}),
      ...(stopType ? { stopType } : {}),
      ...(timedNote ? { timedNote } : {}),
    });
  }

  for (const station of stationMap.values()) {
    for (const pid of station.platformIds) {
      const platform = platformMap.get(pid);
      if (!platform || platform.stationId !== station.stationId) {
        throw new Error(`站群 ${station.stationId} 与站台 ${pid} 归属不一致。`);
      }
    }
  }

  const routeIds = new Set<RouteId>();
  const directionIds = new Set<DirectionId>();
  const routes: RouteV2[] = [];

  for (const item of raw.routes as Record<string, unknown>[]) {
    if (!isRouteId(item?.routeId)) throw new Error(`线路 ID 无效：${String(item?.routeId)}`);
    if (routeIds.has(item.routeId)) throw new Error(`重复的线路 ID：${item.routeId}`);
    routeIds.add(item.routeId);
    const name = text(item.name);
    if (!name) throw new Error(`线路缺少名称：${item.routeId}`);
    const routeCity = text(item.city) || city;
    if (cityDataKey(routeCity) !== cityDataKey(city)) {
      throw new Error(`v2 快照混入其他城市线路：${routeCity}`);
    }
    const routeNote = typeof item.routeNote === 'string' ? item.routeNote.trim() : '';
    if (routeNote.length > ROUTE_NOTE_LIMIT) throw new Error(`线路备注最多 ${ROUTE_NOTE_LIMIT} 字。`);
    const busCategory = normalizeBusCategory(item.busCategory);
    const stopMode = normalizeStopMode(item.stopMode);
    if (item.busCategory !== undefined && item.busCategory !== '' && !busCategory) throw new Error('巴士类别无效。');
    if (item.stopMode !== undefined && item.stopMode !== '' && !stopMode) throw new Error('停靠方式类别无效。');
    if (!Array.isArray(item.directions) || !item.directions.length) {
      throw new Error(`线路缺少方向子实体：${item.routeId}`);
    }

    const directions: DirectionV2[] = [];
    for (const dir of item.directions as Record<string, unknown>[]) {
      if (!isDirectionId(dir?.directionId)) throw new Error(`方向 ID 无效：${String(dir?.directionId)}`);
      if (directionIds.has(dir.directionId)) throw new Error(`重复的方向 ID：${dir.directionId}`);
      directionIds.add(dir.directionId);
      const role = DIRECTION_ROLES.has(dir.role as DirectionRoleV2) ? (dir.role as DirectionRoleV2) : 'outbound';
      if (!Array.isArray(dir.path) || dir.path.length < 2 || dir.path.length > 50000) {
        throw new Error(`方向轨迹无效：${dir.directionId}`);
      }
      const path = dir.path.map(normalizePoint);
      const rawRefs = Array.isArray(dir.stopRefs) ? (dir.stopRefs as Record<string, unknown>[]) : [];
      const stopRefs: DirectionStopRefV2[] = rawRefs.slice(0, 5000).map((ref, idx) => {
        if (!isPlatformId(ref?.platformId) || !platformMap.has(ref.platformId)) {
          throw new Error(`方向 ${dir.directionId} 引用了不存在的站台 ID：${String(ref?.platformId)}`);
        }
        const stopType = ref.stopType === undefined ? undefined : normalizeStopType(ref.stopType);
        if (ref.stopType !== undefined && !stopType) throw new Error(`方向停靠站类型无效：${String(ref.stopType)}`);
        const timedNote = normalizeTimedNote(ref.timedNote);
        return {
          seq: Number.isInteger(ref.seq) && (ref.seq as number) > 0 ? (ref.seq as number) : idx + 1,
          platformId: ref.platformId,
          ...(stopType ? { stopType } : {}),
          ...(timedNote ? { timedNote } : {}),
        };
      });

      const startPlatformId = isPlatformId(dir.startPlatformId) && platformMap.has(dir.startPlatformId)
        ? dir.startPlatformId : stopRefs[0]?.platformId;
      const endPlatformId = isPlatformId(dir.endPlatformId) && platformMap.has(dir.endPlatformId)
        ? dir.endPlatformId : stopRefs.at(-1)?.platformId;

      let schedule: DirectionScheduleV2 | undefined;
      if (dir.schedule && typeof dir.schedule === 'object') {
        const sc = dir.schedule as Record<string, unknown>;
        const serviceCalendar = normalizeServiceCalendar(sc.serviceCalendar);
        if (sc.serviceCalendar !== undefined && !serviceCalendar) throw new Error('分日期运营计划无效。');
        const departures = normalizeRouteDepartures(sc.departures);
        const stime = text(sc.stime, 20);
        const etime = text(sc.etime, 20);
        const description = text(sc.description, 4000);
        const dataVersion = Number.isInteger(sc.dataVersion) ? (sc.dataVersion as number) : undefined;
        if (serviceCalendar || departures.length || stime || etime || description || dataVersion !== undefined) {
          schedule = {
            ...(serviceCalendar ? { serviceCalendar } : departures.length ? { departures } : {
              ...(stime ? { stime } : {}),
              ...(etime ? { etime } : {}),
              ...(description ? { description } : {}),
            }),
            ...(dataVersion !== undefined ? { dataVersion } : {}),
          };
        }
      }

      const source = dir.source === 'community' ? 'community' : 'map_base';
      const directionNote = typeof dir.directionNote === 'string' ? dir.directionNote.trim() : '';
      if (directionNote.length > ROUTE_NOTE_LIMIT) throw Error(`方向备注最多 ${ROUTE_NOTE_LIMIT} 字。`);
      const label = text(dir.label, 120);
      const sourceQueries = Array.isArray(dir.sourceQueries)
        ? [...new Set<string>(dir.sourceQueries.map(q => text(q)).filter(Boolean))].slice(0, 200)
        : undefined;
      const legacyIds = Array.isArray(dir.legacyIds)
        ? [...new Set<string>(dir.legacyIds.map(id => text(id)).filter(Boolean))].slice(0, 20)
        : undefined;

      directions.push({
        directionId: dir.directionId,
        ...(directionNote ? { directionNote } : {}),
        role,
        ...(label ? { label } : {}),
        ...(startPlatformId ? { startPlatformId } : {}),
        ...(endPlatformId ? { endPlatformId } : {}),
        stopRefs,
        path,
        ...(schedule ? { schedule } : {}),
        ...(dir.suspended === true ? { suspended: true } : {}),
        source,
        ...(sourceQueries?.length ? { sourceQueries } : {}),
        ...(legacyIds?.length ? { legacyIds } : {}),
      });
    }

    routes.push({
      routeId: item.routeId,
      name,
      city: routeCity,
      ...(busCategory ? { busCategory } : {}),
      ...(stopMode ? { stopMode } : {}),
      ...(routeNote ? { routeNote } : {}),
      directions,
    });
  }

  return {
    schemaVersion: 2,
    city,
    scope: 'city',
    capturedAt: new Date(raw.capturedAt).toISOString(),
    retrievalComplete: raw.retrievalComplete,
    coverage: 'observed',
    filtered: raw.filtered,
    stations: [...stationMap.values()],
    platforms: [...platformMap.values()],
    routes,
  };
}

/** Resolve effective stop type (direction override > platform override > station default). */
export function resolveStopType(
  station: StationV2,
  platform?: PlatformV2,
  ref?: DirectionStopRefV2,
): { stopType: StopType; timedNote?: string } {
  const stopType = ref?.stopType ?? platform?.stopType ?? station.stopType;
  const timedNote = ref?.timedNote ?? platform?.timedNote ?? station.timedNote;
  return { stopType, ...(timedNote ? { timedNote } : {}) };
}

/** Verify checksum, Brotli-decompress, and validate a `city-v2-br` payload. */
export async function readCityV2BrPayload(
  manifest: CityV2BrManifest,
  readBytes: (path: string) => Promise<Uint8Array>,
  decompress: (data: Uint8Array) => Uint8Array | Promise<Uint8Array>,
  digest: (data: Uint8Array) => string | Promise<string>,
): Promise<CityDatasetV2> {
  if (!isCityV2BrManifest(manifest)) throw new Error('v2 Brotli 清单无效。');
  const bytes = await readBytes(manifest.file);
  if (bytes.byteLength !== manifest.bytes || await digest(bytes) !== manifest.sha256) {
    throw new Error('v2 Brotli 分片校验失败。');
  }
  const raw = await decompress(bytes);
  const textContent = new TextDecoder().decode(raw);
  return normalizeCityDatasetV2(JSON.parse(textContent));
}

/** Project a v2 city dataset into the legacy v1 BusLine/CityDataset shape for gradual reader migration and parity checks. */
export function v2ToLegacyCityDataset(data: CityDatasetV2): CityDataset {
  const stationById = new Map(data.stations.map(s => [s.stationId, s]));
  const platformById = new Map(data.platforms.map(p => [p.platformId, p]));
  const lines: BusLine[] = [];
  const stopLines = new Map<PlatformId, Set<string>>();

  for (const route of data.routes) {
    for (const dir of route.directions) {
      const via_stops = dir.stopRefs
        .map(ref => {
          const platform = platformById.get(ref.platformId);
          const station = platform ? stationById.get(platform.stationId) : undefined;
          if (!platform || !station) return null;
          let set = stopLines.get(platform.platformId);
          if (!set) {
            set = new Set<string>();
            stopLines.set(platform.platformId, set);
          }
          set.add(route.name);
          const resolved = resolveStopType(station, platform, ref);
          return {
            id: platform.platformId,
            name: station.name,
            location: { lng: platform.location[0], lat: platform.location[1] },
            ...(resolved.stopType !== 'standard' ? { stopType: resolved.stopType } : {}),
            ...(resolved.timedNote ? { timedNote: resolved.timedNote } : {}),
          };
        })
        .filter((s): s is NonNullable<typeof s> => s !== null);

      const startPlatform = dir.startPlatformId ? platformById.get(dir.startPlatformId) : undefined;
      const endPlatform = dir.endPlatformId ? platformById.get(dir.endPlatformId) : undefined;
      const startName = (startPlatform && stationById.get(startPlatform.stationId)?.name) ?? via_stops[0]?.name ?? '';
      const endName = (endPlatform && stationById.get(endPlatform.stationId)?.name) ?? via_stops.at(-1)?.name ?? '';

      lines.push({
        id: dir.directionId,
        v2RouteId: route.routeId,
        name: route.name,
        city: route.city,
        stops: [],
        path: dir.path,
        via_stops,
        start_stop: startName,
        end_stop: endName,
        ...(dir.directionNote ? { directionNote: dir.directionNote } : {}),
        ...(route.routeNote ? { routeNote: route.routeNote } : {}),
        ...(route.busCategory ? { busCategory: route.busCategory } : {}),
        ...(route.stopMode ? { stopMode: route.stopMode } : {}),
        ...(dir.schedule?.serviceCalendar
          ? { serviceCalendar: dir.schedule.serviceCalendar }
          : dir.schedule?.departures?.length
            ? { departures: dir.schedule.departures }
            : {
              stime: dir.schedule?.stime ?? '',
              etime: dir.schedule?.etime ?? '',
              scheduleDescription: dir.schedule?.description ?? '',
            }),
        ...(dir.schedule?.dataVersion !== undefined ? { scheduleDataVersion: dir.schedule.dataVersion } : {}),
        ...(dir.source === 'community' ? { communityAdded: true } : {}),
        ...(dir.suspended ? { suspended: true } : {}),
        sourceQueries: dir.sourceQueries ?? [],
      });
    }
  }

  const stops: CityDataset['stops'] = [];
  for (const platform of data.platforms) {
    const station = stationById.get(platform.stationId);
    if (!station) continue;
    const names = stopLines.get(platform.platformId);
    const resolved = resolveStopType(station, platform);
    stops.push({
      id: platform.platformId,
      name: station.name,
      address: names ? [...names].join('；') : '',
      location: { lng: platform.location[0], lat: platform.location[1] },
      ...(resolved.stopType !== 'standard' ? { stopType: resolved.stopType } : {}),
      ...(resolved.timedNote ? { timedNote: resolved.timedNote } : {}),
    });
  }

  return {
    schemaVersion: 1,
    city: data.city,
    scope: 'city',
    capturedAt: data.capturedAt,
    retrievalComplete: data.retrievalComplete,
    coverage: 'observed',
    filtered: data.filtered,
    lines,
    stops,
  };
}
