import { shuffle } from './offlineGame';
import type { PublishedCity } from './localTransit';
import { challengeProvinces, cityLabel, type Run, type Mode } from './provinceChallenge';
import type { OfflineQuestion } from './offlineGame';

export async function challengeQuestion(
  run: Run, mode: Mode, catalog: PublishedCity[], signal: AbortSignal,
  draw: (city: string, pool: PublishedCity[]) => Promise<OfflineQuestion>,
) {
  const provinces = challengeProvinces(run.challenge);
  const pool = catalog.filter(c => provinces.includes(c.province) && !run.excluded.includes(cityLabel(c.city)));
  if (!pool.length) throw Error('没有可用城市，请调整排除范围。');
  if (mode === 'county') return draw('',pool);
  for (const row of shuffle(pool)) {
    signal.throwIfAborted();
    try { return await draw(row.city,pool); }
    catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof Error && /暂无足够|暂无该城市的市区边界/.test(error.message))) throw error;
    }
  }
  throw Error('所选城市没有足够的题目，请调整挑战标签。');
}
