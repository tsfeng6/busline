import assert from 'node:assert/strict';
import test from 'node:test';
import type { Point } from '../src/utils/localTransit';
import { drawMemoryRoute, gradeMemoryRoute as grade, readMemorySketch, memoryPool, remainingSeconds, roundSeconds } from '../src/utils/memoryRoute';

const path: Point[] = [[116,39],[116.02,39],[116.02,39.02],[116.04,39.02]];
const route = { name:'1路', path, stops:path.map((point,i)=>({name:String(i),point})) };
const sketch = path.map(point=>({point,stop:true}));
function gradeMemoryRoute(answer: typeof route, points: typeof sketch) {
  return grade(answer,{path:points.map(p=>p.point),stops:points.filter(p=>p.stop).map(p=>p.point)});
}
const line = {name:'1路(甲--乙)',id:'a',path,via_stops:path.map(([lng,lat],i)=>({name:String(i),location:{lng,lat}}))};

test('one round lasts fifteen minutes, including time away from the tab',()=>{
  assert.equal(roundSeconds,900);
  assert.equal(remainingSeconds(900000,0),900);
  assert.equal(remainingSeconds(900000,899999),1);
  assert.equal(remainingSeconds(900000,910000),0);
  assert.equal(gradeMemoryRoute(route,[]).total,0);
  assert.equal(gradeMemoryRoute(route,sketch.slice(0,1)).total,0);
});

test('exact sketch and extra waypoints on a straight segment both earn full points',()=>{
  const extra = {point:[116.01,39] as Point,stop:false};
  assert.equal(gradeMemoryRoute(route,sketch).total,100);
  assert.equal(gradeMemoryRoute(route,[sketch[0],extra,...sketch.slice(1)]).total,100);
  assert.ok(gradeMemoryRoute(route,[...sketch].reverse()).pathScore<20);
  assert.equal(gradeMemoryRoute(route,[...sketch].reverse()).matched,1);
  assert.ok(gradeMemoryRoute(route,[sketch[0],sketch[3]]).pathScore<40);
});

test('near misses, missing stations and duplicate stops score independently from the shape',()=>{
  const offset = (dy:number)=>sketch.map(({point:[x,y]})=>({point:[x,y+dy] as Point,stop:true}));
  assert.equal(gradeMemoryRoute(route,offset(.0007)).stopScore,40);
  const partial = gradeMemoryRoute(route,offset(.0018)).stopScore;
  assert.ok(partial>0 && partial<40);
  assert.equal(gradeMemoryRoute(route,offset(.003)).stopScore,0);
  const missing = gradeMemoryRoute(route,sketch.map((p,i)=>({...p,stop:i!==1})));
  assert.equal(missing.pathScore,60);
  assert.equal(missing.matched,3);
  assert.ok(missing.stopScore<40);
  const repeated = gradeMemoryRoute(route,[sketch[0],...sketch]);
  assert.equal(repeated.matched,4);
  assert.ok(repeated.stopScore<40);
});

test('loop arrival requires a second visit, not reuse of the departure',()=>{
  const loop={...route,path:[...path,path[0]],stops:[...route.stops,route.stops[0]]};
  assert.equal(gradeMemoryRoute(loop,sketch).matched,4);
  assert.equal(gradeMemoryRoute(loop,[...sketch,sketch[0]]).total,100);
});

test('city pool groups directions, ignores suspended or incomplete routes and avoids immediate repeat',()=>{
  const pool=memoryPool([line,{...line,id:'b',name:'1路(乙--甲)'},{...line,name:'2路'},
    {...line,name:'3路',suspended:true},{...line,name:'4路',via_stops:[]},{...line,name:'地铁5号线'}]);
  assert.equal(pool.size,2);
  assert.equal(pool.get('1路')?.length,2);
  assert.equal(drawMemoryRoute(pool,'1路').name,'2路');
  assert.throws(()=>drawMemoryRoute(new Map()),/暂无/);
});

test('editor road geometry and station positions are scored independently',()=>{
  const nodes = path.map(([lng,lat],i)=>({lng,lat,id:String(i),name:String(i),isStop:true}));
  const graph = {nodes:[nodes[0],nodes[3]],edges:[{id:'snap',fromId:'0',toId:'3',path:nodes}],startNodeId:null};
  const drawing = readMemorySketch(graph);
  assert.equal(grade(route,drawing).pathScore,60);
  assert.equal(drawing.stops.length,2);
  assert.ok(readMemorySketch({...graph,edges:[]}).error);
});
