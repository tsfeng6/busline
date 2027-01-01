import { isDirectionId } from '../utils/buslineIds';
import { stopTagKey } from '../utils/stopTags';
import { normalizeRouteDepartures } from '../utils/routeDepartures';
import { createHash } from 'node:crypto';
import { readFile, readlink, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { readNodeCityBvpkPart } from '../../scripts/city-bvpk-files';
import { isCityV2BrManifest } from '../utils/cityDatasetV2';
import { readNodeCityV2BrFast } from './nodeCityV2';
import { cityBvpkManifest } from '../utils/cityBvpk';
import { cityDataKey, normalizeCityDataset } from '../utils/cityDataset';
import { decodeCityPart, isCityParts, validateCityPart } from '../utils/cityStorage';
import { lineBaseIdentity, routeFamilyIdentity } from '../utils/lineIdentity';
import { distanceMeters, type Point } from '../utils/localTransit';
import { stationGroupRadius, stopNameKey } from '../utils/stopIdentity';
import { stationStopMatches, type StationToRename } from '../utils/stationRename';
import { formatOperatingTime } from '../utils/operatingHours';
import type { BusLine } from '../types';

export type ChangeField = 'name' | 'geometry' | 'stops' | 'schedule' | 'status' | 'routeNote' | 'directionNote' | 'routeTags';
const fields: ChangeField[] = ['name', 'geometry', 'stops', 'schedule', 'status', 'routeNote', 'directionNote', 'routeTags'];
type Fingerprints = Record<Exclude<ChangeField, 'routeNote' | 'directionNote' | 'routeTags'>, string> & { routeNote?: string; directionNote?: string; routeTags?: string };
type IndexedLine = { id: string; name: string; suspended: boolean; hashes?: Fingerprints; part: number; index: number; target: string };
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const coordinate = (value: number) => Math.round(value * 1e6);
const time = (value?: string) => formatOperatingTime(value) || (value || '').trim();
const key = (name: string) => name.normalize('NFKC').replace(/\s+/g, '').toLowerCase();

export function fingerprints(line: BusLine): Fingerprints {
  return {
    name: hash(key(line.name)),
    geometry: hash(line.path.map(([lng, lat]) => [coordinate(lng), coordinate(lat)])),
    stops: hash((line.via_stops ?? []).map(stop => {
      const tag = stopTagKey(stop);
      // Preserve the existing fingerprint of standard stops.
      return [key(stop.name || ''), coordinate(stop.location.lng), coordinate(stop.location.lat), ...(tag ? [tag] : [])];
    })),
    schedule: hash([time(line.stime), time(line.etime), (line.scheduleDescription || '').trim(), ...(line.departures?.length ? [line.departures] : []), ...(line.serviceCalendar ? [line.serviceCalendar] : [])]),
    status: hash(line.suspended === true),
    // Keep existing baseline hashes stable for routes without a public note or tags.
    ...(line.directionNote ? { directionNote: hash(line.directionNote) } : {}),
    ...(line.routeNote ? { routeNote: hash(line.routeNote) } : {}),
    ...(line.busCategory || line.stopMode ? { routeTags: hash([line.busCategory || '', line.stopMode || '']) } : {}),
  };
}

export function lineHash(line: BusLine) {
  return hash(fingerprints(line));
}

export function compareLine(base: BusLine, line: BusLine, target: string, action?: 'delete'): RouteDelta {
  if (action === 'delete') return { kind: 'deleted', name: base.name, fields: ['status'], target, before: lineHash(base) };
  const next = fingerprints(line), current = fingerprints(base);
  const changed = fields.filter(field => next[field] !== current[field]);
  return { kind: changed.length ? 'modified' : 'unchanged', name: line.name, fields: changed, target, before: lineHash(base) };
}

export function normalizeProposedRoute(city: string, value: unknown) {
  const line = value as BusLine;
  if (!line || typeof line.name !== 'string' || !line.name.trim() || !Array.isArray(line.via_stops) || line.via_stops.length < 2
    || line.via_stops.length > 5000 || line.via_stops.some(stop => !stop?.name?.trim?.())) throw Error('请填写线路名称并至少添加两个有名称的站点。');
  if (line.departures !== undefined && (!Array.isArray(line.departures)
    || !line.departures.length || line.departures.some(departure => !normalizeRouteDepartures([departure]).length))) {
    throw Error('请填写有效的定班车发车时间。');
  }
  return normalizeCityDataset({
    schemaVersion: 1, scope: 'city', coverage: 'observed', filtered: false, retrievalComplete: false,
    capturedAt: new Date().toISOString(), city, lines: [{ ...line, isUserSubmitted: false, communityAdded: false }], stops: line.via_stops,
  }).lines[0];
}

type Catalog = {
  city: string;
  revision: string;
  hasHashes: boolean;
  byId: Map<string, IndexedLine[]>;
  byName: Map<string, IndexedLine[]>;
  byTarget: Map<string, IndexedLine>;
  byBaseName: Map<string, IndexedLine[]>;
  readPart: (part: number) => Promise<{ lines: BusLine[] }>;
};
export type RouteDelta = {
  kind: 'new' | 'modified' | 'deleted' | 'unchanged' | 'ambiguous';
  name: string;
  fields: ChangeField[];
  target?: string;
  before?: string;
};

type OverviewCity = { city: string; bounds?: [number, number, number, number] };

function pathBounds(path: [number, number][] | undefined): [number, number, number, number] | null {
  if (!path?.length) return null;
  let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
  for (const [lng, lat] of path) {
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    if (lng < minLng) minLng = lng;
    if (lat < minLat) minLat = lat;
    if (lng > maxLng) maxLng = lng;
    if (lat > maxLat) maxLat = lat;
  }
  return Number.isFinite(minLng) ? [minLng, minLat, maxLng, maxLat] : null;
}

export class RouteEditBaseline {
  private catalogs = new Map<string, Promise<Catalog>>();
  private partCache = new Map<string, Promise<{ lines: BusLine[] }>>();
  private overviewCache?: { key: string; cities: OverviewCity[] };

  constructor(private root: string) {}

  private cachedReadPart(cacheKey: string, part: number, loader: () => Promise<{ lines: BusLine[] }>): Promise<{ lines: BusLine[] }> {
    const pKey = `${cacheKey}:${part}`;
    const existing = this.partCache.get(pKey);
    if (existing) {
      this.partCache.delete(pKey);
      this.partCache.set(pKey, existing);
      return existing;
    }
    const work = loader();
    this.partCache.set(pKey, work);
    void work.catch(() => { if (this.partCache.get(pKey) === work) this.partCache.delete(pKey); });
    while (this.partCache.size > 48) this.partCache.delete(this.partCache.keys().next().value!);
    return work;
  }

  private async overviewCities(): Promise<OverviewCity[]> {
    const release = await readlink(join(this.root, 'current'));
    const file = join(this.root, release, 'city-data/v2/overview-map.json');
    const info = await stat(file);
    const key = `${release}:${Math.trunc(info.mtimeMs)}:${info.size}`;
    if (this.overviewCache?.key === key) return this.overviewCache.cities;
    const data = JSON.parse(await readFile(file, 'utf8')) as { cities?: OverviewCity[] };
    if (!Array.isArray(data.cities)) throw Error('城市目录暂不可用。');
    this.overviewCache = { key, cities: data.cities };
    return data.cities;
  }

  async stationRoutes(station: StationToRename) {
    const cities = new Set([station.city]);
    const [lng, lat] = station.location;
    for (const { city, bounds } of await this.overviewCities()) {
      if (!bounds || bounds.length !== 4) continue;
      const closest: Point = [Math.max(bounds[0], Math.min(lng, bounds[2])), Math.max(bounds[1], Math.min(lat, bounds[3]))];
      if (distanceMeters(closest, station.location) <= stationGroupRadius) cities.add(cityDataKey(city));
    }
    const matched: { city: string; revision: string; lines: { target: string; line: BusLine; indices: number[] }[] }[] = [];
    const name = stopNameKey(station.name);
    for (const city of [...cities].sort()) {
      const catalog = await this.get(city, { needHashes: false });
      const lines: typeof matched[number]['lines'] = [];
      let part = -1;
      let data: { lines: BusLine[] } | undefined;
      for (const entry of catalog.byTarget.values()) {
        if (entry.part !== part) { part = entry.part; data = await catalog.readPart(part); }
        const line = data!.lines[entry.index];
        const indices: number[] = [];
        line.via_stops?.forEach((stop, index) => {
          if (stationStopMatches(stop, name, station.location)) indices.push(index);
        });
        if (indices.length) lines.push({ line, target: entry.target, indices });
      }
      if (lines.length) matched.push({ city, revision: catalog.revision, lines });
    }
    return matched;
  }

  async get(city: string, options?: { needHashes?: boolean }) {
    const needHashes = options?.needHashes !== false;
    const cityKey = cityDataKey(city);
    const release = await readlink(join(this.root, 'current'));
    const path = join(this.root, release, 'city-data/v2', cityKey);
    const latestStat = await stat(join(path, 'latest.json')).catch(() => null);
    const stamp = latestStat ? `${Math.trunc(latestStat.mtimeMs)}:${latestStat.size}` : 'missing';
    const baseKey = `${release}:${cityKey}:${stamp}`;
    const fullKey = `${baseKey}:full`;
    const lightKey = `${baseKey}:light`;
    const fullCached = this.catalogs.get(fullKey);
    if (fullCached) {
      this.catalogs.delete(fullKey);
      this.catalogs.set(fullKey, fullCached);
      return fullCached;
    }
    if (!needHashes) {
      const lightCached = this.catalogs.get(lightKey);
      if (lightCached) {
        this.catalogs.delete(lightKey);
        this.catalogs.set(lightKey, lightCached);
        return lightCached;
      }
    }
    const cacheKey = needHashes ? fullKey : lightKey;
    const work = this.index(city, path, baseKey, needHashes);
    this.catalogs.set(cacheKey, work);
    void work.catch(() => { if (this.catalogs.get(cacheKey) === work) this.catalogs.delete(cacheKey); });
    while (this.catalogs.size > 32) this.catalogs.delete(this.catalogs.keys().next().value!);
    return work;
  }

  private async index(city: string, path: string, baseKey: string, needHashes: boolean): Promise<Catalog> {
    const read = async (name: string) => JSON.parse(await readFile(join(path, name), 'utf8'));
    let active;
    try { active = await read('latest.json'); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      active = { city, lines: [] };
    }
    const manifest = cityBvpkManifest(active);
    const v2Br = isCityV2BrManifest(active) ? active : undefined;
    const legacy = isCityParts(active) ? active : undefined;
    const readPart = (part: number) => this.cachedReadPart(baseKey, part, async () => {
      if (v2Br) return readNodeCityV2BrFast(v2Br, name => readFile(join(path, name)));
      if (manifest) return readNodeCityBvpkPart(manifest.parts[part], name => readFile(join(path, name)));
      if (legacy) return decodeCityPart(await read(validateCityPart(legacy.parts[part])));
      return active as { lines: BusLine[] };
    });
    const byBaseName = new Map<string, IndexedLine[]>();
    const byId = new Map<string, IndexedLine[]>(), byName = new Map<string, IndexedLine[]>(), byTarget = new Map<string, IndexedLine>();
    const add = (map: Map<string, IndexedLine[]>, name: string, entry: IndexedLine) => {
      const list = map.get(name) ?? [];
      list.push(entry);
      map.set(name, list);
    };
    const partCount = manifest?.parts.length ?? legacy?.parts.length ?? 1;
    const loadedParts = await Promise.all(Array.from({ length: partCount }, (_, part) => readPart(part)));
    for (let part = 0; part < loadedParts.length; part++) {
      const { lines } = loadedParts[part];
      lines.forEach((line, index) => {
        const entry: IndexedLine = {
          part, index, id: line.id, name: line.name, suspended: line.suspended === true,
          hashes: needHashes ? fingerprints(line) : undefined,
          target: hash([line.id, line.name, part, index]),
        };
        if (line.id) add(byId, line.id, entry);
        add(byName, key(line.name), entry);
        add(byBaseName, lineBaseIdentity(line.name), entry);
        byTarget.set(entry.target, entry);
      });
    }
    return { city, revision: v2Br?.snapshotId ?? manifest?.snapshotId ?? hash(active), hasHashes: needHashes, byId, byName, byTarget, byBaseName, readPart };
  }

  findReturnedTarget(catalog: Catalog, target: string, before: string): string | undefined {
    if (catalog.byTarget.has(target)) return target;
    if (!before) return undefined;
    const candidates = [...catalog.byTarget.values()].filter(entry => entry.hashes && hash(entry.hashes) === before);
    return candidates.length === 1 ? candidates[0].target : undefined;
  }

  // A returned edit may have been reopened on a newer pending version. Publishing
  // it can change both the shard position and the original rejection fingerprint.
  // Only the draft flow may follow the stored direction ID across versions.
  returnedDraftTarget(catalog: Catalog, target: string, before: string, originalId: string,
    retry?: { id: string; base: unknown }) {
    if (catalog.byTarget.has(target) || !isDirectionId(originalId)) {
      return this.findReturnedTarget(catalog, target, before);
    }
    const matches = catalog.byId.get(originalId);
    if (matches?.length !== 1) return undefined;
    // writeItems checks this base against the live pool or published line.
    if (retry && (retry.id !== originalId || typeof retry.base !== 'string' || !retry.base)) return undefined;
    return matches[0].target;
  }

  findSubmittedTarget(catalog: Catalog, target: string, id: string, before: unknown): string | undefined {
    if (catalog.byTarget.has(target)) return target;
    // Shard positions are part of the target token. Recover only when the
    // direction ID and exact version the contributor edited both match.
    if (!id || typeof before !== 'string') return undefined;
    const candidates = catalog.byId.get(id) ?? [];
    return candidates.length === 1 && candidates[0].hashes && hash(candidates[0].hashes) === before
      ? candidates[0].target : undefined;
  }

  compare(catalog: Catalog, line: BusLine, target?: string, action?: 'delete', options?: { skipSuspended?: boolean }): RouteDelta {
    const named = catalog.byName.get(key(line.name)) ?? [];
    const identified = line.id ? catalog.byId.get(line.id) ?? [] : [];
    const same = identified.filter(value => key(value.name) === key(line.name));
    const candidates = target ? [catalog.byTarget.get(target)].filter(Boolean) as IndexedLine[]
      : same.length ? same : named;
    if (options?.skipSuspended && !target && !candidates.length && identified.length === 1 && identified[0].suspended) {
      const suspendedMatch = identified[0];
      return { kind: 'unchanged', name: suspendedMatch.name, fields: [], target: suspendedMatch.target, before: hash(suspendedMatch.hashes) };
    }
    if ((target && !candidates.length) || candidates.length > 1 || (!candidates.length && identified.length)) {
      return { kind: 'ambiguous', name: line.name, fields: [] };
    }
    const match = candidates[0];
    if (action === 'delete') {
      if (!target || !match) return { kind: 'ambiguous', name: line.name, fields: [] };
      return { kind: 'deleted', name: match.name, fields: ['status'], target: match.target, before: hash(match.hashes) };
    }
    if (!match) return { kind: 'new', name: line.name, fields: [] };
    if (options?.skipSuspended && match.suspended) {
      return { kind: 'unchanged', name: match.name, fields: [], target: match.target, before: hash(match.hashes) };
    }
    const next = fingerprints(line);
    const matchHashes = match.hashes!;
    const changed = fields.filter(field => next[field] !== matchHashes[field]);
    return { kind: changed.length ? 'modified' : 'unchanged', name: line.name, fields: changed,
      target: match.target, before: hash(matchHashes) };
  }

  private matchRoute(catalog: Catalog, id: string, name: string) {
    const named = catalog.byName.get(key(name)) ?? [];
    const identified = (catalog.byId.get(id) ?? []).filter(line => key(line.name) === key(name));
    const matches = identified.length ? identified : named;
    return matches.length === 1 ? { entry: matches[0], uniqueName: named.length === 1 } : null;
  }

  async directions(city: string, name: string) {
    const family = routeFamilyIdentity(name);
    const catalog = await this.get(city, { needHashes: false });
    return Promise.all((catalog.byBaseName.get(lineBaseIdentity(name)) ?? [])
      .filter(entry => routeFamilyIdentity(entry.name) === family)
      .map(async entry => {
        const line = (await catalog.readPart(entry.part)).lines[entry.index];
        return { id: line.id, name: line.name, city: line.city || city, stime: line.stime, etime: line.etime,
          fixedSchedule: Boolean(line.departures?.length || line.serviceCalendar?.mode === 'fixed'),
          datedSchedule: Boolean(line.serviceCalendar), startStop: line.start_stop || line.via_stops?.[0]?.name, endStop: line.end_stop || line.via_stops?.at(-1)?.name,
          suspended: Boolean(line.suspended),
          ...(line.busCategory ? { busCategory: line.busCategory } : {}),
          ...(line.stopMode ? { stopMode: line.stopMode } : {}) };
      }));
  }

  async publishedDirection(catalog: Catalog, id: string, name: string) {
    const match = this.matchRoute(catalog, id, name);
    if (!match) return null;
    const { part, index } = match.entry;
    return { line: (await catalog.readPart(part)).lines[index], uniqueName: match.uniqueName };
  }

  async route(catalog: Catalog, id: string, name: string) {
    const match = this.matchRoute(catalog, id, name);
    if (!match) return null;
    const { part, index, target } = match.entry;
    const partCache = new Map<number, { lines: BusLine[] }>();
    const read = async (partIndex: number) => {
      let loaded = partCache.get(partIndex);
      if (!loaded) {
        loaded = await catalog.readPart(partIndex);
        partCache.set(partIndex, loaded);
      }
      return loaded;
    };
    const line = (await read(part)).lines[index];
    const baseName = lineBaseIdentity(line.name);
    const sameBase = (catalog.byBaseName.get(baseName) ?? [])
      .filter(entry => entry.target !== target && routeFamilyIdentity(entry.name) === routeFamilyIdentity(line.name));
    const siblings: { line: BusLine; target: string; city?: string; revision?: string }[] = await Promise.all(
      sameBase.map(async entry => ({
        line: (await read(entry.part)).lines[entry.index],
        target: entry.target,
      })),
    );
    return { line, target, siblings: siblings.filter(s => s.line.v2RouteId === line.v2RouteId) };
  }
}
