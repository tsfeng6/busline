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
  const chosen = stationPlatformsAt(d.name, [d.location.lng, d.location.lat], visible, '4');
  assert.deepEqual(chosen.map(platform => platform.key), ['4']);
  const platforms = stationPlatformsAt(a.name, [a.location.lng, a.location.lat], visible, '3');
  assert.deepEqual(platforms.map(platform => platform.key), ['3', '0', '1', '2']);
  assert.deepEqual(new Set(platforms.map(platform => platform.ordinal)), new Set([1, 2, 3, 4]));
  const switched = selectStationPlatforms(platforms, '1');
  assert.deepEqual(switched.map(platform => platform.key), ['1', '3', '0', '2']);
  const ordinals = new Map(platforms.map(platform => [platform.key, platform.ordinal]));
  assert.ok(switched.every(platform => platform.ordinal === ordinals.get(platform.key)));
});

test('station platforms are numbered from west clockwise', () => {
  const platform = (key: string, lng: number, lat: number) => ({ key, locations: [[lng, lat]] as const, lines: [] as string[] });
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
