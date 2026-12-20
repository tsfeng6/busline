import type { RouteDirection } from '../utils/routeEditClient';
import { DatabaseSync } from 'node:sqlite';
import { readFile, readlink, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { readNodeCityBvpkPart } from '../../scripts/city-bvpk-files';
import { cityBvpkManifest } from '../utils/cityBvpk';
import { isCityV2BrManifest } from '../utils/cityDatasetV2';
import { readNodeCityV2BrFast } from './nodeCityV2';
import { cityDataKey } from '../utils/cityDataset';
import { decodeCityPart, isCityParts, validateCityPart } from '../utils/cityStorage';
import { routeFamilyIdentity, lineBaseIdentity } from '../utils/lineIdentity';
import type { BusLine } from '../types';

export type ServerSearchResult =
  | {
      type: 'city';
      city: string;
      shortName: string;
      lineCount: number;
      stopCount: number;
      center: [number, number];
      bounds?: [number, number, number, number];
    }
  | {
      type: 'busline';
      city: string;
      id: string;
      name: string;
      baseName: string;
      startStop: string;
      endStop: string;
      stime: string;
      etime: string;
      suspended: boolean;
    }
  | {
      type: 'busstop';
      city: string;
      name: string;
      location: [number, number];
      lineCount: number;
      sampleLines: string;
    };

export type SearchResponse = {
  results: ServerSearchResult[];
  resolvedCity?: string;
  scope: 'city' | 'all';
};

type CityRow = {
  city_key: string;
  city: string;
  short_name: string;
  snapshot_id: string;
  line_count: number;
  stop_count: number;
  center_lng: number;
  center_lat: number;
  west: number | null;
  south: number | null;
  east: number | null;
  north: number | null;
};

type OverviewEntry = {
  city?: string;
  center?: [number, number];
  bounds?: [number, number, number, number];
};

const normalize = (value: string) => value.normalize('NFKC').replace(/\s+/g, '').toUpperCase();
const stationNorm = (value: string) => normalize(value).replace(/公交(?:车)?站$/, '');
const shortCityName = (city: string) =>
  city
    .trim()
    .replace(/(?:特别行政区|自治州|地区|盟|市)$/, '')
    .trim() || city.trim();

const GENERIC_SUFFIXES = new Set(['市', '县', '区', '路', '街', '道', '站', '东站', '西站', '南站', '北站', '广场', '公园', '桥']);

function approxDistKm(lng1: number, lat1: number, lng2: number, lat2: number): number {
  const dLat = (lat1 - lat2) * 111;
  const dLng = (lng1 - lng2) * 111 * Math.cos(((lat1 + lat2) * Math.PI) / 360);
  return Math.hypot(dLat, dLng);
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, ch => '\\' + ch);
}

export function initSearchDb(dbPath: string): DatabaseSync {
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA temp_store = MEMORY;
    CREATE TABLE IF NOT EXISTS cities (
      city_key TEXT PRIMARY KEY,
      city TEXT NOT NULL,
      short_name TEXT NOT NULL,
      snapshot_id TEXT NOT NULL,
      line_count INTEGER NOT NULL DEFAULT 0,
      stop_count INTEGER NOT NULL DEFAULT 0,
      center_lng REAL NOT NULL DEFAULT 116.4,
      center_lat REAL NOT NULL DEFAULT 39.9,
      west REAL,
      south REAL,
      east REAL,
      north REAL
    );
    CREATE TABLE IF NOT EXISTS lines (
      rowid INTEGER PRIMARY KEY,
      city_key TEXT NOT NULL,
      city TEXT NOT NULL,
      line_id TEXT NOT NULL,
      name TEXT NOT NULL,
      name_norm TEXT NOT NULL,
      base_name TEXT NOT NULL,
      start_stop TEXT NOT NULL DEFAULT '',
      end_stop TEXT NOT NULL DEFAULT '',
      stime TEXT NOT NULL DEFAULT '',
      etime TEXT NOT NULL DEFAULT '',
      fixed_schedule INTEGER NOT NULL DEFAULT 0,
      dated_schedule INTEGER NOT NULL DEFAULT 0,
      suspended INTEGER NOT NULL DEFAULT 0,
      bus_category TEXT NOT NULL DEFAULT '',
      stop_mode TEXT NOT NULL DEFAULT '',
      part INTEGER NOT NULL DEFAULT 0,
      part_index INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_lines_city ON lines(city_key);
    CREATE INDEX IF NOT EXISTS idx_lines_base ON lines(base_name, city_key);
    CREATE INDEX IF NOT EXISTS idx_lines_name ON lines(name_norm, city_key);
    CREATE TABLE IF NOT EXISTS stops (
      rowid INTEGER PRIMARY KEY,
      city_key TEXT NOT NULL,
      city TEXT NOT NULL,
      name TEXT NOT NULL,
      name_norm TEXT NOT NULL,
      lng REAL NOT NULL,
      lat REAL NOT NULL,
      line_count INTEGER NOT NULL DEFAULT 1,
      sample_lines TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_stops_city ON stops(city_key);
    CREATE INDEX IF NOT EXISTS idx_stops_name ON stops(name_norm, city_key);
  `);
  const columns = new Set(db.prepare("PRAGMA table_info(lines)").all().map(column => column.name));
  for (const name of ['fixed_schedule', 'dated_schedule']) {
    if (columns.has(name)) continue;
    try { db.exec(`ALTER TABLE lines ADD COLUMN ${name} INTEGER NOT NULL DEFAULT 0`); }
    catch (error) {
      if (!(error instanceof Error) || !error.message.includes('duplicate column name')) throw error;
    }
  }
  for (const name of ['bus_category', 'stop_mode']) {
    if (columns.has(name)) continue;
    try { db.exec(`ALTER TABLE lines ADD COLUMN ${name} TEXT NOT NULL DEFAULT ''`); }
    catch (error) {
      if (!(error instanceof Error) || !error.message.includes('duplicate column name')) throw error;
    }
  }
  return db;
}

/**
 * Incrementally syncs `<root>/search-index.sqlite` against `<root>/current/city-data/v2/`.
 * Only cities whose `snapshotId` (or `latest.json` mtime/size) changed are re-indexed.
 */
export async function syncSearchIndex(root: string, options?: { force?: boolean; log?: (msg: string) => void }): Promise<{
  totalCities: number;
  updatedCities: number;
  removedCities: number;
}> {
  const dbPath = join(root, 'search-index.sqlite');
  const db = initSearchDb(dbPath);
  try {
    let releaseDir: string;
    try {
      const target = await readlink(join(root, 'current'));
      releaseDir = join(root, target, 'city-data', 'v2');
    } catch {
      return { totalCities: 0, updatedCities: 0, removedCities: 0 };
    }

    const overviewByKey = new Map<string, OverviewEntry>();
    try {
      const overview = JSON.parse(await readFile(join(releaseDir, 'overview-map.json'), 'utf8')) as {
        cities?: OverviewEntry[];
      };
      for (const entry of overview.cities ?? []) {
        if (entry.city) overviewByKey.set(cityDataKey(entry.city), entry);
      }
    } catch {
      /* overview-map.json is optional */
    }

    const entries = await readdir(releaseDir, { withFileTypes: true }).catch(() => []);
    const existingRows = new Map(
      (db.prepare('SELECT city_key, snapshot_id FROM cities').all() as { city_key: string; snapshot_id: string }[]).map(
        row => [row.city_key, row.snapshot_id],
      ),
    );
    const liveKeys = new Set<string>();
    let updatedCities = 0;

    const deleteCityLines = db.prepare('DELETE FROM lines WHERE city_key = ?');
    const deleteCityStops = db.prepare('DELETE FROM stops WHERE city_key = ?');
    const upsertCity = db.prepare(`
      INSERT INTO cities(city_key, city, short_name, snapshot_id, line_count, stop_count, center_lng, center_lat, west, south, east, north)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(city_key) DO UPDATE SET
        city=excluded.city, short_name=excluded.short_name, snapshot_id=excluded.snapshot_id,
        line_count=excluded.line_count, stop_count=excluded.stop_count,
        center_lng=excluded.center_lng, center_lat=excluded.center_lat,
        west=excluded.west, south=excluded.south, east=excluded.east, north=excluded.north
    `);
    const insertLine = db.prepare(`
      INSERT INTO lines(city_key, city, line_id, name, name_norm, base_name, start_stop, end_stop, stime, etime, suspended, fixed_schedule, dated_schedule, bus_category, stop_mode, part, part_index)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertStop = db.prepare(`
      INSERT INTO stops(city_key, city, name, name_norm, lng, lat, line_count, sample_lines)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const dirent of entries) {
      if (!dirent.isDirectory() && !dirent.isSymbolicLink()) continue;
      const dirName = dirent.name;
      const cityDir = join(releaseDir, dirName);
      const latestPath = join(cityDir, 'latest.json');
      const st = await stat(latestPath).catch(() => null);
      if (!st) continue;

      let active: any;
      try {
        active = JSON.parse(await readFile(latestPath, 'utf8'));
      } catch {
        continue;
      }

      const cityName = (typeof active.city === 'string' && active.city.trim()) || dirName;
      const cKey = cityDataKey(cityName);
      liveKeys.add(cKey);

      const manifest = cityBvpkManifest(active);
      const v2Br = isCityV2BrManifest(active) ? active : undefined;
      const legacy = isCityParts(active) ? active : undefined;
      const snapshotId = v2Br?.snapshotId || manifest?.snapshotId || `${Math.trunc(st.mtimeMs)}:${st.size}`;

      if (!options?.force && existingRows.get(cKey) === snapshotId) continue;

      const partCount = manifest?.parts.length ?? legacy?.parts.length ?? 1;
      const readPart = async (part: number): Promise<{ lines: BusLine[] }> => {
        if (v2Br) return readNodeCityV2BrFast(v2Br, name => readFile(join(cityDir, name)));
        if (manifest) return readNodeCityBvpkPart(manifest.parts[part], name => readFile(join(cityDir, name)));
        if (legacy) return decodeCityPart(JSON.parse(await readFile(join(cityDir, validateCityPart(legacy.parts[part])), 'utf8')));
        return active as { lines: BusLine[] };
      };

      // Deduplicate stops by normalized name within ~120m
      type StopBucket = { name: string; nameNorm: string; lng: number; lat: number; lines: Set<string> };
      const stopsByNorm = new Map<string, StopBucket[]>();
      const lineRecords: [string, string, string, string, string, string, string, string, string, string, number, number, number, string, string, number, number][] = [];

      let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
      const trackCoord = (lng: number, lat: number) => {
        if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;
        if (lng < minLng) minLng = lng;
        if (lat < minLat) minLat = lat;
        if (lng > maxLng) maxLng = lng;
        if (lat > maxLat) maxLat = lat;
      };

      for (let part = 0; part < partCount; part++) {
        const { lines } = await readPart(part);
        for (let idx = 0; idx < lines.length; idx++) {
          const line = lines[idx];
          if (!line?.name) continue;
          const via = line.via_stops ?? [];
          const startStop = (line.start_stop || via[0]?.name || '').trim();
          const endStop = (line.end_stop || via[via.length - 1]?.name || '').trim();
          const base = lineBaseIdentity(line.name);
          lineRecords.push([
            cKey,
            cityName,
            line.id || '',
            line.name,
            normalize(line.name),
            base,
            startStop,
            endStop,
            (line.stime || '').trim(),
            (line.etime || '').trim(),
            line.suspended ? 1 : 0,
            line.departures?.length || line.serviceCalendar?.mode === 'fixed' ? 1 : 0,
            line.serviceCalendar ? 1 : 0,
            line.busCategory || '',
            line.stopMode || '',
            part,
            idx,
          ]);

          for (const stop of via) {
            const sName = stop?.name?.trim();
            const lng = stop?.location?.lng;
            const lat = stop?.location?.lat;
            if (!sName || !Number.isFinite(lng) || !Number.isFinite(lat)) continue;
            trackCoord(lng, lat);
            const sNorm = stationNorm(sName) || normalize(sName);
            let list = stopsByNorm.get(sNorm);
            if (!list) {
              list = [];
              stopsByNorm.set(sNorm, list);
            }
            let bucket = list.find(item => approxDistKm(item.lng, item.lat, lng, lat) <= 0.12);
            if (!bucket) {
              bucket = { name: sName, nameNorm: sNorm, lng, lat, lines: new Set() };
              list.push(bucket);
            }
            bucket.lines.add(base || line.name);
          }
          if (!via.length && line.path?.length) {
            trackCoord(line.path[0][0], line.path[0][1]);
            const last = line.path[line.path.length - 1];
            trackCoord(last[0], last[1]);
          }
        }
      }

      const ov = overviewByKey.get(cKey);
      const bounds: [number, number, number, number] | undefined =
        ov?.bounds ?? (Number.isFinite(minLng) ? [minLng, minLat, maxLng, maxLat] : undefined);
      const center: [number, number] =
        ov?.center ?? (bounds ? [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2] : [116.4, 39.9]);

      let stopCount = 0;
      db.exec('BEGIN IMMEDIATE');
      try {
        deleteCityLines.run(cKey);
        deleteCityStops.run(cKey);
        for (const row of lineRecords) insertLine.run(...row);
        for (const list of stopsByNorm.values()) {
          for (const bucket of list) {
            stopCount++;
            const sample = [...bucket.lines].slice(0, 5).join('、');
            insertStop.run(cKey, cityName, bucket.name, bucket.nameNorm, bucket.lng, bucket.lat, bucket.lines.size, sample);
          }
        }
        upsertCity.run(
          cKey,
          cityName,
          shortCityName(cityName),
          snapshotId,
          lineRecords.length,
          stopCount,
          center[0],
          center[1],
          bounds ? bounds[0] : null,
          bounds ? bounds[1] : null,
          bounds ? bounds[2] : null,
          bounds ? bounds[3] : null,
        );
        db.exec('COMMIT');
        updatedCities++;
        options?.log?.(`Indexed ${cityName}: ${lineRecords.length} lines, ${stopCount} stops`);
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }

    let removedCities = 0;
    const deleteCity = db.prepare('DELETE FROM cities WHERE city_key = ?');
    for (const oldKey of existingRows.keys()) {
      if (liveKeys.has(oldKey)) continue;
      db.exec('BEGIN IMMEDIATE');
      try {
        deleteCityLines.run(oldKey);
        deleteCityStops.run(oldKey);
        deleteCity.run(oldKey);
        db.exec('COMMIT');
        removedCities++;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }

    return { totalCities: liveKeys.size, updatedCities, removedCities };
  } finally {
    db.close();
  }
}

export class NationalSearchService {
  private db: DatabaseSync | null = null;
  private citiesCache: { loadedAt: number; rows: CityRow[]; byKey: Map<string, CityRow>; prefixSorted: CityRow[] } | null = null;

  constructor(private root: string) {}

  private open(): DatabaseSync | null {
    if (this.db) return this.db;
    const dbPath = join(this.root, 'search-index.sqlite');
    try {
      this.db = initSearchDb(dbPath);
      return this.db;
    } catch {
      return null;
    }
  }

  private getCities(db: DatabaseSync) {
    const now = Date.now();
    if (this.citiesCache && now - this.citiesCache.loadedAt < 30_000) return this.citiesCache;
    const rows = db.prepare('SELECT * FROM cities ORDER BY line_count DESC').all() as CityRow[];
    const byKey = new Map(rows.map(r => [r.city_key, r]));
    const prefixSorted = [...rows].sort((a, b) => b.short_name.length - a.short_name.length);
    this.citiesCache = { loadedAt: now, rows, byKey, prefixSorted };
    return this.citiesCache;
  }

  search(params: {
    q: string;
    city?: string;
    scope?: 'city' | 'all';
    type?: 'busstop';
    lng?: number;
    lat?: number;
    limit?: number;
  }): SearchResponse {
    const raw = (params.q || '').trim();
    const requestedScope: 'city' | 'all' = params.scope === 'all' ? 'all' : 'city';
    if (!raw) return { results: [], scope: requestedScope };

    const db = this.open();
    if (!db) return { results: [], scope: requestedScope };

    const { rows: allCities, byKey, prefixSorted } = this.getCities(db);
    if (!allCities.length) return { results: [], scope: requestedScope };

    const centerLng = Number.isFinite(params.lng) ? Number(params.lng) : 116.4;
    const centerLat = Number.isFinite(params.lat) ? Number(params.lat) : 39.9;
    const limit = Math.min(20, Math.max(5, params.limit ?? 15));

    // 1. Parse explicit city prefix ("杭州 100路", "杭州:100", or spaceless "杭州100路")
    let explicitCity: CityRow | undefined;
    let query = raw;

    const spaced = raw.match(/^([^\s:：]+)[\s:：]+(.+)$/);
    if (spaced) {
      const headKey = cityDataKey(spaced[1]);
      const match = byKey.get(headKey) ?? allCities.find(c => c.short_name === spaced[1] || c.city === spaced[1]);
      if (match) {
        explicitCity = match;
        query = spaced[2].trim();
      }
    }
    if (!explicitCity) {
      for (const c of prefixSorted) {
        if (c.short_name.length < 2) continue;
        if (raw.startsWith(c.city) && raw.length > c.city.length) {
          const rest = raw.slice(c.city.length).trim();
          if (rest && !GENERIC_SUFFIXES.has(rest)) {
            explicitCity = c;
            query = rest;
            break;
          }
        }
        if (raw.startsWith(c.short_name) && raw.length > c.short_name.length) {
          const rest = raw.slice(c.short_name.length).trim();
          if (rest && !GENERIC_SUFFIXES.has(rest)) {
            explicitCity = c;
            query = rest;
            break;
          }
        }
      }
    }

    const currentCityKey = params.city && params.city !== '全国' ? cityDataKey(params.city) : '';
    const activeCityKey = explicitCity ? explicitCity.city_key : requestedScope === 'city' ? currentCityKey : '';
    const normQuery = normalize(query);
    const stopQuery = stationNorm(query) || normQuery;
    const baseQuery = normQuery.includes('(') ? '' : lineBaseIdentity(query);
    const hasRouteSuffix = normQuery.endsWith('路');

    const stopsOnly = params.type === 'busstop';
    const results: ServerSearchResult[] = [];

    // 2. City matches (when no explicit city+keyword split happened and not stops-only)
    if (!explicitCity && !stopsOnly) {
      const rawNorm = normalize(raw);
      const cityHits = allCities
        .filter(c => {
          const cn = normalize(c.city);
          const sn = normalize(c.short_name);
          return cn === rawNorm || sn === rawNorm || sn.startsWith(rawNorm) || cn.startsWith(rawNorm) || (rawNorm.length >= 2 && cn.includes(rawNorm));
        })
        .sort((a, b) => {
          const score = (c: CityRow) => {
            const sn = normalize(c.short_name);
            const cn = normalize(c.city);
            if (sn === rawNorm || cn === rawNorm) return 0;
            if (sn.startsWith(rawNorm) || cn.startsWith(rawNorm)) return 1;
            return 2;
          };
          return score(a) - score(b) || b.line_count - a.line_count;
        })
        .slice(0, 3);

      for (const c of cityHits) {
        results.push({
          type: 'city',
          city: c.city,
          shortName: c.short_name,
          lineCount: c.line_count,
          stopCount: c.stop_count,
          center: [c.center_lng, c.center_lat],
          bounds:
            c.west != null && c.south != null && c.east != null && c.north != null
              ? [c.west, c.south, c.east, c.north]
              : undefined,
        });
      }
    }

    // 3. Query lines
    type LineCandidate = {
      city_key: string;
      city: string;
      line_id: string;
      name: string;
      name_norm: string;
      base_name: string;
      start_stop: string;
      end_stop: string;
      stime: string;
      etime: string;
      suspended: number;
    };

    const queryLines = (cityFilter: string, maxRows: number): LineCandidate[] => {
      const collected = new Map<string, LineCandidate>();
      const push = (rows: LineCandidate[]) => {
        for (const r of rows) {
          const key = `${r.city_key}:${r.line_id || r.name}`;
          if (!collected.has(key)) collected.set(key, r);
        }
      };

      const basePrefixEnd = baseQuery ? baseQuery + '\uffff' : '';
      const namePrefixEnd = normQuery + '\uffff';

      if (cityFilter) {
        if (baseQuery) {
          if (hasRouteSuffix) {
            push(db.prepare('SELECT * FROM lines WHERE city_key = ? AND base_name = ? LIMIT ?').all(cityFilter, baseQuery, maxRows) as LineCandidate[]);
          } else {
            push(db.prepare('SELECT * FROM lines WHERE city_key = ? AND base_name >= ? AND base_name < ? LIMIT ?').all(cityFilter, baseQuery, basePrefixEnd, maxRows) as LineCandidate[]);
          }
        }
        if (collected.size < maxRows) {
          push(db.prepare('SELECT * FROM lines WHERE city_key = ? AND name_norm >= ? AND name_norm < ? LIMIT ?').all(cityFilter, normQuery, namePrefixEnd, maxRows) as LineCandidate[]);
        }
        if (collected.size < maxRows && normQuery.length >= 2) {
          const like = `%${escapeLike(normQuery)}%`;
          push(db.prepare("SELECT * FROM lines WHERE city_key = ? AND name_norm LIKE ? ESCAPE '\\' LIMIT ?").all(cityFilter, like, maxRows) as LineCandidate[]);
        }
      } else {
        if (baseQuery) {
          if (hasRouteSuffix) {
            push(db.prepare('SELECT * FROM lines WHERE base_name = ? LIMIT ?').all(baseQuery, maxRows * 3) as LineCandidate[]);
          } else {
            push(db.prepare('SELECT * FROM lines WHERE base_name >= ? AND base_name < ? LIMIT ?').all(baseQuery, basePrefixEnd, maxRows * 3) as LineCandidate[]);
          }
        }
        if (collected.size < maxRows) {
          push(db.prepare('SELECT * FROM lines WHERE name_norm >= ? AND name_norm < ? LIMIT ?').all(normQuery, namePrefixEnd, maxRows * 2) as LineCandidate[]);
        }
        if (collected.size < 8 && normQuery.length >= 2) {
          const like = `%${escapeLike(normQuery)}%`;
          push(db.prepare("SELECT * FROM lines WHERE name_norm LIKE ? ESCAPE '\\' LIMIT ?").all(like, maxRows) as LineCandidate[]);
        }
      }
      return [...collected.values()];
    };

    // 4. Query stops
    type StopCandidate = {
      city_key: string;
      city: string;
      name: string;
      name_norm: string;
      lng: number;
      lat: number;
      line_count: number;
      sample_lines: string;
    };

    const queryStops = (cityFilter: string, maxRows: number): StopCandidate[] => {
      const collected = new Map<string, StopCandidate>();
      const push = (rows: StopCandidate[]) => {
        for (const r of rows) {
          const key = `${r.city_key}:${r.name_norm}:${r.lng.toFixed(4)},${r.lat.toFixed(4)}`;
          if (!collected.has(key)) collected.set(key, r);
        }
      };
      const prefixEnd = stopQuery + '\uffff';

      if (cityFilter) {
        push(db.prepare('SELECT * FROM stops WHERE city_key = ? AND name_norm >= ? AND name_norm < ? LIMIT ?').all(cityFilter, stopQuery, prefixEnd, maxRows) as StopCandidate[]);
        if (collected.size < maxRows && stopQuery.length >= 2) {
          const like = `%${escapeLike(stopQuery)}%`;
          push(db.prepare("SELECT * FROM stops WHERE city_key = ? AND name_norm LIKE ? ESCAPE '\\' LIMIT ?").all(cityFilter, like, maxRows) as StopCandidate[]);
        }
      } else {
        push(db.prepare('SELECT * FROM stops WHERE name_norm >= ? AND name_norm < ? LIMIT ?').all(stopQuery, prefixEnd, maxRows * 3) as StopCandidate[]);
        if (collected.size < 8 && stopQuery.length >= 2) {
          const like = `%${escapeLike(stopQuery)}%`;
          push(db.prepare("SELECT * FROM stops WHERE name_norm LIKE ? ESCAPE '\\' LIMIT ?").all(like, maxRows) as StopCandidate[]);
        }
      }
      return [...collected.values()];
    };

    let lineCandidates = stopsOnly ? [] : queryLines(activeCityKey, 40);
    let stopCandidates = queryStops(activeCityKey, 40);

    // National fallback: if current city has very few hits and no explicit city was forced, supplement with national results!
    if (activeCityKey && !explicitCity && lineCandidates.length + stopCandidates.length < 6) {
      const natLines = stopsOnly ? [] : queryLines('', 30);
      const natStops = queryStops('', 30);
      const seenLineKeys = new Set(lineCandidates.map(l => `${l.city_key}:${l.line_id || l.name}`));
      for (const l of natLines) {
        const k = `${l.city_key}:${l.line_id || l.name}`;
        if (!seenLineKeys.has(k)) lineCandidates.push(l);
      }
      const seenStopKeys = new Set(stopCandidates.map(s => `${s.city_key}:${s.name_norm}:${s.lng.toFixed(4)},${s.lat.toFixed(4)}`));
      for (const s of natStops) {
        const k = `${s.city_key}:${s.name_norm}:${s.lng.toFixed(4)},${s.lat.toFixed(4)}`;
        if (!seenStopKeys.has(k)) stopCandidates.push(s);
      }
    }

    const cityScore = (cKey: string) => {
      if (explicitCity && cKey === explicitCity.city_key) return 0;
      if (currentCityKey && cKey === currentCityKey) return 0;
      return 1;
    };
    const cityDist = (cKey: string) => {
      const c = byKey.get(cKey);
      return c ? approxDistKm(c.center_lng, c.center_lat, centerLng, centerLat) : 99999;
    };

    // Rank lines & stops together
    const scored: { result: ServerSearchResult; rank: number; cityPriority: number; suspended: number; tieBreak: number }[] = [];

    // Cap per (city, base_name) to 2 directions so 1 route doesn't flood all 15 slots
    lineCandidates.sort((a, b) => {
      const rA = a.name_norm === normQuery || (baseQuery && a.base_name === baseQuery) ? 0
        : a.name_norm.startsWith(normQuery) || (baseQuery && a.base_name.startsWith(baseQuery)) ? 2 : 4;
      const rB = b.name_norm === normQuery || (baseQuery && b.base_name === baseQuery) ? 0
        : b.name_norm.startsWith(normQuery) || (baseQuery && b.base_name.startsWith(baseQuery)) ? 2 : 4;
      return (
        cityScore(a.city_key) - cityScore(b.city_key) ||
        a.suspended - b.suspended ||
        rA - rB ||
        cityDist(a.city_key) - cityDist(b.city_key) ||
        a.name.localeCompare(b.name, 'zh-CN')
      );
    });

    const perBaseCount = new Map<string, number>();
    for (const l of lineCandidates) {
      const groupKey = `${l.city_key}:${l.base_name}`;
      const count = perBaseCount.get(groupKey) ?? 0;
      if (count >= 2) continue;
      perBaseCount.set(groupKey, count + 1);
      const rank =
        l.name_norm === normQuery || (baseQuery && l.base_name === baseQuery) ? 0
        : l.name_norm.startsWith(normQuery) || (baseQuery && l.base_name.startsWith(baseQuery)) ? 2 : 4;
      scored.push({
        result: {
          type: 'busline',
          city: l.city,
          id: l.line_id,
          name: l.name,
          baseName: l.base_name,
          startStop: l.start_stop,
          endStop: l.end_stop,
          stime: l.stime,
          etime: l.etime,
          suspended: l.suspended === 1,
        },
        rank,
        cityPriority: cityScore(l.city_key),
        suspended: l.suspended,
        tieBreak: cityDist(l.city_key),
      });
    }

    for (const s of stopCandidates) {
      const rank = s.name_norm === stopQuery ? 1 : s.name_norm.startsWith(stopQuery) ? 3 : 5;
      const dist = approxDistKm(s.lng, s.lat, centerLng, centerLat);
      scored.push({
        result: {
          type: 'busstop',
          city: s.city,
          name: s.name,
          location: [s.lng, s.lat],
          lineCount: s.line_count,
          sampleLines: s.sample_lines,
        },
        rank,
        cityPriority: cityScore(s.city_key),
        suspended: 0,
        tieBreak: dist - Math.min(20, s.line_count) * 0.4,
      });
    }

    scored.sort(
      (a, b) =>
        a.cityPriority - b.cityPriority ||
        a.suspended - b.suspended ||
        a.rank - b.rank ||
        a.tieBreak - b.tieBreak,
    );

    const remaining = Math.max(0, limit - results.length);
    for (const entry of scored.slice(0, remaining)) results.push(entry.result);

    return {
      results,
      resolvedCity: explicitCity?.city || (activeCityKey ? byKey.get(activeCityKey)?.city : undefined),
      scope: explicitCity ? 'city' : requestedScope,
    };
  }

  categoryOverrides(city: string) {
    const db = this.open();
    if (!db) return [];
    return db.prepare("SELECT line_id AS id, name, bus_category AS category FROM lines WHERE city_key=? AND bus_category!=''")
      .all(cityDataKey(city)) as { id: string; name: string; category: string }[];
  }

  getDirections(city: string, name: string): RouteDirection[] {
    const db = this.open();
    if (!db) return [];
    const family = routeFamilyIdentity(name);
    const rows = db.prepare(`SELECT line_id AS id,name,city,start_stop AS startStop,end_stop AS endStop,stime,etime,suspended,fixed_schedule AS fixedSchedule,dated_schedule AS datedSchedule,bus_category AS busCategory,stop_mode AS stopMode
      FROM lines WHERE base_name=? AND city_key=? ORDER BY part,part_index`)
      .all(lineBaseIdentity(name), cityDataKey(city));
    return rows.filter(row => routeFamilyIdentity(String(row.name)) === family)
      .map(row => ({
        ...row,
        suspended: Boolean(row.suspended),
        fixedSchedule: Boolean(row.fixedSchedule),
        datedSchedule: Boolean(row.datedSchedule),
        busCategory: row.busCategory || undefined,
        stopMode: row.stopMode || undefined,
      })) as RouteDirection[];
  }

  /** Reads a single BusLine (with full geometry) directly from its BVPK part without loading the whole city. */
  async getLineDetail(city: string, id: string, name: string): Promise<BusLine | null> {
    const db = this.open();
    if (!db) return null;
    const cKey = cityDataKey(city);
    const row = (id
      ? db.prepare('SELECT city_key, part, part_index FROM lines WHERE city_key = ? AND line_id = ? AND name = ? LIMIT 1').get(cKey, id, name)
        ?? db.prepare('SELECT city_key, part, part_index FROM lines WHERE city_key = ? AND line_id = ? LIMIT 1').get(cKey, id)
      : undefined)
      ?? db.prepare('SELECT city_key, part, part_index FROM lines WHERE city_key = ? AND name = ? LIMIT 1').get(cKey, name);

    if (!row) return null;
    const { part, part_index } = row as { city_key: string; part: number; part_index: number };
    try {
      const target = await readlink(join(this.root, 'current'));
      const cityDir = join(this.root, target, 'city-data', 'v2', cKey);
      const active = JSON.parse(await readFile(join(cityDir, 'latest.json'), 'utf8'));
      const manifest = cityBvpkManifest(active);
      const legacy = isCityParts(active) ? active : undefined;
      const loaded = manifest
        ? await readNodeCityBvpkPart(manifest.parts[part], file => readFile(join(cityDir, file)))
        : legacy
          ? await decodeCityPart(JSON.parse(await readFile(join(cityDir, validateCityPart(legacy.parts[part])), 'utf8')))
          : (active as { lines: BusLine[] });
      const line = loaded.lines[part_index];
      if (!line) return null;
      return { ...line, city: line.city || city };
    } catch {
      return null;
    }
  }
}
