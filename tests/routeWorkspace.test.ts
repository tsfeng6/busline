import {migrateCityV1ToV2} from '../scripts/city-v2-migrate-lib';
import {normalizeCityDatasetV2,v2ToLegacyCityDataset} from '../src/utils/cityDatasetV2';
import {compareLine} from '../src/server/routeEditBaseline';
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import type { BusLine } from '../src/types';
import type { EditorDraft } from '../src/utils/routeEditClient';
import { blankDirection, restoreLoopArrival, routeInfo, expandRoutes, syncRoutes, submissionGroups, submissionCode } from '../src/features/editor/routeWorkspace';
import { buildWorkspaceSubmission, orderedWorkspaceSteps } from '../src/features/editor/workspaceSubmission';
import { captureWorkspace } from '../src/features/editor/workspaceStorage';
import { createWorkspaceBranch } from '../src/utils/workspaceBranch';

const a: BusLine = { id:'a', name:'307路', city:'青岛市', routeNote:'旧备注', path:[[120,36],[121,37]], stops:[],
  v2RouteId:'BLR_123456789ABCDEFG', stime:'06:00', busCategory:'城市城乡公交', stopMode:'逢站必停',
  via_stops:[{name:'甲',location:{lng:120,lat:36}},{name:'乙',location:{lng:121,lat:37}}] };
const b: BusLine = { ...a, id:'b', stime:'07:00', via_stops:a.via_stops!.slice().reverse(), path:a.path.slice().reverse() };
function draft(line: BusLine, sibling: BusLine): EditorDraft {
  return { localId:randomUUID(), city:'青岛', target:line.id, line, reason:'', base:'base'+line.id,
    workspace:{ changed:true, incomplete:false, routeBase:routeInfo(line),
      siblings:[{line:sibling,target:sibling.id,baseHash:'base'+sibling.id}] } };
}

test('one route edit covers unopened directions, preserving independent geometry, times and base hashes', () => {
  const first = draft(a,b);
  first.line = {...a, name:'广307路', routeNote:undefined, busCategory:'旅游专线', stopMode:'响应式停靠'};
  const rows = expandRoutes([first]);
  const items = buildWorkspaceSubmission(orderedWorkspaceSteps(rows,[],[]),new Map()).get('青岛')!.items;
  assert.equal(items.length,2);
  assert.deepEqual(items.map(i=>i.submissionId),[first.localId,first.localId]);
  assert.deepEqual(items.map(i=>i.base),['basea','baseb']);
  assert.deepEqual(items.map(i=>i.line.stime),['06:00','07:00']);
  assert.deepEqual(items[1].line,{...first.line,id:b.id,stime:b.stime,via_stops:b.via_stops,path:b.path});
  assert.equal(b.routeNote,'旧备注');
});

test('switching, restoring and sorting keep the route number and never duplicate a direction', () => {
  const one=draft(a,b), two=draft(b,a);
  const saved=captureWorkspace([one,two],[],[two.localId,one.localId],'',{...two,line:{...b,routeNote:'新备注',stime:'09:00'}});
  const rows=expandRoutes(syncRoutes(structuredClone(saved.routes)));
  assert.equal(rows.length,2);
  assert.equal(rows[0].line.routeNote,'新备注');
  assert.equal(rows[0].line.stime,'06:00');
  assert.equal(rows[1].line.stime,'09:00');
  assert.equal(submissionGroups(orderedWorkspaceSteps(rows,[],saved.order)).length,1);
  assert.equal(submissionCode(rows[1].submissionId!),one.localId.slice(0,8).toUpperCase());
});

test('schedule-only edits and distinct services do not propagate', () => {
  const one=draft(a,b);
  one.line={...a,etime:'21:00'};
  assert.equal(expandRoutes([one]).length,1);
  const other=draft({...b,v2RouteId:'BLR_123456789ABCDEFG'.replace('G','H') as BusLine['v2RouteId']},a);
  const branch=createWorkspaceBranch(one,randomUUID(),'307路（分支1）');
  const rows=syncRoutes([one,other,branch,{...draft(b,a),city:'广州'}],{...one,line:{...a,routeNote:'修改'}});
  assert.equal(submissionGroups(orderedWorkspaceSteps(rows,[],[])).length,4);
  assert.ok(rows.slice(1).every(d=>d.line.routeNote==='旧备注'));
});

test('a shared note on a collected line keeps the original path instead of a preview', () => {
  const one=draft(a,b);
  one.workspace!.collectedOriginal=a;
  one.line={...a,id:'preview',path:[],routeNote:'仅周末'};
  const items=buildWorkspaceSubmission(orderedWorkspaceSteps(expandRoutes([one]),[],[]),new Map()).get('青岛')!.items;
  assert.deepEqual(items[0].line,{...a,routeNote:'仅周末'});
  assert.equal(items[1].line.routeNote,'仅周末');
});

test('blank directions share route details and submission through restore without copying trips', () => {
  const first: EditorDraft = { localId: randomUUID(), city: '青岛', reason: '原方向', line: { ...a, v2RouteId: undefined } };
  const second = blankDirection(first, randomUUID());
  assert.equal(second.workspace?.incomplete, true);
  assert.equal(second.line.id, second.localId);
  assert.equal(second.line.stime, undefined);
  assert.deepEqual(second.line.path, []);
  assert.deepEqual(second.line.via_stops, []);
  assert.deepEqual(routeInfo(second.line), routeInfo(first.line));
  const third = blankDirection(second, randomUUID());
  const saved = captureWorkspace([first, second, third], [], [], '', {
    ...second, line: { ...second.line, name: '新307路', routeNote: '新备注' },
  });
  const rows = syncRoutes(structuredClone(saved.routes));
  assert.equal(submissionGroups(orderedWorkspaceSteps(rows, [], [])).length, 1);
  assert.ok(rows.every(row => row.submissionId === first.localId && row.line.name === '新307路' && row.line.routeNote === '新备注'));
  assert.deepEqual(rows[0].line.path, a.path);
  assert.equal(rows[0].line.stime, '06:00');
});

test('a saved closed draft regains the missing final visit exactly once', () => {
  const entry = draft(a, b);
  const nodes = [...a.via_stops!.map(stop => ({...stop.location, name:stop.name, id:stop.name, isStop:true})),
    { lng:121, lat:36, name:'', id:'bend', isStop:false }];
  const edges = nodes.map((from, index) => {
    const to = nodes[(index+1)%nodes.length];
    return { id:from.id, fromId:from.id, toId:to.id, path:[from,to] };
  });
  entry.workspace!.graph = { nodes, edges, startNodeId:null };
  const fixed = restoreLoopArrival(entry);
  assert.deepEqual(fixed.line.via_stops?.map(stop => stop.name), ['甲','乙','甲']);
  assert.equal(restoreLoopArrival(fixed), fixed);
  assert.equal(entry.line.via_stops?.length, 2);
  nodes[0].name = '其他站';
  assert.equal(restoreLoopArrival(entry), entry);
});

test('direction notes stay on one direction through submission and dataset conversion', () => {
  const first = draft(a,b);
  first.line = {...a,directionNote:'师院东区 7:00 首班'};
  const items = buildWorkspaceSubmission(orderedWorkspaceSteps(expandRoutes(syncRoutes([first])),[],[]),new Map()).get('青岛')!.items;
  assert.equal(items.length,1);
  assert.deepEqual(compareLine(a,items[0].line,'a').fields,['directionNote']);
  assert.deepEqual(compareLine(items[0].line,a,'a').fields,['directionNote']);
  assert.equal(blankDirection(first,randomUUID()).line.directionNote,undefined);
  const convert = (directionNote: string) => v2ToLegacyCityDataset(normalizeCityDatasetV2(migrateCityV1ToV2({
    schemaVersion:1,scope:'city',coverage:'observed',filtered:false,retrievalComplete:false,city:'青岛市',
    capturedAt:'2026-01-01T00:00:00Z',lines:[{...first.line,directionNote},b],stops:[],
  }))).lines;
  const lines = convert('  师院东区 7:00 首班  ');
  assert.deepEqual(lines.map(line=>line.routeNote),['旧备注','旧备注']);
  assert.equal(lines.find(line=>line.stime==='06:00')?.directionNote,first.line.directionNote);
  assert.equal(lines.find(line=>line.stime==='07:00')?.directionNote,undefined);
  assert.ok(convert('  ').every(line=>!line.directionNote));
  assert.throws(()=>convert('字'.repeat(101)),/方向备注/);
});
