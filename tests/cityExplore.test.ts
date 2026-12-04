import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyCityLines,
  classifyCityLinesByDistrict,
  countUniqueStops,
  shortCityName,
  type CityBoundaryData,
} from '../src/utils/cityExplore';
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

test('classifyCityLines splits numeric routes into number bands and groups prefixes with distinct colors', () => {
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
    mk('1', '1路(甲--乙)'),
    mk('2', '52路(甲--乙)'),
    mk('3', '104路(甲--乙)'),
    mk('4', '470路(西红门--富丰桥西)'),
    mk('5', '470路(富丰桥西--西红门)'),
    mk('6', '专12路(甲--乙)'),
    mk('7', '夜30路内环(甲--甲)'),
    mk('8', 'K101(东--西)'),
  ];
  const groups = classifyCityLines(lines);
  assert.equal(groups[0].label, '数字常规线');
  assert.deepEqual(
    groups[0].subgroups?.map(s => s.label),
    ['1～9', '10～99', '100～199', '400～499'],
  );
  assert.equal(groups[0].routes.length, 4);
  assert.equal(groups[0].directionCount, 5);

  const labels = groups.map(g => g.label);
  assert.ok(labels.includes('专字头线路'));
  assert.ok(labels.includes('夜字头线路'));
  assert.ok(labels.includes('K 字头线路'));

  // Deduplicated unique stop count
  assert.equal(countUniqueStops(lines), 2);
});

test('classifyCityLinesByDistrict classifies urban, cross-city, and district routes', () => {
  const square = (minLng: number, minLat: number, maxLng: number, maxLat: number) => ({
    points: [
      [minLng, minLat],
      [maxLng, minLat],
      [maxLng, maxLat],
      [minLng, maxLat],
      [minLng, minLat],
    ] as [number, number][],
    minLng,
    minLat,
    maxLng,
    maxLat,
  });

  const boundary: CityBoundaryData = {
    city: '测试市',
    cityRings: [square(0, 0, 10, 10)],
    cityBounds: [0, 0, 10, 10],
    districts: [
      { name: '中心区', level: 'district', rings: [square(0, 0, 5, 5)], minLng: 0, minLat: 0, maxLng: 5, maxLat: 5 },
      { name: '远郊县', level: 'district', rings: [square(5, 0, 10, 5)], minLng: 5, minLat: 0, maxLng: 10, maxLat: 5 },
    ],
  };

  const lines: BusLine[] = [
    { id: '1', name: '1路(A--B)', path: [[1, 1], [2, 2]], via_stops: [{ name: 'A', location: { lng: 1, lat: 1 } }, { name: 'B', location: { lng: 2, lat: 2 } }] },
    { id: '2', name: '郊1路(C--D)', path: [[6, 1], [7, 2]], via_stops: [{ name: 'C', location: { lng: 6, lat: 1 } }, { name: 'D', location: { lng: 7, lat: 2 } }] },
    { id: '3', name: '801路(E--F)', path: [[8, 2], [12, 2]], via_stops: [{ name: 'E', location: { lng: 8, lat: 2 } }, { name: 'F', location: { lng: 12, lat: 2 } }] },
    { id: '4', name: '外市1路(G--H)', path: [[14, 2], [16, 2]], via_stops: [{ name: 'G', location: { lng: 14, lat: 2 } }, { name: 'H', location: { lng: 16, lat: 2 } }] },
  ];

  const groups = classifyCityLinesByDistrict('测试市', lines, boundary);
  const byLabel = new Map(groups.map(g => [g.label, g.routes.map(r => r.baseName)]));
  assert.deepEqual(byLabel.get('城区'), ['1路']);
  assert.deepEqual(byLabel.get('跨市'), ['801路']);
  assert.deepEqual(byLabel.get('中心区'), ['1路']);
  assert.deepEqual(byLabel.get('远郊县'), ['801路', '郊1路']);
  assert.ok(!groups.some(g => g.routes.some(r => r.baseName === '外市1路')));
});
