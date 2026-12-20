import { submitWorkspace } from '../src/features/editor/submitWorkspace';
import assert from 'node:assert/strict';
import test from 'node:test';
import type { BusLine } from '../src/types';
import { additionalDirections, buildWorkspaceSubmission, orderedWorkspaceSteps, type StationDraft, type StationWorkspacePlan } from '../src/features/editor/workspaceSubmission';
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

test('apply-to-all keeps existing directions and only adds missing siblings in the same city', () => {
  const sibling = { target: 'back', city: '广州', line: original, baseHash: 'back-base' };
  const draft: EditorDraft = {
    ...root, line: { ...original, suspended: true },
    workspace: { changed: true, incomplete: false, applyToAll: true, siblings: [sibling, sibling] },
  };
  const existing = { ...root, target: 'back', localId: 'other' };
  assert.deepEqual(additionalDirections([draft, existing], [draft]), []);
  const added = additionalDirections([draft, { ...existing, city: '深圳' }], [draft]);
  assert.equal(added.length, 1);
  assert.equal(added[0].base, 'back-base');
  assert.equal(added[0].line.suspended, true);
  assert.equal(original.suspended, undefined);
  assert.deepEqual(additionalDirections([draft], [{ ...draft, line: original }]), []);
});

test('workspace stops at first city failure and only acknowledges completed cities', async () => {
  const attempts: string[] = [];
  const completed: string[] = [];
  const steps = orderedWorkspaceSteps(['广州', '深圳', '佛山'].map(city => ({
    ...root, localId: city, city, line: { ...root.line, city },
  })), [], []);
  await assert.rejects(submitWorkspace({
    async planRename() { throw Error('unexpected station request'); },
    async submitCity(city) {
      attempts.push(city);
      if (city === '深圳') throw Error('提交失败');
    },
  }, steps, { source: 'firsthand', accepted: true, sourceNote: '', version: 'test' },
  city => completed.push(city)), /深圳 · 提交失败/);
  assert.deepEqual(attempts, ['广州', '深圳']);
  assert.deepEqual(completed, ['广州']);
});

test('public direction notes survive submission and review while local notes stay private', async () => {
  const { normalizeProposedRoute, compareLine, lineHash } = await import('../src/server/routeEditBaseline');
  const draft = { ...root, note: '私人草稿', line: { ...original, routeNote: '  仅周末运营  ' } };
  const item = buildWorkspaceSubmission([{ type: 'route', draft }], new Map()).get('广州')!.items[0];
  assert.ok(!JSON.stringify(item).includes('私人草稿'));
  const approved = normalizeProposedRoute('广州', item.line);
  assert.equal(approved.routeNote, '仅周末运营');
  assert.deepEqual(compareLine(original, approved, 'target').fields, ['routeNote']);
  const cleared = normalizeProposedRoute('广州', { ...approved, routeNote: '  ' });
  assert.equal(cleared.routeNote, undefined);
  assert.deepEqual(compareLine(approved, cleared, 'target').fields, ['routeNote']);
  assert.equal(lineHash(cleared), lineHash(original));
  const fullNote = '字'.repeat(100);
  assert.equal(normalizeProposedRoute('广州', { ...original, routeNote: fullNote }).routeNote, fullNote);
  assert.throws(() => normalizeProposedRoute('广州', { ...original, routeNote: fullNote + '字' }), /100 字/);
});

import { compareLine, normalizeProposedRoute } from '../src/server/routeEditBaseline';
import { rebuildCollectedLine } from '../src/server/collectedLine';
import { taggedSubmission } from '../src/utils/stopTags';
import { reviewStopDiff } from '../src/features/review/reviewStopDiff';
import { newDrawing, projectStopsOntoPath } from '../src/features/editor/redrawRoad';

test('station-only type changes survive the workspace, road planning, review and collected replacement', () => {
  const draft = { ...station, newName: station.station.name, tags: { stopType: 'timed' as const, timedNote: '仅工作日' } };
  const group = buildWorkspaceSubmission([{ type: 'station', draft }], plans).get('广州')!;
  assert.equal(group.items.length, 1);
  const line = group.items[0].line;
  assert.equal(line.name, original.name);
  assert.equal(line.via_stops![1].stopType, undefined);
  assert.deepEqual(compareLine(original, line, 'target').fields, ['stops']);
  const tagged = taggedSubmission(line);
  assert.equal(tagged.busCategory, '城市城乡公交');
  assert.equal(tagged.stopMode, '逢站必停');
  assert.equal(tagged.via_stops![1].stopType, 'standard');
  const rebuilt = rebuildCollectedLine(normalizeProposedRoute('广州', tagged), original.id, 'hash');
  const drawing = newDrawing(rebuilt, 'copy');
  const projected = projectStopsOntoPath(drawing.via_stops!, original.path);
  assert.equal(projected[0].timedNote, '仅工作日');
  const next = structuredClone(line);
  next.via_stops![0].timedNote = '仅周末';
  assert.deepEqual(compareLine(line, next, 'target').fields, ['stops']);
  assert.equal(reviewStopDiff(line, next, false)[0].change, 'changed');
  assert.equal(compareLine(next, next, 'target').kind, 'unchanged');
  const reset = renameStationOnLine(next, [0], draft.newName, { stopType: 'standard' });
  assert.equal(reset.via_stops![0].timedNote, undefined);
  assert.equal(compareLine(original, reset, 'target').kind, 'unchanged');
  assert.throws(() => taggedSubmission({ ...line, via_stops: [{ stopType: 'invalid' }] }));
});
