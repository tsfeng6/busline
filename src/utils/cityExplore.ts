import type { BusLine } from '../types';
import { contestDistricts } from '../data/contestDistricts';

export type ExploreClassifyMode = 'prefix' | 'district';

export interface ExploreRouteEntry {
  baseName: string;
  directions: BusLine[];
}

export interface ExploreRouteGroup {
  id: string;
  label: string;
  color: string;
  routes: ExploreRouteEntry[];
  directionCount: number;
  subgroups?: ExploreRouteGroup[];
}

export interface ExploreChangeRecord {
  id: string;
  city: string;
  updated: number;
  mode: string;
  count: number;
  summary: string;
}

export interface PolygonRing {
  points: [number, number][];
  minLng: number;
  minLat: number;
  maxLng: number;
  maxLat: number;
}

export interface DistrictPolygon {
  name: string;
  level: string;
  rings: PolygonRing[];
  minLng: number;
  minLat: number;
  maxLng: number;
  maxLat: number;
}

export interface CityBoundaryData {
  city: string;
  cityRings: PolygonRing[];
  cityBounds: [number, number, number, number];
  districts: DistrictPolygon[];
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

export function shortCityName(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const name = trimmed
    .replace(/特别行政区$/, '')
    .replace(AUTONOMOUS_PATTERN, '')
    .replace(/(?:林区|地区|新区|矿区|特区|盟|市)$/, '');
  return name || trimmed;
}

export function exploreDirectionLabel(line: Pick<BusLine, 'name' | 'start_stop' | 'end_stop' | 'via_stops'>): string {
  const name = line.name || '';
  const bracket = name.search(/[（(]/);
  if (bracket >= 0) return name.slice(bracket);
  const start = line.start_stop || line.via_stops?.[0]?.name;
  const end = line.end_stop || line.via_stops?.at(-1)?.name;
  return start && end ? `(${start}--${end})` : '';
}

export function routeBaseName(name: string): string {
  return name.trim().replace(/[（(].*$/, '').trim() || name.trim();
}

export const EXPLORE_CATEGORY_COLORS = [
  '#346DB3', // Morandi Blue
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

const FUNCTIONAL_KEYWORD_RE =
  /(?:铁路|轨道|地铁|有轨|电车|公交|专线|快线|支线|干线|环线|快车|大站|观光|旅游|文旅|定制|通勤|通学|通医|通游|巡游|接驳|微循环|微巴|快巴|摆渡|免费|夜间|夜班|高峰|直达|出行|客运|城乡|城际|机场|高铁|火车|校园|学生|助学|社区|便民|假日|节假日|拥军|敬老|惠民|村村通|镇村|城巴|区间|快速|摆渡|环城)/;

const NON_REGIONAL_SINGLE_CHARS = new Set([
  '专', '夜', '快', '游', '郊', '微', '高', '特', '临', '定', '支', '环', '接',
  '城', '乡', '村', '农', '早', '晚', '观', '旅', '学', '医', '摆', '免', '内', '外',
  '新', '老', '大', '小', '副', '附', '主', '干', '商', '东', '西', '南', '北',
]);

function extractNumericBand(baseName: string): { key: string; order: number } | null {
  const m = /^(\d+)(?:路|线|号)?(?:[A-Za-z](?:线)?|支(?:线|\d+)?|快(?:车|线)?|慢|内环?|外环?|环(?:线)?|区间|高峰|大站快车|副(?:线)?|附(?:线)?|东线|西线|南线|北线|延伸(?:线)?|直达|专(?:线)?|夜(?:班)?)?$/.exec(baseName.trim());
  if (!m) return null;
  const num = Number.parseInt(m[1], 10);
  if (!Number.isFinite(num)) return null;
  if (num >= 1 && num <= 9) return { key: '1～9', order: 0 };
  if (num >= 10 && num <= 99) return { key: '10～99', order: 1 };
  if (num >= 100 && num <= 999) {
    const century = Math.floor(num / 100) * 100;
    return { key: `${century}～${century + 99}`, order: 1 + century / 100 };
  }
  const thousand = Math.floor(num / 1000) * 1000;
  return { key: `${thousand}～${thousand + 999}`, order: 10 + thousand / 1000 };
}

function isRegionalCategory(category: string): boolean {
  if (!category || category === '常规线' || category === '特色命名线路' || category === '其他线路' || category === '区域线路') {
    return false;
  }
  if (category.endsWith('线路')) return false;
  if (FUNCTIONAL_KEYWORD_RE.test(category)) return false;
  return /^[\u4e00-\u9fa5]{2,6}$/.test(category);
}

function lineMidpoint(line: BusLine): [number, number] | null {
  const stops = line.via_stops;
  if (stops && stops.length > 0) {
    const mid = stops[Math.floor(stops.length / 2)]?.location;
    if (mid && Number.isFinite(mid.lng) && Number.isFinite(mid.lat)) return [mid.lng, mid.lat];
  }
  const path = line.path;
  if (path && path.length > 0) {
    const pt: any = path[Math.floor(path.length / 2)];
    const lng = Array.isArray(pt) ? Number(pt[0]) : Number(pt?.lng);
    const lat = Array.isArray(pt) ? Number(pt[1]) : Number(pt?.lat);
    if (Number.isFinite(lng) && Number.isFinite(lat)) return [lng, lat];
  }
  return null;
}

function isSpatiallyLocalized(
  routesMap: Map<string, BusLine[]>,
  citySpan: { lng: number; lat: number },
): boolean {
  if (citySpan.lng < 0.05 || citySpan.lat < 0.05) return false;
  let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
  let count = 0;
  for (const dirs of routesMap.values()) {
    const pt = lineMidpoint(dirs[0]);
    if (!pt) continue;
    count++;
    if (pt[0] < minLng) minLng = pt[0];
    if (pt[1] < minLat) minLat = pt[1];
    if (pt[0] > maxLng) maxLng = pt[0];
    if (pt[1] > maxLat) maxLat = pt[1];
  }
  if (count < 2) return false;
  const gLng = maxLng - minLng;
  const gLat = maxLat - minLat;
  const areaRatio = (gLng * gLat) / (citySpan.lng * citySpan.lat);
  return areaRatio < 0.35 || (gLng < citySpan.lng * 0.52 && gLat < citySpan.lat * 0.52);
}

function extractPrefix(baseName: string): string {
  const clean = baseName.trim();
  if (!clean) return '其他线路';
  if (extractNumericBand(clean)) return '常规线';
  const alphaMatch = /^([A-Za-z]{1,4})\s*\d/.exec(clean);
  if (alphaMatch) return `${alphaMatch[1].toUpperCase()} 字头线路`;
  const zhNumMatch = /^([\u4e00-\u9fa5]{1,8}?)\s*(?:[A-Za-z]{1,2}\s*)?\d/.exec(clean);
  if (zhNumMatch) {
    const prefix = zhNumMatch[1];
    if (prefix === '第') return '常规线';
    return prefix.length === 1 ? `${prefix}字头线路` : prefix;
  }
  for (const keyword of ['快速公交', '快速直达', '机场', '旅游', '观光', '定制', '微循环', '通勤', '夜间', '夜班', '接驳', '环线', '专线', '快线']) {
    if (clean.includes(keyword)) return `${keyword}线路`;
  }
  return '特色命名线路';
}

export function leafGroupIds(groups: ExploreRouteGroup[]): string[] {
  const ids: string[] = [];
  for (const group of groups) {
    if (group.subgroups?.length) {
      for (const sub of group.subgroups) ids.push(sub.id);
    } else {
      ids.push(group.id);
    }
  }
  return ids;
}

export function flattenLeafGroups(groups: ExploreRouteGroup[]): ExploreRouteGroup[] {
  const leaves: ExploreRouteGroup[] = [];
  for (const group of groups) {
    if (group.subgroups?.length) leaves.push(...group.subgroups);
    else leaves.push(group);
  }
  return leaves;
}

export function classifyCityLines(lines: BusLine[]): ExploreRouteGroup[] {
  // Pass 1: group by baseName and compute city coordinate span for spatial localization checks
  const byBase = new Map<string, BusLine[]>();
  let cMinLng = Infinity, cMinLat = Infinity, cMaxLng = -Infinity, cMaxLat = -Infinity;
  for (const line of lines) {
    if (!line?.name) continue;
    const base = routeBaseName(line.name);
    const list = byBase.get(base) ?? [];
    list.push(line);
    byBase.set(base, list);
    const pt = lineMidpoint(line);
    if (pt) {
      if (pt[0] < cMinLng) cMinLng = pt[0];
      if (pt[1] < cMinLat) cMinLat = pt[1];
      if (pt[0] > cMaxLng) cMaxLng = pt[0];
      if (pt[1] > cMaxLat) cMaxLat = pt[1];
    }
  }
  const citySpan = Number.isFinite(cMinLng)
    ? { lng: cMaxLng - cMinLng, lat: cMaxLat - cMinLat }
    : { lng: 0, lat: 0 };

  const initialCat = new Map<string, string>();
  const knownRegions = new Set<string>();
  const dashHeadCount = new Map<string, number>();

  for (const base of byBase.keys()) {
    const cat = extractPrefix(base);
    initialCat.set(base, cat);
    if (isRegionalCategory(cat)) {
      knownRegions.add(cat);
    } else if (cat === '特色命名线路') {
      const dash = /^([\u4e00-\u9fa5]{2,4})[-—–至到][\u4e00-\u9fa5]{2,}/.exec(base.trim());
      if (dash && !FUNCTIONAL_KEYWORD_RE.test(dash[1])) {
        dashHeadCount.set(dash[1], (dashHeadCount.get(dash[1]) ?? 0) + 1);
      }
    }
  }

  // Promote recurring dash-prefix places (e.g. 登封-开封, 登封-汝州, 中牟-付李庄) into known regions
  for (const [head, count] of dashHeadCount) {
    if (count >= 2) knownRegions.add(head);
  }
  const sortedRegions = [...knownRegions].sort((a, b) => b.length - a.length);

  const byCategory = new Map<string, Map<string, BusLine[]>>();
  for (const [base, dirs] of byBase) {
    let category = initialCat.get(base) ?? '特色命名线路';
    if (category === '特色命名线路') {
      const clean = base.trim();
      const dash = /^([\u4e00-\u9fa5]{2,4})[-—–至到][\u4e00-\u9fa5]{2,}/.exec(clean);
      if (dash && knownRegions.has(dash[1])) {
        category = dash[1];
      } else {
        const matchedRegion = sortedRegions.find(r => clean.startsWith(r) && clean.length > r.length);
        if (matchedRegion) category = matchedRegion;
      }
    }
    let routesMap = byCategory.get(category);
    if (!routesMap) {
      routesMap = new Map();
      byCategory.set(category, routesMap);
    }
    routesMap.set(base, dirs);
  }

  // Separate suspected regional categories into a single unified '区域线路' parent group:
  // 1) Multi-char non-functional Chinese prefixes (e.g. 荥阳, 中牟, 登封, 兴航城)
  // 2) Single-char Chinese prefixes (e.g. 兴字头线路, 密字头线路, 昌字头线路, 顺字头线路, 平字头线路)
  //    that are NOT functional single chars AND are spatially localized to a sub-region of the city.
  const regionalEntries: [string, Map<string, BusLine[]>][] = [];
  const normalEntries = new Map<string, Map<string, BusLine[]>>();
  for (const [category, routesMap] of byCategory) {
    const singleCharMatch = /^([\u4e00-\u9fa5])字头线路$/.exec(category);
    const isLocalizedSingleCharRegional = Boolean(
      singleCharMatch &&
        !NON_REGIONAL_SINGLE_CHARS.has(singleCharMatch[1]) &&
        isSpatiallyLocalized(routesMap, citySpan),
    );
    if (isRegionalCategory(category) || isLocalizedSingleCharRegional) {
      regionalEntries.push([category, routesMap]);
    } else {
      normalEntries.set(category, routesMap);
    }
  }

  const merged = new Map<string, Map<string, BusLine[]>>();
  const other = new Map<string, BusLine[]>();
  for (const [category, routesMap] of normalEntries) {
    if (category !== '常规线' && category !== '特色命名线路' && routesMap.size === 1 && normalEntries.size > 10) {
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

  const categoryTier = (name: string): number => {
    if (name === '常规线') return 0;
    if (name === '区域线路') return 1;
    if (/^[A-Za-z]{1,4}\s字头线路$/.test(name)) return 2;
    if (/^[\u4e00-\u9fa5]字头线路$/.test(name)) return 3;
    if (name === '特色命名线路') return 5;
    if (name === '其他线路') return 6;
    return 4;
  };

  const entries = [...merged.entries()].sort(([aName, aMap], [bName, bMap]) => {
    const tierDiff = categoryTier(aName) - categoryTier(bName);
    if (tierDiff !== 0) return tierDiff;
    return bMap.size - aMap.size || aName.localeCompare(bName, 'zh-CN');
  });

  let colorIdx = 0;
  const groups: ExploreRouteGroup[] = entries.map(([label, routesMap], index) => {
    const routes = [...routesMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b, 'zh-CN', { numeric: true }))
      .map(([baseName, directions]) => ({ baseName, directions }));
    const directionCount = routes.reduce((sum, item) => sum + item.directions.length, 0);

    if (label === '常规线') {
      const byBand = new Map<string, { order: number; routes: ExploreRouteEntry[] }>();
      for (const route of routes) {
        const band = extractNumericBand(route.baseName) ?? { key: '其他数字', order: 99 };
        let entry = byBand.get(band.key);
        if (!entry) {
          entry = { order: band.order, routes: [] };
          byBand.set(band.key, entry);
        }
        entry.routes.push(route);
      }
      const subgroups: ExploreRouteGroup[] = [...byBand.entries()]
        .sort(([, a], [, b]) => a.order - b.order)
        .map(([bandLabel, entry]) => ({
          id: `band-${bandLabel}`,
          label: bandLabel,
          color: EXPLORE_CATEGORY_COLORS[colorIdx++ % EXPLORE_CATEGORY_COLORS.length],
          routes: entry.routes,
          directionCount: entry.routes.reduce((sum, r) => sum + r.directions.length, 0),
        }));
      return {
        id: `cat-${index}-${label}`,
        label,
        color: subgroups[0]?.color ?? EXPLORE_CATEGORY_COLORS[0],
        routes,
        directionCount,
        subgroups,
      };
    }

    return {
      id: `cat-${index}-${label}`,
      label,
      color: EXPLORE_CATEGORY_COLORS[colorIdx++ % EXPLORE_CATEGORY_COLORS.length],
      routes,
      directionCount,
    };
  });

  if (regionalEntries.length > 0) {
    regionalEntries.sort(([aName, aMap], [bName, bMap]) => bMap.size - aMap.size || aName.localeCompare(bName, 'zh-CN'));
    const subgroups: ExploreRouteGroup[] = regionalEntries.map(([regionLabel, routesMap]) => {
      const routes = [...routesMap.entries()]
        .sort(([a], [b]) => a.localeCompare(b, 'zh-CN', { numeric: true }))
        .map(([baseName, directions]) => ({ baseName, directions }));
      return {
        id: `region-${regionLabel}`,
        label: regionLabel,
        color: EXPLORE_CATEGORY_COLORS[colorIdx++ % EXPLORE_CATEGORY_COLORS.length],
        routes,
        directionCount: routes.reduce((sum, r) => sum + r.directions.length, 0),
      };
    });
    const allRegionalRoutes = subgroups.flatMap(s => s.routes);
    const regionalGroup: ExploreRouteGroup = {
      id: 'cat-regional',
      label: '区域线路',
      color: subgroups[0]?.color ?? EXPLORE_CATEGORY_COLORS[0],
      routes: allRegionalRoutes,
      directionCount: subgroups.reduce((sum, s) => sum + s.directionCount, 0),
      subgroups,
    };
    // Place '区域线路' right below '常规线'
    const numericIdx = groups.findIndex(g => g.label === '常规线');
    if (numericIdx >= 0) groups.splice(numericIdx + 1, 0, regionalGroup);
    else groups.unshift(regionalGroup);
  }

  return groups;
}

// --- Administrative district classification ---

export function toRing(rawRing: any[]): PolygonRing | null {
  const points: [number, number][] = [];
  let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
  for (let i = 0; i < rawRing.length; i++) {
    const pt = rawRing[i];
    const lng = Array.isArray(pt) ? Number(pt[0]) : Number(pt?.lng ?? pt?.R);
    const lat = Array.isArray(pt) ? Number(pt[1]) : Number(pt?.lat ?? pt?.Q);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    points.push([lng, lat]);
    if (lng < minLng) minLng = lng;
    if (lat < minLat) minLat = lat;
    if (lng > maxLng) maxLng = lng;
    if (lat > maxLat) maxLat = lat;
  }
  return points.length >= 3 ? { points, minLng, minLat, maxLng, maxLat } : null;
}

export function pointInRing(lng: number, lat: number, ring: PolygonRing): boolean {
  if (lng < ring.minLng || lng > ring.maxLng || lat < ring.minLat || lat > ring.maxLat) return false;
  let inside = false;
  const pts = ring.points;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], yi = pts[i][1];
    const xj = pts[j][0], yj = pts[j][1];
    if (((yi > lat) !== (yj > lat)) && (lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi)) {
      inside = !inside;
    }
  }
  return inside;
}

function pointInRings(lng: number, lat: number, rings: PolygonRing[]): boolean {
  for (let i = 0; i < rings.length; i++) {
    if (pointInRing(lng, lat, rings[i])) return true;
  }
  return false;
}

function sampleLinePoints(line: BusLine): [number, number][] {
  const samples: [number, number][] = [];
  const stops = line.via_stops ?? [];
  if (stops.length > 0) {
    const step = Math.max(1, Math.floor(stops.length / 12));
    for (let i = 0; i < stops.length; i += step) {
      const loc = stops[i]?.location;
      if (loc && Number.isFinite(loc.lng) && Number.isFinite(loc.lat)) {
        samples.push([loc.lng, loc.lat]);
      }
    }
    const last = stops[stops.length - 1]?.location;
    if (last && Number.isFinite(last.lng) && Number.isFinite(last.lat)) {
      samples.push([last.lng, last.lat]);
    }
  }
  const path = line.path ?? [];
  if (samples.length < 4 && path.length >= 2) {
    const step = Math.max(1, Math.floor(path.length / 10));
    for (let i = 0; i < path.length; i += step) {
      const pt: any = path[i];
      const lng = Array.isArray(pt) ? Number(pt[0]) : Number(pt?.lng);
      const lat = Array.isArray(pt) ? Number(pt[1]) : Number(pt?.lat);
      if (Number.isFinite(lng) && Number.isFinite(lat)) samples.push([lng, lat]);
    }
  }
  return samples;
}

const boundaryCache = new Map<string, Promise<CityBoundaryData | null>>();
const BOUNDARY_STORAGE_PREFIX = 'busline_district_bounds_v2:';

const KNOWN_CITY_ADCODES: Record<string, string> = {
  北京: '110000', 北京市: '110000',
  天津: '120000', 天津市: '120000',
  上海: '310000', 上海市: '310000',
  重庆: '500000', 重庆市: '500000',
  香港: '810000', 香港特别行政区: '810000',
  澳门: '820000', 澳门特别行政区: '820000',
};

function parseGeoJsonRings(geometry: any): PolygonRing[] {
  const rings: PolygonRing[] = [];
  if (!geometry?.type || !Array.isArray(geometry.coordinates)) return rings;
  if (geometry.type === 'Polygon') {
    const outer = geometry.coordinates[0];
    if (Array.isArray(outer)) {
      const r = toRing(outer);
      if (r) rings.push(simplifyRing(r));
    }
  } else if (geometry.type === 'MultiPolygon') {
    for (const poly of geometry.coordinates) {
      const outer = poly?.[0];
      if (Array.isArray(outer)) {
        const r = toRing(outer);
        if (r) rings.push(simplifyRing(r));
      }
    }
  }
  return rings;
}

async function fetchDataVBoundary(city: string, adcode: string): Promise<CityBoundaryData | null> {
  if (!/^\d{6}$/.test(adcode)) return null;
  try {
    const response = await fetch(`https://geo.datav.aliyun.com/areas_v3/bound/${adcode}_full.json`, {
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return null;
    const geo = await response.json();
    if (!Array.isArray(geo?.features) || !geo.features.length) return null;

    const districts: DistrictPolygon[] = [];
    const cityRings: PolygonRing[] = [];
    let cMinLng = Infinity, cMinLat = Infinity, cMaxLng = -Infinity, cMaxLat = -Infinity;

    for (const feature of geo.features) {
      const name = String(feature?.properties?.name || '').trim();
      if (!name) continue;
      const rings = parseGeoJsonRings(feature.geometry);
      if (!rings.length) continue;
      let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
      for (const r of rings) {
        cityRings.push(r);
        if (r.minLng < minLng) minLng = r.minLng;
        if (r.minLat < minLat) minLat = r.minLat;
        if (r.maxLng > maxLng) maxLng = r.maxLng;
        if (r.maxLat > maxLat) maxLat = r.maxLat;
      }
      if (minLng < cMinLng) cMinLng = minLng;
      if (minLat < cMinLat) cMinLat = minLat;
      if (maxLng > cMaxLng) cMaxLng = maxLng;
      if (maxLat > cMaxLat) cMaxLat = maxLat;
      districts.push({ name, level: 'district', rings, minLng, minLat, maxLng, maxLat });
    }
    if (!districts.length) return null;
    return { city, cityRings, cityBounds: [cMinLng, cMinLat, cMaxLng, cMaxLat], districts };
  } catch {
    return null;
  }
}

async function resolveCityAdcode(AMap: any, city: string): Promise<string | null> {
  if (KNOWN_CITY_ADCODES[city]) return KNOWN_CITY_ADCODES[city];
  const short = shortCityName(city);
  if (KNOWN_CITY_ADCODES[short]) return KNOWN_CITY_ADCODES[short];
  if (!AMap?.plugin) return null;
  return new Promise(resolve => {
    AMap.plugin('AMap.DistrictSearch', async () => {
      const found = await searchDistrict(AMap, city, 'city', 0, 1)
        ?? await searchDistrict(AMap, city, 'province', 0, 0);
      const code = String(found?.adcode || '').trim();
      resolve(/^\d{6}$/.test(code) ? code : null);
    });
  });
}

function simplifyRing(ring: PolygonRing): PolygonRing {
  const pts = ring.points;
  if (pts.length <= 40) return ring;
  const kept: [number, number][] = [pts[0]];
  let last = pts[0];
  // ~0.0006 deg (~60m) keeps district boundaries accurate for bus classification while shrinking storage 10x
  const minSq = 0.0006 * 0.0006;
  for (let i = 1; i < pts.length - 1; i++) {
    const dx = pts[i][0] - last[0];
    const dy = pts[i][1] - last[1];
    if (dx * dx + dy * dy >= minSq) {
      kept.push(pts[i]);
      last = pts[i];
    }
  }
  kept.push(pts[pts.length - 1]);
  return { ...ring, points: kept };
}

function readCachedBoundary(city: string): CityBoundaryData | null {
  try {
    const raw = localStorage.getItem(BOUNDARY_STORAGE_PREFIX + city);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.savedAt !== 'number' || Date.now() - parsed.savedAt > 14 * 86400_000) return null;
    if (!parsed.data?.districts?.length) return null;
    return parsed.data as CityBoundaryData;
  } catch {
    return null;
  }
}

function writeCachedBoundary(city: string, data: CityBoundaryData) {
  try {
    const compact: CityBoundaryData = {
      ...data,
      cityRings: data.cityRings.map(simplifyRing),
      districts: data.districts.map(d => ({ ...d, rings: d.rings.map(simplifyRing) })),
    };
    localStorage.setItem(BOUNDARY_STORAGE_PREFIX + city, JSON.stringify({ savedAt: Date.now(), data: compact }));
  } catch { /* ignore quota errors */ }
}

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function searchDistrict(AMap: any, keyword: string, level: string, subdistrict: number, retries = 2): Promise<any> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const found = await new Promise<any>(resolve => {
      try {
        const ds = new AMap.DistrictSearch({ level, subdistrict, extensions: 'all' });
        ds.search(keyword, (status: string, result: any) => {
          if (status === 'complete' && result?.districtList?.length) resolve(result.districtList[0]);
          else resolve(null);
        });
      } catch {
        resolve(null);
      }
    });
    if (found) return found;
    if (attempt < retries) await delay(550 * (attempt + 1));
  }
  return null;
}

export function loadCityDistrictBoundaries(
  AMap: any,
  city: string,
  onProgress?: (partial: CityBoundaryData) => void,
): Promise<CityBoundaryData | null> {
  const stored = readCachedBoundary(city);
  if (stored) return Promise.resolve(stored);

  const cached = boundaryCache.get(city);
  if (cached) return cached;

  const task = (async (): Promise<CityBoundaryData | null> => {
    // Primary: single fast HTTP GET from DataV GeoAtlas (returns all districts at once, zero AMap QPS throttling)
    const adcode = await resolveCityAdcode(AMap, city);
    if (adcode) {
      const fast = await fetchDataVBoundary(city, adcode);
      if (fast && fast.districts.length > 0) {
        writeCachedBoundary(city, fast);
        onProgress?.(fast);
        return fast;
      }
    }

    // Fallback: paced AMap DistrictSearch if DataV lacks this region
    return new Promise<CityBoundaryData | null>(resolve => {
      if (!AMap?.plugin) { resolve(null); return; }
      AMap.plugin('AMap.DistrictSearch', async () => {
        try {
          const isMunicipality = /^(?:北京|上海|天津|重庆)市?$/.test(city);
          let root = await searchDistrict(AMap, city, isMunicipality ? 'province' : 'city', 1);
          if (!root && !isMunicipality) root = await searchDistrict(AMap, city, 'province', 1);
          if (!root) { resolve(null); return; }

          const cityRings: PolygonRing[] = [];
          for (const poly of root.boundaries ?? []) {
            const ring = toRing(poly);
            if (ring) cityRings.push(simplifyRing(ring));
          }
          let cMinLng = Infinity, cMinLat = Infinity, cMaxLng = -Infinity, cMaxLat = -Infinity;
          for (const r of cityRings) {
            if (r.minLng < cMinLng) cMinLng = r.minLng;
            if (r.minLat < cMinLat) cMinLat = r.minLat;
            if (r.maxLng > cMaxLng) cMaxLng = r.maxLng;
            if (r.maxLat > cMaxLat) cMaxLat = r.maxLat;
          }
          const cityBounds: [number, number, number, number] = [cMinLng, cMinLat, cMaxLng, cMaxLat];

          const rawChildren: any[] = [];
          for (const child of root.districtList ?? []) {
            if (child.level === 'district') rawChildren.push(child);
            else if (child.level === 'city') {
              await delay(260);
              const sub = await searchDistrict(AMap, child.adcode || child.name, 'city', 1);
              for (const grand of sub?.districtList ?? []) {
                if (grand.level === 'district') rawChildren.push(grand);
              }
            }
          }

          const districts: DistrictPolygon[] = [];
          const chunkSize = 2;
          for (let i = 0; i < rawChildren.length; i += chunkSize) {
            if (i > 0) await delay(420);
            const slice = rawChildren.slice(i, i + chunkSize);
            const details = await Promise.all(
              slice.map(child => searchDistrict(AMap, child.adcode || child.name, 'district', 0)),
            );
            for (let j = 0; j < details.length; j++) {
              const detail = details[j];
              if (!detail?.boundaries?.length) continue;
              const rings: PolygonRing[] = [];
              let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
              for (const poly of detail.boundaries) {
                const ring = toRing(poly);
                if (!ring) continue;
                const simplified = simplifyRing(ring);
                rings.push(simplified);
                if (simplified.minLng < minLng) minLng = simplified.minLng;
                if (simplified.minLat < minLat) minLat = simplified.minLat;
                if (simplified.maxLng > maxLng) maxLng = simplified.maxLng;
                if (simplified.maxLat > maxLat) maxLat = simplified.maxLat;
              }
              if (rings.length) {
                districts.push({
                  name: String(detail.name || slice[j].name),
                  level: 'district',
                  rings,
                  minLng,
                  minLat,
                  maxLng,
                  maxLat,
                });
              }
            }
            if (onProgress && districts.length) {
              onProgress({ city, cityRings, cityBounds, districts: [...districts] });
            }
          }

          const finalData: CityBoundaryData = { city, cityRings, cityBounds, districts };
          if (districts.length === rawChildren.length && districts.length > 0) {
            writeCachedBoundary(city, finalData);
          }
          resolve(finalData);
        } catch {
          resolve(null);
        }
      });
    });
  })();

  boundaryCache.set(city, task);
  task.then(result => {
    if (!result || !result.districts.length) boundaryCache.delete(city);
  });
  return task;
}

const URBAN_CORE_DISTRICTS: Record<string, Set<string>> = {
  北京市: new Set(['东城区', '西城区', '朝阳区', '海淀区', '丰台区', '石景山区']),
  上海市: new Set(['黄浦区', '徐汇区', '长宁区', '静安区', '普陀区', '虹口区', '杨浦区']),
  天津市: new Set(['和平区', '河东区', '河西区', '南开区', '河北区', '红桥区']),
  重庆市: new Set(['渝中区', '大渡口区', '江北区', '沙坪坝区', '九龙坡区', '南岸区', '北碚区', '渝北区', '巴南区']),
};

export function classifyCityLinesByDistrict(
  city: string,
  lines: BusLine[],
  boundary: CityBoundaryData,
): ExploreRouteGroup[] {
  const urbanSet = URBAN_CORE_DISTRICTS[city] ?? URBAN_CORE_DISTRICTS[`${city}市`];
  const contestPolys = contestDistricts[city] ?? contestDistricts[`${city}市`];
  const contestRings: PolygonRing[] = [];
  if (contestPolys) {
    for (const poly of contestPolys) {
      for (const rawRing of poly) {
        const ring = toRing(rawRing);
        if (ring) contestRings.push(ring);
      }
    }
  }

  const urbanRoutes = new Map<string, BusLine[]>();
  const crossCityRoutes = new Map<string, BusLine[]>();
  const districtRoutes = new Map<string, Map<string, BusLine[]>>();

  const addRoute = (bucket: Map<string, BusLine[]>, base: string, line: BusLine) => {
    const list = bucket.get(base) ?? [];
    list.push(line);
    bucket.set(base, list);
  };

  for (const line of lines) {
    if (!line?.name) continue;
    const base = routeBaseName(line.name);
    const samples = sampleLinePoints(line);
    if (!samples.length) continue;

    let touchesUrban = false;
    let insideCount = 0;
    let outsideCount = 0;
    const hitDistricts = new Set<string>();

    for (const [lng, lat] of samples) {
      let insideCity = false;
      for (const dist of boundary.districts) {
        if (lng < dist.minLng || lng > dist.maxLng || lat < dist.minLat || lat > dist.maxLat) continue;
        if (pointInRings(lng, lat, dist.rings)) {
          insideCity = true;
          hitDistricts.add(dist.name);
          if (urbanSet ? urbanSet.has(dist.name) : (!contestRings.length && dist.name.endsWith('区'))) {
            touchesUrban = true;
          }
          break;
        }
      }
      if (!insideCity && boundary.cityRings.length > 0 && pointInRings(lng, lat, boundary.cityRings)) {
        insideCity = true;
      }
      if (insideCity) insideCount++;
      else if (boundary.cityRings.length > 0 || boundary.districts.length > 0) outsideCount++;

      if (contestRings.length > 0 && pointInRings(lng, lat, contestRings)) {
        touchesUrban = true;
      }
    }

    // Ignore neighboring-city local routes that never enter this city's boundary
    if (insideCount === 0 && outsideCount > 0) continue;

    if (touchesUrban) addRoute(urbanRoutes, base, line);
    if (insideCount > 0 && outsideCount > 0) addRoute(crossCityRoutes, base, line);
    for (const distName of hitDistricts) {
      let bucket = districtRoutes.get(distName);
      if (!bucket) {
        bucket = new Map();
        districtRoutes.set(distName, bucket);
      }
      addRoute(bucket, base, line);
    }
  }

  const toGroup = (id: string, label: string, color: string, map: Map<string, BusLine[]>): ExploreRouteGroup => {
    const routes = [...map.entries()]
      .sort(([a], [b]) => a.localeCompare(b, 'zh-CN', { numeric: true }))
      .map(([baseName, directions]) => ({ baseName, directions }));
    return {
      id,
      label,
      color,
      routes,
      directionCount: routes.reduce((s, r) => s + r.directions.length, 0),
    };
  };

  const result: ExploreRouteGroup[] = [];
  let colorIdx = 0;

  if (urbanRoutes.size > 0) {
    result.push(toGroup('dist-urban', '城区', EXPLORE_CATEGORY_COLORS[colorIdx++ % EXPLORE_CATEGORY_COLORS.length], urbanRoutes));
  }
  if (crossCityRoutes.size > 0) {
    result.push(toGroup('dist-cross', '跨市', '#DC2626', crossCityRoutes));
  }

  const sortedDistricts = [...districtRoutes.entries()].sort(([, a], [, b]) => b.size - a.size);
  for (const [name, map] of sortedDistricts) {
    const color = EXPLORE_CATEGORY_COLORS[colorIdx++ % EXPLORE_CATEGORY_COLORS.length];
    result.push(toGroup(`dist-${name}`, name, color === '#DC2626' ? '#7C3AED' : color, map));
  }

  return result;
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
