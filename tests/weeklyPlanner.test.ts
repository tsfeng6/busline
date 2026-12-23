import { test } from 'node:test';
import assert from 'node:assert/strict';
import { challengeWeekStart, weeklyConflict, phase, WEEK_MS, type Challenge } from '../src/utils/provinceChallenge';
import { weekCode, weeklyDefaults } from '../src/utils/weeklyPlanner';
import { groupChallenges } from '../src/utils/lobbyGroups';

const monday = Date.parse('2027-01-04T00:00:00+08:00');
const old: Challenge = {
  id: 'old',
  type: 'province',
  modes: ['line'],
  name: '26W53 北京',
  province: '北京市',
  labels: ['周度挑战', '专项挑战'],
  ended: true,
  start: monday - WEEK_MS,
  end: monday,
};

test('周一零点按北京时间切换，跨年支持第53周', () => {
  assert.equal(challengeWeekStart(monday - 1), old.start);
  assert.equal(challengeWeekStart(monday), monday);
  assert.equal(weekCode(old.start), '2026W53');
  assert.equal(weekCode(monday), '2027W01');
  assert.equal(weekCode(Date.parse('2024-12-30T00:00:00+08:00')), '2025W01');
});
test('复制周赛重置时间、编号与状态，原挑战不变', () => {
  const next = { ...old, ...weeklyDefaults(monday, monday - 1, old) };
  assert.equal(next.name, '2027W01 北京');
  assert.equal(next.id, '');
  assert.equal(next.ended, false);
  assert.equal(old.ended, true);
  assert.deepEqual(next.labels, old.labels);
  assert.equal(next.start, monday);
  assert.equal(next.end, monday + WEEK_MS);
  assert.equal(weeklyConflict(next, [old]), undefined);
  assert.equal(weeklyConflict({ ...next, start: monday - 1 }, [old]), old);
  assert.equal(weeklyDefaults(monday, monday + 60000).start, monday + 60000);
});
test('预告按开赛顺序，周一零点自动切换首页周赛', () => {
  const next = { ...old, ...weeklyDefaults(monday, monday - 1), id: '1' };
  const later = { ...old, ...weeklyDefaults(monday + WEEK_MS, monday - 1), id: '2' };
  assert.deepEqual(groupChallenges([later, old, next], monday - 1, '', '').groups.get('即将开始'), [next, later]);
  assert.equal(groupChallenges([later, next], monday, '', '').weekly, next);
  assert.equal(phase(next, later.start), '已结束');
  assert.equal(groupChallenges([next, later], later.start, '', '').weekly, later);
});
