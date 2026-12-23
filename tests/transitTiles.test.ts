import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { mirrorCitySnapshots } from '../scripts/publish-city-static';
import { tileRoutePaths } from '../scripts/transit-tiles';
import { packCitySnapshot } from '../scripts/city-bvpk-files';
import { cityStorageFiles } from '../scripts/city-storage-files';
import { normalizeCityDataset } from '../src/utils/cityDataset';
import { TransitTileCache } from '../src/utils/transitTileCache';
import { nearbyTileRoutes } from '../src/utils/nearbyTransitTiles';
import { isLineOperating } from '../src/utils/timeline';
import { mergeTransitRoadStrokes } from '../src/utils/transitRoadStrokes';
import { decodeTransitTile } from '../src/utils/transitTileDecode';
import { PLANNER_TILES_BASE, plannerStopTile } from '../src/utils/plannerTileData';
import {
  tileKey, tileLngLat, tilesInBounds, tileAncestor, transitLevel, timelineTransitLevel, TIMELINE_TILE_ZOOM, transitTileSource, transitPackTile, transitPackLocation, transitTileIndexed, validTransitTileIndex,
  type TileRoute, type TransitTileData,
} from '../src/utils/transitTiles';

test('a path crossing tiles retains matching clipped endpoints and full-resolution interior points', () => {
  const z = 15, x = 26950, y = 12430;
  const from = tileLngLat([x - .25, y + .5], z);
  const middle = tileLngLat([x + .25, y + .52], z);
  const to = tileLngLat([x + 2.25, y + .5], z);
  const paths = tileRoutePaths([from, middle, to], z);
  assert.equal(paths.size, 4);
  const west = paths.get(tileKey({ z, x: x - 1, y }))![0];
  const east = paths.get(tileKey({ z, x, y }))![0];
  assert.equal(west.at(-2), 4096);
  assert.equal(east[0], 0);
  assert.equal(west.at(-1), east[1]);
  assert.deepEqual(east.slice(2, 4), [1024, 2130]);
  assert.ok(paths.has(tileKey({ z, x: x + 1, y })));
});

test('viewport strokes merge same-direction carriageways and ramps while preserving opposing tracks', () => {
  const route = (id: string, ...path: number[]): TileRoute => ({
    city: '北京', id, name: id, paths: [Float32Array.from(path)],
  });
  const tile = { z: 15, x: 26982, y: 12410 };
  const main = route('a', 0, 1500, 4096, 1500);
  const sameDirection = route('ab', 0, 1506, 4096, 1506);
  const opposite = route('b', 4096, 1520, 0, 1520);
  const anotherOpposite = route('bb', 4096, 1525, 0, 1525);
  const distantParallel = route('bc', 0, 1549, 4096, 1549);
  const diverges = route('c', 400, 1506, 1400, 1506, 2200, 2000);
  const crossing = route('d', 900, 1000, 900, 2000);
  const separate = route('e', 300, 1670, 3500, 1670);
  const ramp = route('f', 2100, 2200, 3200, 2700);
  const sameRamp = route('g', 2100, 2206, 3200, 2706);
  const subway = { ...route('0', 0, 1530, 4096, 1530), name: '地铁1号线' };
  const merged = mergeTransitRoadStrokes([
    separate, opposite, anotherOpposite, main, sameDirection, distantParallel, diverges, crossing, ramp, sameRamp, subway,
  ], tile);
  assert.ok([...merged.get(sameDirection)![0]].filter((_, i) => i % 2).every(y => y === 1500));
  assert.equal(merged.has(opposite), false);
  assert.equal(merged.has(distantParallel), false);
  const opposingDisplay = [...merged.get(anotherOpposite)![0]];
  assert.ok(opposingDisplay.filter((_, i) => i % 2).every(y => y === 1520));
  assert.deepEqual(opposingDisplay.slice(0, 2), [4096, 1520]);
  assert.deepEqual(opposingDisplay.slice(-2), [0, 1520]);
  assert.deepEqual([...anotherOpposite.paths[0]], [4096, 1525, 0, 1525]);
  assert.deepEqual([...merged.get(diverges)![0].slice(-2)], [2200, 2000]);
  assert.equal(merged.has(crossing), false);
  assert.equal(merged.has(subway), false);
  assert.equal(merged.has(separate), false);
  assert.equal(merged.has(sameRamp), true);
});

test('a short shared road section consolidates the close strokes and leaves the turn in place', () => {
  const road: TileRoute = { id: 'a', city: '北京', name: 'A', paths: [Float32Array.of(0, 1600, 4096, 1600)] };
  const turn: TileRoute = { id: 'b', city: '北京', name: 'B', paths: [Float32Array.of(1200, 1606, 1310, 1606, 1800, 2100)] };
  const [display] = mergeTransitRoadStrokes([road, turn], { z: 15, x: 26982, y: 12410 }).get(turn)!;
  assert.deepEqual([...display.slice(0, 2)], [1200, 1600]);
  assert.deepEqual([...display.slice(-2)], [1800, 2100]);
});

test('brief parallel approaches between separate streets keep their own geometry', () => {
  const a: TileRoute = { id: 'a', city: '北京', name: 'A', paths: [Float32Array.of(0, 1600, 4096, 1600)] };
  const b: TileRoute = { id: 'b', city: '北京', name: 'B', paths: [Float32Array.of(1200, 1660, 1440, 1660, 1800, 2100)] };
  assert.equal(mergeTransitRoadStrokes([a, b], { z: 15, x: 26982, y: 12410 }).size, 0);
});

test('viewport levels and exact child readiness preserve the coarse parent during pan and zoom', () => {
  assert.deepEqual([3, 12, 12.99, 13, 14.8, 15, 20].map(transitLevel), [null, null, null, 13, 13, 15, 15]);
  assert.deepEqual([7, 9, 11.5, 13, 15].map(zoom => timelineTransitLevel(zoom, true)), [null, 10, 10, 13, 15]);
  assert.equal(timelineTransitLevel(11.5, false), null);
  const child = { z: 15, x: 26950, y: 12430 };
  const parent = tileAncestor(child, 13);
  const index = new Set([tileKey(parent), tileKey(child)]), loaded = new Set([tileKey(parent)]);
  assert.deepEqual(transitTileSource(child, tile => index.has(tileKey(tile)), key => loaded.has(key)), parent);
  const overview = tileAncestor(child, TIMELINE_TILE_ZOOM);
  const onlyOverview = (key: string) => key === tileKey(overview);
  assert.deepEqual(transitTileSource(child, () => true, onlyOverview, true), overview);
  assert.equal(transitTileSource(child, () => true, onlyOverview), null);
  loaded.add(tileKey(child));
  assert.deepEqual(transitTileSource(child, tile => index.has(tileKey(tile)), key => loaded.has(key)), child);
  assert.equal(transitTileSource({ ...child, x: child.x + 1 }, tile => index.has(tileKey(tile)), key => loaded.has(key)), null);
  const [west, north] = tileLngLat([child.x + .1, child.y + .1], child.z);
  const [east, south] = tileLngLat([child.x + .9, child.y + .9], child.z);
  assert.deepEqual(tilesInBounds([west, south, east, north], 15, 1)[0], child);
  assert.equal(tilesInBounds([west, south, east, north], 15, 1).length, 9);
});

test('single publication merges Beijing, Baoding and Langfang from BVPK1, legacy JSON and gzip parts', async () => {
  const root = mkdtempSync(join(tmpdir(), 'busline-transit-test-'));
  try {
    const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'pipe', encoding: 'utf8' }).trim();
    const put = (path: string, content: string | Buffer) => {
      const target = join(root, path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, content);
    };
    git('init');
    git('config', 'user.name', 'Test');
    git('config', 'user.email', 'test@example.invalid');
    const id = '2026-11-22T00-00-00-000Z-abcdef123456';
    const stop = [116.2, 39.5];
    const cities = ['北京', '保定', '廊坊'];
    for (const [i, name] of cities.entries()) {
      const prefix = 'city-data/v2/' + name;
      const data = normalizeCityDataset({
        schemaVersion: 1, scope: 'city', coverage: 'observed', city: name + '市', capturedAt: '2026-11-22T00:00:00Z',
        filtered: false, retrievalComplete: true,
        stops: [{ id: 's', name: '边界站', address: '1路', location: stop }],
        lines: [{ id: 'route', name: '1路', stime: '05:30', etime: '22:00', path: [[116.17, 39.5], [116.25, 39.5]],
          via_stops: [{ name: '边界站', location: stop }, { name: '下一站', location: [116.25, 39.5] }] }],
      });
      put(prefix + '/meta.json', JSON.stringify({ snapshotId: id }));
      if (i === 0) {
        const { files, manifest } = await packCitySnapshot(data, prefix, id);
        for (const file of files) put(file.path, file.content);
        put(prefix + '/latest.json', JSON.stringify(manifest));
      } else if (i === 1) {
        put(prefix + '/latest.json', JSON.stringify(data));
      } else {
        for (const file of cityStorageFiles(data, prefix, id, true, 450)) put(file.path, file.content);
      }
    }
    git('add', '.');
    git('commit', '-m', 'mixed fixtures');
    const out = join(root, 'out'), layers = join(root, 'layers'), publicationCache = join(root, 'publication-cache');
    const result = await mirrorCitySnapshots('HEAD', out, root, layers, publicationCache);
    assert.equal(result.cities, 3);
    const repeated = await mirrorCitySnapshots('HEAD', out, root, layers, publicationCache);
    assert.equal(repeated.reused, 3, 'unchanged cities reuse both contribution and overview caches');
    const readPlannerIndex = () => JSON.parse(readFileSync(join(out, PLANNER_TILES_BASE, 'index.json'), 'utf8'));
    const planning = readPlannerIndex();
    assert.deepEqual(planning.tiles[plannerStopTile([stop[0], stop[1]])].sort(), [...cities].sort());
    for (const name of cities) {
      const packed = readFileSync(join(out, PLANNER_TILES_BASE, name, planning.cities[name], 'routes/0.gz'));
      const [first] = JSON.parse(gunzipSync(packed).toString());
      assert.deepEqual(first[2].map(([,, station]: [number, number, string]) => station), ['边界站', '下一站']);
      assert.equal(!!first[3], name === '北京');
    }
    const index = JSON.parse(readFileSync(join(out, 'city-data/v2/transit.json'), 'utf8'));
    assert.ok(validTransitTileIndex(index));
    assert.equal(index.revision, git('rev-parse', 'HEAD'));
    assert.deepEqual(index.timelineCities?.map(city => city.hours), cities.map(() => [['05:30', '22:00', 1]]));
    for (const z of [TIMELINE_TILE_ZOOM, 13, 15]) {
      const [tile] = tilesInBounds([stop[0], stop[1], stop[0], stop[1]], z);
      const group = transitPackLocation(tile);
      assert.ok(transitTileIndexed(index)(tile));
      const pack = readFileSync(join(out, 'city-data/v2', index.base, group.key + '-' + index.groups[group.key][1] + '.pack'));
      const tileBytes = transitPackTile(pack, group.slot, group.slots);
      const stream = new Blob([new Uint8Array(tileBytes)]).stream();
      const decoded = await decodeTransitTile(stream.pipeThrough(new DecompressionStream('gzip')), new AbortController().signal);
      assert.ok(gunzipSync(tileBytes).byteLength > 0);
      assert.deepEqual(decoded.routes.map(route => route.city).sort(), cities.map(name => name + '市').sort());
      assert.ok(decoded.routes.every(route => route.stime === '05:30' && route.etime === '22:00'));
      assert.equal(decoded.stops.length, z === TIMELINE_TILE_ZOOM ? 0 : 3);
      assert.ok(decoded.routes.every(route => isLineOperating(route, 720) && isLineOperating(route, 0) === false));
      assert.ok(decoded.stops.every(stop => stop.terminal && stop.lines.includes('1路')));
      assert.deepEqual(nearbyTileRoutes([{ tile, data: decoded }], [116.2, 39.5]).map(route => route.city).sort(), cities.map(name => name + '市').sort());
    }
    // Change only Baoding.  Its border tile must be rebuilt from all three
    // city contributions instead of replacing Beijing and Langfang records.
    const baodingPath = join(root, 'city-data/v2/保定/latest.json');
    const baoding = JSON.parse(readFileSync(baodingPath, 'utf8'));
    baoding.lines[0].name = '2路';
    baoding.lines[0].stime = '06:00';
    writeFileSync(baodingPath, JSON.stringify(baoding));
    git('add', '.'); git('commit', '-m', 'update baoding');
    const incremental = await mirrorCitySnapshots('HEAD', out, root, layers, publicationCache);
    assert.equal(incremental.reused, 2);
    assert.equal(incremental.recomputed.overviewTiles, 0, 'schedules and names do not affect coverage');
    assert.equal(incremental.recomputed.overviewLayers, 0);
    assert.ok(incremental.recomputed.transitGroups > 0);
    const nextPlanning = readPlannerIndex();
    assert.equal(nextPlanning.cities['北京'], planning.cities['北京']);
    assert.equal(nextPlanning.cities['廊坊'], planning.cities['廊坊']);
    assert.notEqual(nextPlanning.cities['保定'], planning.cities['保定']);
    assert.deepEqual(nextPlanning.tiles[plannerStopTile([stop[0], stop[1]])].sort(), [...cities].sort());
    const nextIndex = JSON.parse(readFileSync(join(out, 'city-data/v2/transit.json'), 'utf8'));
    const [tile] = tilesInBounds([stop[0], stop[1], stop[0], stop[1]], 13);
    const group = transitPackLocation(tile);
    const pack = readFileSync(join(out, 'city-data/v2', nextIndex.base, group.key + '-' + nextIndex.groups[group.key][1] + '.pack'));
    const bytes = transitPackTile(pack, group.slot, group.slots);
    const decoded = await decodeTransitTile(new Blob([new Uint8Array(bytes)]).stream().pipeThrough(new DecompressionStream('gzip')), new AbortController().signal);
    assert.deepEqual(decoded.routes.map(route => route.city).sort(), cities.map(name => name + '市').sort());
    assert.ok(decoded.routes.some(route => route.city === '保定市' && route.name === '2路' && route.stime === '06:00'));

    const repaint = async (name: string, busCategory?: string) => {
      Object.assign(baoding.lines[0], {name, busCategory});
      writeFileSync(baodingPath, JSON.stringify(baoding));
      git('add', 'city-data/v2/保定/latest.json'); git('commit', '-m', 'change route style');
      return (await mirrorCitySnapshots('HEAD', out, root, layers, publicationCache)).recomputed.overviewTiles;
    };
    assert.ok(await repaint('2路', '城乡客运班线') > 0, 'an explicit tag recolours existing geometry');
    assert.equal(await repaint('机场巴士', '城乡客运班线'), 0, 'explicit tag takes precedence');
    assert.ok(await repaint('机场巴士') > 0, 'removing a tag restores inference');
    assert.ok(await repaint('2路') > 0, 'rename can change the inferred category');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('stream decoder handles UTF-8 record boundaries and refuses truncated or canceled tiles', async () => {
  const bytes = new TextEncoder().encode('[0,"北京市","id","1路",[[0,0,4096,4096]]]\n');
  const stream = (value: Uint8Array) => new ReadableStream<Uint8Array>({
    start(controller) { for (const byte of value) controller.enqueue(Uint8Array.of(byte)); controller.close(); },
  });
  const controller = new AbortController();
  const result = await decodeTransitTile(stream(bytes), controller.signal);
  assert.equal(result.routes[0].city, '北京市');
  assert.ok(result.routes[0].paths[0] instanceof Float32Array);
  await assert.rejects(decodeTransitTile(stream(bytes.subarray(0, -1)), controller.signal), /Truncated/);
  controller.abort();
  await assert.rejects(decodeTransitTile(stream(bytes), controller.signal), { name: 'AbortError' });
});

test('stream decoder keeps compact route operating hours and accepts pre-existing tiles', async () => {
  const stream = (record: string) => new Blob([record]).stream();
  const fresh = await decodeTransitTile(stream('[0,"北京市","id","1路","05:30","22:00",[[0,0,4096,4096]]]\n'), new AbortController().signal);
  assert.deepEqual({ stime: fresh.routes[0].stime, etime: fresh.routes[0].etime }, { stime: '05:30', etime: '22:00' });
  const legacy = await decodeTransitTile(stream('[0,"北京市","id","1路",[[0,0,4096,4096]]]\n'), new AbortController().signal);
  assert.equal(legacy.routes[0].stime, undefined);
  assert.equal(legacy.routes[0].etime, undefined);
});

test('transit tiles carry fixed and dated schedule flags without distributing departure times', async () => {
  const stream = new Blob([
    [0, '北京市', 'fixed', '定班测试线', '', '', [[1, 2, 3, 4]], 6],
    [0, '北京市', 'frequency', '定频测试线', '', '', [[1, 2, 3, 4]], 4],
  ].map(record => JSON.stringify(record) + '\n')).stream();
  const tile = await decodeTransitTile(stream, new AbortController().signal);
  assert.equal(tile.routes[0].fixedSchedule, true);
  assert.equal(tile.routes[0].datedSchedule, true);
  assert.equal(tile.routes[1].fixedSchedule, undefined);
  assert.equal(tile.routes[1].datedSchedule, true);
  assert.equal(tile.routes[0].suspended, undefined);
  assert.equal(tile.routes[0].stime, undefined);
});
test('viewport cache bounds decoded memory, cancels irrelevant work and defers prefetch until idle', async () => {
  const requests: { key: string; signal: AbortSignal; done: (tile: TransitTileData) => void }[] = [];
  const data = (bytes: number): TransitTileData => ({ bytes, routes: [], stops: [] });
  let now = 0;
  const nextTick = () => new Promise(resolve => setImmediate(resolve));
  const cache = new TransitTileCache((key, signal) =>
    new Promise(done => requests.push({ key, signal, done })), () => {}, 10, 2, () => now);
  cache.update(['a', 'b'], ['neighbor']);
  cache.pause();
  cache.update(['b', 'c'], ['neighbor'], true);
  assert.equal(requests[0].signal.aborted, true);
  assert.equal(requests[1].signal.aborted, false);
  assert.deepEqual(requests.map(request => request.key), ['a', 'b', 'c']);
  requests[0].done(data(9));
  requests[1].done(data(4));
  requests[2].done(data(4));
  await nextTick();
  assert.equal(cache.has('a'), false);
  assert.equal(cache.bytes, 8);
  assert.equal(requests.at(-1)!.key, 'neighbor');
  requests.at(-1)!.done(data(4));
  await nextTick();
  assert.equal(cache.has('neighbor'), false);
  assert.equal(cache.bytes, 8);
  cache.update(['c', 'd'], []);
  requests.at(-1)!.done(data(5));
  await nextTick();
  assert.equal(cache.has('b'), false);
  assert.equal(cache.bytes, 9);
  now = 11000;
  cache.update(['neighbor'], []);
  requests.at(-1)!.done(data(4));
  await nextTick();
  assert.equal(cache.has('neighbor'), true);
  assert.ok(cache.bytes <= 10);
  cache.dispose();
  assert.equal(cache.bytes, 0);
});

test('shared centreline separates to the right in both directions without changing source geometry', () => {
  const east = { city: '北京', id: 'a', name: 'F85路', paths: [Float32Array.of(100, 500, 1500, 500)] };
  const west = { ...east, id: 'b', paths: [Float32Array.of(1500, 500, 100, 500)] };
  const same = { ...east, id: 'c', name: 'F93路' };
  const result = mergeTransitRoadStrokes([west, same, east], { z: 15, x: 26982, y: 12410 });
  assert.ok(result.get(east)![0][1] > 510);
  assert.ok(result.get(west)![0][1] < 490);
  assert.deepEqual(result.get(same), result.get(east));
  assert.equal(east.paths[0][1], 500);
  assert.equal(west.paths[0][1], 500);
});

test('opposing traces do not exchange sides when they briefly converge or differ by one tile unit', () => {
  const tile = { z: 15, x: 26982, y: 12410 };
  const east = { city: '北京', id: 'a', name: 'F30路', paths: [Float32Array.of(0, 500, 4096, 500)] };
  for (const path of [
    Float32Array.of(4096, 520, 2400, 500, 1200, 500, 0, 520),
    Float32Array.of(4096, 501, 0, 501),
    Float32Array.of(4096, 500, 2400, 500, 2400, 1300),
  ]) {
    const west = { ...east, id: 'b', paths: [path] };
    const result = mergeTransitRoadStrokes([west, east], tile);
    assert.equal(result.size, 0);
  }
});

test('switching between nearby reference lines never cuts diagonally across a straight road', () => {
  const route = (id: string, ...path: number[]): TileRoute => ({
    city: '玉林', id, name: id, paths: [Float32Array.from(path)],
  });
  const left = route('a', 0, 994, 1800, 994);
  const right = route('b', 1800, 1006, 4096, 1006);
  const straight = route('c', 0, 1000, 4096, 1000);
  const result = mergeTransitRoadStrokes([straight, left, right], { z: 15, x: 26982, y: 12410 });
  const path = result.get(straight)![0];
  assert.equal(path[1], 994);
  assert.equal(path.at(-1), 1006);
  for (let i = 3; i < path.length; i += 2) assert.ok(Math.abs(path[i] - path[i - 2]) < 4);
});

test('Fangshan Yaoshang shared right-angle turn keeps both directions on the junction', () => {
  const tile = { z: 15, x: 26961, y: 12450 };
  const inbound = { city: '北京', name: 'F30路', id: 'a', paths: [Float32Array.of(0,3698, 142,3685, 142,3995)] };
  const outbound = { ...inbound, id: 'b', paths: [Float32Array.of(142,4000, 142,3685, 0,3698)] };
  assert.equal(mergeTransitRoadStrokes([inbound, outbound], tile).size, 0);
});

test('Qingyuan Road keeps elevated and surface routes distinct even through long parallel runs', () => {
  const tile = { z: 15, x: 26973, y: 12436 };
  const surface = { city: '北京', name: '366路', id: 'a',
    paths: [Float32Array.of(3952, 0, 3976, 300, 3998, 600, 4023, 900, 4048, 1200)] };
  const elevated = { ...surface, name: '兴41路', id: 'b',
    paths: [Float32Array.of(3983, 0, 4006, 300, 4030, 600, 4056, 900, 4083, 1200)] };
  for (const first of [surface, elevated]) {
    const second = first === surface ? elevated : surface;
    assert.equal(mergeTransitRoadStrokes([{ ...first, id: '0' }, second], tile).size, 0);
  }
});

import { TransitTilePublisher } from '../scripts/transit-tiles';
import { BUS_CATEGORIES, BUS_CATEGORY_DRAW_ORDER } from '../src/utils/routeTags';
import { createTileCategoryResolver } from '../src/utils/tileCategory';

test('all explicit categories survive compact packs even for names suggesting ordinary buses', async t => {
  const rows = new Map<string,string>();
  const lines = BUS_CATEGORIES.map((busCategory,i) => ({
    id:String(i),name:'微醺巴士夜间都市线',busCategory,path:[[120,36],[120.001,36.001]],stime:'06:00',etime:'20:00',
  }));
  const city = normalizeCityDataset({schemaVersion:1,city:'青岛市',scope:'city',capturedAt:new Date().toISOString(),
    filtered:false,retrievalComplete:false,coverage:'observed',lines,stops:[{name:'甲',location:[120,36]}]});
  const dir = mkdtempSync(join(tmpdir(),'bus-tag-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  new TransitTilePublisher(dir).add(city,(key,data)=>rows.set(key,data));
  for (const z of [10,13,15]) {
    const row = [...rows].find(([key])=>key.startsWith(z+'/'));
    assert.ok(row);
    const decoded = await decodeTransitTile(new Response(row[1]).body!,new AbortController().signal);
    assert.deepEqual(decoded.routes.map(r=>r.busCategory),BUS_CATEGORIES);
  }
  assert.deepEqual(new Set(BUS_CATEGORY_DRAW_ORDER),new Set(BUS_CATEGORIES));
});

test('old tiles resolve category by direction and repaint once per city', async t => {
  const route = {city:'青岛市',id:'a',name:'微醺巴士夜间都市线'};
  let done!: () => void;
  const notify = new Promise<void>(resolve=>{done=resolve;});
  const request = t.mock.method(globalThis,'fetch',async ()=>Response.json([['a','旅游专线']]));
  const category = createTileCategoryResolver(new AbortController().signal,done);
  assert.equal(category(route),'城市城乡公交');
  category(route);
  await notify;
  assert.equal(category(route),'旅游专线');
  assert.equal(category({...route,id:'b'}),'城市城乡公交');
  assert.equal(category({...route,busCategory:'其他'}),'其他');
  assert.equal(request.mock.callCount(),1);
});
