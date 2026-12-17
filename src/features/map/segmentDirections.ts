import type { ViewportRoute } from '../../components/ViewportTransitLayer';
import type { BusLine } from '../../types';
import { contestRouteEndpoints } from '../../utils/contestRouteName';

export const segmentKey = (route: ViewportRoute) => JSON.stringify([route.city, route.id, route.name]);

// A V2 display name is shared by both directions. Never substitute a name-only match.
export async function loadSegmentDirections(
  routes: ViewportRoute[], signal: AbortSignal, lookup: (route: ViewportRoute) => BusLine | undefined,
  publish: (key: string, line: BusLine) => void, request = fetch,
) {
  const pending = new Map(routes.filter(r => r.id && r.city && !contestRouteEndpoints(r.name))
    .map(route => [segmentKey(route), route]));
  const queue = pending.entries();
  async function worker() {
    for (const [key, route] of queue) {
      if (signal.aborted) return;
      try {
        let line = lookup(route);
        if (line?.id !== route.id) {
          const { city, id, name } = route;
          const query = new URLSearchParams({ city, id, name });
          const response = await request('/route-editor/search/line?' + query, {
            signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
          });
          if (!response.ok) continue;
          line = (await response.json()).line;
        }
        if (!signal.aborted && line?.id === route.id) publish(key, line);
      } catch {
        // Leave this direction unresolved. Reopening the segment retries it.
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, pending.size) }, worker));
}
