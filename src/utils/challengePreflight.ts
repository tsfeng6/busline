import { drawingQuestion } from './drawingQuestion';
import { isDrawing, challengeNames as gameNames } from './provinceChallenge';

import { scopedCatalog } from './challengeQuestion';
import { challengeCities, questionRules, startingTags, type Challenge } from './provinceChallenge';
import { loadPublishedCities, loadGameCity } from './publishedTransit';
import { createSimulationQuestion } from './simulationQuestion';
import { canonicalCity } from './challengeScope';
import type { CityDataset } from './cityDataset';

export async function preflight(c: Challenge, signal: AbortSignal, progress: (text: string) => void) {
  const pool = scopedCatalog(c, await loadPublishedCities(true));
  signal.throwIfAborted();
  if (!pool.length) throw Error('选定地区没有已发布的公交数据。');
  const missing = challengeCities(c).filter((city) => !pool.some((row) => canonicalCity(row.city) === canonicalCity(city)));
  const run = { challenge: c, token: 'preview', tags: startingTags(c), excluded: [] };
  const steps = [1, ...(c.design?.stages.map((s) => s.from) ?? [])];
  let last: CityDataset | undefined;
  const load = async (city: string) => {
    signal.throwIfAborted();
    if (last?.city !== city) last = await loadGameCity(city);
    signal.throwIfAborted();
    return last;
  };
  for (const mode of c.modes) {
    if (mode === 'county' && new Set(pool.flatMap((row) => row.countySeats.map((s) => s.name))).size < 2)
      throw Error('猜县城至少需要两个不同名称的县级驻地。');
    for (const n of steps) {
      const label = gameNames[mode] + ' · 第 ' + n + ' 题';
      const rules = questionRules({ ...run, challenge: { ...c, modes: [mode] } }, n);
      let ok = false,
        failures = 0;
      for (const row of pool) {
        progress('试出题 · ' + label + ' · ' + row.city);
        signal.throwIfAborted();
        try {
          if (isDrawing(mode)) await drawingQuestion(row.city,load,signal,'',c.design?.scope);
          else await createSimulationQuestion(mode, row.city, '', rules, '', pool, load, signal, () => 0.5, undefined, c.design?.scope);
          ok = true;
          break;
        } catch (err) {
          signal.throwIfAborted();
          if (!/暂无足够|暂无该城市|暂无符合/.test(String(err))) failures++;
          if (mode === 'county' || failures >= 3) break;
        }
      }
      if (!ok) throw Error(label + (failures ? '数据读取失败，请稍后重试。' : '没有可用题，请放宽地区、标签或线路条件。'));
    }
  }
  return (
    `预检通过 · ${pool.length} 个城市有数据 · ${steps.length * c.modes.length} 组默认规则可出题` +
    (missing.length ? '。未收录或无法匹配：' + missing.join('、') : '')
  );
}
