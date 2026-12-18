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

test('redrawing batches guide points via waypoints, bisects failed chunks without straight-line shortcuts, and re-projects stops at 5-decimal precision', async () => {
  const calls: Array<{ from: number; to: number; waypoints: number }> = [];
  const road = await redrawRoad(line, async (a, b, waypoints) => {
    calls.push({ from: a.lng, to: b.lng, waypoints: waypoints?.length ?? 0 });
    return [a, ...(waypoints ?? []), { lng: (a.lng + b.lng) / 2, lat: 31.001 }, b];
  }, signal, () => {}, new Map(), { targetSpacingMeters: 600, paceMs: 0, retries: 0, maxWaypointsPerCall: 12 });
  // ~1.9 km route with 600m target spacing -> 4 guide points -> batched into 1 single Driving call with 2 waypoints!
  assert.equal(calls.length, 1);
  assert.equal(calls[0].from, 121);
  assert.equal(calls[0].to, 121.02);
  assert.equal(calls[0].waypoints, 2);
  // Stops are re-projected onto the newly planned road and rounded to 5 decimal places (~1.1m)
  assert.equal(road.via_stops!.length, 3);
  assert.equal(road.via_stops![1].location.lng, Number(road.via_stops![1].location.lng.toFixed(5)));

  // When a multi-waypoint call fails, redrawRoad bisects the chunk and succeeds without drawing straight-line shortcuts
  const bisectCalls: number[] = [];
  const bisected = await redrawRoad(line, async (a, b, waypoints) => {
    bisectCalls.push(waypoints?.length ?? 0);
    if ((waypoints?.length ?? 0) > 1) return []; // force bisection
    return [a, ...(waypoints ?? []), { lng: (a.lng + b.lng) / 2, lat: 31.0008 }, b];
  }, signal, () => {}, new Map(), { targetSpacingMeters: 600, paceMs: 0, retries: 0, maxWaypointsPerCall: 12 });
  assert.ok(bisectCalls[0] > 1 && bisectCalls.length >= 3);
  assert.ok(bisected.path.length >= 5);

  // Never silently falls back to straight lines when an atomic segment fails
  await assert.rejects(
    redrawRoad(line, async () => [], signal, () => {}, new Map(), { paceMs: 0, retries: 0 }),
    /道路规划失败/,
  );

  // Long suburban route (~65km) stays bounded by maxSegments
  const longGuides = sampleRouteGuidePoints([[116.0, 39.6], [116.5, 40.0]], { targetSpacingMeters: 800, maxSegments: 48 });
  assert.ok(longGuides.length >= 20 && longGuides.length <= 49);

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

  // Note-only or unchanged edits on a collected route must be rejected
  assert.throws(() => buildWorkspaceSubmission([{
    type: 'route', draft: { city: '上海', line: { ...adjusted, routeNote: '仅加一个备注' }, localId: 'draft', reason: '', target: 'direction',
      workspace: { collectedOriginal: original, manuallyEdited: false, changed: true, incomplete: false } },
  }], new Map()), /仅添加备注不予提交/);
  assert.throws(() => buildWorkspaceSubmission([{
    type: 'route', draft: { city: '上海', line: { ...original, routeNote: '一模一样加备注' }, localId: 'draft', reason: '', target: 'direction',
      workspace: { collectedOriginal: original, manuallyEdited: true, changed: true, incomplete: false } },
  }], new Map()), /仅添加备注不予提交/);
});

import { graphFromBusLine, serializeDrawingGraph } from '../src/utils/routeDrawingGraph';

test('rounded loop terminals and overlapping streets preserve planned bends through save', () => {
  const path: BusLine['path'] = [
    [113.207225, 23.141427], [113.206, 23.142], [113.205, 23.143],
    [113.203, 23.144], [113.202, 23.146], [113.204, 23.144],
    [113.205, 23.143], [113.206, 23.142], [113.207225, 23.141427],
  ];
  const stops = [0, 2, 4, 6, 8].map((index,i) => ({
    name: String(i), location: { lng: path[index][0], lat: path[index][1] },
  }));
  const via_stops = projectStopsOntoPath(stops, path);
  const graph = graphFromBusLine({ ...line, path, via_stops });
  assert.deepEqual(graph.edges.map(edge => edge.path.length), [3,3,3,3]);
  const saved = serializeDrawingGraph(graph);
  if ('error' in saved) assert.fail(saved.error);
  assert.deepEqual(saved.stops.map(s => s.name), stops.map(s => s.name));
  assert.deepEqual(saved.polyline.filter(p => p.lng !== via_stops[0].location.lng || p.lat !== via_stops[0].location.lat)
    .map(p => [p.lng,p.lat]), path);
});
