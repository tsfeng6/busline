import { draftIssue, issuePoint, workspaceIssue } from '../src/features/editor/workspaceIssue';
import { buildWorkspaceSubmission, orderedWorkspaceSteps } from '../src/features/editor/workspaceSubmission';
import test from 'node:test';
import assert from 'node:assert/strict';
import { reverseDirection, choosePlatform } from '../src/utils/reverseDirection';
import { serializeDrawingGraph } from '../src/utils/routeDrawingGraph';
import type { EditorDraft } from '../src/utils/routeEditClient';
import type { BusLine } from '../src/types';

function line(names: string, lat = 31, number = '1路'): BusLine {
  const path: BusLine['path'] = [...names].map(name => [121 + '甲乙丙'.indexOf(name) * .01, lat]);
  return { id: number, city: '上海', name: number + '(' + names[0] + '--' + names.at(-1) + ')', path,
    via_stops: [...names].map((name, i) => ({name, location: {lng:path[i][0], lat}})), stops: [], stime: '06:00' };
}
function draft(): EditorDraft {
  return { line: line('甲乙丙'), localId:'original', city:'上海', target:'old', reason:'原证明', photos:['old'], base:'hash' };
}
test('reverse is an independent pending addition and does not mutate its source', () => {
  const source = draft();
  const reverse = reverseDirection(source, 'new', [], []);
  assert.deepEqual(source, draft());
  assert.equal(reverse.line.name, '1路(丙--甲)');
  assert.equal(reverse.line.id, 'new');
  assert.equal(reverse.target, undefined);
  assert.equal(reverse.base, undefined);
  assert.equal(reverse.reason, '');
  assert.equal(reverse.photos, undefined);
  assert.equal(reverse.line.stime, '06:00');
  assert.deepEqual(reverse.line.path, [...source.line.path].reverse());
  assert.equal(reverse.workspace?.incomplete, true);
  assert.equal(reverse.workspace?.reversePending, true);
  assert.ok(reverse.workspace?.graph?.nodes.every(node => node.reverseChoices?.length === 0));
});
test('automatic matching requires both neighbours in reverse order and excludes terminals', () => {
  const reverse = reverseDirection(draft(), 'new', [line('丙乙甲',31.0002,'2路')], []);
  const graph = reverse.workspace!.graph!;
  assert.deepEqual(graph.nodes.map(n=>n.lat),[31,31.0002,31]);
  assert.deepEqual(graph.nodes.map(n=>n.reverseChoices?.length),[1,undefined,1]);
  const changed = choosePlatform(graph,graph.nodes[0].id,graph.nodes[0].reverseChoices![0]);
  assert.equal(graph.nodes[0].lat,31);
  const saved = serializeDrawingGraph(changed,graph.nodes,true);
  assert.ok('polyline' in saved);
  assert.deepEqual(saved.stops.map(s=>s.name),['丙','乙','甲']);
  assert.equal(saved.polyline[0].lat,31.0002);
  const wrong = reverseDirection(draft(),'new',[line('甲乙丙',31.0002,'2路')],[]);
  assert.equal(wrong.workspace!.graph!.nodes[1].reverseChoices?.length,1);
});
test('ambiguous platforms require a choice and existing directions are blocked', () => {
  const other = line('丙乙甲',31.0002,'2路');
  const reverse = reverseDirection(draft(),'new',[other,line('丙乙甲',31.0004,'3路')],[]);
  assert.equal(reverse.workspace!.graph!.nodes[1].reverseChoices?.length,2);
  assert.throws(()=>reverseDirection(draft(),'new',[line('丙乙甲')],[]), /已有/);
  assert.throws(()=>reverseDirection(draft(),'new',[],[reverse.line]), /已有/);
});


test('alternate names require review, then submit as an addition alongside the original edit', () => {
  const alternate = line('丙乙甲',31.0002,'2路');
  alternate.via_stops![1].name = '乙东';
  const source = draft();
  const reverse = reverseDirection(source,'new',[alternate],[]);
  const steps = orderedWorkspaceSteps([source,reverse],[],[]);
  const workspace = reverse.workspace!;
  assert.equal(workspace.graph!.nodes[1].reverseChoices![0].name, '乙东');
  assert.throws(()=>buildWorkspaceSubmission(steps,new Map()),/核实/);
  for (const node of workspace.graph!.nodes) workspace.graph = choosePlatform(workspace.graph!,node.id);
  assert.throws(()=>buildWorkspaceSubmission(steps,new Map()),/核实/);
  workspace.reversePending = workspace.incomplete = false;
  const items = buildWorkspaceSubmission(steps,new Map()).get('上海')!.items;
  assert.deepEqual(items.map(item=>item.target),['old',undefined]);
  assert.deepEqual(items.map(item=>item.line.id),['1路','new']);
});

test('reverse drafts locate pending platforms and require explicit direction confirmation', () => {
  const reverse = reverseDirection(draft(), 'reverse', [], []);
  const state = reverse.workspace!;
  assert.equal(draftIssue(reverse)?.message, '待核实 3 个反向站台');
  for (let count = 3; count > 0; count--) {
    const graph = state.graph!;
    const index = issuePoint(graph, 'platform');
    assert.ok(index >= 0);
    state.graph = choosePlatform(graph, graph.nodes[index].id);
  }
  assert.equal(draftIssue(reverse)?.target, 'direction');
  assert.equal(issuePoint(state.graph!, 'platform'), -1);
  assert.equal(workspaceIssue(0, false, '', false, reverse.city, reverse.line.name), undefined);
});

test('confirmation exposes remaining geometry and schedule problems', () => {
  const check = (error: string, schedule = false, city = '上海', name = '1路') =>
    workspaceIssue(0, false, error, schedule, city, name);
  assert.deepEqual(check('线路存在断点', true), { target: 'drawing', message: '线路存在断点' });
  assert.equal(check('', true)?.target, 'info');
  assert.equal(check('', false, '全国')?.target, 'info');
  assert.equal(check('', false, '上海', ' ')?.target, 'info');
  assert.equal(check(''), undefined);
});
