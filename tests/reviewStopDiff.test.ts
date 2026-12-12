import assert from 'node:assert/strict';
import test from 'node:test';
import type { BusLine } from '../src/types';
import { reviewStopDiff } from '../src/features/review/reviewStopDiff';

const stop = (name: string, lng: number, lat = 23) => ({ id: name, name, location: { lng, lat } });
const line = (via_stops: NonNullable<BusLine['via_stops']>, path: BusLine['path'] = via_stops.map(s => [s.location.lng, s.location.lat])): BusLine =>
  ({ id: '504', name: '504路', path, stops: [], via_stops });

test('station comparison keeps unchanged stops aligned and marks insertion, deletion and rename independently', () => {
  const a = stop('甲', 113), b = stop('乙', 113.01), c = stop('丙', 113.02), d = stop('丁', 113.03);
  const removed = stop('旧站', 113.005), inserted = stop('新站', 113.025);
  const rows = reviewStopDiff(line([a, removed, b, c, d]), line([a, b, { ...c, name: '丙村' }, inserted, d]), false);
  assert.deepEqual(rows.map(row => [row.before?.stop.name, row.after?.stop.name, row.change]), [
    ['甲', '甲', 'same'], ['旧站', undefined, 'removed'], ['乙', '乙', 'same'],
    ['丙', '丙村', 'changed'], [undefined, '新站', 'added'], ['丁', '丁', 'same'],
  ]);
  assert.deepEqual(rows.map(row => row.fromPrevious), ['same', 'removed', 'removed', 'changed', 'added', 'added']);
});

test('a detour between unchanged stations only colors the corresponding connection', () => {
  const stops = [stop('甲', 113), stop('乙', 113.01), stop('丙', 113.02)];
  const before = line(stops);
  const after = line(stops, [[113, 23], [113.005, 23.002], [113.01, 23], [113.015, 23], [113.02, 23]]);
  assert.deepEqual(reviewStopDiff(before, after, true).map(row => [row.change, row.fromPrevious]),
    [['same', 'same'], ['same', 'rerouted'], ['same', 'same']]);
});

test('new and deleted routes retain the full station order on the applicable side', () => {
  const route = line([stop('始发站', 113), stop('中途站', 113.01), stop('终点站', 113.02)]);
  for (const change of ['added', 'removed'] as const) {
    const added = change === 'added';
    const rows = reviewStopDiff(added ? null : route, added ? route : null, false);
    assert.deepEqual(rows.map(row => [row.before?.stop.name, row.after?.stop.name, row.change]),
      route.via_stops!.map(s => [added ? undefined : s.name, added ? s.name : undefined, change]));
  }
});
