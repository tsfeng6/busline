import test from 'node:test';
import assert from 'node:assert/strict';
import { drawTimes, gradeTime, pathsAt, prepareNetwork, slots, supportsTimeGame } from '../src/utils/timeGame';

test('evening through morning includes all five-minute slots outside the closed daytime interval', () => {
  assert.equal(slots.length, 191);
  assert.equal(new Set(slots).size, 191);
  assert.ok(slots.every(t => t % 5 === 0 && (t < 540 || t > 1020)));
  assert.deepEqual(slots.slice(82, 85), [1435, 0, 5]);
  assert.ok([485,1050,1215,1380].every(t => slots.includes(t)));
});

test('score boundaries and midnight rollover', () => {
  assert.deepEqual([0,5,10,15,20,30,35].map(t => gradeTime(0,t).points), [5,3,2.5,2,1,1,0]);
  assert.deepEqual(gradeTime(1435,5), {error:10, points:2.5});
});

test('exclude missing hours, empty networks and suspended routes', () => {
  const city = {city:'示例',center:[116,39] as [number,number]};
  assert.equal(supportsTimeGame({...city,hours:[['09:00','17:00',3]]}),false);
  assert.equal(supportsTimeGame({...city,hours:[['23:55','00:05',1]]}),true);
  const line = {id:'a',name:'A',stops:[],path:[[116,39],[117,39]] as [number,number][]};
  const network = prepareNetwork([line,{...line,stime:'23:55',etime:'00:05'},
    {...line,stime:'04:00',etime:'07:00',suspended:true},{...line,path:[],stime:'00:00',etime:'23:59'}]);
  assert.deepEqual(drawTimes(network).sort((a,b)=>a-b),[0,5,1435]);
  assert.deepEqual(pathsAt(network,0),[line.path]);
  assert.deepEqual(pathsAt(network,10),[]);
  const times = drawTimes(prepareNetwork([{...line,stime:'06:00',etime:'23:00'}]));
  assert.equal(new Set(times).size,10);
});
