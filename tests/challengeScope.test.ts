import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyScope } from '../src/utils/challengeScope';
import { challengeCities, freshDesign, validChallenge, validSettings, type Challenge } from '../src/utils/provinceChallenge';
import { scopedCatalog } from '../src/utils/challengeQuestion';
import { matchesScope, scopedDataset } from '../src/utils/scopedDataset';
import type { CityDataset } from '../src/utils/cityDataset';
import type { PublishedCity } from '../src/utils/localTransit';
import type { BusLine } from '../src/types';
const scope = { ...emptyScope(), districts: { 保定市: ['蠡县'] }, omitted: ['唐山市'], allowExclude: false };
const c: Challenge = {
  id: 'c',
  name: '河北',
  type: 'province',
  province: '河北省',
  modes: ['line'],
  start: 10,
  end: 20,
  ended: false,
};
const configured = { ...c, design: { ...freshDesign(), scope } };
test('admin limits override player settings without affecting older games', () => {
  assert.ok(validChallenge(configured));
  assert.ok(!challengeCities(configured).includes('唐山市'));
  const settings = { tags: [], excluded: ['保定市'] };
  assert.ok(validSettings(c, settings));
  assert.ok(!validSettings(configured, settings));
  for (const change of [{ districts: { 保定市: ['未知县'] } }, { minKm: 6, maxKm: 5 }, { allow: ['1路'], deny: ['1路'] }]) {
    assert.ok(!validChallenge({ ...configured, design: { ...configured.design, scope: { ...scope, ...change } } }));
  }
  const pool = ['保定市', '唐山市'].map((city) => ({
    province: '河北省',
    city,
    countySeats: [{ name: '蠡县' }, { name: '安国市' }],
  })) as PublishedCity[];
  assert.deepEqual(
    scopedCatalog(configured, pool).map((row) => row.countySeats),
    [[{ name: '蠡县' }]],
  );
  assert.equal(scopedCatalog(c, pool).length, 2);
});
const line = {
  name: '574路',
  path: [
    [115.58, 38.49],
    [115.58, 38.5],
  ],
  via_stops: [{ location: { lng: 115.58, lat: 38.49 } }, { location: { lng: 115.58, lat: 38.5 } }],
} as BusLine;
test('custom filters combine length, stops, provenance and route variants', () => {
  const s = { ...emptyScope(), custom: true, minKm: 1, maxKm: 2, minStops: 2 };
  assert.ok(matchesScope(line, s));
  assert.ok(!matchesScope({ ...line, name: '574路高峰区间' }, s));
  for (const change of [
    { minStops: 3 },
    { maxKm: 1 },
    { community: true },
    { allow: ['1路'] },
    { deny: ['574路'] },
    { categories: ['机场巴士'] },
  ]) {
    assert.ok(!matchesScope(line, { ...s, ...change }));
  }
});
test('district limits require all stops for routes and only target for station', async () => {
  const cross = { ...line, via_stops: [line.via_stops![0], { location: { lng: 115.47, lat: 38.88 } }] };
  const data = { city: '保定市', lines: [line, cross] } as CityDataset;
  assert.deepEqual((await scopedDataset(data, scope, 'line')).lines, [line]);
  assert.deepEqual(
    (await scopedDataset(data, scope, 'station')).lines.map((l) => l.via_stops?.length),
    [2, 1],
  );
});
