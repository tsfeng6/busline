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
