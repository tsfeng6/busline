import { challengeProvinceLabel, phase, type Challenge } from './provinceChallenge';

export function lobbyLabels(labels: string[] = []) {
  return [...new Set(labels.map((label) => (label === '周度挑战' ? '月度挑战' : label === '猎奇挑战' || label === '专项挑战' || label === '长期挑战' ? '社区挑战' : label)))];
}
export function prefixText(c: Challenge) {
  const scope = c.design?.scope;
  return scope?.custom ? [...new Set(Object.values(scope.prefixes ?? {}).flat())].join('、') : '';
}
export const categories = ['每日挑战', '月度挑战', '社区挑战'];
export function groupChallenges(items: Challenge[], clock: number, filter: string, search: string) {
  const groups = new Map<string, Challenge[]>();
  const needle = search.trim().toLowerCase();
  let daily: Challenge | undefined;
  let monthly: Challenge | undefined;
  for (const c of [...items].sort((a, b) => b.start - a.start)) {
    const labels = lobbyLabels(c.labels);
    if (filter && !labels.includes(filter)) continue;
    if (needle && ![c.name, c.description ?? '', c.communityAuthor ?? '', challengeProvinceLabel(c), ...labels, prefixText(c)].join(' ').toLowerCase().includes(needle)) continue;
    const status = phase(c, clock);
    if (c.dailyCity) {
      if (status === '进行中') daily = c;
      continue;
    }
    if (status === '进行中' && labels.includes('月度挑战') && !monthly) {
      monthly = c;
      continue;
    }
    const name = status === '已结束' ? '历史档案' : status === '未开始' ? '即将开始'
      : filter || categories.find((x) => labels.includes(x)) || '社区挑战';
    const entries = groups.get(name) ?? [];
    entries.push(c);
    groups.set(name, entries);
  }
  groups.get('即将开始')?.sort((a, b) => a.start - b.start);
  const names = [...new Set([...categories, ...groups.keys()])].filter((k) => groups.has(k) && k !== '历史档案' && k !== '即将开始');
  return { daily, monthly, groups, names };
}
