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
