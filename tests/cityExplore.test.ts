import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyCityLines,
  classifyCityLinesByDistrict,
  countUniqueStops,
  exploreDirectionLabel,
  shortCityName,
  type CityBoundaryData,
} from '../src/utils/cityExplore';
import type { BusLine } from '../src/types';

test('exploreDirectionLabel falls back to endpoints when the name has no direction suffix', () => {
  const line = {
    id: 'b01', name: 'B01路', path: [], stops: [], start_stop: '南宁火车站(BRT)', end_stop: '南宁火车东站(BRT)',
    via_stops: [{ name: '南宁火车站(BRT)', location: { lng: 108.3, lat: 22.8 } }],
  } as BusLine;
  assert.equal(exploreDirectionLabel(line), '(南宁火车站(BRT)--南宁火车东站(BRT))');
  assert.equal(exploreDirectionLabel({ ...line, name: 'B02路(银海玉洞路口站--园博园站)' }),
    '(银海玉洞路口站--园博园站)');
});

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
  assert.equal(groups[0].label, '常规线');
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

test('classifyCityLines classifies suffixed numeric routes and groups regional routes under 区域线路', () => {
  const mk = (id: string, name: string): BusLine => ({
    id,
    name,
    path: [[113.6, 34.7], [113.7, 34.75]],
    via_stops: [
      { name: '甲', location: { lng: 113.6, lat: 34.7 } },
      { name: '乙', location: { lng: 113.7, lat: 34.75 } },
    ],
  });
  const lines = [
    mk('1', '8路C线(交通路公交场站--南山口)'),
    mk('2', '723路支(南阳路北三环--忆江南秦淮里)'),
    mk('2b', '1601路(甲--乙)'),
    mk('2c', '2508路(甲--乙)'),
    mk('3', '中牟K18路(地铁8号线鲁庙站--郑开大道迎宾大道)'),
    mk('4', '中牟Y6路(汽车站--地铁8号线绿博园站)'),
    mk('5', '中牟-付李庄(付李庄--中牟汽车站)'),
    mk('6', '登封-开封(登封汽车客运总站--开封中心站)'),
    mk('7', '登封-汝州(汝州长途汽车站--登封客运总站)'),
    mk('8', '荥阳1路(甲--乙)'),
    mk('9', 'S101路(甲--乙)'),
    mk('10', 'K12路(甲--乙)'),
    mk('11', '旅游1号线(甲--乙)'),
  ];
  const groups = classifyCityLines(lines);
  const numeric = groups.find(g => g.label === '常规线');
  assert.ok(numeric);
  assert.deepEqual(numeric.routes.map(r => r.baseName).sort(), ['1601路', '2508路', '723路支', '8路C线']);
  assert.deepEqual(numeric.subgroups?.map(s => s.label), ['1～9', '700～799', '1000～1999', '2000～2999']);

  // Order: 常规线 -> 区域线路 -> 字母字头线路 grouped together -> 功能线路
  assert.equal(groups[0].label, '常规线');
  assert.equal(groups[1].label, '区域线路');
  const kIdx = groups.findIndex(g => g.label === 'K 字头线路');
  const sIdx = groups.findIndex(g => g.label === 'S 字头线路');
  const tourIdx = groups.findIndex(g => g.label === '旅游');
  assert.ok(kIdx > 1 && sIdx > 1 && Math.abs(kIdx - sIdx) === 1);
  assert.ok(tourIdx > Math.max(kIdx, sIdx));

  const regional = groups.find(g => g.label === '区域线路');
  assert.ok(regional?.subgroups);
  const subLabels = regional.subgroups.map(s => s.label);
  assert.ok(subLabels.includes('中牟'));
  assert.ok(subLabels.includes('登封'));
  assert.ok(subLabels.includes('荥阳'));

  const zhongmu = regional.subgroups.find(s => s.label === '中牟');
  assert.deepEqual(zhongmu?.routes.map(r => r.baseName).sort(), ['中牟-付李庄', '中牟K18路', '中牟Y6路']);

  // None of these should fall into 特色命名线路
  assert.equal(groups.find(g => g.label === '特色命名线路'), undefined);
});

test('classifyCityLines excludes Beijing functional lines from 区域线路 and includes localized district single-char prefixes', () => {
  const mk = (id: string, name: string, lng: number, lat: number): BusLine => ({
    id,
    name,
    path: [[lng, lat], [lng + 0.02, lat + 0.02]],
    via_stops: [
      { name: '甲', location: { lng, lat } },
      { name: '乙', location: { lng: lng + 0.02, lat: lat + 0.02 } },
    ],
  });
  const lines = [
    // Wide Beijing extent (Daxing south 39.6 to Miyun north 40.5, Mentougou west 115.8 to Pinggu east 117.2)
    mk('1', '兴1路(甲--乙)', 116.33, 39.72),
    mk('2', '兴2路(甲--乙)', 116.35, 39.74),
    mk('3', '密1路(甲--乙)', 116.84, 40.37),
    mk('4', '密2路(甲--乙)', 116.86, 40.39),
    mk('5', '平1路(甲--乙)', 117.11, 40.14),
    mk('6', '平2路(甲--乙)', 117.13, 40.15),
    mk('7', '夜1路(甲--乙)', 116.20, 39.90),
    mk('8', '夜2路(甲--乙)', 116.50, 39.95),
    mk('9', '市郊铁路1号线(甲--乙)', 116.10, 40.00),
    mk('10', '巡游公交1路(甲--乙)', 116.30, 39.90),
    mk('11', '通游专线1路(甲--乙)', 116.65, 39.90),
    mk('12', '轨道交通1号线(甲--乙)', 115.90, 39.90),
  ];
  const groups = classifyCityLines(lines);
  const regional = groups.find(g => g.label === '区域线路');
  assert.ok(regional?.subgroups);
  const regLabels = regional.subgroups.map(s => s.label);
  assert.ok(regLabels.includes('兴字头线路'));
  assert.ok(regLabels.includes('密字头线路'));
  assert.ok(regLabels.includes('平字头线路'));
  assert.ok(!regLabels.includes('夜字头线路'));
  assert.ok(!regLabels.includes('市郊铁路'));
  assert.ok(!regLabels.includes('巡游公交'));
  assert.ok(!regLabels.includes('通游专线'));
  assert.ok(!regLabels.includes('轨道交通'));
});
