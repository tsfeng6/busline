import test from 'node:test';
import assert from 'node:assert/strict';
import { merge } from '../scripts/publish-route-edits';
import { rebuildCollectedLine } from '../src/server/collectedLine';
import { fingerprints } from '../src/server/routeEditBaseline';
import { newDrawing, projectStopsOntoPath, redrawRoad, sampleRouteGuidePoints } from '../src/features/editor/redrawRoad';
import type { BusLine } from '../src/types';
import type { CityDataset } from '../src/utils/cityDataset';

const line: BusLine = {
  id: 'source', name: '1路', path: [[121, 31], [121.02, 31]],
  via_stops: [121, 121.01234567, 121.02].map((lng, i) => ({ id: String(i), name: '站' + i, location: { lng, lat: 31 } })),
};
const signal = new AbortController().signal;

test('redrawing samples guide points along the original path, plans each segment with fallback resilience, and re-projects stops at 5-decimal precision', async () => {
  const calls: Array<[number, number]> = [];
  const road = await redrawRoad(line, async (a, b) => {
    calls.push([a.lng, b.lng]);
    return [a, { lng: (a.lng + b.lng) / 2, lat: 31.001 }, b];
  }, signal, () => {}, new Map(), { targetSpacingMeters: 800, paceMs: 0, retries: 0 });
  // ~1.9 km route with 800m target spacing -> 2 guide segments (3 guide points)
  assert.equal(calls.length, 2);
  assert.equal(calls[0][0], 121);
  assert.equal(calls.at(-1)![1], 121.02);
  // Stops are re-projected onto the newly planned road and rounded to 5 decimal places (~1.1m)
  assert.equal(road.via_stops!.length, 3);
  assert.equal(road.via_stops![1].location.lng, Number(road.via_stops![1].location.lng.toFixed(5)));
  assert.ok(road.via_stops![1].location.lat > 31 && road.via_stops![1].location.lat <= 31.001);
  assert.equal(road.fallbackSegments, 0);

  // Resilient to a single unroutable segment by bridging or straight-line fallback
  let idx = 0;
  const partial = await redrawRoad(line, async (a, b) => {
    idx++;
    if (idx === 1) return [];
    return [a, { lng: (a.lng + b.lng) / 2, lat: 31.0005 }, b];
  }, signal, () => {}, new Map(), { targetSpacingMeters: 600, paceMs: 0, retries: 0 });
  assert.ok(partial.path.length >= 3);

  // Fails cleanly only when ALL segments fail (routing service unavailable)
  await assert.rejects(
    redrawRoad(line, async () => [], signal, () => {}, new Map(), { paceMs: 0, retries: 0 }),
    /所有路段均规划失败/,
  );

  // Long suburban route (~65km) stays bounded by maxSegments
  const longGuides = sampleRouteGuidePoints([[116.0, 39.6], [116.5, 40.0]], { targetSpacingMeters: 800, maxSegments: 36 });
  assert.ok(longGuides.length >= 20 && longGuides.length <= 37);

  // Monotonic stop re-projection preserves station order along planned road
  const projected = projectStopsOntoPath(
    [{ name: '甲', location: { lng: 121.00123456, lat: 31.0001 } }, { name: '乙', location: { lng: 121.01876543, lat: 31.0002 } }],
    [[121, 31], [121.01, 31], [121.02, 31]],
  );
  assert.equal(projected[0].location.lat, 31);
  assert.equal(projected[0].location.lng, 121.00123);
  assert.equal(projected[1].location.lng, 121.01877);
});

test('publishing a collected replacement is atomic even with unchanged geometry and duplicate direction names', () => {
  const other = { ...line, id: 'reverse', path: [...line.path].reverse() };
  const dataset = { city: '上海', lines: [line, other], stops: line.via_stops } as CityDataset;
  const updated = rebuildCollectedLine({ ...line, stime: '0600' }, line.id, fingerprints(line));
  const publish = () => merge(dataset, { city: '上海', mode: 'mixed', id: 'test', revision: '', capturedAt: Date.now() },
    [{ kind: 'new', before: null, line: JSON.stringify(updated) }]);
  const { lines } = publish();
  assert.deepEqual(lines.map(l => l.id), [other.id, updated.id]);
  assert.equal(lines[1].communityAdded, true);
  assert.ok(!('collectedBase' in lines[1]));
  assert.equal(dataset.lines[0].id, 'source');
  dataset.lines[0] = { ...line, etime: '2100' };
  assert.throws(publish, /采集线路已变化/);
});

import { buildWorkspaceSubmission } from '../src/features/editor/workspaceSubmission';

test('collected edits start with independent stops and preserve manual geometry through final review', () => {
  const original = { ...line, sourceQueries: ['network'], creatorNickname: 'old', city: '上海' };
  const drawing = newDrawing(original, 'fresh');
  assert.equal(drawing.id, 'fresh');
  assert.equal(drawing.sourceQueries, undefined);
  assert.equal(drawing.creatorNickname, undefined);
  assert.deepEqual(drawing.path, []);
  assert.equal(drawing.via_stops![1].id, undefined);
  assert.equal(drawing.via_stops![1].location.lng, 121.01235);
  drawing.via_stops![1].location.lng = 121.011;
  assert.equal(original.via_stops![1].location.lng, 121.01234567);
  const adjusted: BusLine = { ...drawing, path: [[121,31],[121.011,31.01],[121.02,31]] };
  const submit = (suspended: boolean, manuallyEdited: boolean) => buildWorkspaceSubmission([{
    type: 'route', draft: { city: '上海', line: { ...adjusted, suspended }, localId: 'draft', reason: '', target: 'direction',
      workspace: { collectedOriginal: original, manuallyEdited, changed: true, incomplete: false } },
  }], new Map()).get('上海')!.items[0];
  assert.equal(submit(false, true).preparedRoad, true);
  assert.deepEqual(submit(false, true).line.path, adjusted.path);
  assert.deepEqual(submit(true, false).line.path, original.path);
  assert.equal(submit(true, true).preparedRoad, true);
  assert.equal(adjusted.id, 'fresh');
});
