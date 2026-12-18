import index from '../data/challengeDistricts/index.json';
import { BUS_CATEGORIES } from './routeTags';

export const districtIndex = index as unknown as Record<string, [string, string[]]>;
export const kinds = ['普通', '夜班', '定制', '高峰', '区间', '支线', '快车', '其他变体'];
export type Scope = {
  prefixes?: Record<string, string[]>;
  omitted: string[];
  districts: Record<string, string[]>;
  allowExclude: boolean;
  custom: boolean;
  name: 'all' | 'numeric' | 'alpha';
  kinds: string[];
  categories: string[];
  community: boolean;
  minKm: number;
  maxKm: number;
  minStops: number;
  maxStops: number;
  allow: string[];
  deny: string[];
};
export const emptyScope = (): Scope => ({
  omitted: [],
  districts: {},
  allowExclude: true,
  custom: false,
  name: 'all',
  kinds: ['普通'],
  categories: [],
  community: false,
  minKm: 0,
  maxKm: 0,
  minStops: 0,
  maxStops: 0,
  allow: [],
  deny: [],
});
export const canonicalCity = (name: string) => name.replace(/市$/, '');
export function validScope(s: Scope, cities: string[]) {
  const list = (xs: string[], choices?: readonly string[]) =>
    Array.isArray(xs) &&
    xs.length <= 1000 &&
    new Set(xs).size === xs.length &&
    xs.every((x) => typeof x === 'string' && x.trim() && x.length <= 128 && (!choices || choices.includes(x)));
  return (
    !!s &&
    list(s.omitted, cities) &&
    s.omitted.length < cities.length &&
    (s.prefixes === undefined ||
      (!!s.prefixes &&
        typeof s.prefixes === 'object' &&
        !Array.isArray(s.prefixes) &&
        Object.entries(s.prefixes).every(
          ([city, names]) => cities.includes(city) && !s.omitted.includes(city) && list(names) && names.length,
        ))) &&
    s.districts &&
    typeof s.districts === 'object' &&
    !Array.isArray(s.districts) &&
    Object.entries(s.districts).every(
      ([city, names]) =>
        cities.includes(city) && !s.omitted.includes(city) && list(names, districtIndex[city]?.[1] ?? []) && names.length,
    ) &&
    [s.allowExclude, s.custom, s.community].every((x) => typeof x === 'boolean') &&
    ['all', 'numeric', 'alpha'].includes(s.name) &&
    list(s.categories, BUS_CATEGORIES) &&
    list(s.kinds, kinds) &&
    (!s.custom || s.kinds.length > 0) &&
    list(s.allow) &&
    list(s.deny) &&
    !s.allow.some((x) => s.deny.includes(x)) &&
    [s.minKm, s.maxKm, s.minStops, s.maxStops].every((x) => Number.isFinite(x) && x >= 0 && x <= 10000) &&
    Number.isInteger(s.minStops) &&
    Number.isInteger(s.maxStops) &&
    (!s.maxKm || s.minKm <= s.maxKm) &&
    (!s.maxStops || s.minStops <= s.maxStops)
  );
}
