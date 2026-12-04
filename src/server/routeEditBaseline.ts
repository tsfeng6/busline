import { createHash } from 'node:crypto';
import { readFile, readlink, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { readNodeCityBvpkPart } from '../../scripts/city-bvpk-files';
import { cityBvpkManifest } from '../utils/cityBvpk';
import { cityDataKey, normalizeCityDataset } from '../utils/cityDataset';
import { decodeCityPart, isCityParts, validateCityPart } from '../utils/cityStorage';
import { lineBaseIdentity } from '../utils/lineIdentity';
import { formatOperatingTime } from '../utils/operatingHours';
import type { BusLine } from '../types';

export type ChangeField = 'name' | 'geometry' | 'stops' | 'schedule' | 'status';
const fields: ChangeField[] = ['name', 'geometry', 'stops', 'schedule', 'status'];
type Fingerprints = Record<ChangeField, string>;
type IndexedLine = { id: string; name: string; hashes: Fingerprints; part: number; index: number; target: string };
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const coordinate = (value: number) => Math.round(value * 1e6);
const time = (value?: string) => formatOperatingTime(value) || (value || '').trim();
const key = (name: string) => name.normalize('NFKC').replace(/\s+/g, '').toLowerCase();

export function fingerprints(line: BusLine): Fingerprints {
  return {
    name: hash(key(line.name)),
    geometry: hash(line.path.map(([lng, lat]) => [coordinate(lng), coordinate(lat)])),
    stops: hash((line.via_stops ?? []).map(stop => [key(stop.name || ''), coordinate(stop.location.lng), coordinate(stop.location.lat)])),
    schedule: hash([time(line.stime), time(line.etime), (line.scheduleDescription || '').trim()]),
    status: hash(line.suspended === true),
  };
}

export function normalizeProposedRoute(city: string, value: unknown) {
  const line = value as BusLine;
  if (!line || typeof line.name !== 'string' || !line.name.trim() || !Array.isArray(line.via_stops) || line.via_stops.length < 2
    || line.via_stops.length > 5000 || line.via_stops.some(stop => !stop?.name?.trim?.())) throw Error('请填写线路名称并至少添加两个有名称的站点。');
  return normalizeCityDataset({
    schemaVersion: 1, scope: 'city', coverage: 'observed', filtered: false, retrievalComplete: false,
    capturedAt: new Date().toISOString(), city, lines: [{ ...line, isUserSubmitted: false, communityAdded: false }], stops: line.via_stops,
  }).lines[0];
}

type Catalog = {
  city: string;
  revision: string;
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

export class RouteEditBaseline {
  private catalogs = new Map<string, Promise<Catalog>>();
  private loading: Promise<unknown> = Promise.resolve();

  constructor(private root: string) {}

  async get(city: string) {
    const cityKey = cityDataKey(city);
    const release = await readlink(join(this.root, 'current'));
    const path = join(this.root, release, 'city-data/v1', cityKey);
    const latestStat = await stat(join(path, 'latest.json')).catch(() => null);
    const stamp = latestStat ? `${Math.trunc(latestStat.mtimeMs)}:${latestStat.size}` : 'missing';
    const cacheKey = `${release}:${cityKey}:${stamp}`;
    const cached = this.catalogs.get(cacheKey);
    if (cached) return cached;
    // Index one city at a time. Each index stores fingerprints and offsets, not geography.
    const work = this.loading.catch(() => {}).then(() => this.index(city, path));
    this.loading = work;
    this.catalogs.set(cacheKey, work);
    void work.catch(() => { if (this.catalogs.get(cacheKey) === work) this.catalogs.delete(cacheKey); });
    while (this.catalogs.size > 4) this.catalogs.delete(this.catalogs.keys().next().value!);
    return work;
  }

  private async index(city: string, path: string): Promise<Catalog> {
    const read = async (name: string) => JSON.parse(await readFile(join(path, name), 'utf8'));
    let active;
    try { active = await read('latest.json'); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      active = { city, lines: [] };
    }
    const manifest = cityBvpkManifest(active);
    const legacy = isCityParts(active) ? active : undefined;
    const readPart = async (part: number) => {
      if (manifest) return readNodeCityBvpkPart(manifest.parts[part], name => readFile(join(path, name)));
      if (legacy) return decodeCityPart(await read(validateCityPart(legacy.parts[part])));
      return active as { lines: BusLine[] };
    };
    const byBaseName = new Map<string, IndexedLine[]>();
    const byId = new Map<string, IndexedLine[]>(), byName = new Map<string, IndexedLine[]>(), byTarget = new Map<string, IndexedLine>();
    const add = (map: Map<string, IndexedLine[]>, name: string, entry: IndexedLine) => {
      const list = map.get(name) ?? [];
      list.push(entry);
      map.set(name, list);
    };
    for (let part = 0; part < (manifest?.parts.length ?? legacy?.parts.length ?? 1); part++) {
      const { lines } = await readPart(part);
      lines.forEach((line, index) => {
        const entry: IndexedLine = { part, index, id: line.id, name: line.name, hashes: fingerprints(line),
          target: hash([line.id, line.name, part, index]) };
        if (line.id) add(byId, line.id, entry);
        add(byName, key(line.name), entry);
        add(byBaseName, lineBaseIdentity(line.name), entry);
        byTarget.set(entry.target, entry);
      });
    }
    return { city, revision: manifest?.snapshotId ?? hash(active), byId, byName, byTarget, byBaseName, readPart };
  }

  compare(catalog: Catalog, line: BusLine, target?: string, action?: 'delete'): RouteDelta {
    const named = catalog.byName.get(key(line.name)) ?? [];
    const identified = line.id ? catalog.byId.get(line.id) ?? [] : [];
    const same = identified.filter(value => key(value.name) === key(line.name));
    const candidates = target ? [catalog.byTarget.get(target)].filter(Boolean) as IndexedLine[]
      : same.length ? same : named;
    if ((target && !candidates.length) || candidates.length > 1 || (!candidates.length && identified.length)) {
      return { kind: 'ambiguous', name: line.name, fields: [] };
    }
    const match = candidates[0];
    if (action === 'delete') {
      if (!target || !match) return { kind: 'ambiguous', name: line.name, fields: [] };
      return { kind: 'deleted', name: match.name, fields: ['status'], target: match.target, before: hash(match.hashes) };
    }
    if (!match) return { kind: 'new', name: line.name, fields: [] };
    const next = fingerprints(line);
    const changed = fields.filter(field => next[field] !== match.hashes[field]);
    return { kind: changed.length ? 'modified' : 'unchanged', name: line.name, fields: changed,
      target: match.target, before: hash(match.hashes) };
  }

  async route(catalog: Catalog, id: string, name: string) {
    const identified = (catalog.byId.get(id) ?? []).filter(line => key(line.name) === key(name));
    const matches = identified.length ? identified : catalog.byName.get(key(name)) ?? [];
    if (matches.length !== 1) return null;
    const { part, index, target } = matches[0];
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
    const sameBase = (catalog.byBaseName.get(lineBaseIdentity(line.name)) ?? [])
      .filter(entry => entry.target !== target)
      .slice(0, 16);
    const siblings = await Promise.all(sameBase.map(async entry => ({
      line: (await read(entry.part)).lines[entry.index],
      target: entry.target,
    })));
    return { line, target, siblings };
  }
}
