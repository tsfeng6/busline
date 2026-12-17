import { test } from 'node:test';
import assert from 'node:assert/strict';
import { challengeRules, phase, modes, roundMode, validSettings, type Challenge } from '../src/utils/provinceChallenge';

const challenge: Challenge = { id:'a', type:'province', province:'湖南省', name:'湖南', modes:[...modes], start:10, end:20, ended:false };
const settings = { tags:['expand','no-base','no-stops','fill','hints-3'], excluded:['长沙市'] };
test('mixed challenge applies only relevant tags and rotates modes', () => {
  assert.ok(validSettings(challenge,settings));
  const run = {challenge,...settings,token:'random'};
  for (let i=0;i<16;i+=4) assert.deepEqual(new Set(modes.map((_,j)=>roundMode(run,i+j))),new Set(modes));
  modes.forEach((m,i)=>{
    const r=challengeRules(m,settings);
    assert.equal(r.timeLimit,300);
    assert.equal(r.hintLimit,3);
    assert.equal(r.multiplier,[36,6,12,2][i]*0.95);
  });
});
test('schedule and incompatible selections',()=>{
  assert.deepEqual([9,10,20].map(t=>phase(challenge,t)),['未开始','进行中','已结束']);
  assert.equal(phase({...challenge,ended:true},12),'已结束');
  assert.ok(!validSettings(challenge,{...settings,tags:['fill','nearby']}));
  assert.ok(!validSettings({...challenge,province:'北京市'},{tags:[],excluded:['北京市']}));
  assert.ok(!validSettings({...challenge,modes:['county']},settings));
});
