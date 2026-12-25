import assert from 'node:assert/strict';
import test from 'node:test';
import centers from '../src/data/gameAreas/centers.json';
import { gameCityCenter, gameUrbanArea } from '../src/utils/gameUrbanArea';
import { createLocalContestQuestion } from '../src/utils/contestQuestions';
import { contestRules } from '../src/utils/contestRules';
import type { CityDataset } from '../src/utils/cityDataset';

test('永州纳入冷水滩和零陵，祁阳仅在全域参与出题', async () => {
  const polygons = await gameUrbanArea('永州市');
  const data = { city: '永州市', lines: [
    { name: '1路', path: [[111.607, 26.434], [111.61, 26.431]] },
    { name: '2路', path: [[111.626, 26.223], [111.63, 26.22]] },
    { name: '祁阳3路', path: [[111.857, 26.585], [111.86, 26.58]] },
    { name: '4路', path: [[111.607, 26.434], [111.857, 26.585]] },
  ] } as CityDataset;
  const options = (tags: string[]) => createLocalContestQuestion('line', data,
    contestRules('line', tags), polygons, '').options.sort();
  assert.deepEqual(options(['special']), ['1路', '2路']);
  assert.deepEqual(options(['special', 'all-city']), ['1路', '2路', '4路', '祁阳3路']);
});

test('所有市区边界均可解码，未知城市不借用站点密集区', async () => {
  for (const city of Object.keys(centers)) assert.ok((await gameUrbanArea(city)).length, city);
  await assert.rejects(gameUrbanArea('不存在的城市'), /加入郊区/);
});

test('独立配置市区边界的城市使用市中心坐标，兼容城市简称', () => {
  const expected = {
    北京: [116.405285, 39.904989], 上海: [121.472644, 31.231706],
    保定: [115.482331, 38.867657], 乌鲁木齐: [87.617733, 43.792818],
    宜昌: [111.290843, 30.702636],
  };
  for (const [name, center] of Object.entries(expected)) {
    assert.deepEqual(gameCityCenter(name), center);
    assert.deepEqual(gameCityCenter(name + '市'), center);
  }
  assert.equal(gameCityCenter('不存在的城市'), undefined);
});
