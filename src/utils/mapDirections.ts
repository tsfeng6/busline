import { fullContestRouteName } from './contestRouteName';
import { routeEditRequest, type RouteDirection } from './routeEditClient';

const recent = new Map<string, { until: number; rows: RouteDirection[] }>();
const pending = new Map<string, Promise<RouteDirection[]>>();
const keyFor = (city: string, name: string) => JSON.stringify([city.trim().replace(/市$/, ''), name]);

export function cachedDirections(city: string, name: string) {
  const entry = recent.get(keyFor(city, name));
  return entry && entry.until > Date.now() ? entry.rows : undefined;
}

export function loadMapDirections(city: string, name: string) {
  const key = keyFor(city, name);
  const cached = cachedDirections(city, name);
  if (cached) return Promise.resolve(cached);
  const existing = pending.get(key);
  if (existing) return existing;

  // The card may mount after selection or close while another consumer still needs this request.
  const query = new URLSearchParams({ city, name });
  const request = routeEditRequest<{ directions: RouteDirection[] }>(
    '/search/directions?' + query, undefined, AbortSignal.timeout(8000),
  ).then(({ directions }) => {
    if (directions.length) {
      recent.delete(key);
      if (recent.size >= 64) recent.delete(recent.keys().next().value!);
      recent.set(key, { rows: directions, until: Date.now() + 60_000 });
    }
    return directions;
  }).finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}

export function preloadMapDirections(city: string, name: string) {
  if (!city || city === '全国' || !name) return;
  void loadMapDirections(city, fullContestRouteName(name) || name).catch(() => {});
}
