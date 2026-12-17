import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliDecompressSync } from 'node:zlib';
import { resolveCityStorage } from '../src/utils/cityBvpk';
import { readCityJSON } from '../src/utils/sharedCityRead';
import { readNodeCityV2Br } from '../src/server/nodeCityV2';
import { RouteEditBaseline } from '../src/server/routeEditBaseline';
import {
  isBuslineId,
  isDirectionId,
  isPlatformId,
  isRouteId,
  isStationId,
  newBuslineId,
} from '../src/utils/buslineIds';
import type { CityDataset } from '../src/utils/cityDataset';
import {
  CITY_V2_BR_STORAGE,
  STOP_TYPE_LABELS,
  normalizeCityDatasetV2,
  normalizeStopType,
  normalizeTimedNote,
  resolveStopType,
  v2ToLegacyCityDataset,
} from '../src/utils/cityDatasetV2';
import {
  migrateCityV1ToV2,
  readCityV2Brotli,
  verifyMigrationParity,
  writeCityV2Brotli,
} from '../scripts/city-v2-migrate-lib';

function sampleV1City(): CityDataset {
  return {
    schemaVersion: 1,
    city: '北京',
    scope: 'city',
    capturedAt: '2026-12-15T12:00:00.000Z',
    retrievalComplete: true,
    coverage: 'observed',
    filtered: false,
    lines: [
      {
        id: '110100023456',
        name: '1路(老山公交场站--四惠枢纽站)',
        city: '北京',
        start_stop: '老山公交场站',
        end_stop: '四惠枢纽站',
        stime: '05:00',
        etime: '23:00',
        busCategory: '城市城乡公交',
        stopMode: '逢站必停',
        routeNote: '长安街骨干线',
        path: [[116.231, 39.907], [116.391, 39.907], [116.495, 39.908]],
        via_stops: [
          { id: 'BV1', name: '老山公交场站', location: { lng: 116.231, lat: 39.9071 } },
          { id: 'BV2', name: '天安门西', location: { lng: 116.3912, lat: 39.9073 } },
          { id: 'BV3', name: '四惠枢纽站', location: { lng: 116.4951, lat: 39.9082 } },
        ],
      },
      {
        id: '110100023457',
        name: '1路(四惠枢纽站--老山公交场站)',
        city: '北京',
        start_stop: '四惠枢纽站',
        end_stop: '老山公交场站',
        stime: '05:00',
        etime: '23:00',
        path: [[116.495, 39.908], [116.391, 39.907], [116.231, 39.907]],
        via_stops: [
          { id: 'BV3', name: '四惠枢纽站', location: { lng: 116.4951, lat: 39.9082 } },
          // Across the street (~35m north) — should cluster under the same Station as BV2
          { id: 'BV4', name: '天安门西', location: { lng: 116.3913, lat: 39.9076 } },
          { id: 'BV1', name: '老山公交场站', location: { lng: 116.231, lat: 39.9071 } },
        ],
      },
      {
        id: 'community-loop-1',
        name: '专101路',
        city: '北京',
        start_stop: '社区东口',
        end_stop: '社区东口',
        departures: ['07:00', '07:30', '08:00'],
        communityAdded: true,
        suspended: true,
        path: [[116.5, 39.92], [116.51, 39.925], [116.5, 39.92]],
        via_stops: [
          { id: 'pt_1', name: '社区东口', location: { lng: 116.5, lat: 39.92 } },
          // Same name "天安门西" > 500m away — must remain a separate Station
          { id: 'pt_2', name: '天安门西', location: { lng: 116.51, lat: 39.925 } },
          { id: 'pt_1', name: '社区东口', location: { lng: 116.5, lat: 39.92 } },
        ],
      },
    ],
    stops: [
      { id: 'BV1', name: '老山公交场站', address: '1路', location: { lng: 116.231, lat: 39.9071 } },
      { id: 'OLD_GHOST', name: '旧站名残留', address: '1路', location: { lng: 116.3, lat: 39.9 } },
    ],
  };
}

test('Busline native ID generation and validation', () => {
  const r = newBuslineId('BLR');
  const d = newBuslineId('BLD');
  const s = newBuslineId('BLS');
  const p = newBuslineId('BLP');
  assert.ok(isRouteId(r) && isBuslineId(r));
  assert.ok(isDirectionId(d) && isBuslineId(d));
  assert.ok(isStationId(s) && isBuslineId(s));
  assert.ok(isPlatformId(p) && isBuslineId(p));
  assert.equal(isRouteId(d), false);
  assert.equal(isBuslineId('BV100001'), false);
  assert.equal(isBuslineId('BLR_short'), false);
});

test('StopType labels and timedNote normalization', () => {
  assert.equal(STOP_TYPE_LABELS.standard, '标准站');
  assert.equal(STOP_TYPE_LABELS.timed, '限时站');
  assert.equal(STOP_TYPE_LABELS.hail, '招呼站');
  assert.equal(normalizeStopType('标准站'), 'standard');
  assert.equal(normalizeStopType('限时站'), 'timed');
  assert.equal(normalizeStopType('招呼站'), 'hail');
  assert.equal(normalizeStopType('invalid'), undefined);
  assert.equal(normalizeTimedNote('  仅工作日 07:00-09:00 停靠  '), '仅工作日 07:00-09:00 停靠');
  assert.throws(() => normalizeTimedNote('x'.repeat(61)), /最多 60 字/);
});

test('v1 -> v2 migration groups routes, clusters stations within 500m, drops orphaned v1 stops, and verifies parity', () => {
  const v1 = sampleV1City();
  const v2 = migrateCityV1ToV2(v1);
  const v2Again = migrateCityV1ToV2(v1);

  // Deterministic IDs across repeated runs
  assert.deepEqual(v2, v2Again);

  // 2 Route families: "1路" (2 directions) and "专101路" (1 loop direction)
  assert.equal(v2.routes.length, 2);
  const route1 = v2.routes.find(r => r.name === '1路')!;
  assert.ok(route1);
  assert.ok(isRouteId(route1.routeId));
  assert.equal(route1.busCategory, '城市城乡公交');
  assert.equal(route1.stopMode, '逢站必停');
  assert.equal(route1.routeNote, '长安街骨干线');
  assert.equal(route1.directions.length, 2);
  assert.equal(route1.directions[0].role, 'outbound');
  assert.equal(route1.directions[1].role, 'inbound');
  assert.equal(route1.directions[0].source, 'map_base');

  const loopRoute = v2.routes.find(r => r.name === '专101路')!;
  assert.ok(loopRoute);
  assert.equal(loopRoute.directions.length, 1);
  assert.equal(loopRoute.directions[0].role, 'loop');
  assert.equal(loopRoute.directions[0].source, 'community');
  assert.equal(loopRoute.directions[0].suspended, true);
  assert.deepEqual(loopRoute.directions[0].schedule?.departures, ['07:00', '07:30', '08:00']);

  // Orphaned v1 stop "旧站名残留" must not survive migration
  assert.equal(v2.stations.some(s => s.name === '旧站名残留'), false);

  // "天安门西" has 2 clusters: one with 2 platforms (~35m apart) and one distant (~10km away)
  const tamStations = v2.stations.filter(s => s.name === '天安门西');
  assert.equal(tamStations.length, 2);
  assert.deepEqual(tamStations.map(s => s.platformIds.length).sort(), [1, 2]);
  assert.ok(tamStations.every(s => s.stopType === 'standard'));

  // Parity verifier passes
  const report = verifyMigrationParity(v1, v2);
  assert.equal(report.directions, 3);
  assert.equal(report.routes, 2);

  // Parity verifier catches dropped direction
  const broken = { ...v2, routes: [route1] };
  assert.throws(() => verifyMigrationParity(v1, broken), /方向数/);
});

test('v2 stopType overrides (standard / timed / hail) and v2 -> v1 legacy projection', () => {
  const v2 = migrateCityV1ToV2(sampleV1City());
  const tamStation = v2.stations.find(s => s.name === '天安门西' && s.platformIds.length === 2)!;
  tamStation.stopType = 'timed';
  tamStation.timedNote = '06:00-22:00停靠';

  const platform = v2.platforms.find(p => p.platformId === tamStation.platformIds[0])!;
  const route1 = v2.routes.find(r => r.name === '1路')!;
  const stopRef = route1.directions[0].stopRefs.find(ref => ref.platformId === platform.platformId)!;
  stopRef.stopType = 'hail';
  stopRef.timedNote = undefined;

  const validated = normalizeCityDatasetV2(v2);
  const resolvedBase = resolveStopType(tamStation, platform);
  assert.equal(resolvedBase.stopType, 'timed');
  assert.equal(resolvedBase.timedNote, '06:00-22:00停靠');

  const resolvedOverride = resolveStopType(tamStation, platform, stopRef);
  assert.equal(resolvedOverride.stopType, 'hail');

  const legacy = v2ToLegacyCityDataset(validated);
  assert.equal(legacy.schemaVersion, 1);
  assert.equal(legacy.lines.length, 3);
  assert.equal(legacy.lines[0].via_stops?.length, 3);
});

test('Brotli v2 storage round-trip and checksum verification', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'busline-v2-br-'));
  try {
    const v2 = migrateCityV1ToV2(sampleV1City());
    const manifest = await writeCityV2Brotli(dir, v2, { quality: 6 });
    assert.equal(manifest.storage, CITY_V2_BR_STORAGE);
    assert.equal(manifest.schemaVersion, 2);
    assert.equal(manifest.stats.routes, 2);
    assert.equal(manifest.stats.directions, 3);
    assert.ok(manifest.bytes > 0 && manifest.bytes < manifest.rawBytes);

    const loaded = await readCityV2Brotli(dir);
    assert.deepEqual(loaded.data, v2);
    assert.equal(loaded.manifest.sha256, manifest.sha256);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('resolveCityStorage, readCityJSON, and RouteEditBaseline natively read city-v2-br with stop types', async () => {
  const root = await mkdtemp(join(tmpdir(), 'busline-v2-readers-'));
  const releaseDir = join(root, 'release-1');
  const cityDir = join(releaseDir, 'city-data', 'v2', '北京');
  try {
    const v2 = migrateCityV1ToV2(sampleV1City());
    const tamStation = v2.stations.find(s => s.name === '天安门西' && s.platformIds.length === 2)!;
    tamStation.stopType = 'timed';
    tamStation.timedNote = '仅早高峰停靠';
    const manifest = await writeCityV2Brotli(cityDir, v2, { quality: 6, manifestName: 'latest.json' });
    await symlink('release-1', join(root, 'current'));

    // 1. Server resolveCityStorage + readNodeCityV2Br
    const resolved = await resolveCityStorage(
      manifest,
      async () => { throw new Error('unexpected json part read'); },
      async () => { throw new Error('unexpected bvpk read'); },
      { readV2Br: m => readNodeCityV2Br(m, rel => readFile(join(cityDir, rel))) },
    );
    assert.equal(resolved.lines.length, 3);
    const timedStop = resolved.lines[0].via_stops?.find((s: any) => s.name === '天安门西');
    assert.equal(timedStop?.stopType, 'timed');
    assert.equal(timedStop?.timedNote, '仅早高峰停靠');

    // 2. Browser readCityJSON transport
    const browserData = await readCityJSON(
      '/city-data/v2/%E5%8C%97%E4%BA%AC/latest.json',
      (async (input: string | URL | Request) => {
        const path = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
        if (path.endsWith('/latest.json')) {
          return new Response(JSON.stringify(manifest), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        const rel = path.slice(path.lastIndexOf('/v2/') + 1);
        const bytes = await readFile(join(cityDir, rel));
        return new Response(bytes, { status: 200 });
      }) as typeof fetch,
      {
        expectedSnapshotId: manifest.snapshotId,
        decompress: bytes => new Uint8Array(brotliDecompressSync(bytes)),
      },
    );
    assert.equal(browserData.lines.length, 3);
    assert.equal(browserData.lines[0].via_stops?.[1]?.stopType, 'timed');

    // 3. Server RouteEditBaseline
    const baseline = new RouteEditBaseline(root);
    const catalog = await baseline.get('北京');
    assert.equal(catalog.revision, manifest.snapshotId);
    assert.equal(catalog.byTarget.size, 3);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('preserve service qualifiers and disambiguate previously flattened peak routes in line contests', async () => {
  const { contestLineDataset } = await import('../src/utils/contestLineDataset');
  const { normalizeCityDataset } = await import('../src/utils/cityDataset');
  const city = sampleV1City();
  const [regular, peak] = city.lines;
  regular.name = '574路(京原路口东--大灰厂西站)';
  peak.name = '574路(工作日高峰期间)(南营东站--地铁张郭庄站)';
  const migrated = migrateCityV1ToV2({ ...city, lines: [peak, regular] });
  assert.deepEqual(migrated.routes.map(r => r.name).sort(), ['574路', '574路(工作日高峰期间)']);
  const variant = migrated.routes.find(r => r.name.includes('高峰'))!;
  variant.name = '574路';
  const legacy = normalizeCityDataset(v2ToLegacyCityDataset(migrated));
  const repacked = migrateCityV1ToV2(legacy);
  assert.deepEqual(repacked.routes.map(r => r.routeId).sort(), migrated.routes.map(r => r.routeId).sort());
  const filtered = await contestLineDataset(legacy);
  assert.deepEqual(filtered.lines.map(line => line.id), [
    migrated.routes.find(r => r !== variant)!.directions[0].directionId]);
  assert.equal(legacy.lines.length, 2);
  const community = { ...legacy.lines[0], v2RouteId: newBuslineId('BLR') };
  assert.equal((await contestLineDataset({ ...legacy, lines: [...legacy.lines, community] })).lines.length, 2);
});
