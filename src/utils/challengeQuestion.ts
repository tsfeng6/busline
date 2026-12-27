import { canonicalCity } from './challengeScope';
import { shuffle } from './offlineGame';
import type { PublishedCity } from './localTransit';
import { challengeCities, challengeProvinces, cityLabel, type Run, type Mode } from './provinceChallenge';
import type { OfflineQuestion } from './offlineGame';

export function scopedCatalog(c: Run['challenge'], catalog: PublishedCity[]) {
  if (c.dailyCity) return catalog.filter(row=>canonicalCity(row.city)===canonicalCity(c.dailyCity!));
  const provinces = challengeProvinces(c);
  const scope = c.design?.scope;
  const cities = challengeCities(c);
  return catalog
    .filter((row) => provinces.includes(row.province))
    .flatMap((row) => {
      if (!scope) return [row];
      const key = cities.find((city) => canonicalCity(city) === canonicalCity(row.city));
      if (!key) return [];
      const selected = scope.districts[key];
      return selected ? [{ ...row, countySeats: row.countySeats.filter((seat) => selected.includes(seat.name)) }] : [row];
    });
}
export async function challengeQuestion(
  run: Run,
  mode: Mode,
  catalog: PublishedCity[],
  signal: AbortSignal,
  draw: (city: string, pool: PublishedCity[]) => Promise<OfflineQuestion>,
) {
  const pool = scopedCatalog(run.challenge, catalog).filter((c) => !run.excluded.includes(cityLabel(c.city)));
  if (!pool.length) throw Error('没有可用城市，请调整排除范围。');
  if (mode === 'county') return draw('', pool);
  for (const row of shuffle(pool)) {
    signal.throwIfAborted();
    try {
      return await draw(row.city, pool);
    } catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof Error && /暂无足够|暂无该城市的市区边界/.test(error.message))) throw error;
    }
  }
  throw Error('所选城市没有足够的题目，请调整挑战标签。');
}
