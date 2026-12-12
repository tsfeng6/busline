import test from 'node:test';
import assert from 'node:assert/strict';
import { reverseDirection, choosePlatform } from '../src/utils/reverseDirection';
import { recoverReverseSegments, applyPublishedReverse, applyReverseRoad, planReverseRoad, roadHints } from '../src/utils/reverseRoad';
import { serializeDrawingGraph } from '../src/utils/routeDrawingGraph';
import type { Point } from '../src/utils/localTransit';

const forward: Point[] = [[102,35], [102.005,35], [102.01,35]];
const opposite: Point[] = [[102.01,35.00014], [102.007,35.00013], [102,35.00014]];
function emptyCity() {
  const line = { id:'original', name:'新线路1', path:forward, stops:[],
    via_stops: forward.map(([lng, lat], i) => ({ name:'站'+i, location:{ lng,lat } })) };
  return reverseDirection({city:'黄南', localId:line.id, line, reason:''},'reverse',[],[line]);
}

test('a reverse driving trace supplies actual coordinates and remains pending until reviewed', () => {
  const draft = emptyCity();
  assert.ok(applyReverseRoad(draft, opposite));
  const graph = draft.workspace!.graph!;
  assert.deepEqual(graph.nodes.map(n=>n.name), ['站2','站1','站0']);
  assert.ok(graph.nodes.every(n=>n.roadSuggested && n.reverseChoices?.length === 0));
  assert.ok(graph.nodes[1].lat > 35.00013 && graph.nodes[1].lat < 35.00014);
  assert.deepEqual(draft.line.path[1], opposite[1]);
  assert.equal(draft.workspace!.incomplete,true);
  const confirmed = graph.nodes.reduce((g,n)=>choosePlatform(g,n.id),graph);
  const result = serializeDrawingGraph(confirmed,graph.nodes,true);
  assert.ok('polyline' in result);
  assert.deepEqual(result.polyline.map(p=>[p.lng,p.lat]), draft.line.path);
  assert.deepEqual(result.stops, draft.line.via_stops);
  assert.equal(forward[0][1],35);
});

test('reject failed, same-road, wrong-side, backwards and detour traces without changing a draft', () => {
  const roads: Point[][] = [[], [...forward].reverse(), [...opposite].reverse(),
    [[102.01,34.99985],[102,34.99985]],
    [[102.01,35.00014],[102.007,35.001],[102.005,35.00014],[102,35.00014]]];
  for (const road of roads) {
    const draft = emptyCity();
    assert.equal(applyReverseRoad(draft,road),false);
    assert.deepEqual(draft,emptyCity());
  }
  const draft = emptyCity();
  draft.workspace!.graph!.nodes[1].reverseChoices = undefined;
  assert.equal(applyReverseRoad(draft,opposite),false);
});

test('query uses a single driving request with right-side hints and only returns SDK coordinates', async () => {
  const path = [...forward].reverse();
  assert.ok(roadHints(path).every(p=>p[1]>35));
  assert.ok(roadHints(forward).every(p=>p[1]<35));
  let calls=0;
  const sdk = {
    DrivingPolicy:{ LEAST_TIME:0 },
    LngLat: class { constructor(public lng:number, public lat:number) {} },
    Driving: class {
      search(_a: unknown,_b: unknown, opts: {waypoints:unknown[]}, done: (status:string,result:object)=>void) {
        calls++;
        assert.ok(opts.waypoints.length>0);
        done('complete',{routes:[{steps:[{path:opposite.map(([lng,lat])=>({lng,lat}))}]}]});
      }
    },
  };
  assert.deepEqual(await planReverseRoad(sdk,path), opposite);
  assert.equal(calls,1);
  assert.deepEqual(await planReverseRoad(undefined,path),[]);
});


function mixedCity() {
  const line = { id:'source', name:'1路', path:forward, stops:[],
    via_stops: forward.map(([lng,lat],i) => ({name:'站'+i,location:{lng,lat}})) };
  const published = { ...line, id:'other', name:'2路', path:opposite,
    via_stops:[...line.via_stops].reverse().map(stop=>({name:stop.name,location:{...stop.location,lat:35.00015}})) };
  return { draft:reverseDirection({city:'黄南',localId:'source',line,reason:''},'reverse',[published],[]), published };
}

test('mixed station evidence still permits routing while preserving a matched platform off the road', () => {
  const {draft}=mixedCity();
  assert.equal(draft.workspace!.graph!.nodes[1].reverseChoices,undefined);
  assert.ok(applyReverseRoad(draft,opposite));
  const graph=draft.workspace!.graph!;
  assert.ok(graph.nodes[1].lat < 35.00015);
  assert.equal(graph.nodes[1].stationLocation?.lat,35.00015);
  assert.equal(graph.nodes[0].reverseChoices?.length,1);
  const result=serializeDrawingGraph(graph,graph.nodes,true);
  assert.ok('polyline' in result);
  assert.deepEqual(result.stops,draft.line.via_stops);
  assert.deepEqual(result.polyline.map(p=>[p.lng,p.lat]),draft.line.path);
});

test('published reverse trace must serve the ordered stops and pass corridor checks', () => {
  const {draft,published}=mixedCity();
  assert.equal(applyPublishedReverse(draft,[{...published,suspended:true},
    {...published,via_stops:[...published.via_stops].reverse()},
    {...published,path:[opposite[0],[102.005,35.003],opposite[2]]}]),false);
  assert.ok(applyPublishedReverse(draft,[published]));
  assert.deepEqual(draft.line.path[1],opposite[1]);
  assert.deepEqual(draft.line.via_stops,published.via_stops);
  assert.equal(draft.workspace?.reversePending,true);
});

test('shared terminals do not hide a separated return carriageway', () => {
  const draft = emptyCity();
  const trace: Point[] = [forward[2], [102.009,35.0001], [102.006,35.0001], forward[1], forward[0]];
  assert.ok(applyReverseRoad(draft,trace));
  assert.deepEqual(draft.line.path,trace);
  assert.ok(draft.workspace?.graph?.nodes.every(node => node.reverseChoices && !node.roadSuggested));
});

test('a partial published run recovers one segment without claiming the rest', () => {
  const {published}=mixedCity();
  const draft=emptyCity();
  const local={...published,via_stops:published.via_stops.slice(0,2)};
  assert.equal(recoverReverseSegments(draft,[local],[]),1);
  assert.deepEqual(draft.line.path[1],opposite[1]);
  assert.deepEqual(draft.line.path.at(-1),forward[0]);
  assert.ok(draft.workspace!.graph!.nodes[2].reverseChoices);
  assert.ok(draft.workspace!.graph!.nodes[2].reviewIncomingRoad);
  assert.ok(draft.workspace!.reversePending);
});

test('an excessive driving detour does not discard the valid neighbouring section', () => {
  const draft=emptyCity();
  const road:Point[]=[opposite[0],opposite[1],[102.005,35.00014],[102.003,35.003],opposite[2]];
  assert.equal(applyReverseRoad(draft,road),false);
  assert.equal(recoverReverseSegments(draft,[],road),1);
  assert.deepEqual(draft.line.path[1],opposite[1]);
  assert.ok(draft.line.path.every(p=>p[1]<35.001));
});
