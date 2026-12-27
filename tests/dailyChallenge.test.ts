import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { dailyDay,dailyPaper,dailyStore } from '../src/server/routeEdit/dailyChallenge';
import { validChallenge,validSettings,questionRules, type Challenge } from '../src/utils/provinceChallenge';

test('daily orders are shared across requests and restarts until Beijing midnight',async()=>{
  const db = new DatabaseSync(':memory:');
  try {
    const time = Date.parse('2026-12-31T15:59:59.999Z');
    assert.equal(dailyDay(time)+1,dailyDay(time+1));
    let calls=0;
    const generate=async(day:number)=>{
      calls++;
      const lines = Array.from({length:18},(_,i)=>({name:(i%9+1)+'路',suspended:i%9===8,
        path:Array.from({length:6},(_,j)=>[116+j/100,40]),
        via_stops:Array.from({length:6},(_,j)=>({name:'站'+j,location:{lng:116+j/100,lat:40}}))}));
      const catalog = {byTarget:new Map(lines.map((l,index)=>[String(index),{...l,part:0,index}])),readPart:async()=>({lines})};
      return dailyPaper({get:async()=>catalog} as unknown as Parameters<typeof dailyPaper>[0],day);
    };
    const get=dailyStore(db,generate);
    const [a,b]=await Promise.all([get(time),get(time)]);
    assert.deepEqual(a,b);
    assert.deepEqual(await dailyStore(db,generate)(time),a);
    assert.equal(calls,1);
    assert.equal(a.questions.length,5);
    assert.equal(new Set(a.questions.map(q=>q.name)).size,5);
    for (const q of a.questions) {
      assert.equal(new Set(q.options).size,4);
      assert.ok(q.options.includes(q.name)&&!q.options.includes('9路'));
      assert.ok(q.drawing.path.length && q.drawing.stops.length);
    }
    assert.notEqual((await get(time+1)).city,a.city);
    assert.equal(calls,2);
  } finally { db.close(); }
});
test('drawing-only challenges respect timers and exclude quiz-only bonuses',()=>{
  const challenge:Challenge={name:'绘制',type:'province',province:'北京市',id:'draw',modes:['memory','freehand'],start:1,end:2,ended:false};
  assert.ok(validChallenge(challenge));
  assert.equal(validSettings(challenge,{tags:['hints-0'],excluded:[]}),false);
  const rules=questionRules({challenge,token:'x',tags:[],excluded:[]},1);
  assert.equal(rules.timeLimit,300);
  assert.ok(rules.showBasemap);
});
