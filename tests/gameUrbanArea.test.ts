import assert from 'node:assert/strict';
import test from 'node:test';
import centers from '../src/data/gameAreas/centers.json';
import { gameUrbanArea } from '../src/utils/gameUrbanArea';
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
