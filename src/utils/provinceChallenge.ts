import { contestRules, gameNames } from './contestRules';
import { MAX_MULTIPLIER } from './scoreLimit';
import { PROVINCE_CITIES } from '../data/provinceCities';

export const CHALLENGE_TOTAL_TIME_SECONDS = 30 * 60;
export const modes = ['line', 'station', 'accessibility', 'county'] as const;
export type Mode = typeof modes[number];
export type Challenge = {
  id: string; name: string; type: 'province'; province: string; provinces?: string[]; modes: Mode[];
  start: number; end: number; ended: boolean;
};
export type Settings = { tags: string[]; excluded: string[] };
export type Run = Settings & { challenge: Challenge; token: string; multiplier?: number };
export const names = (c: Challenge) => c.modes.map(mode => gameNames[mode]).join(' · ');
export const phase = (c: Challenge, now = Date.now()) =>
  c.ended || now >= c.end ? '已结束' : now < c.start ? '未开始' : '进行中';
export const dateText = (time: number) => new Date(time + 28800000).toISOString().slice(0, 16).replace('T', ' ');
export const municipality = (province: string) => ['北京市', '天津市', '上海市', '重庆市'].includes(province);

export function challengeProvinces(c: Pick<Challenge, 'province' | 'provinces'>): string[] {
  const raw = Array.isArray(c?.provinces) && c.provinces.length
    ? c.provinces
    : typeof c?.province === 'string' && c.province
      ? [c.province]
      : [];
  return [...new Set(raw.filter(p => typeof p === 'string' && p.length > 0))];
}

export function challengeProvinceLabel(c: Pick<Challenge, 'province' | 'provinces'>): string {
  return challengeProvinces(c).join('、');
}

export function challengeCities(c: Pick<Challenge, 'province' | 'provinces'>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const province of challengeProvinces(c)) {
    for (const city of PROVINCE_CITIES[province] ?? []) {
      if (seen.has(city)) continue;
      seen.add(city);
      result.push(city);
    }
  }
  return result;
}

export function validChallenge(c: Challenge) {
  const provinces = challengeProvinces(c);
  const rawList = Array.isArray(c?.provinces) && c.provinces.length ? c.provinces : [c?.province];
  return c?.type === 'province' && typeof c.name === 'string' && c.name.trim().length > 0 && c.name.length <= 48
    && provinces.length > 0 && provinces.length === rawList.length
    && provinces.every(p => Object.hasOwn(PROVINCE_CITIES, p))
    && Array.isArray(c.modes) && c.modes.length > 0 && c.modes.every(m => modes.includes(m))
    && new Set(c.modes).size === c.modes.length && Number.isSafeInteger(c.start) && Number.isSafeInteger(c.end)
    && c.start > 0 && c.start < c.end && c.end < 253402271999999;
}

const local: Mode[] = ['line', 'station', 'accessibility'];
function tag(id: string, label: string, factor: number, applies: readonly Mode[]) {
  return { id, label, factor, applies };
}
export const groups = [
  { label: '综合考题范围', tags: [tag('expand', '扩大至较小众内容', 2, local)] },
  { label: '地区', tags: [tag('all-city', '加入郊区', 2, local)] },
  { label: '底图', tags: [tag('network-only', '仅线路图', 1.5, ['line', 'station']), tag('no-base', '无底图', 2, ['line'])] },
  { label: '站点', tags: [tag('no-stops', '无站点', 1.5, ['line', 'accessibility'])] },
  { label: '提示次数', tags: [tag('hints-5', '5 个提示', 1.2, modes), tag('hints-3', '3 个提示', 1.5, modes), tag('hints-0', '无提示', 2, modes)] },
  { label: '答题方式', tags: [tag('nearby', '混淆选项', 2, local), tag('fill', '填空题', 3, local)] },
];
export const availableGroups = (c: Challenge) => groups.map(g => ({
  ...g, tags: g.tags.filter(t => c.modes.some(mode => t.applies.includes(mode))),
})).filter(g => g.tags.length);

export const cityLabel = (city: string) => city === '辽源' ? '辽源市' : city;

export function validSettings(c: Challenge, s: Settings) {
  const options = availableGroups(c);
  const cities = challengeCities(c);
  return Array.isArray(s?.tags) && s.tags.length <= options.length
    && options.every(g => s.tags.filter(t => g.tags.some(item => item.id === t)).length <= 1)
    && s.tags.every(t => options.some(g => g.tags.some(item => item.id === t)))
    && Array.isArray(s.excluded) && s.excluded.length < cities.length
    && (cities.length > 1 || !s.excluded.length)
    && s.excluded.every(city => cities.includes(city)) && new Set(s.excluded).size === s.excluded.length;
}

/**
 * Evenly distributes the city-exclusion discount across excludable cities,
 * with the maximum exclusion (leaving 1 city) capping at 0.5x.
 */
export function challengeExclusionFactor(excludedCount: number, totalCities: number): number {
  if (totalCities <= 1 || excludedCount <= 0) return 1;
  const maxExcludable = totalCities - 1;
  const ratio = Math.min(1, excludedCount / maxExcludable);
  return rounded(Math.max(0.5, 1 - 0.5 * ratio));
}

/** Unified challenge multiplier: starts at 1x, multiplies selected tags and even exclusion discount (min 0.5x). */
export function challengeMultiplier(c: Challenge, s: Settings, totalCities = challengeCities(c).length): number {
  const selected = availableGroups(c).flatMap(g => g.tags).filter(t => s.tags.includes(t.id));
  const tagFactor = selected.reduce((v, t) => v * t.factor, 1);
  return Math.min(MAX_MULTIPLIER, rounded(tagFactor * challengeExclusionFactor(s.excluded.length, totalCities)));
}

export function challengeRules(mode: Mode, s: Settings, c?: Challenge, totalCities?: number) {
  const selected = groups.flatMap(g => g.tags).filter(t => t.applies.includes(mode) && s.tags.includes(t.id));
  const mapped = selected.map(t => t.id === 'expand' ? mode === 'line' ? 'special' : 'medium-stops' : t.id);
  const rules = contestRules(mode, mode === 'county' ? [] : mapped);
  const multiplier = c
    ? challengeMultiplier(c, s, totalCities)
    : Math.min(MAX_MULTIPLIER, rounded(selected.reduce((v, t) => v * t.factor, 1) * challengeExclusionFactor(s.excluded.length, totalCities ?? (s.excluded.length + 1))));
  return {
    ...rules,
    timeLimit: 300,
    perQuestion: true,
    hintLimit: s.tags.includes('hints-0') ? 0 : s.tags.includes('hints-3') ? 3 : s.tags.includes('hints-5') ? 5 : 7,
    multiplier,
  };
}

// Both ends derive the same shuffled rounds from a server-issued run ID.
export function roundMode(run: Run, index: number) {
  const order = [...run.challenge.modes];
  let seed = Math.floor(index / order.length) + 1;
  for (const ch of run.token) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619);
  for (let i = order.length - 1; i > 0; i--) {
    seed = Math.imul(seed, 1664525) + 1013904223;
    const j = (seed >>> 0) % (i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order[index % order.length];
}
export const rounded = (n: number) => Math.round(n * 10000) / 10000;
