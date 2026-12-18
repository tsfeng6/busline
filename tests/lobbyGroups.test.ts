import {test} from 'node:test';
import assert from 'node:assert/strict';
import {groupChallenges,lobbyLabels} from '../src/utils/lobbyGroups';
import type {Challenge} from '../src/utils/provinceChallenge';
const event:Challenge={id:'1',name:'北京',province:'北京市',type:'province',modes:['line'],labels:['猎奇挑战'],start:1,end:20,ended:false};
test('legacy prefix challenges share one category, independent of future oddities',()=>{
  assert.deepEqual(lobbyLabels(['猎奇挑战','专项挑战','古怪挑战']),['专项挑战','古怪挑战']);
  assert.deepEqual(groupChallenges([event],5,'专项挑战','专项').groups.get('专项挑战'),[event]);
  assert.deepEqual(event.labels,['猎奇挑战']);
});
test('weekly feature, multi-label deduplication, scheduled and archived challenges',()=>{
 const w={...event,id:'w',labels:['月度挑战','周度挑战']};
 const data=groupChallenges([w,event,{...w,id:'past',ended:true},{...w,id:'future',start:8}],5,'','');
 assert.equal(data.weekly,w);
 assert.deepEqual(data.names,['专项挑战']);
 assert.equal(data.groups.get('历史档案')?.length,1);
 assert.equal(data.groups.get('即将开始')?.length,1);
});
