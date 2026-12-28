import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupChallenges, lobbyLabels } from '../src/utils/lobbyGroups';
import type { Challenge } from '../src/utils/provinceChallenge';

const event: Challenge = { id: '1', name: '北京', province: '北京市', type: 'province', modes: ['line'], labels: ['社区挑战'], start: 1, end: 20, ended: false };

test('legacy labels normalize into 月度挑战 and 社区挑战', () => {
  assert.deepEqual(lobbyLabels(['猎奇挑战', '专项挑战', '长期挑战']), ['社区挑战']);
  assert.deepEqual(lobbyLabels(['周度挑战', '月度挑战']), ['月度挑战']);
  assert.deepEqual(groupChallenges([event], 5, '社区挑战', '北京').groups.get('社区挑战'), [event]);
});

test('monthly feature, community section, scheduled and archived challenges', () => {
  const m = { ...event, id: 'm', labels: ['月度挑战'] };
  const data = groupChallenges([m, event, { ...m, id: 'past', ended: true }, { ...m, id: 'future', start: 8 }], 5, '', '');
  assert.equal(data.monthly, m);
  assert.deepEqual(data.names, ['社区挑战']);
  assert.equal(data.groups.get('历史档案')?.length, 1);
  assert.equal(data.groups.get('即将开始')?.length, 1);
});
