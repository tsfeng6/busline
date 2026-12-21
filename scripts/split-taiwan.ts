// Offline migration of the two legacy packs. Never write into a live publication.
// County polygons in city-boundaries-v1.json: g0v/twgeojson (CC0), twCounty2010.geo.json
// at 61f96b2a5135ce07f5a97e4455708fc6d1dba69a, gpsToMap, RDP 12m, 桃園縣 → 桃园市.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PROVINCE_CITIES } from '../src/data/provinceCities';
import { cityDataKey, cityDatasetExpiresAt } from '../src/utils/cityDataset';
import type { CityDatasetV2, DirectionV2, RouteV2 } from '../src/utils/cityDatasetV2';
import { decodeMapCityBoundaries, findMapCity, type CityBoundary } from '../src/utils/mapCityBoundaries';
import { readCityV2Brotli, writeCityV2Brotli } from './city-v2-migrate-lib';
import { isScriptEntry, runScript } from './scriptRuntime';

export function splitByServedCity(inputs: CityDatasetV2[], boundaries: CityBoundary[]) {
  const platforms = inputs.flatMap(x => x.platforms);
  const stations = inputs.flatMap(x => x.stations);
  const location = new Map(platforms.map(p => [p.platformId, findMapCity(boundaries, p.location)?.name]));
  const byCity = new Map<string, RouteV2[]>();
  const seen = new Set<string>();
  for (const route of inputs.flatMap(x => x.routes)) {
    const groups = new Map<string, DirectionV2[]>();
    for (const direction of route.directions) {
      if (seen.has(direction.directionId)) throw Error('Duplicate direction ' + direction.directionId);
      seen.add(direction.directionId);
      const cities = new Set(direction.stopRefs.map(ref => location.get(ref.platformId)));
      cities.delete(undefined);
      if (!cities.size) throw Error('Unassigned direction ' + direction.directionId);
      for (const city of cities) {
        if (!city) continue;
        const group = groups.get(city) ?? [];
        group.push(direction);
        groups.set(city, group);
      }
    }
    for (const [city, directions] of groups) {
      const rows = byCity.get(city) ?? [];
      rows.push({ ...route, city, directions });
      byCity.set(city, rows);
    }
  }
  return Array.from(byCity, ([city, routes]): CityDatasetV2 => {
    const ids = new Set(routes.flatMap(r => r.directions.flatMap(d => d.stopRefs.map(ref => ref.platformId))));
    const selected = platforms.filter(p => ids.has(p.platformId));
    const stationIds = new Set(selected.map(p => p.stationId));
    return {
      schemaVersion: 2, scope: 'city', coverage: 'observed', retrievalComplete: false,
      capturedAt: inputs.map(x => x.capturedAt).sort().at(-1)!, filtered: inputs.some(x => x.filtered),
      city, routes, platforms: selected,
      stations: stations.filter(s => stationIds.has(s.stationId))
        .map(s => ({ ...s, platformIds: s.platformIds.filter(id => ids.has(id)) })),
    };
  });
}

if (isScriptEntry(import.meta.url)) await runScript(async () => {
  const [, , source, output] = process.argv;
  if (!source || !output) throw Error('Usage: split-taiwan.ts SOURCE NEW_OUTPUT');
  const raw = await readFile(new URL('../public/city-boundaries-v1.json', import.meta.url), 'utf8');
  const boundaries = decodeMapCityBoundaries(JSON.parse(raw)).filter(b => PROVINCE_CITIES['台湾省'].includes(b.name));
  const inputs = [];
  for (const name of ['台湾数据1', '台湾数据2']) {
    const { data } = await readCityV2Brotli(join(source, name), 'latest.json');
    inputs.push(data);
  }
  const cities = splitByServedCity(inputs, boundaries);
  await mkdir(output);
  for (const data of cities) {
    const dir = join(output, cityDataKey(data.city));
    const manifest = await writeCityV2Brotli(dir, data, { quality: 6, manifestName: 'latest.json' });
    const { schemaVersion, storage, city, capturedAt, filtered, retrievalComplete, snapshotId, stats } = manifest;
    await writeFile(join(dir, 'meta.json'), JSON.stringify({ schemaVersion, storage, city, capturedAt, filtered,
      retrievalComplete, snapshotId, expiresAt: cityDatasetExpiresAt(data), lineDirections: stats.directions, stops: stats.platforms }));
    await writeFile(join(dir, 'history.json'), '[]');
    console.log(city, stats.directions, manifest.bytes);
  }
});
