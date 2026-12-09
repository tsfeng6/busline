import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { decodeMapCityBoundaries, findMapCity } from '../src/utils/mapCityBoundaries';
import type { Point } from '../src/utils/localTransit';

const asset = new URL('../public/city-boundaries-v1.json', import.meta.url);
const boundaries = decodeMapCityBoundaries(JSON.parse(readFileSync(asset, 'utf8')));

test('map center selects the actual city even where neighboring transit extents overlap', () => {
  const cases: [Point, string][] = [
    [[113.665, 34.751], '郑州市'],
    [[113.25, 35.22], '焦作市'],
    [[112.60, 35.07], '济源市'],
    [[114.61, 38.025], '石家庄市'],
    [[114.28, 34.80], '开封市'],
    [[114.02, 33.59], '漯河市'],
    [[116.40, 39.90], '北京市'],
    [[117.08, 39.96], '廊坊市'],
    [[113.26, 23.13], '广州市'],
    [[113.12, 23.02], '佛山市'],
    [[113.95, 22.55], '深圳市'],
    [[114.17, 22.30], '香港特别行政区'],
    [[109.84, 19.04], '琼中黎族苗族自治县'],
    [[116.13, 24.29], '梅州市'],
  ];
  for (const [point, city] of cases) assert.equal(findMapCity(boundaries, point)?.name, city);
  assert.equal(findMapCity(boundaries, [140, 38]), undefined);
});
