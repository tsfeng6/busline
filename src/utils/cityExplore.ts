import type { BusLine } from '../types';

export interface ExploreRouteGroup {
  id: string;
  label: string;
  color: string;
  routes: {
    baseName: string;
    directions: BusLine[];
  }[];
  directionCount: number;
}

export interface ExploreChangeRecord {
  id: string;
  city: string;
  updated: number;
  mode: string;
  count: number;
  summary: string;
}

const ETHNIC_GROUPS = [
  '哈尼族彝族', '布依族苗族', '土家族苗族', '苗族侗族', '壮族苗族', '傣族景颇族',
  '蒙古族藏族', '藏族羌族', '维吾尔族', '柯尔克孜族', '哈萨克族', '朝鲜族',
  '傈僳族', '景颇族', '土家族', '布依族', '蒙古族', '哈尼族', '藏族', '羌族',
  '回族', '白族', '傣族', '彝族', '壮族', '苗族', '侗族', '瑶族', '畲族',
  '满族', '黎族', '水族', '拉祜族', '佤族', '纳西族', '东乡族', '撒拉族',
  '保安族', '裕固族', '锡伯族', '塔吉克族', '鄂温克族', '鄂伦春族', '达斡尔族',
  '仫佬族', '毛南族', '仡佬族', '独龙族', '怒族', '普米族', '阿昌族', '德昂族',
  '基诺族', '京族', '高山族', '门巴族', '珞巴族', '塔塔尔族', '俄罗斯族', '赫哲族',
  '乌孜别克族', '蒙古', '哈萨克', '柯尔克孜',
];

const AUTONOMOUS_PATTERN = new RegExp(`(?:${ETHNIC_GROUPS.join('|')})*(?:自治州|自治县|自治旗)$`);

/**
 * Strip administrative suffixes for compact UI pills:
 * 北京市 -> 北京, 神农架林区 -> 神农架, 海北藏族自治州 -> 海北, 阿克苏地区 -> 阿克苏.
 */
export function shortCityName(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const name = trimmed
    .replace(/特别行政区$/, '')
    .replace(AUTONOMOUS_PATTERN, '')
    .replace(/(?:林区|地区|新区|矿区|特区|盟|市)$/, '');
  return name || trimmed;
}

export function routeBaseName(name: string): string {
  return name.trim().replace(/[（(].*$/, '').trim() || name.trim();
}

export const EXPLORE_CATEGORY_COLORS = [
  '#346DB3', // Morandi Blue (Primary)
  '#D97706', // Warm Amber
  '#0D9488', // Deep Teal
  '#DC2626', // Transit Red
  '#7C3AED', // Vivid Violet
  '#059669', // Emerald Green
  '#DB2777', // Rose Magenta
  '#2563EB', // Cobalt Blue
  '#EA580C', // Burnt Orange
  '#4F46E5', // Indigo
  '#0891B2', // Cyan
  '#65A30D', // Olive Lime
  '#9333EA', // Purple
  '#B45309', // Ochre
  '#E11D48', // Crimson
  '#475569', // Slate
];

function extractPrefix(baseName: string): string {
  const clean = baseName.trim();
  if (!clean) return '其他线路';
  // Pure numeric routes (e.g. 1路, 470路, 300, 999路快车 -> 数字常规线)
  if (/^\d+(?:路|线|号)?(?:快|慢|内|外|区间|支线|高峰|快车|大站快车|环线)?$/.test(clean)) {
    return '数字常规线';
  }
  // Leading letters followed by digits (e.g. K101, B1, M201, BRT1, T12, S5)
  const alphaMatch = /^([A-Za-z]{1,4})\s*\d/.exec(clean);
  if (alphaMatch) {
    return `${alphaMatch[1].toUpperCase()} 字头线路`;
  }
  // Leading Chinese prefix followed by digits (e.g. 专12路, 夜30, 快速直达专线12, 兴15, 机场巴士1线)
  const zhNumMatch = /^([\u4e00-\u9fa5]{1,8}?)\s*\d/.exec(clean);
  if (zhNumMatch) {
    const prefix = zhNumMatch[1];
    if (prefix === '第') return '数字常规线';
    return prefix.length === 1 ? `${prefix}字头线路` : `${prefix}`;
  }
  // Named routes without digits (e.g. 机场大巴, 观光1线 handled above, 旅游专线, 环线, 地铁接驳)
  for (const keyword of ['快速公交', '快速直达', '机场', '旅游', '观光', '定制', '微循环', '通勤', '夜间', '夜班', '接驳', '环线', '专线', '快线']) {
    if (clean.includes(keyword)) return `${keyword}线路`;
  }
  return '特色命名线路';
}

export function classifyCityLines(lines: BusLine[]): ExploreRouteGroup[] {
  const byCategory = new Map<string, Map<string, BusLine[]>>();
  for (const line of lines) {
    if (!line?.name) continue;
    const base = routeBaseName(line.name);
    const category = extractPrefix(base);
    let routesMap = byCategory.get(category);
    if (!routesMap) {
      routesMap = new Map();
      byCategory.set(category, routesMap);
    }
    const list = routesMap.get(base) ?? [];
    list.push(line);
    routesMap.set(base, list);
  }

  // Merge tiny single-route custom prefixes into 其他线路 so the menu stays crisp
  const merged = new Map<string, Map<string, BusLine[]>>();
  const other = new Map<string, BusLine[]>();
  for (const [category, routesMap] of byCategory) {
    if (category !== '数字常规线' && routesMap.size === 1 && byCategory.size > 10) {
      for (const [base, dirs] of routesMap) {
        const list = other.get(base) ?? [];
        list.push(...dirs);
        other.set(base, list);
      }
    } else {
      merged.set(category, routesMap);
    }
  }
  if (other.size > 0) {
    const existing = merged.get('其他线路') ?? new Map<string, BusLine[]>();
    for (const [base, dirs] of other) existing.set(base, dirs);
    merged.set('其他线路', existing);
  }

  const entries = [...merged.entries()].sort(([aName, aMap], [bName, bMap]) => {
    if (aName === '数字常规线') return -1;
    if (bName === '数字常规线') return 1;
    if (aName === '其他线路') return 1;
    if (bName === '其他线路') return -1;
    return bMap.size - aMap.size || aName.localeCompare(bName, 'zh-CN');
  });

  return entries.map(([label, routesMap], index) => {
    const routes = [...routesMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b, 'zh-CN', { numeric: true }))
      .map(([baseName, directions]) => ({ baseName, directions }));
    const directionCount = routes.reduce((sum, item) => sum + item.directions.length, 0);
    return {
      id: `cat-${index}-${label}`,
      label,
      color: EXPLORE_CATEGORY_COLORS[index % EXPLORE_CATEGORY_COLORS.length],
      routes,
      directionCount,
    };
  });
}

export function countUniqueStops(lines: BusLine[]): number {
  const seen = new Set<string>();
  for (const line of lines) {
    for (const stop of line.via_stops ?? []) {
      const name = (stop.name || '').trim();
      if (!name) continue;
      const lng = stop.location?.lng;
      const lat = stop.location?.lat;
      const bucket = Number.isFinite(lng) && Number.isFinite(lat)
        ? `${name}@${Math.round(lng * 500)},${Math.round(lat * 500)}`
        : name;
      seen.add(bucket);
    }
  }
  return seen.size;
}
