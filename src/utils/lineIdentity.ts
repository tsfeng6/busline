import { fullContestRouteName } from './contestRouteName';
import { routeName } from './localTransit';

/** Ignore optional 路 and spacing, while retaining the district/prefix and variants. */
export function lineBaseIdentity(name: string): string {
  return name.normalize('NFKC').split(/[（(#]/)[0].replace(/\s+/g, '').replace(/路$/, '').toUpperCase();
}

export function routeFamilyIdentity(name: string): string {
  return fullContestRouteName(name).normalize('NFKC').replace(/\s+/g, '').replace(/路(?=\(|$)/, '').toUpperCase();
}

export function matchesLineQuery(query: string, name: string): boolean {
  if (/[（(]/.test(query)) {
    return query.normalize('NFKC').replace(/\s+/g, '') === name.normalize('NFKC').replace(/\s+/g, '');
  }
  return lineBaseIdentity(query) === lineBaseIdentity(name);
}

export function matchesReturnedLine(query: string, line: { name: string; sourceQueries?: string[] }): boolean {
  return matchesLineQuery(query, line.name)
    || !!line.sourceQueries?.some(source => matchesLineQuery(query, source));
}

export const isValidBusLineName = (s: string): boolean => {
  if (!s || s.length === 0 || s.length > 20) return false;
  const clean = s.trim();
  const badSubstrings = ['附近', '交叉口', '靠近', '沿线', '胡同', '街道', '路口', '政府', '医院', '学校', '公寓', '小区', '公园', '中心', '大厦', '大路', '公路', '国道', '省道', '高速'];
  if (badSubstrings.some(b => clean.includes(b))) {
    return false;
  }
  const hasDigit = /\d+/.test(clean);
  const hasLetter = /[A-Za-z]+/.test(clean);
  const busKeywords = /路|线|专线|临线|支线|区间|快线|快速|捷运|直达|通勤|班车|穿梭|高快|夜班|快车|慢车|大巴|巴士|常规|高峰|社区|地铁|轻轨|公交/;
  return hasDigit || hasLetter || busKeywords.test(clean);
};

export function isRailRoute(name: string) {
  const label = routeName(name).normalize('NFKC').replace(/\s/g, '');
  if (/(?:接驳|公交|摆渡|替代|巴士)/.test(label)) return false;
  return /地铁|轨道交通|磁悬浮|轻轨|有轨电车|铁路|高铁|城际(?:列车|动车)|市域(?:快线|机场线|[A-Z]?\d+线|.*联络线)|^(?:机场联络线|金山线|怀密线|通密线|城市副中心线)$|^S\d+线|^\d+号线|^(?:G|D|C|K|T|Z)\d{2,5}(?:\/\d+)?$/i.test(label);
}
