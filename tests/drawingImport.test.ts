import test from 'node:test';
import assert from 'node:assert/strict';
import { drawingDrafts, parseDrawingFile } from '../src/utils/drawingImport';
import { serializeDrawingGraph } from '../src/utils/routeDrawingGraph';

const a = {type:'station',name:'甲',lng:114.13,lat:22.52};
const b = {...a,name:'乙',lng:114.15};
const turn = {type:'waypoint',lng:114.14,lat:22.53};
const file = (up: unknown[],down: unknown[]=[]) => JSON.stringify({
  fileVersion:1,cityName:'深圳市',lineName:'1路',route:{up,down},serviceTime:{up:'6:00 ~ 22:30',down:'节假日另行通知'},
});

test('drawing import keeps both directions independent with original GCJ coordinates', () => {
  const parsed=parseDrawingFile('\uFEFF'+file([a,turn,b],[b,a]));
  const [up,down]=drawingDrafts(parsed,[]);
  assert.notEqual(up.localId,down.localId);
  assert.equal(up.target,undefined);
  assert.equal(up.line.name,'1路(甲--乙)');
  assert.equal(down.line.name,'1路(乙--甲)');
  assert.equal(up.line.stime,'06:00');
  assert.equal(up.line.etime,'22:30');
  assert.equal(down.line.stime,undefined);
  assert.deepEqual(up.line.path,[[114.13,22.52],[114.14,22.53],[114.15,22.52]]);
  assert.throws(()=>drawingDrafts(parsed,[down]),/已在工作区/);
});
test('ring station order survives editing and saving', () => {
  const [draft]=drawingDrafts(parseDrawingFile(file([a,turn,b,turn,a])),[]);
  const graph=draft.workspace!.graph!;
  const result=serializeDrawingGraph(graph,graph.nodes,true);
  assert.ok('polyline' in result);
  assert.deepEqual(result.stops.map(s=>s.name),['甲','乙','甲']);
  assert.deepEqual(result.polyline.map(p=>[p.lng,p.lat]),draft.line.path);
});
test('invalid directions fail before adding any drafts', () => {
  for(const raw of ['{','{}',file([]),file([a,turn]),file([a,b],[b,{...a,lat:92}]),file([a,{...b,type:'other'}])])
    assert.throws(()=>parseDrawingFile(raw));
});
