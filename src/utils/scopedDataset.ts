import { canonicalCity, districtIndex, type Scope } from './challengeScope';
import { distanceMeters, type Point } from './localTransit';
import { decodeMapCityBoundaries, findMapCity } from './mapCityBoundaries';
import { fullContestRouteName } from './contestRouteName';
import { isRailRoute } from './lineIdentity';
import { contestLineDataset } from './contestLineDataset';
import { hasRouteVariant } from './contestQuestions';
import type { CityDataset } from './cityDataset';
import type { BusLine } from '../types';

const patterns = [/夜班|夜间|夜\d|夜路/, /定制|通勤|班车/, /高峰/, /区间|短线/, /支线|支路|支$/, /快车|快线|快$/];
const labels = ['夜班', '定制', '高峰', '区间', '支线', '快车'];
export function matchesScope(line: BusLine, s: Scope) {
  const name = fullContestRouteName(line.name).normalize('NFKC').replace(/\s/g, '');
  const listed = (list: string[]) => list.some((x) => x.normalize('NFKC').replace(/\s/g, '') === name);
  if (
    isRailRoute(name) ||
    (s.community && !line.communityAdded) ||
    (s.categories.length && !s.categories.includes(line.busCategory ?? ''))
  )
    return false;
  if ((s.allow.length && !listed(s.allow)) || listed(s.deny)) return false;
  if (s.name === 'numeric' && !/^\d+路?$/.test(name)) return false;
  if (s.name === 'alpha' && !/^(?=.*[A-Za-z])(?=.*\d)[A-Za-z\d]+路?$/.test(name)) return false;
  const found = labels.filter((_, i) => patterns[i].test(name));
  if (!found.length) found.push(hasRouteVariant(name) ? '其他变体' : '普通');
  if (!found.some((k) => s.kinds.includes(k))) return false;
  const stops = line.via_stops?.length ?? 0;
  if (stops < s.minStops || (s.maxStops && stops > s.maxStops)) return false;
  if (s.minKm || s.maxKm) {
    let meters = 0;
    for (let i = 1; i < line.path.length; i++) meters += distanceMeters(line.path[i - 1], line.path[i]);
    if (meters < s.minKm * 1000 || (s.maxKm && meters > s.maxKm * 1000)) return false;
  }
  return true;
}
export async function scopedDataset(data: CityDataset, s: Scope, mode: string): Promise<CityDataset> {
  const city = Object.keys(s.districts).find((k) => canonicalCity(k) === canonicalCity(data.city));
  const source = s.custom ? await contestLineDataset(data) : data;
  const prefixes = Object.entries(s.prefixes ?? {}).find(([key]) => canonicalCity(key) === canonicalCity(data.city))?.[1];
  const allowed = s.custom && prefixes ? (await import('./challengePrefixes')).prefixDirections(data, prefixes) : undefined;
  let lines = s.custom ? source.lines.filter((l) => (!allowed || allowed.has(l)) && matchesScope(l, s)) : source.lines;
  if (city) {
    const code = districtIndex[city][0];
    const entries: Record<string, [string, Point, string[][]][]> = (await import(`../data/challengeDistricts/districts-${code}.json`))
      .default;
    const boundaries = decodeMapCityBoundaries(entries[city].filter(([name]) => s.districts[city].includes(name)));
    const inside = (stop: NonNullable<BusLine['via_stops']>[number]) =>
      !!findMapCity(boundaries, [stop.location.lng, stop.location.lat]);
    if (mode === 'line') lines = lines.filter((l) => l.via_stops?.length && l.via_stops.every(inside));
    else lines = lines.map((l) => ({ ...l, via_stops: l.via_stops?.filter(inside) })).filter((l) => l.via_stops?.length);
  }
  return { ...data, lines };
}
