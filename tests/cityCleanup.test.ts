import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanupRow, deletionItem } from '../src/utils/cityCleanup';
import type { BusLine } from '../src/types';

const line: BusLine = { id: 'a', name: '地铁2号线(南--北)', path: [], stops: [] };
test('按线路名识别非公交候选，模糊编号单列', () => {
  for (const [name, category] of [
    ['地铁2号线(南--北)', '轨道交通'], ['轨道交通大兴机场线', '轨道交通'],
    ['市郊铁路Ｓ２线', '市郊铁路'], ['广清城际', '城际铁路'],
    ['城际铁路1号线', '城际铁路'], ['长江索道', '索道缆车'], ['皇冠大扶梯', '扶梯电梯'],
    ['S1线', '待核实'], ['2号线', '待核实'],
  ]) assert.equal(cleanupRow({ ...line, name }).category, category);
});
test('不因站名、接驳服务或公交编号自动列为候选', () => {
  for (const name of ['1路（地铁站--索道）', '地铁接驳线', '城际公交', '高铁专线1号线', 'G123路', 'S101路'])
    assert.equal(cleanupRow({ ...line, name }).category, '手动查找');
});
test('删除申请仅使用当前快照精确方向，跳过冲突时中止', () => {
  const row = cleanupRow(line);
  const current = { line, revision: 'v', target: 't', baseHash: 'h' };
  assert.deepEqual(deletionItem(row, current, 'v'), { target: 't', line, base: 'h', action: 'delete', reason: '非公交线路清理 · 轨道交通' });
  for (const patch of [{ revision: 'old' }, { line: { ...line, id: 'b' } }, { baseHash: '' },
    { line: { ...line, name: '1路' } }, { pool: { orderId: '1', itemId: '2', action: 'delete', authorName: '', updated: 0 } }])
    assert.throws(() => deletionItem(row, { ...current, ...patch }, 'v'));
});
