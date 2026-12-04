import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyCityLines, countUniqueStops, shortCityName } from '../src/utils/cityExplore';
import type { BusLine } from '../src/types';

test('shortCityName strips administrative suffixes cleanly', () => {
  assert.equal(shortCityName('北京市'), '北京');
  assert.equal(shortCityName('神农架林区'), '神农架');
  assert.equal(shortCityName('海北藏族自治州'), '海北');
  assert.equal(shortCityName('恩施土家族苗族自治州'), '恩施');
  assert.equal(shortCityName('阿克苏地区'), '阿克苏');
  assert.equal(shortCityName('兴安盟'), '兴安');
  assert.equal(shortCityName('香港特别行政区'), '香港');
  assert.equal(shortCityName('苏州市'), '苏州');
});

test('classifyCityLines groups routes by prefix with distinct colors and deduplicates directions', () => {
  const mk = (id: string, name: string): BusLine => ({
    id,
    name,
    path: [[116.3, 39.9], [116.4, 39.95]],
    via_stops: [
      { name: '西红门', location: { lng: 116.3, lat: 39.9 } },
      { name: '富丰桥西', location: { lng: 116.4, lat: 39.95 } },
    ],
  });
  const lines = [
    mk('1', '470路(西红门--富丰桥西)'),
    mk('2', '470路(富丰桥西--西红门)'),
    mk('3', '专12路(甲--乙)'),
    mk('4', '专35路(丙--丁)'),
    mk('5', '夜30路内环(甲--甲)'),
    mk('6', 'K101(东--西)'),
  ];
  const groups = classifyCityLines(lines);
  assert.equal(groups[0].label, '数字常规线');
  assert.equal(groups[0].routes.length, 1);
  assert.equal(groups[0].directionCount, 2);

  const labels = groups.map(g => g.label);
  assert.ok(labels.includes('专字头线路'));
  assert.ok(labels.includes('夜字头线路'));
  assert.ok(labels.includes('K 字头线路'));

  // Distinct colors across categories
  assert.equal(new Set(groups.map(g => g.color)).size, groups.length);

  // Deduplicated unique stop count
  assert.equal(countUniqueStops(lines), 2);
});
