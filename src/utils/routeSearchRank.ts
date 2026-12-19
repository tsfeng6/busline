import { stopNameKey } from './stopIdentity';
import type { BuslineSearchResult } from './buslineSearch';
import { lineBaseIdentity } from './lineIdentity';

type Hit = { type: string; name: string; city?: string; id?: string };
export function routeNumber(query: string) {
  return lineBaseIdentity(query).match(/^[\p{Script=Han}A-Z]+(\d+)$/u)?.[1];
}

export function rankRouteHits<T extends Hit>(query: string, hits: T[], extra: T[] = []): T[] {
  const base = lineBaseIdentity(query);
  const number = routeNumber(query);
  if (!/\d/.test(base)) return hits;
  const merged = [...hits];
  for (const hit of extra) {
    if (hit.type !== 'busline' || !number || lineBaseIdentity(hit.name) !== number) continue;
    if (!merged.some(x => x.type === hit.type && x.city === hit.city && x.id === hit.id)) merged.push(hit);
  }
  function score(hit: T) {
    if (hit.type === 'city') return 0;
    if (hit.type !== 'busline') return hit.name === query ? 0 : 4;
    const name = lineBaseIdentity(hit.name);
    if (name === base) return 0;
    if (name === number) return 1;
    if (name.startsWith(base)) return 2;
    return 3;
  }
  return merged.sort((a,b) => score(a) - score(b));
}

// Keep different published directions even when their display names coincide.
export function includeSharedDirections(
  hits: BuslineSearchResult[], candidates: BuslineSearchResult[], city: string, base: string,
): BuslineSearchResult[] {
  if (!candidates.length || !base) return hits;
  const cityKey = (name?: string) => name?.replace(/市$/, '');
  const terminals = new Set<string>();
  const seen = new Set<string>();
  let insert = 0;
  hits.forEach((hit, index) => {
    if (hit.type !== 'busline') return;
    seen.add(hit.id?.startsWith('BLD_') ? hit.id : cityKey(hit.city) + ':' + hit.id);
    if (cityKey(hit.city) !== cityKey(city) || lineBaseIdentity(hit.name) !== base) return;
    insert = index + 1;
    for (const name of [hit.startStop, hit.endStop]) {
      const key = stopNameKey(name);
      if (key) terminals.add(key);
    }
  });
  const shared = candidates.filter(hit => {
    if (hit.type !== 'busline' || !hit.id || lineBaseIdentity(hit.name) !== base) return false;
    const key = hit.id?.startsWith('BLD_') ? hit.id : cityKey(hit.city) + ':' + hit.id;
    if (seen.has(key) || ![hit.startStop, hit.endStop].some(name => terminals.has(stopNameKey(name)))) return false;
    seen.add(key);
    return true;
  });
  return [...hits.slice(0, insert), ...shared, ...hits.slice(insert)];
}
