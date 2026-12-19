import assert from 'node:assert/strict';
import test from 'node:test';
import { inferBusCategory, inferStopMode } from '../src/utils/autoRouteTags';
import { resolveStopName, isAutoHailStopName, nextHailStopName, parseHailStopName, visibleStopName } from '../src/utils/hailStop';

test('infers bus categories with proper priority', () => {
  assert.equal(inferBusCategory('广州白云机场专线'), '机场巴士');
  assert.equal(inferBusCategory('三明机场-三明北站'), '机场巴士');
  assert.equal(inferBusCategory('崖州旅游专线'), '旅游专线');
  assert.equal(inferBusCategory('游1路'), '旅游专线');
  assert.equal(inferBusCategory('通学1路'), '特定人群班车');
  assert.equal(inferBusCategory('软件园通勤班车'), '特定人群班车');
  assert.equal(inferBusCategory('灵宝长途汽车站--渭南'), '道路客运班线');
  assert.equal(inferBusCategory('义渑城际公交', { crossCity: true }), '城市城乡公交');
  assert.equal(inferBusCategory('广佛城际快巴', { crossCity: true }), '道路客运班线');
  assert.equal(inferBusCategory('蓟州村村通专线4路'), '城乡客运班线');
  assert.equal(inferBusCategory('河科大定制公交'), '其他');
  assert.equal(inferBusCategory('17路夜班'), '城市城乡公交');
  assert.equal(inferBusCategory('微巴1路'), '城市城乡公交');
  assert.equal(inferBusCategory('K102'), '城市城乡公交');
  assert.equal(inferBusCategory('龙盛广场-下坑'), undefined);
});

test('infers explicit stop modes only', () => {
  assert.equal(inferStopMode('响应式公交1号线'), '响应式停靠');
  assert.equal(inferStopMode('1路'), undefined);
});

test('parses and formats hail stops cleanly', () => {
  assert.deepEqual(parseHailStopName('招呼站'), { isHail: true, cleanedName: '' });
  assert.deepEqual(parseHailStopName('招呼站12'), { isHail: true, cleanedName: '' });
  assert.deepEqual(parseHailStopName('白沙小学(招呼站)'), { isHail: true, cleanedName: '白沙小学' });
  assert.deepEqual(parseHailStopName('招呼站（尼葛中路）'), { isHail: true, cleanedName: '尼葛中路' });
  assert.deepEqual(parseHailStopName('商会二路招呼站'), { isHail: true, cleanedName: '商会二路' });
  assert.deepEqual(parseHailStopName('火车站'), { isHail: false, cleanedName: '火车站' });

  assert.equal(isAutoHailStopName('招呼站1'), true);
  assert.equal(isAutoHailStopName('白沙小学'), false);
  assert.equal(visibleStopName('招呼站1', 'hail'), '');
  assert.equal(visibleStopName('白沙小学', 'hail'), '白沙小学');
  assert.equal(nextHailStopName(['火车站', '招呼站1', '招呼站2']), '招呼站3');
});

test('hail stops accept names and default only blank input', () => {
  assert.equal(resolveStopName(' 白沙小学 ', 'hail'), '白沙小学');
  assert.equal(resolveStopName('   ', 'hail'), '无名招呼站');
  assert.equal(resolveStopName('', 'standard'), '');
  assert.equal(resolveStopName('', 'timed'), '');
  assert.equal(parseHailStopName('无名招呼站').cleanedName, '无名招呼站');
});
