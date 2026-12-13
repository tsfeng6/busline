import test from 'node:test';
import assert from 'node:assert/strict';
import { merge } from '../scripts/publish-route-edits';
import { rebuildCollectedLine } from '../src/server/collectedLine';
import { fingerprints } from '../src/server/routeEditBaseline';
import { redrawRoad } from '../src/features/editor/redrawRoad';
import type { BusLine } from '../src/types';
import type { CityDataset } from '../src/utils/cityDataset';

const line: BusLine = {
  id: 'source', name: '1路', path: [[121, 31], [121.02, 31]],
  via_stops: [121, 121.01234567, 121.02].map((lng, i) => ({ id: String(i), name: '站' + i, location: { lng, lat: 31 } })),
};
const signal = new AbortController().signal;

test('redrawing follows the edited station order without truncating coordinates or falling back to straight segments', async () => {
  const calls: number[] = [];
  const road = await redrawRoad(line, async (a,b) => {
    calls.push(a.lng);
    return [a, { lng: (a.lng+b.lng)/2, lat: 31.001 }, b];
  }, signal, () => {});
  assert.deepEqual(calls, [121, 121.01234567]);
  assert.equal(road.via_stops[1].location.lng, 121.01234567);
  assert.equal(road.path.length, 5);
  await assert.rejects(redrawRoad(line, async () => [], signal, () => {}), /站0 → 站1/);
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

import { newDrawing } from '../src/features/editor/redrawRoad';
import { buildWorkspaceSubmission } from '../src/features/editor/workspaceSubmission';

test('collected edits start with independent stops and preserve manual geometry through final review', () => {
  const original = { ...line, sourceQueries: ['network'], creatorNickname: 'old', city: '上海' };
  const drawing = newDrawing(original, 'fresh');
  assert.equal(drawing.id, 'fresh');
  assert.equal(drawing.sourceQueries, undefined);
  assert.equal(drawing.creatorNickname, undefined);
  assert.deepEqual(drawing.path, []);
  assert.equal(drawing.via_stops![1].id, undefined);
  assert.equal(drawing.via_stops![1].location.lng, 121.012346);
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
