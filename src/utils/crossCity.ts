import type { BusLine } from '../types';
import { cityDataKey } from './cityDataset';
import type { Point } from './localTransit';
import { findMapCity, type CityBoundary } from './mapCityBoundaries';

export type RouteEndpointPoint = Point | { lng: number; lat: number } | null | undefined;

function toPoint(value: RouteEndpointPoint): Point | null {
  if (!value) return null;
  if (Array.isArray(value)) {
    const [lng, lat] = value;
    return Number.isFinite(lng) && Number.isFinite(lat) ? [lng, lat] : null;
  }
  const { lng, lat } = value;
  return Number.isFinite(lng) && Number.isFinite(lat) ? [lng, lat] : null;
}

export function normalizeCityName(value?: string | null): string {
  const trimmed = String(value ?? '').trim();
  return trimmed && trimmed !== '全国' ? trimmed : '';
}

export function deduplicateCities(cities: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of cities) {
    const name = normalizeCityName(raw);
    if (!name) continue;
    const key = cityDataKey(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(name);
  }
  return result;
}

// Preserve endpoint priority and include every city served by a stop.
export function resolveRouteEndpointCities(
  endpoints: { start?: RouteEndpointPoint; end?: RouteEndpointPoint; stops?: readonly RouteEndpointPoint[] },
  boundaries: CityBoundary[],
  fallbackCity?: string | null,
): string[] {
  const detected: string[] = [];
  if (boundaries.length) {
    for (const value of [endpoints.start, endpoints.end, ...(endpoints.stops ?? [])]) {
      const point = toPoint(value);
      const city = point && findMapCity(boundaries, point)?.name;
      if (city) detected.push(city);
    }
  }
  const unique = deduplicateCities(detected);
  if (unique.length) return unique;
  return deduplicateCities([fallbackCity]);
}

export function resolveLineEndpointCities(
  line: Pick<BusLine, 'via_stops' | 'path' | 'city'>,
  boundaries: CityBoundary[],
  fallbackCity?: string | null,
): string[] {
  const via = line.via_stops ?? [];
  const path = line.path ?? [];
  const start: RouteEndpointPoint = via[0]?.location ?? path[0];
  const end: RouteEndpointPoint = via.at(-1)?.location ?? path.at(-1);
  return resolveRouteEndpointCities({ start, end, stops: via.slice(1, -1).map(stop => stop.location) }, boundaries, fallbackCity ?? line.city);
}
