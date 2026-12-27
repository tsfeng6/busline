import { dailyModes,dailySeconds,type DailyPick,type DailyQuestion } from './dailyPlan';
import {validScope,type Scope} from './challengeScope';
import { contestRules, gameNames } from './contestRules';
import { MAX_MULTIPLIER } from './scoreLimit';
import { PROVINCE_CITIES } from '../data/provinceCities';

export const CHALLENGE_TOTAL_TIME_SECONDS = 30 * 60;
const quizModes = ['line', 'station', 'accessibility', 'county'] as const;
export const modes = [...quizModes, 'memory', 'freehand'] as const;
export const challengeNames = {...gameNames,memory:'记忆默绘',freehand:'记忆手绘'};
export const isDrawing = (mode:Mode):mode is 'memory'|'freehand'=>mode==='memory'||mode==='freehand';
export const drawingPass = 60;
export const quizMode = (mode:Mode)=>isDrawing(mode)?'line':mode;
export type Mode = (typeof modes)[number];
export type Challenge = {
  dailyCity?: string;
  communityAuthor?: string;
  permanent?: boolean;
  labels?: string[];
  design?: Design;
  // Visual edits to pre-editor challenges must preserve their scoring contract.
  legacyColors?: Design['colors'];
  id: string;
  name: string;
  type: 'province';
  province: string;
  provinces?: string[];
  modes: Mode[];
  start: number;
  end: number;
  ended: boolean;
};
export type CommunitySubmissionKind = 'community' | 'daily' | 'monthly';
export type CommunitySubmission = {
  id: string;
  kind: CommunitySubmissionKind;
  authorId: string;
  authorName: string;
  config: Challenge;
  dailyPlan?: { city: string; picks: DailyPick[] };
  status: 'pending' | 'approved' | 'rejected';
  reviewNote?: string;
  reviewerName?: string;
  publishedId?: string;
  publishedStatus?: '进行中' | '未开始' | '已结束' | '已删除';
  createdAt: number;
  reviewedAt?: number;
};
export type Settings = { tags: string[]; excluded: string[] };
export type Run = Settings & { challenge: Challenge; dailyQuestions?: DailyQuestion[]; token: string; multiplier?: number };
export const names = (c: Challenge) => c.modes.map((mode) => challengeNames[mode]).join(' · ');
export const phase = (c: Challenge, now = Date.now()) => (c.ended || now >= c.end ? '已结束' : now < c.start ? '未开始' : '进行中');
export const dateText = (time: number) => new Date(time + 28800000).toISOString().slice(0, 16).replace('T', ' ');
export const municipality = (province: string) => ['北京市', '天津市', '上海市', '重庆市'].includes(province);

export function challengeProvinces(c: Pick<Challenge, 'province' | 'provinces'>): string[] {
  const raw =
    Array.isArray(c?.provinces) && c.provinces.length
      ? c.provinces
      : typeof c?.province === 'string' && c.province
        ? [c.province]
        : [];
  return [...new Set(raw.filter((p) => typeof p === 'string' && p.length > 0))];
}

export function challengeProvinceLabel(c: Pick<Challenge, 'province' | 'provinces'>): string {
  return challengeProvinces(c).join('、');
}

export function challengeCities(c: Pick<Challenge, 'province' | 'provinces' | 'design' | 'dailyCity'>): string[] {
  if (c.dailyCity) return [c.dailyCity];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const province of challengeProvinces(c)) {
    for (const city of PROVINCE_CITIES[province] ?? []) {
      if (seen.has(city)) continue;
      seen.add(city);
      result.push(city);
    }
  }
  return result.filter(city=>!c.design?.scope?.omitted.includes(city));
}

export function validChallenge(c: Challenge) {
  const provinces = challengeProvinces(c);
  const rawList = Array.isArray(c?.provinces) && c.provinces.length ? c.provinces : [c?.province];
  return (
    c?.type === 'province' &&
    (c.labels === undefined || (Array.isArray(c.labels) && c.labels.length<=6 &&
      new Set(c.labels).size===c.labels.length && c.labels.every(x=>typeof x==='string' && x.length>0 && x.trim()===x && x.length<=16 && x!=='全部挑战'))) &&
    typeof c.name === 'string' &&
    c.name.trim().length > 0 &&
    c.name.length <= 48 &&
    provinces.length > 0 &&
    provinces.length === rawList.length &&
    provinces.every((p) => Object.hasOwn(PROVINCE_CITIES, p)) &&
    Array.isArray(c.modes) &&
    c.modes.length > 0 &&
    c.modes.every((m) => modes.includes(m)) &&
    new Set(c.modes).size === c.modes.length &&
    Number.isSafeInteger(c.start) &&
    Number.isSafeInteger(c.end) &&
    (!c.design ? c.design === undefined : validDesign(c.design, c.modes)) &&
    (c.design?.scope===undefined || validScope(c.design.scope,challengeCities({...c,design:undefined}))) &&
    c.start > 0 &&
    c.start < c.end &&
    c.end < 253402271999999
  );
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
  {
    label: '提示次数',
    tags: [tag('hints-5', '5 个提示', 1.2, quizModes), tag('hints-3', '3 个提示', 1.5, quizModes), tag('hints-0', '无提示', 2, quizModes)],
  },
  { label: '答题方式', tags: [tag('nearby', '混淆选项', 2, local), tag('fill', '填空题', 3, local)] },
];
export const availableGroups = (c: Challenge) => c.dailyCity ? [] :
  groups
    .map((g) => ({
      ...g,
      tags: g.tags
        .filter((t) => c.modes.some((mode) => t.applies.includes(mode)) && c.design?.tags[t.id]?.state !== 'off'
          && !(t.id==='expand' && c.design?.scope?.custom && !c.modes.some(m=>m==='station'||m==='accessibility'))
          && !(t.id==='all-city' && c.design?.scope && challengeCities(c).every(city=>c.design?.scope?.districts[city])))
        .map((t) => ({ ...t, factor: c.design?.tags[t.id]?.factor ?? t.factor })),
    }))
    .filter((g) => g.tags.length);

export const cityLabel = (city: string) => (city === '辽源' ? '辽源市' : city);

export function validSettings(c: Challenge, s: Settings) {
  const options = availableGroups(c);
  const cities = challengeCities(c);
  return (
    Array.isArray(s?.tags) &&
    s.tags.length <= options.length &&
    options.every((g) => g.tags.every((t) => c.design?.tags[t.id]?.state !== 'locked' || s.tags.includes(t.id))) &&
    options.every((g) => s.tags.filter((t) => g.tags.some((item) => item.id === t)).length <= 1) &&
    s.tags.every((t) => options.some((g) => g.tags.some((item) => item.id === t))) &&
    Array.isArray(s.excluded) && (c.design?.scope?.allowExclude!==false || !s.excluded.length) &&
    s.excluded.length < cities.length &&
    (cities.length > 1 || !s.excluded.length) &&
    s.excluded.every((city) => cities.includes(city)) &&
    new Set(s.excluded).size === s.excluded.length
  );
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
  const selected = availableGroups(c)
    .flatMap((g) => g.tags)
    .filter((t) => s.tags.includes(t.id));
  const tagFactor = selected.reduce((v, t) => v * t.factor, 1);
  return Math.min(MAX_MULTIPLIER, rounded(tagFactor * challengeExclusionFactor(s.excluded.length, totalCities)));
}

export function challengeRules(mode: Mode, s: Settings, c?: Challenge, totalCities?: number) {
  const selected = groups.flatMap((g) => g.tags).filter((t) => t.applies.includes(mode) && s.tags.includes(t.id));
  const mapped = selected.map((t) => (t.id === 'expand' ? (mode === 'line' ? 'special' : 'medium-stops') : t.id));
  const rules = contestRules(quizMode(mode), mode === 'county' ? [] : mapped);
  const multiplier = c
    ? challengeMultiplier(c, s, totalCities)
    : Math.min(
        MAX_MULTIPLIER,
        rounded(
          selected.reduce((v, t) => v * t.factor, 1) *
            challengeExclusionFactor(s.excluded.length, totalCities ?? s.excluded.length + 1),
        ),
      );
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
  if (run.challenge.dailyCity) return dailyModes[index];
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

export type Policy = { state: 'off' | 'optional' | 'default' | 'locked'; factor: number };
export type Stage = { from: number; name: string; seconds: number; factor: number; force: string[] };
export type Design = {
  scope?: Scope;
  colors: [string, string];
  minutes: number;
  seconds: number;
  limit: number;
  tags: Record<string, Policy>;
  stages: Stage[];
};
export const freshDesign = (): Design => ({
  colors: ['#2666ad', '#143766'],
  minutes: 30,
  seconds: 300,
  limit: 0,
  tags: {},
  stages: [],
});
export const cover = (d: Pick<Design,'colors'>) => `linear-gradient(145deg, #0002, #0006), linear-gradient(145deg, ${d.colors.join(',')})`;
const integer = (n: number, min: number, max: number) => Number.isSafeInteger(n) && n >= min && n <= max;
const factorOK = (n: number) => Number.isFinite(n) && n >= 1 && n <= MAX_MULTIPLIER && rounded(n) === n;
export function validDesign(d: Design, selected: Mode[]) {
  const usable = groups.flatMap((g) => g.tags).filter((t) => selected.some((m) => t.applies.includes(m)));
  return (
    Array.isArray(d.colors) &&
    d.colors.length === 2 &&
    d.colors.every((x) => typeof x === 'string' && /^#[a-f0-9]{6}$/i.test(x)) &&
    integer(d.minutes, 1, 180) &&
    integer(d.seconds, 5, 3600) &&
    integer(d.limit, 0, 1000) &&
    !!d.tags &&
    typeof d.tags === 'object' &&
    !Array.isArray(d.tags) &&
    Object.entries(d.tags).every(
      ([id, p]) =>
        usable.some((t) => t.id === id) && p && ['off', 'optional', 'default', 'locked'].includes(p.state) && factorOK(p.factor),
    ) &&
    groups.every((g) => g.tags.filter((t) => ['default', 'locked'].includes(d.tags[t.id]?.state)).length <= 1) &&
    Array.isArray(d.stages) &&
    d.stages.length <= 30 &&
    d.stages.every(
      (s, i) =>
        s &&
        typeof s.name === 'string' &&
        s.name.trim() &&
        s.name.length <= 24 &&
        integer(s.from, (d.stages[i - 1]?.from ?? 1) + 1, d.limit || 1000) &&
        integer(s.seconds, 5, 3600) &&
        factorOK(s.factor) &&
        Array.isArray(s.force) &&
        s.force.length <= groups.length &&
        new Set(s.force).size === s.force.length &&
        s.force.every((id) => usable.some((t) => t.id === id) && d.tags[id]?.state !== 'off') &&
        groups.every((g) => g.tags.filter((t) => s.force.includes(t.id) || d.tags[t.id]?.state === 'locked').length <= 1),
    )
  );
}

export function startingTags(c: Challenge) {
  return availableGroups(c)
    .flatMap((g) => g.tags)
    .filter((t) => ['default', 'locked'].includes(c.design?.tags[t.id]?.state ?? ''))
    .map((t) => t.id);
}

export function stageAt(c: Challenge, s: Settings, num: number) {
  let tags = [...s.tags];
  const forced = new Set<string>();
  let stage: Stage | undefined;
  for (const next of c.design?.stages ?? []) {
    if (next.from > num) break;
    stage = next;
    for (const id of next.force) {
      const group = groups.find((g) => g.tags.some((t) => t.id === id))!;
      tags = tags.filter((old) => !group.tags.some((t) => t.id === old));
      tags.push(id);
      forced.add(id);
    }
  }
  const base = challengeMultiplier(c, { tags: tags.filter((id) => !forced.has(id)), excluded: s.excluded });
  return {
    stage,
    tags,
    seconds: stage?.seconds ?? c.design?.seconds ?? 300,
    multiplier: Math.min(MAX_MULTIPLIER, rounded(base * (stage?.factor ?? 1))),
  };
}

export function questionRules(run: Run, num: number) {
  if (run.challenge.dailyCity) {
    const tags = [ ['fill','no-base','unlimited'], ['fill','network-only'], ['fill'], [], [] ];
    return {...contestRules(quizMode(dailyModes[num-1]),tags[num-1]),multiplier:1,perQuestion:true,timeLimit:dailySeconds[num-1]};
  }
  const current = stageAt(run.challenge, run, num);
  return {
    ...challengeRules(roundMode(run, num - 1), { ...run, tags: current.tags }, run.challenge),
    multiplier: current.multiplier,
    timeLimit: current.seconds,
  };
}

export function challengeScore(run: Run, correct: number) {
  if (!run.challenge.design) return rounded(correct * (run.multiplier ?? challengeMultiplier(run.challenge, run)));
  let total = 0;
  const starts = [1, ...run.challenge.design.stages.map((s) => s.from)];
  for (const [i, from] of starts.entries()) {
    if (from > correct) break;
    const count = Math.min(correct + 1, starts[i + 1] ?? Infinity) - from;
    total += count * stageAt(run.challenge, run, from).multiplier;
  }
  return Math.ceil(rounded(total));
}

// Monday 00:00 UTC+8. The week containing Jan 1, 1970 began on Dec 29.
export const WEEK_MS = 7 * 86400000;
export function challengeWeekStart(time: number) {
  const offset = (72 + 8) * 3600000;
  return Math.floor((time + offset) / WEEK_MS) * WEEK_MS - offset;
}

export function weeklyConflict(candidate: Pick<Challenge, 'start' | 'labels'>, items: Challenge[], excludeId?: string) {
  if (!candidate.labels?.includes('周度挑战')) return;
  return items.find(item => item.id !== excludeId && item.labels?.includes('周度挑战')
    && challengeWeekStart(item.start) === challengeWeekStart(candidate.start));
}
