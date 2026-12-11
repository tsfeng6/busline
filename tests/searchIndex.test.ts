import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { NationalSearchService, syncSearchIndex } from '../src/server/searchIndex';
import type { BusLine } from '../src/types';

const makeLine = (overrides: Partial<BusLine> & { id: string; name: string; city: string }): BusLine => ({
  path: [[120.2, 30.25], [120.25, 30.28]],
  stops: [],
  via_stops: [
    { id: 's1', name: '城站火车站', location: { lng: 120.18, lat: 30.24 } },
    { id: 's2', name: '火车东站东', location: { lng: 120.21, lat: 30.29 } },
  ],
  stime: '06:30',
  etime: '21:00',
  ...overrides,
});

test('NationalSearchService supports city jump, spaceless city+route, cross-city fallback, suspended demotion, and single-line fetch', async () => {
  const root = await mkdtemp(join(tmpdir(), 'busline-search-index-'));
  const v1 = join(root, 'release', 'city-data', 'v1');
  await mkdir(join(v1, '杭州'), { recursive: true });
  await mkdir(join(v1, '长治'), { recursive: true });
  await mkdir(join(v1, '北京'), { recursive: true });
  await symlink('release', join(root, 'current'));

  await writeFile(
    join(v1, 'overview-map.json'),
    JSON.stringify({
      cities: [
        { city: '杭州市', center: [120.16, 30.27], bounds: [119.5, 29.8, 120.8, 30.6] },
        { city: '长治市', center: [113.12, 36.19], bounds: [112.5, 35.8, 113.7, 36.6] },
        { city: '北京市', center: [116.4, 39.9], bounds: [115.4, 39.4, 117.5, 41.1] },
      ],
    }),
  );

  await writeFile(
    join(v1, '杭州', 'latest.json'),
    JSON.stringify({
      city: '杭州市',
      lines: [
        makeLine({ id: 'hz-100-a', name: '100路(城站火车站--杭州汽车客运中心)', city: '杭州市' }),
        makeLine({ id: 'hz-100-s', name: '100路区间(停运测试)', city: '杭州市', suspended: true }),
      ],
    }),
  );

  await writeFile(
    join(v1, '长治', 'latest.json'),
    JSON.stringify({
      city: '长治市',
      lines: [
        makeLine({
          id: 'cz-13',
          name: '13路(天脊集团--公交一公司)',
          city: '长治市',
          via_stops: [
            { id: 'cz-s1', name: '提马街口', location: { lng: 113.13, lat: 36.21 } },
            { id: 'cz-s2', name: '天脊集团', location: { lng: 113.15, lat: 36.24 } },
          ],
        }),
      ],
    }),
  );

  await writeFile(
    join(v1, '北京', 'latest.json'),
    JSON.stringify({
      city: '北京市',
      lines: [
        makeLine({
          id: 'bj-100',
          name: '100路(北京测试--终点)',
          city: '北京市',
          via_stops: [
            { id: 'bj-s1', name: '天安门东', location: { lng: 116.40, lat: 39.91 } },
            { id: 'bj-s2', name: '西单路口东', location: { lng: 116.37, lat: 39.91 } },
          ],
        }),
      ],
    }),
  );

  try {
    const stats1 = await syncSearchIndex(root);
    assert.equal(stats1.totalCities, 3);
    assert.equal(stats1.updatedCities, 3);

    // Second sync with no changes must be a no-op
    const stats2 = await syncSearchIndex(root);
    assert.equal(stats2.updatedCities, 0);

    const svc = new NationalSearchService(root);

    // 1. Direct city search
    const cityRes = svc.search({ q: '杭州', scope: 'city', city: '北京市' });
    assert.equal(cityRes.results[0]?.type, 'city');
    if (cityRes.results[0]?.type === 'city') {
      assert.equal(cityRes.results[0].city, '杭州市');
      assert.equal(cityRes.results[0].lineCount, 2);
    }

    // 2. Spaceless "杭州100路" from Beijing
    const hzRoute = svc.search({ q: '杭州100路', scope: 'city', city: '北京市' });
    assert.equal(hzRoute.resolvedCity, '杭州市');
    assert.ok(hzRoute.results.some(r => r.type === 'busline' && r.city === '杭州市' && r.id === 'hz-100-a'));

    // 3. Suspended line ranks after active line
    const hz100 = svc.search({ q: '100', scope: 'city', city: '杭州市' });
    const hzLines = hz100.results.filter(r => r.type === 'busline' && r.city === '杭州市');
    assert.equal(hzLines[0]?.type === 'busline' && hzLines[0].suspended, false);
    assert.equal(hzLines[1]?.type === 'busline' && hzLines[1].suspended, true);

    // 4. Cross-city unique stop fallback: searching 提马街口 while map is in Beijing
    const crossStop = svc.search({ q: '提马街口', scope: 'city', city: '北京市' });
    assert.ok(crossStop.results.some(r => r.type === 'busstop' && r.city === '长治市' && r.name === '提马街口'));

    // 5. National scope finds both Beijing and Hangzhou 100路, prioritizing current city
    const nat100 = svc.search({ q: '100路', scope: 'all', city: '北京市', lng: 116.4, lat: 39.9 });
    const natCities = nat100.results.filter(r => r.type === 'busline').map(r => r.city);
    assert.equal(natCities[0], '北京市');
    assert.ok(natCities.includes('杭州市'));

    // 6. Single-line detail fetch returns full geometry
    const detail = await svc.getLineDetail('杭州市', 'hz-100-a', '100路(城站火车站--杭州汽车客运中心)');
    assert.ok(detail);
    assert.equal(detail.id, 'hz-100-a');
    assert.equal(detail.path.length, 2);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
