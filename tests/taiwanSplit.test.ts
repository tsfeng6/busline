import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { splitByServedCity } from '../scripts/split-taiwan';
import { migrateCityV1ToV2 } from '../scripts/city-v2-migrate-lib';
import { normalizeCityDatasetV2 } from '../src/utils/cityDatasetV2';
import { PROVINCE_CITIES } from '../src/data/provinceCities';
import { decodeMapCityBoundaries, findMapCity } from '../src/utils/mapCityBoundaries';
import type { Point } from '../src/utils/localTransit';

const cities = PROVINCE_CITIES['台湾省'];
const bounds = decodeMapCityBoundaries(JSON.parse(readFileSync(new URL('../public/city-boundaries-v1.json', import.meta.url), 'utf8')))
  .filter(b => cities.includes(b.name));
test('Taiwan city and county names have separate offline boundaries', () => {
  assert.equal(bounds.length, 20);
  for (const b of bounds) assert.equal(findMapCity(bounds, b.center)?.name, b.name);
  assert.equal(findMapCity(bounds, [121.517, 25.044])?.name, '台北市');
  assert.equal(findMapCity(bounds, [120.306, 22.634])?.name, '高雄市');
});

test('same-number directions are assigned independently and cross-city trips keep every stop', () => {
  const paths: Point[][] = [
    [[121.517,25.044],[121.56,25.04]],
    [[120.306,22.634],[120.31,22.64]],
    [[121.517,25.044],[121.46,25.01],[121.56,25.04]],
  ];
  const data = migrateCityV1ToV2({
    schemaVersion: 1, city: '台湾数据1', capturedAt: '2026-12-01T00:00:00.000Z', scope: 'city',
    coverage: 'observed', filtered: false, retrievalComplete: false, stops: [],
    lines: paths.map((path, i) => ({
      id: 'line-' + i, name: '101', city: '台湾数据1', path, stops: [],
      via_stops: path.map(([lng,lat], j) => ({ name: '站' + j, location: { lng, lat } })),
    })),
  });
  const result = splitByServedCity([data], bounds).map(normalizeCityDatasetV2);
  const directions = (city: string) => result.find(x => x.city === city)!.routes.flatMap(r => r.directions);
  assert.deepEqual(directions('高雄市').map(d => d.path), [paths[1]]);
  assert.equal(directions('台北市').length, 2);
  const cross = directions('新北市');
  assert.equal(cross.length, 1);
  assert.deepEqual(cross[0].path, paths[2]);
  assert.deepEqual(cross[0], directions('台北市').find(d => d.stopRefs.length === 3));
  assert.throws(() => splitByServedCity([data], []), /Unassigned/);
});
