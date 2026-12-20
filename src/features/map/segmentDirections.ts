import type { ViewportRoute } from '../../components/ViewportTransitLayer';
import type { BusLine } from '../../types';
import { isDirectionId } from '../../utils/buslineIds';
import { contestRouteEndpoints } from '../../utils/contestRouteName';
import type { RouteCardDirection } from './selectionCards';

// Only stable direction IDs are shared by city mirrors. Legacy IDs are local.
export const segmentKey = (route: ViewportRoute) => isDirectionId(route.id)
  ? route.id : JSON.stringify([route.city, route.id, route.name]);

const cityKey = (city: string) => city.trim().replace(/市$/, '');

export function uniqueCardDirections(entries: Iterable<RouteCardDirection>, city: string) {
  const selected = new Map<string, RouteCardDirection>();
  const preferred = cityKey(city);
  const rank = (entry: RouteCardDirection) => {
    const source = cityKey(entry.route?.city || entry.saved?.city || '');
    return Number(entry.info.start !== '-' && entry.info.end !== '-') * 2 + Number(source === preferred);
  };
  for (const entry of entries) {
    const id = entry.route?.id || entry.saved?.id;
    const key = isDirectionId(id) ? id : entry.key;
    const prior = selected.get(key);
    if (!prior || rank(entry) > rank(prior) || (rank(entry) === rank(prior)
      && (entry.route?.city || '') < (prior.route?.city || ''))) selected.set(key, entry);
  }
  return selected.values();
}

function hasEndpoints(line: BusLine) {
  return (line.start_stop || line.via_stops?.[0]?.name) && (line.end_stop || line.via_stops?.at(-1)?.name);
}

// Try cached copies first, then one city at a time per direction.
export async function loadSegmentDirections(
  routes: ViewportRoute[], signal: AbortSignal, lookup: (route: ViewportRoute) => BusLine | undefined,
  publish: (key: string, line: BusLine) => void, request = fetch,
) {
  const pending = new Map<string, Map<string, ViewportRoute>>();
  for (const route of routes) {
    if (!route.id || !route.city || contestRouteEndpoints(route.name)) continue;
    const key = segmentKey(route);
    const copies = pending.get(key) ?? new Map<string, ViewportRoute>();
    copies.set(cityKey(route.city), route);
    pending.set(key, copies);
  }
  const queue = pending.entries();
  async function worker() {
    for (const [key, copies] of queue) {
      if (signal.aborted) return;
      let found: BusLine | undefined;
      for (const route of copies.values()) {
        const line = lookup(route);
        if (line?.id === route.id && hasEndpoints(line)) { found = line; break; }
      }
      if (found) { publish(key, found); continue; }
      for (const { city, id, name } of copies.values()) {
        if (signal.aborted) return;
        try {
          const query = new URLSearchParams({ city, id, name });
          const response = await request('/route-editor/search/line?' + query, {
            signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
          });
          if (!response.ok) continue;
          const line = (await response.json()).line;
          if (line?.id !== id) continue;
          found = line;
          if (hasEndpoints(line)) break;
        } catch {
          // Another city may have a working copy.
        }
      }
      if (!signal.aborted && found) publish(key, found);
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, pending.size) }, worker));
}
