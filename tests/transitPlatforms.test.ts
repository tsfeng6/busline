import { platformStopName, stopNameKey } from '../src/utils/stopIdentity';
import { createTransitDetails, stationRelations } from '../src/utils/transitDetails';
import assert from 'node:assert/strict';
import test from 'node:test';
import { orderStationPlatforms, selectStationPlatforms, splitPlatformLines, stationPlatformsAt, type RouteCardDirection } from '../src/features/map/selectionCards';
import { groupTransitPlatforms, platformRoad } from '../src/utils/transitPlatforms';
import { TRANSIT_TILE_EXTENT, tileCoordinates, tileLngLat, type TileRoute, type TileStop } from '../src/utils/transitTiles';

test('a single stroke groups nearby same-name platforms while parallel streets and different names stay separate', () => {
  const z = 15;
  const [x, y] = tileCoordinates([121, 31], z).map(Math.floor);
  const tile = { x, y, z };
  const line = (id: string, offset: number): TileRoute => ({
    city: '苏州', id, name: id, paths: [new Float32Array([100, 400 + offset, 1000, 400 + offset])],
  });
  const first = line('线路甲', 0), close = line('线路乙', 12), nearbyStreet = line('线路丙', 48);
  close.displayPaths = first.paths;
  const station = (name: string, xPosition: number, offset: number, route: TileRoute) => {
    const stop: TileStop = {
      city: '苏州', id: route.id, name, x: xPosition, y: 400 + offset, address: '', lines: [route.name], terminal: false,
    };
    const [lng, lat] = tileLngLat([x + stop.x / TRANSIT_TILE_EXTENT, y + stop.y / TRANSIT_TILE_EXTENT], z);
    return { ...stop, location: { lng, lat }, road: platformRoad(tile, stop, [route]) };
  };
  const a = station('人民路', 260, 0, first), b = station('人民路', 320, 12, close);
  const c = station('人民路', 260, 48, nearbyStreet), d = station('人民路东', 270, 0, first);
  const e = station('人民路', 388, 0, first);
  const subway = station('人民路', 260, 0, line('地铁1号线', 0));
  const groups = groupTransitPlatforms([a, b, c, d, e, subway]);
  assert.deepEqual(groups, [[a, b], [c], [e], [subway], [d]]);
  const visible = groups.map((members, i) => ({
    ...members[0], key: String(i), isBusStop: true as const,
    lines: [...new Set(members.flatMap(stop => stop.lines))],
    members: members.map(stop => ({ ...stop, key: stop.id, isBusStop: true as const })),
  }));
  const distant = { ...visible[0], key: 'far', location: { lng: 122, lat: 31 } };
  assert.deepEqual(stationRelations([...visible, distant]).map(group => group.map(stop => stop.key)),
    [['0', '1', '2'], ['3'], ['far'], ['4']]);
  const chosen = stationPlatformsAt(d.name, [d.location.lng, d.location.lat], visible, '4');
  assert.deepEqual(chosen.map(platform => platform.key), ['4']);
  const platforms = stationPlatformsAt(a.name, [a.location.lng, a.location.lat], visible, '3');
  assert.deepEqual(platforms.map(platform => platform.key), ['1', '3', '0', '2']);
  assert.deepEqual(platforms.map(platform => platform.ordinal), [1, 2, 3, 4]);
  assert.equal(platforms.find(platform => platform.selected)?.key, '3');
  const switched = selectStationPlatforms(platforms, '1');
  assert.deepEqual(switched.map(platform => platform.key), platforms.map(platform => platform.key));
  assert.equal(switched.find(platform => platform.selected)?.key, '1');
});

test('station platforms are numbered from west clockwise', () => {
  const platform = (key: string, lng: number, lat: number) => ({ key, locations: [[lng, lat] as [number, number]], lines: [] as string[] });
  const west = platform('west', -0.001, 0), north = platform('north', 0, 0.001);
  const east = platform('east', 0.001, 0), south = platform('south', 0, -0.001);
  assert.deepEqual(orderStationPlatforms([south, east, north, west]).map(platform => platform.key),
    ['west', 'north', 'east', 'south']);
});

test('the station card keeps separate boxes for each boarding point', () => {
  const direction = (key: string, line: string, lngs?: number[]): RouteCardDirection => ({
    key, line, info: { name: '1路', start: '甲', end: '乙' },
    saved: lngs && {
      id: key, name: line, path: [], stops: [],
      via_stops: lngs.map((lng, i) => ({ id: `${key}-${i}`, name: '人民路', location: { lng, lat: 31 } })),
    },
  });
  const sharedName = '1路(甲--乙)';
  const here = direction('here', sharedName, [121.00001]);
  const elsewhere = direction('elsewhere', sharedName, [121.0001]);
  const tileOnly = direction('tile-only', '1路区间');
  const outsideView = direction('outside-view', '1路支线', [121.0006]);
  const legacy = direction('legacy', '1路接驳');
  const through = direction('through', '1路环线', [121.00021, 121.00061, 121.01]);
  const unknown = direction('unknown', '1路快车');
  const result = splitPlatformLines({
    name: '人民路',
    platformRoutes: new Map([[legacy.line, direction('cached', legacy.line, [121.0001]).saved!]]),
    platforms: [
      { key: 'clicked', locations: [[121, 31], [121.00001, 31]], lines: [sharedName] },
      { key: 'third', locations: [[121.00021, 31]], lines: [tileOnly.line] },
      { key: 'second', locations: [[121.0001, 31]], lines: [sharedName] },
    ],
  }, [{ key: '1', name: '1路', city: '苏州', directions: [here, elsewhere, tileOnly, outsideView, through, legacy, unknown] }]);

  assert.deepEqual(result.platforms.map(({ selected, groups }) => [selected, groups[0].directions.map(entry => entry.key)]), [
    [true, ['here']],
    [false, ['elsewhere', 'legacy']],
    [false, ['tile-only', 'through']],
    [false, ['outside-view', 'through']],
  ]);
  assert.deepEqual(result.unlocated[0].directions.map(entry => entry.key), ['unknown']);
});

test('detail labels stay on the right side of the displayed route and stay upright', () => {
  const positions: number[] = [], labels: string[] = [];
  const ctx = {
    save() {}, restore() {}, strokeText() {},
    translate(_x: number, y: number) { positions.push(y); },
    rotate(angle: number) { assert.ok(Math.cos(angle) >= 0); },
    fillText(text: string) { labels.push(text); },
    measureText() { return { width: 32 }; },
  } as unknown as CanvasRenderingContext2D;
  const details = createTransitDetails(ctx, 800, 400, 17);
  details.addRoute({ city: '北京', id: '328', name: '328路(甲--乙)',
    paths: [Float32Array.of(800, 280, 0, 280)], displayPaths: [Float32Array.of(800, 200, 0, 200)],
  }, (x, y) => [x, y], 0, 0, 4096);
  details.draw([], new Map());
  assert.deepEqual(new Set(labels), new Set(['328路']));
  assert.deepEqual(new Set(positions), new Set([187]));

  // Editor labels must follow the original clickable path, even after display offsets.
  positions.length = 0;
  const editor = createTransitDetails(ctx, 800, 400, 17, true);
  editor.addRoute({ city: '北京', id: '328', name: '328路(甲--乙)',
    paths: [Float32Array.of(800, 280, 0, 280)], displayPaths: [Float32Array.of(800, 200, 0, 200)],
  }, (x, y) => [x, y], 0, 0, 4096);
  editor.draw([], new Map());
  assert.deepEqual(new Set(positions), new Set([267]));
});

test('all shared route numbers stay outside both carriageways even with reversed geometry', () => {
  const rows = new Map<number, Set<string>>();
  let row = 0;
  const ctx = {
    save() {}, restore() {}, strokeText() {}, rotate() {},
    translate(_x: number, y: number) { row = y; },
    fillText(text: string) {
      if (!rows.has(row)) rows.set(row, new Set());
      rows.get(row)!.add(text);
    },
    measureText() { return { width: 72 }; },
  } as unknown as CanvasRenderingContext2D;
  const details = createTransitDetails(ctx, 960, 300, 17);
  const names = ['993路', '646路', '912路', '节假日专线5路'];
  for (const name of names) {
    details.addRoute({ city: '北京', id: name, name, paths: [
      Float32Array.of(0, 100, 960, 100), Float32Array.of(960, 124, 0, 124),
    ] }, (x, y) => [x, y], 0, 0, 4096);
  }
  assert.deepEqual(rows.size, 0);
  details.draw([], new Map());
  assert.deepEqual(rows, new Map([[87, new Set(names)], [137, new Set(names)]]));
});

test('opposite platforms on the same road stay distinct even within 26 metres', () => {
  const road = { point: [116, 40] as [number, number], east: 1, north: 0, rail: false };
  const a = { name: '天骄俊园小区', location: { lng: 116, lat: 40 }, road };
  const b = { ...a, location: { lng: 116.00024, lat: 40 }, road: { ...road, east: -1 } };
  assert.deepEqual(groupTransitPlatforms([a, b]), [[a], [b]]);
});

test('coincident bus stops take precedence over conflicting road projections at 前湾综保区西门', () => {
  const name = '前湾综保区西门';
  const point: [number, number] = [120.17289, 35.98367];
  const road = { point, east: 1, north: 0, rail: false };
  const a = { name, location: { lng: point[0], lat: point[1] }, road, lines: ['1058路'] };
  const neighbor = { ...a, location: { ...a.location, lng: 120.173 }, lines: ['1001路'] };
  const b = { ...a, location: { ...a.location, lng: 120.172893 }, road: { ...road, east: -1 }, lines: ['1308路', '1822路'] };
  assert.deepEqual(groupTransitPlatforms([a, neighbor, b]), [[a, b], [neighbor]]);
  assert.deepEqual(groupTransitPlatforms([b, neighbor, a]), [[b, a], [neighbor]]);
  const offset = { ...b, road: { ...road, point: [120.17289, 35.98372] as [number, number] } };
  assert.deepEqual(groupTransitPlatforms([a, offset]), [[a, offset]]);
});

test('the three-metre fallback does not bridge a street, names or rail stops', () => {
  const stop = (metres: number) => ({ name: '西门', location: { lng: 120, lat: 36 + metres / 111195 }, lines: ['1路'] });
  const a = stop(0), b = stop(2.99), c = stop(3.01);
  const rail = { ...a, lines: ['地铁1号线'] }, other = { ...a, name: '西门东' };
  assert.deepEqual(groupTransitPlatforms([a, b, c, rail, other]), [[a, b], [c], [rail], [other]]);
});

test('辽源市第五中学 shares a platform across ordinary and short-turn services', () => {
  const ordinary = { name: '市第五中学', location: { lng: 125.13466089963913, lat: 42.84953096586795 }, lines: ['16路'] };
  const interval = { name: '市第五中学（区间）', location: { lng: 125.13466, lat: 42.84953 }, lines: ['6路', '12路'] };
  const other = { ...ordinary, name: '市第五中学（东门）' };
  assert.deepEqual(groupTransitPlatforms([ordinary, interval, other]), [[ordinary, interval], [other]]);
  assert.equal(platformStopName(interval.name), ordinary.name);
  assert.equal(platformStopName('市第五中学(区间站)'), ordinary.name);
  assert.equal(platformStopName('市场（区间临时站）'), '市场（区间临时站）');
  assert.notEqual(stopNameKey(interval.name), stopNameKey(ordinary.name));
});
