import test from 'node:test';
import assert from 'node:assert/strict';
import { brotliDecompressSync } from 'node:zlib';
import type { BusLine } from '../src/types';
import type { CityDataset } from '../src/utils/cityDataset';
import type { Point } from '../src/utils/localTransit';
import { packCitySnapshot } from '../scripts/city-bvpk-files';
import { publishPlannerCity } from '../scripts/planner-tiles';
import { searchPlannerTiles } from '../src/utils/lazyBusPlanner';
import { finishPlannerTilePlan } from '../src/utils/plannerTileClient';
import { PLANNER_TILES_BASE, plannerStopTile, type PlannerIndex } from '../src/utils/plannerTileData';
import { estimateWalking } from '../src/utils/plannerWalking';

const point = (lng: number): Point => [lng, 40];
function line(id: string, name: string, first: number, second: number): BusLine {
  return { id, name, stops: [],
    path: [point(first), [first + (second - first) / 2, 40.005], point(second)],
    via_stops: [first, second].map(lng => ({ name: String(lng), location: { lng, lat: 40 } })),
  };
}
const city = (name: string, lines: BusLine[]): CityDataset => ({
  city: name, schemaVersion: 1, scope: 'city', coverage: 'observed', capturedAt: new Date().toISOString(),
  retrievalComplete: true, filtered: false, stops: [], lines,
});

async function fixture() {
  const files = new Map<string, Uint8Array>();
  const hosts = [
    city('北京', [line('a', '1路', 116.0, 116.4), line('opposite', '1路', 116.4, 116.0)]),
    city('廊坊', [line('b', '2路', 116.402, 116.7), line('metro', '地铁3号线', 116.4, 117)]),
    city('天津', [line('c', '3路', 116.702, 117.0)]),
    city('上海', [line('irrelevant', '103路', 121.0, 121.4)]),
  ];
  const index: PlannerIndex = { version: 1, cities: {}, tiles: {} };
  for (const data of hosts) {
    const key = data.city;
    const snapshot = await packCitySnapshot(data, 'city-data/v1/' + key, 'fixture');
    for (const file of snapshot.files) files.set(file.path, file.content);
    const planner = await publishPlannerCity(key, key + '/fixture', data, snapshot.manifest,
      async (path, content) => { files.set(path, content); });
    index.cities[key] = planner.revision;
    for (const tile of planner.tiles) (index.tiles[tile] ??= []).push(key);
  }
  files.set(PLANNER_TILES_BASE + '/index.json', new TextEncoder().encode(JSON.stringify(index)));
  const requests: string[] = [];
  let active = 0, peak = 0;
  const transport: typeof fetch = async url => {
    const path = decodeURIComponent(new URL(String(url)).pathname.slice(1));
    requests.push(path);
    active++;
    peak = Math.max(peak, active);
    await new Promise(resolve => setTimeout(resolve, 1));
    active--;
    const bytes = files.get(path);
    return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
  };
  return { transport, requests, peak: () => peak, index };
}

const from = { city: '北京', name: '起点', location: point(116.0) };
const to = { city: '天津', name: '终点', location: point(117.0) };
const base = 'https://busline.example/';
const signal = () => new AbortController().signal;

test('finds a directed cross-city connection with parallel stop tiles and reads full geometry only after choosing rides', async () => {
  const f = await fixture();
  const rides = await searchPlannerTiles(base, from, to, 1000, [], signal(), f.transport);
  assert.ok(rides);
  assert.deepEqual(rides.map(ride => ride.id), ['a', 'b', 'c']);
  assert.ok(rides.every(ride => ride.from < ride.to));
  assert.ok(f.peak() > 1);
  assert.ok(f.requests.every(path => path.startsWith(PLANNER_TILES_BASE)));
  assert.ok(f.requests.every(path => !path.includes('上海')));
  assert.equal(new Set(f.requests).size, f.requests.length);
  const plan = await finishPlannerTilePlan(base, from, to, rides, 1000, estimateWalking,
    async () => assert.fail('BVPK-backed rides must not load a whole city'), signal(), f.transport, brotliDecompressSync);
  assert.ok(plan);
  assert.deepEqual(plan.steps.map(step => step.mode), ['BUS', 'WALK', 'BUS', 'WALK', 'BUS']);
  assert.deepEqual(plan.steps[0].path[1], [116.2, 40.005]);
  assert.equal(f.requests.filter(path => path.endsWith('.bvpk')).length, 3);
});

test('honors route filters, direction and walking budget without fetching display geometry', async () => {
  const f = await fixture();
  assert.equal(await searchPlannerTiles(base, from, to, 1000, ['2路'], signal(), f.transport), null);
  assert.equal(await searchPlannerTiles(base, to, from, 1000, [], signal(), f.transport), null);
  assert.equal(await searchPlannerTiles(base, from, to, 20, [], signal(), f.transport), null);
  assert.ok(f.requests.every(path => !path.endsWith('.bvpk')));
  assert.ok(f.index.tiles[plannerStopTile(point(116.4))].includes('廊坊'));
});

test('rejects a walking leg before fetching shapes and treats missing indexes as unavailable', async () => {
  const f = await fixture();
  const rides = await searchPlannerTiles(base, from, to, 1000, [], signal(), f.transport);
  assert.ok(rides);
  assert.equal(await finishPlannerTilePlan(base, from, to, rides, 1000, async () => null,
    async () => assert.fail('walking verification failed'), signal(), f.transport), null);
  assert.ok(f.requests.every(path => !path.endsWith('.bvpk')));
  await assert.rejects(searchPlannerTiles(base, from, to, 1000, [], signal(),
    async () => new Response(null, { status: 404 })), /规划索引暂不可用/);
});
