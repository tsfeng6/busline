import { buslineIdFromDigest, type RouteId } from './buslineIds';
import { cityDataKey, type CityDataset } from './cityDataset';
import { routeFamilyIdentity } from './lineIdentity';

const cache = new WeakMap<CityDataset, Promise<CityDataset>>();

export function contestLineDataset(data: CityDataset): Promise<CityDataset> {
  const existing = cache.get(data);
  if (existing) return existing;
  const result = excludeCollapsedVariants(data);
  cache.set(data, result);
  return result;
}

// Early V2 exports dropped service annotations from names but hashed the full
// family into the ID. Only disambiguate siblings with a verified regular family.
// Community IDs (20 characters) and unrelated legacy lines must remain intact.
async function excludeCollapsedVariants(data: CityDataset): Promise<CityDataset> {
  const groups = new Map<string, Set<RouteId>>();
  for (const { name, v2RouteId } of data.lines) {
    if (!v2RouteId || v2RouteId.length !== 20) continue; // BLR_ + 16 digest characters
    const family = routeFamilyIdentity(name);
    const group = groups.get(family) ?? new Set<RouteId>();
    group.add(v2RouteId);
    groups.set(family, group);
  }
  const excluded = new Set<RouteId>();
  const encoder = new TextEncoder();
  await Promise.all([...groups].map(async ([family, ids]) => {
    if (ids.size < 2) return;
    const seed = encoder.encode(`route:${cityDataKey(data.city)}:${family}`);
    const digest = await crypto.subtle.digest('SHA-256', seed);
    const regular = buslineIdFromDigest('BLR', new Uint8Array(digest));
    if (ids.has(regular)) for (const id of ids) if (id !== regular) excluded.add(id);
  }));
  return excluded.size ? { ...data, lines: data.lines.filter(line => !line.v2RouteId || !excluded.has(line.v2RouteId)) } : data;
}
