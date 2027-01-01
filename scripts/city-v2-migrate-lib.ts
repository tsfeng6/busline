import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { brotliCompressSync, brotliDecompressSync, constants as zlibConstants } from 'node:zlib';
import {
  buslineIdFromDigest,
  isDirectionId,
  isRouteId,
  type BuslineIdPrefix,
  type DirectionId,
  type PlatformId,
  type RouteId,
  type StationId,
} from '../src/utils/buslineIds';
import { cityDataKey, type CityDataset } from '../src/utils/cityDataset';
import {
  CITY_V2_BR_STORAGE,
  isCityV2BrManifest,
  normalizeCityDatasetV2,
  normalizeStopType,
  normalizeTimedNote,
  type CityDatasetV2,
  type CityV2BrManifest,
  type DirectionRoleV2,
  type DirectionScheduleV2,
  type DirectionStopRefV2,
  type DirectionV2,
  type PlatformV2,
  type RouteV2,
  type StationV2,
} from '../src/utils/cityDatasetV2';
import { routeFamilyIdentity } from '../src/utils/lineIdentity';
import { fullContestRouteName } from '../src/utils/contestRouteName';
import { distanceMeters } from '../src/utils/localTransit';
import { stationGroupRadius, stopNameKey } from '../src/utils/stopIdentity';

export function deterministicBuslineId<P extends BuslineIdPrefix>(prefix: P, seed: string): `${P}_${string}` {
  const digest = createHash('sha256').update(seed).digest();
  return buslineIdFromDigest(prefix, digest);
}

const coordKey = (lng: number, lat: number) => `${Math.round(lng * 1e6)},${Math.round(lat * 1e6)}`;

interface RawPlatform {
  key: string;
  name: string;
  nameKey: string;
  location: [number, number];
}

function buildStationsAndPlatforms(cityKey: string, v1: CityDataset): {
  stations: StationV2[];
  platforms: PlatformV2[];
  platformIdByKey: Map<string, PlatformId>;
} {
  const rawPlatforms = new Map<string, RawPlatform>();

  const registerStop = (name: string, lng: number, lat: number) => {
    const cleanName = name.trim();
    if (!cleanName || !Number.isFinite(lng) || !Number.isFinite(lat)) return;
    const nk = stopNameKey(cleanName) || cleanName;
    const key = `${nk}\0${coordKey(lng, lat)}`;
    if (!rawPlatforms.has(key)) {
      rawPlatforms.set(key, { key, name: cleanName, nameKey: nk, location: [lng, lat] });
    }
  };

  for (const line of v1.lines) {
    for (const stop of line.via_stops ?? []) {
      if (stop?.name && stop?.location) {
        registerStop(stop.name, stop.location.lng, stop.location.lat);
      }
    }
  }
  if (!rawPlatforms.size) {
    for (const stop of v1.stops ?? []) {
      registerStop(stop.name, stop.location.lng, stop.location.lat);
    }
  }

  // Group physical platforms sharing the same normalized name within stationGroupRadius (500m) into one Station.
  const byNameKey = new Map<string, RawPlatform[]>();
  for (const p of rawPlatforms.values()) {
    const list = byNameKey.get(p.nameKey) ?? [];
    list.push(p);
    byNameKey.set(p.nameKey, list);
  }

  const stations: StationV2[] = [];
  const platforms: PlatformV2[] = [];
  const platformIdByKey = new Map<string, PlatformId>();
  const usedStationIds = new Set<StationId>();
  const usedPlatformIds = new Set<PlatformId>();

  const allocStationId = (seed: string): StationId => {
    let suffix = 0;
    for (;;) {
      const id = deterministicBuslineId('BLS', suffix ? `${seed}#${suffix}` : seed);
      if (!usedStationIds.has(id)) {
        usedStationIds.add(id);
        return id;
      }
      suffix++;
    }
  };

  const allocPlatformId = (seed: string): PlatformId => {
    let suffix = 0;
    for (;;) {
      const id = deterministicBuslineId('BLP', suffix ? `${seed}#${suffix}` : seed);
      if (!usedPlatformIds.has(id)) {
        usedPlatformIds.add(id);
        return id;
      }
      suffix++;
    }
  };

  for (const [nk, list] of byNameKey.entries()) {
    list.sort((a, b) => a.key.localeCompare(b.key));
    const visited = new Uint8Array(list.length);
    for (let i = 0; i < list.length; i++) {
      if (visited[i]) continue;
      const cluster: RawPlatform[] = [];
      const queue = [i];
      visited[i] = 1;
      while (queue.length) {
        const cur = queue.shift()!;
        cluster.push(list[cur]);
        for (let j = 0; j < list.length; j++) {
          if (visited[j]) continue;
          if (distanceMeters(list[cur].location, list[j].location) <= stationGroupRadius) {
            visited[j] = 1;
            queue.push(j);
          }
        }
      }
      cluster.sort((a, b) => a.key.localeCompare(b.key));
      const stationId = allocStationId(`station:${cityKey}:${nk}:${cluster[0].key}`);
      const platformIds: PlatformId[] = [];
      for (const item of cluster) {
        const platformId = allocPlatformId(`platform:${cityKey}:${item.key}`);
        platformIdByKey.set(item.key, platformId);
        platformIds.push(platformId);
        platforms.push({
          platformId,
          stationId,
          location: item.location,
        });
      }
      stations.push({
        stationId,
        name: cluster[0].name,
        stopType: 'standard',
        platformIds,
      });
    }
  }

  return { stations, platforms, platformIdByKey };
}

export function migrateCityV1ToV2(v1: CityDataset): CityDatasetV2 {
  const cityKey = cityDataKey(v1.city);
  const { stations, platforms, platformIdByKey } = buildStationsAndPlatforms(cityKey, v1);

  const grouped = new Map<string, { originalId?: RouteId; displayName: string; lines: CityDataset['lines'] }>();
  const priorIds = new Set(v1.lines.map(line => line.v2RouteId));
  for (const line of v1.lines) {
    const familyKey = routeFamilyIdentity(line.name) || line.name.trim().toUpperCase();
    // A legacy V2 family can share a display name with a regular service.
    // Retain its migrated identity across incremental repacks of existing directions.
    const regularId = line.v2RouteId && deterministicBuslineId('BLR', `route:${cityKey}:${familyKey}`);
    const originalId = isDirectionId(line.id) && isRouteId(line.v2RouteId) && line.v2RouteId.length === 20
      && regularId && priorIds.has(regularId) && line.v2RouteId !== regularId
      ? line.v2RouteId : undefined;
    const groupKey = originalId ? `${familyKey}\0${originalId}` : familyKey;
    const existing = grouped.get(groupKey);
    if (existing) {
      existing.lines.push(line);
    } else {
      const displayName = fullContestRouteName(line.name) || line.name.trim();
      grouped.set(groupKey, { originalId, displayName, lines: [line] });
    }
  }

  const usedRouteIds = new Set<RouteId>();
  const usedDirectionIds = new Set<DirectionId>();
  const routes: RouteV2[] = [];

  for (const [familyKey, group] of grouped.entries()) {
    let routeSuffix = 0;
    let routeId: RouteId;
    for (;;) {
      routeId = !routeSuffix && group.originalId ? group.originalId : deterministicBuslineId('BLR', routeSuffix ? `route:${cityKey}:${familyKey}#${routeSuffix}` : `route:${cityKey}:${familyKey}`);
      if (!usedRouteIds.has(routeId)) {
        usedRouteIds.add(routeId);
        break;
      }
      routeSuffix++;
    }

    let busCategory = undefined;
    let stopMode = undefined;
    let routeNote = undefined;
    for (const line of group.lines) {
      if (!busCategory && line.busCategory) busCategory = line.busCategory;
      if (!stopMode && line.stopMode) stopMode = line.stopMode;
      if (!routeNote && line.routeNote?.trim()) routeNote = line.routeNote.trim();
    }

    const directions: DirectionV2[] = [];
    let nonLoopIndex = 0;

    for (let idx = 0; idx < group.lines.length; idx++) {
      const line = group.lines[idx];
      const stopRefs: DirectionStopRefV2[] = [];
      for (const stop of line.via_stops ?? []) {
        if (!stop?.name || !stop?.location) continue;
        const cleanName = stop.name.trim();
        const nk = stopNameKey(cleanName) || cleanName;
        const pid = platformIdByKey.get(`${nk}\0${coordKey(stop.location.lng, stop.location.lat)}`);
        if (!pid) continue;
        const stopType = normalizeStopType(stop.stopType);
        const timedNote = normalizeTimedNote(stop.timedNote);
        stopRefs.push({
          seq: stopRefs.length + 1,
          platformId: pid,
          ...(stopType && stopType !== 'standard' ? { stopType } : {}),
          ...(timedNote ? { timedNote } : {}),
        });
      }

      const firstStopName = line.via_stops?.[0]?.name?.trim() || line.start_stop?.trim() || '';
      const lastStopName = line.via_stops?.at(-1)?.name?.trim() || line.end_stop?.trim() || '';
      const isLoop = Boolean(firstStopName && lastStopName && stopNameKey(firstStopName) === stopNameKey(lastStopName));
      let role: DirectionRoleV2;
      if (isLoop) {
        role = 'loop';
      } else {
        role = nonLoopIndex === 0 ? 'outbound' : nonLoopIndex === 1 ? 'inbound' : 'branch';
        nonLoopIndex++;
      }

      const pathStart = line.path[0] ? coordKey(line.path[0][0], line.path[0][1]) : '';
      const pathEnd = line.path.at(-1) ? coordKey(line.path.at(-1)![0], line.path.at(-1)![1]) : '';
      const dirSeedBase = `dir:${cityKey}:${familyKey}:${line.id || idx}:${firstStopName}->${lastStopName}:${pathStart}:${pathEnd}:${line.path.length}`;
      let directionId: DirectionId;
      if (isDirectionId(line.id) && !usedDirectionIds.has(line.id)) {
        directionId = line.id;
        usedDirectionIds.add(directionId);
      } else {
        let dirSuffix = 0;
        for (;;) {
          directionId = deterministicBuslineId('BLD', dirSuffix ? `${dirSeedBase}#${dirSuffix}` : dirSeedBase);
          if (!usedDirectionIds.has(directionId)) {
            usedDirectionIds.add(directionId);
            break;
          }
          dirSuffix++;
        }
      }

      const extractedTimes = (!line.stime || !line.etime) && line.scheduleDescription
        ? line.scheduleDescription.match(/(\d{1,2}:\d{2})\s*[-–—~至到]\s*(\d{1,2}:\d{2})/)
        : null;
      const stime = line.stime || extractedTimes?.[1] || '';
      const etime = line.etime || extractedTimes?.[2] || '';

      let schedule: DirectionScheduleV2 | undefined;
      if (line.serviceCalendar) {
        schedule = {
          serviceCalendar: line.serviceCalendar,
          ...(line.scheduleDataVersion !== undefined ? { dataVersion: line.scheduleDataVersion } : {}),
        };
      } else if (line.departures?.length) {
        schedule = {
          departures: line.departures,
          ...(line.scheduleDataVersion !== undefined ? { dataVersion: line.scheduleDataVersion } : {}),
        };
      } else if (stime || etime || line.scheduleDataVersion !== undefined) {
        schedule = {
          ...(stime ? { stime } : {}),
          ...(etime ? { etime } : {}),
          ...(line.scheduleDataVersion !== undefined ? { dataVersion: line.scheduleDataVersion } : {}),
        };
      }

      const label = firstStopName && lastStopName ? `${firstStopName} → ${lastStopName}` : undefined;
      directions.push({
        directionId,
        ...(line.directionNote?.trim() ? { directionNote: line.directionNote.trim() } : {}),
        role,
        ...(label ? { label } : {}),
        ...(stopRefs[0]?.platformId ? { startPlatformId: stopRefs[0].platformId } : {}),
        ...(stopRefs.at(-1)?.platformId ? { endPlatformId: stopRefs.at(-1)!.platformId } : {}),
        stopRefs,
        path: line.path,
        ...(schedule ? { schedule } : {}),
        ...(line.suspended === true ? { suspended: true } : {}),
        source: line.communityAdded === true ? 'community' : 'map_base',
        ...(line.sourceQueries?.length ? { sourceQueries: line.sourceQueries } : {}),
        ...(line.id ? { legacyIds: [line.id] } : {}),
      });
    }

    routes.push({
      routeId,
      name: group.displayName,
      city: v1.city.trim(),
      ...(busCategory ? { busCategory } : {}),
      ...(stopMode ? { stopMode } : {}),
      ...(routeNote ? { routeNote } : {}),
      directions,
    });
  }

  return normalizeCityDatasetV2({
    schemaVersion: 2,
    city: v1.city.trim(),
    scope: 'city',
    capturedAt: v1.capturedAt,
    retrievalComplete: v1.retrievalComplete,
    coverage: 'observed',
    filtered: v1.filtered,
    stations,
    platforms,
    routes,
  });
}

export interface MigrationParityReport {
  city: string;
  routes: number;
  directions: number;
  stations: number;
  platforms: number;
  v1Lines: number;
}

/** Strictly verify that zero directions, trajectory points, or stops were lost during v1 -> v2 migration. */
export function verifyMigrationParity(v1: CityDataset, v2: CityDatasetV2): MigrationParityReport {
  const stationById = new Map(v2.stations.map(s => [s.stationId, s]));
  const platformById = new Map(v2.platforms.map(p => [p.platformId, p]));
  const flatDirs: DirectionV2[] = [];
  for (const route of v2.routes) {
    for (const dir of route.directions) flatDirs.push(dir);
  }

  if (flatDirs.length !== v1.lines.length) {
    throw new Error(`迁移对账失败（${v1.city}）：v1 方向数 ${v1.lines.length} != v2 方向数 ${flatDirs.length}`);
  }

  // Match each v1 line by exact path + stop count + stop names signature
  const dirSignature = (path: [number, number][], stopNames: string[]) => {
    const first = path[0];
    const last = path.at(-1)!;
    const namesHash = createHash('sha256').update(stopNames.join('\0')).digest('hex').slice(0, 12);
    return `${path.length}:${coordKey(first[0], first[1])}:${coordKey(last[0], last[1])}:${stopNames.length}:${namesHash}`;
  };

  const buckets = new Map<string, DirectionV2[]>();
  for (const dir of flatDirs) {
    const stopNames: string[] = [];
    for (const ref of dir.stopRefs) {
      const platform = platformById.get(ref.platformId);
      const station = platform ? stationById.get(platform.stationId) : undefined;
      if (!platform || !station) {
        throw new Error(`迁移对账失败（${v1.city}）：方向 ${dir.directionId} 存在悬空站台引用 ${ref.platformId}`);
      }
      stopNames.push(stopNameKey(station.name));
    }
    const sig = dirSignature(dir.path, stopNames);
    const list = buckets.get(sig) ?? [];
    list.push(dir);
    buckets.set(sig, list);
  }

  for (const line of v1.lines) {
    const validStops = (line.via_stops ?? []).filter(s => s?.name?.trim() && Number.isFinite(s?.location?.lng) && Number.isFinite(s?.location?.lat));
    const sig = dirSignature(line.path, validStops.map(s => stopNameKey(s.name)));
    const list = buckets.get(sig);
    if (!list?.length) {
      throw new Error(`迁移对账失败（${v1.city}）：v1 线路「${line.name}」(${line.id}) 未在 v2 中找到完全匹配的方向`);
    }
    const matched = list.shift()!;
    for (let i = 0; i < validStops.length; i++) {
      const platform = platformById.get(matched.stopRefs[i].platformId)!;
      const station = stationById.get(platform.stationId)!;
      if (stopNameKey(station.name) !== stopNameKey(validStops[i].name)) {
        throw new Error(`迁移对账失败（${v1.city}）：线路「${line.name}」第 ${i + 1} 站站名不一致（${validStops[i].name} vs ${station.name}）`);
      }
      if (coordKey(platform.location[0], platform.location[1]) !== coordKey(validStops[i].location.lng, validStops[i].location.lat)) {
        throw new Error(`迁移对账失败（${v1.city}）：线路「${line.name}」第 ${i + 1} 站坐标不一致`);
      }
    }
  }

  return {
    city: v2.city,
    routes: v2.routes.length,
    directions: flatDirs.length,
    stations: v2.stations.length,
    platforms: v2.platforms.length,
    v1Lines: v1.lines.length,
  };
}

export function packCityV2Snapshot(
  dataset: CityDataset,
  prefix: string,
  snapshotId: string,
  quality = 6,
): { files: { path: string; content: Buffer }[]; manifest: CityV2BrManifest; directionIdByLegacyId: Map<string, DirectionId> } {
  const v2 = migrateCityV1ToV2(dataset);
  const directionIdByLegacyId = new Map<string, DirectionId>();
  for (const route of v2.routes) {
    for (const dir of route.directions) {
      for (const legacyId of dir.legacyIds ?? []) {
        directionIdByLegacyId.set(legacyId, dir.directionId);
      }
      delete dir.legacyIds;
      if (dir.schedule) {
        delete dir.schedule.description;
        if (!Object.keys(dir.schedule).length) delete dir.schedule;
      }
    }
  }
  const raw = Buffer.from(JSON.stringify(v2), 'utf-8');
  const compressed = brotliCompressSync(raw, {
    params: {
      [zlibConstants.BROTLI_PARAM_MODE]: zlibConstants.BROTLI_MODE_TEXT,
      [zlibConstants.BROTLI_PARAM_QUALITY]: quality,
      [zlibConstants.BROTLI_PARAM_SIZE_HINT]: raw.byteLength,
    },
  });
  const sha256 = createHash('sha256').update(compressed).digest('hex');
  const file = `v2/${sha256}.json.br`;
  const directions = v2.routes.reduce((sum, route) => sum + route.directions.length, 0);
  const manifest: CityV2BrManifest = {
    storage: CITY_V2_BR_STORAGE,
    schemaVersion: 2,
    snapshotId,
    city: v2.city,
    capturedAt: v2.capturedAt,
    retrievalComplete: v2.retrievalComplete,
    filtered: v2.filtered,
    stats: {
      routes: v2.routes.length,
      directions,
      stations: v2.stations.length,
      platforms: v2.platforms.length,
    },
    file,
    sha256,
    bytes: compressed.byteLength,
    rawBytes: raw.byteLength,
  };
  return {
    files: [{ path: `${prefix}/${file}`, content: compressed }],
    manifest,
    directionIdByLegacyId,
  };
}

export async function writeCityV2Brotli(
  cityDir: string,
  data: CityDatasetV2,
  options: { quality?: number; manifestName?: string } = {},
): Promise<CityV2BrManifest> {
  const normalized = normalizeCityDatasetV2(data);
  const raw = Buffer.from(JSON.stringify(normalized), 'utf-8');
  const compressed = brotliCompressSync(raw, {
    params: {
      [zlibConstants.BROTLI_PARAM_MODE]: zlibConstants.BROTLI_MODE_TEXT,
      [zlibConstants.BROTLI_PARAM_QUALITY]: options.quality ?? 11,
      [zlibConstants.BROTLI_PARAM_SIZE_HINT]: raw.byteLength,
    },
  });
  const sha256 = createHash('sha256').update(compressed).digest('hex');
  const file = `v2/${sha256}.json.br`;
  const snapshotId = `${new Date(normalized.capturedAt).toISOString().replace(/[:.]/g, '-')}-${sha256.slice(0, 12)}`;
  const directions = normalized.routes.reduce((sum, route) => sum + route.directions.length, 0);

  const manifest: CityV2BrManifest = {
    storage: CITY_V2_BR_STORAGE,
    schemaVersion: 2,
    snapshotId,
    city: normalized.city,
    capturedAt: normalized.capturedAt,
    retrievalComplete: normalized.retrievalComplete,
    filtered: normalized.filtered,
    stats: {
      routes: normalized.routes.length,
      directions,
      stations: normalized.stations.length,
      platforms: normalized.platforms.length,
    },
    file,
    sha256,
    bytes: compressed.byteLength,
    rawBytes: raw.byteLength,
  };

  await mkdir(join(cityDir, 'v2'), { recursive: true });
  await writeFile(join(cityDir, file), compressed);
  await writeFile(join(cityDir, options.manifestName ?? 'meta.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf-8');
  return manifest;
}

export async function readCityV2Brotli(cityDir: string, manifestName = 'meta.json'): Promise<{ manifest: CityV2BrManifest; data: CityDatasetV2 }> {
  const manifest = JSON.parse(await readFile(join(cityDir, manifestName), 'utf-8'));
  if (!isCityV2BrManifest(manifest)) {
    throw new Error(`无效的 v2 Brotli 城市清单：${join(cityDir, manifestName)}`);
  }
  const compressed = await readFile(join(cityDir, manifest.file));
  const actualHash = createHash('sha256').update(compressed).digest('hex');
  if (actualHash !== manifest.sha256) {
    throw new Error(`v2 Brotli 校验和不一致：${manifest.file}`);
  }
  const json = JSON.parse(brotliDecompressSync(compressed).toString('utf-8'));
  return { manifest, data: normalizeCityDatasetV2(json) };
}
