import assert from 'node:assert/strict';
import test from 'node:test';
import type { BusLine } from '../src/types';
import { buildWorkspaceSubmission, orderedWorkspaceSteps, type StationDraft, type StationWorkspacePlan } from '../src/features/editor/workspaceSubmission';
import type { EditorDraft } from '../src/utils/routeEditClient';
import { renameStationOnLine } from '../src/utils/stationRename';

const original: BusLine = {
  id: 'guangzhou-14-forward', city: '广州', name: '14路(甲站--乙站)', path: [[113, 23], [113.02, 23]], stops: [],
  via_stops: [{ id: 'a', name: '甲站', location: { lng: 113, lat: 23 } }, { id: 'b', name: '乙站', location: { lng: 113.02, lat: 23 } }],
};
const root: EditorDraft = { localId: 'route', target: 'target', base: 'base', city: '广州市',
  reason: '调整首班', line: { ...original, stime: '06:30' } };
const station: StationDraft = { localId: 'stop', station: { city: '广州', name: '甲站', location: [113, 23] },
  reason: '更换站牌', newName: '新甲站', photos: ['shared-photo'], cities: [{ city: '广州', directions: 1 }] };
const cityPlan: StationWorkspacePlan = { groups: [{ city: '广州', lines: [{ line: original, target: 'target', base: 'base' }] }] };
const plans = new Map([['stop', cityPlan]]);

test('station and route operations share one submission direction in either order', () => {
  for (const order of [['route', 'stop'], ['stop', 'route']]) {
    const steps = orderedWorkspaceSteps([root], [station], order);
    assert.deepEqual(steps.map(step => step.draft.localId), order);
    const group = buildWorkspaceSubmission(steps, plans).get('广州')!;
    assert.deepEqual([...group.stepIds], order);
    assert.equal(group.items.length, 1);
    assert.equal(group.items[0].base, 'base');
    assert.equal(group.items[0].line.stime, '06:30');
    assert.equal(group.items[0].line.name, '14路(新甲站--乙站)');
    assert.equal(group.items[0].line.via_stops?.[0].name, '新甲站');
    assert.match(group.items[0].reason, /调整首班/);
    assert.match(group.items[0].reason, /更换站牌/);
    assert.deepEqual(group.photos, ['shared-photo']);
  }
});

test('explicit conflicting station names follow workspace order', () => {
  const manual = { ...root, line: renameStationOnLine(root.line, [0], '线路内名称') };
  const result = (order: string[]) => buildWorkspaceSubmission(
    orderedWorkspaceSteps([manual], [station], order), plans,
  ).get('广州')!.items[0].line.via_stops?.[0].name;
  assert.equal(result(['route', 'stop']), '新甲站');
  assert.equal(result(['stop', 'route']), '线路内名称');
});

test('station operations can rename the same physical stop in sequence and cancel out', () => {
  const restore = { ...station, localId: 'restore', newName: '甲站' };
  const result = buildWorkspaceSubmission(orderedWorkspaceSteps([], [station, restore], ['stop', 'restore']),
    new Map([...plans, ['restore', cityPlan]])).get('广州')!;
  assert.equal(result.items.length, 0);
});

test('retained cross-city station drafts only prepare directions from unfinished cities', () => {
  const draft = { ...station, completedCities: ['广州'], cities: [...station.cities, { city: '佛山', directions: 1 }] };
  const redirected: StationWorkspacePlan = { groups: [{ city: '佛山',
    lines: [{ line: { ...original, city: '佛山' }, target: 'neighbor', base: 'neighbor-base' }] }] };
  const groups = buildWorkspaceSubmission(orderedWorkspaceSteps([], [draft], []), new Map([['stop', redirected]]));
  assert.deepEqual([...groups.keys()], ['佛山']);
  assert.equal(groups.get('佛山')?.items[0].target, 'neighbor');
});
