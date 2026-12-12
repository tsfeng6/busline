import assert from 'node:assert/strict';
import test from 'node:test';
import { splitPlatformLines, type RouteCardDirection } from '../src/features/map/selectionCards';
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
  assert.deepEqual(groupTransitPlatforms([a, b, c, d, e, subway]), [[a, b], [c], [e], [subway], [d]]);
});

test('the station card partitions directions of one route family by the actual boarding points', () => {
  const direction = (key: string, line: string, lng?: number): RouteCardDirection => ({
    key, line, info: { name: '1路', start: '甲', end: '乙' },
    saved: lng === undefined ? undefined : {
      id: key, name: line, path: [], stops: [], via_stops: [{ id: key, name: '人民路', location: { lng, lat: 31 } }],
    },
  });
  const sharedName = '1路(甲--乙)';
  const here = direction('here', sharedName, 121);
  const elsewhere = direction('elsewhere', sharedName, 121.0001);
  const tileOnly = direction('tile-only', '1路区间');
  const result = splitPlatformLines({ name: '人民路', platformLocations: [[121, 31]], platformLines: [sharedName, tileOnly.line] },
    [{ key: '1', name: '1路', city: '苏州', directions: [here, elsewhere, tileOnly] }]);
  assert.deepEqual(result.platform[0].directions.map(entry => entry.key), ['here', 'tile-only']);
  assert.deepEqual(result.others[0].directions.map(entry => entry.key), ['elsewhere']);
});
