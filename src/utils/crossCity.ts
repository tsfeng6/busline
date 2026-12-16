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

/**
 * Determine which city (or two cities, if cross-city) a route belongs to
 * based on its start and end stop coordinates.
 */
export function resolveRouteEndpointCities(
  endpoints: { start?: RouteEndpointPoint; end?: RouteEndpointPoint },
  boundaries: CityBoundary[],
  fallbackCity?: string | null,
): string[] {
  const startPoint = toPoint(endpoints.start);
  const endPoint = toPoint(endpoints.end);
  const detected: string[] = [];
  if (boundaries.length) {
    if (startPoint) {
      const startCity = findMapCity(boundaries, startPoint)?.name;
      if (startCity) detected.push(startCity);
    }
    if (endPoint) {
      const endCity = findMapCity(boundaries, endPoint)?.name;
      if (endCity) detected.push(endCity);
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
  return resolveRouteEndpointCities({ start, end }, boundaries, fallbackCity ?? line.city);
}
