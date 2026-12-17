import { contestRules, gameNames } from './contestRules';
import { PROVINCE_CITIES } from '../data/provinceCities';

export const modes = ['line', 'station', 'accessibility', 'county'] as const;
export type Mode = typeof modes[number];
export type Challenge = {
  id: string; name: string; type: 'province'; province: string; modes: Mode[];
  start: number; end: number; ended: boolean;
};
export type Settings = { tags: string[]; excluded: string[] };
export type Run = Settings & { challenge: Challenge; token: string };
export const names = (c: Challenge) => c.modes.map(mode => gameNames[mode]).join(' · ');
export const phase = (c: Challenge, now = Date.now()) =>
  c.ended || now >= c.end ? '已结束' : now < c.start ? '未开始' : '进行中';
export const dateText = (time: number) => new Date(time + 28800000).toISOString().slice(0,16).replace('T',' ');
export const municipality = (province: string) => ['北京市','天津市','上海市','重庆市'].includes(province);

export function validChallenge(c: Challenge) {
  return c?.type === 'province' && typeof c.name === 'string' && c.name.trim().length > 0 && c.name.length <= 48
    && typeof c.province === 'string' && Object.hasOwn(PROVINCE_CITIES, c.province)
    && Array.isArray(c.modes) && c.modes.length > 0 && c.modes.every(m => modes.includes(m))
    && new Set(c.modes).size === c.modes.length && Number.isSafeInteger(c.start) && Number.isSafeInteger(c.end)
    && c.start > 0 && c.start < c.end && c.end < 253402271999999;
}

const local: Mode[] = ['line','station','accessibility'];
function tag(id: string, label: string, factor: number, applies: readonly Mode[]) {
  return { id, label, factor, applies };
}
export const groups = [
  { label: '综合考题范围', tags: [tag('expand','扩大至较小众内容',2,local)] },
  { label: '地区', tags: [tag('all-city','加入郊区',2.5,local)] },
  { label: '底图', tags: [tag('network-only','仅线路图',2,['line','station']), tag('no-base','无底图',3,['line'])] },
  { label: '站点', tags: [tag('no-stops','无站点',2,['line','accessibility'])] },
  { label: '提示次数', tags: [tag('hints-5','5 个提示',1.5,modes),tag('hints-3','3 个提示',2,modes),tag('hints-0','无提示',3,modes)] },
  { label: '答题方式', tags: [tag('nearby','混淆选项',2,local),tag('fill','填空题',3,local)] },
];
export const availableGroups = (c: Challenge) => groups.map(g => ({
  ...g, tags: g.tags.filter(t => c.modes.some(mode => t.applies.includes(mode))),
})).filter(g => g.tags.length);

export const cityLabel = (city:string) => city === '辽源' ? '辽源市' : city;

export function validSettings(c: Challenge, s: Settings) {
  const options = availableGroups(c);
  const cities = PROVINCE_CITIES[c.province];
  return Array.isArray(s?.tags) && s.tags.length <= options.length
    && options.every(g => s.tags.filter(t => g.tags.some(item => item.id === t)).length <= 1)
    && s.tags.every(t => options.some(g => g.tags.some(item => item.id === t)))
    && Array.isArray(s.excluded) && s.excluded.length < cities.length
    && (!municipality(c.province) || !s.excluded.length)
    && s.excluded.every(city => cities.includes(city)) && new Set(s.excluded).size === s.excluded.length;
}

export function challengeRules(mode: Mode, s: Settings) {
  const selected = groups.flatMap(g => g.tags).filter(t => t.applies.includes(mode) && s.tags.includes(t.id));
  const mapped = selected.map(t => t.id === 'expand' ? mode === 'line' ? 'special' : 'medium-stops' : t.id);
  const rules = contestRules(mode, mode === 'county' ? [] : mapped);
  return { ...rules, timeLimit: 300, perQuestion: true,
    hintLimit: s.tags.includes('hints-0') ? 0 : s.tags.includes('hints-3') ? 3 : s.tags.includes('hints-5') ? 5 : 7,
    multiplier: selected.reduce((v,t) => v*t.factor, mode === 'county' ? 1 : 0.5) * 0.95 ** s.excluded.length };
}

// Both ends derive the same shuffled rounds from a server-issued run ID.
export function roundMode(run: Run, index: number) {
  const order = [...run.challenge.modes];
  let seed = Math.floor(index / order.length) + 1;
  for (const ch of run.token) seed = Math.imul(seed ^ ch.charCodeAt(0),16777619);
  for (let i = order.length-1; i > 0; i--) {
    seed = Math.imul(seed,1664525)+1013904223;
    const j = (seed >>> 0) % (i+1);
    [order[i],order[j]] = [order[j],order[i]];
  }
  return order[index % order.length];
}
export const rounded = (n: number) => Math.round(n * 10000) / 10000;
