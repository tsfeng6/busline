import { distanceMeters, type Point } from '../../utils/localTransit';
import { stationGroupRadius, stopNameKey } from '../../utils/stopIdentity';
import type { ViewportPlatform, ViewportRoute } from '../../components/ViewportTransitLayer';
import type { BusLine } from '../../types';
import type { LatLngPoint } from '../../utils/routeDrawingGraph';
import type { CoveragePathLeg, StationCoverageDepth } from '../../utils/stationCoverage';

export type MapSelectedStop = {
  name: string;
  city?: string;
  address?: string;
  terminal?: boolean;
  isBusStop?: boolean;
  segmentName?: string;
  location?: LatLngPoint | Point;
  key?: string;
  platforms?: readonly StationPlatform[];
  platformRoutes?: ReadonlyMap<string, BusLine>;
};
export type AddressLookup = { point: Point; status: 'loading' | 'error' };
export type CoverageSelection = { stop: { name: string; city: string; location: Point }; depth: StationCoverageDepth };
export type CoverageRoutePlan = { target: string; legs: CoveragePathLeg[] };
export type LineCardInfo = { name: string; start: string; end: string };
export type RouteCardDirection = { key: string; line: string; info: LineCardInfo; route?: ViewportRoute; saved?: BusLine };
export type RouteCardGroup = { key: string; city: string; name: string; directions: RouteCardDirection[] };


const PLATFORM_POSITION_TOLERANCE = 4;
export type StationPlatform = { key: string; locations: readonly Point[]; lines: readonly string[]; ordinal?: number };

function closestPlatform(point: Point, platforms: readonly StationPlatform[]) {
  let nearest: StationPlatform | undefined;
  let minimum = Infinity;
  for (const platform of platforms) {
    for (const location of platform.locations) {
      const distance = distanceMeters(location, point);
      if (distance > PLATFORM_POSITION_TOLERANCE || distance >= minimum) continue;
      nearest = platform;
      minimum = distance;
    }
  }
  return nearest;
}

function platformCenter(platform: StationPlatform): Point {
  const locations = platform.locations;
  if (!locations.length) return [0, 0];
  const [lng, lat] = locations.reduce(([x, y], [nextX, nextY]) => [x + nextX, y + nextY], [0, 0]);
  return [lng / locations.length, lat / locations.length];
}

/** Stable station numbering: start at the westernmost platform, then move clockwise on screen. */
export function orderStationPlatforms(platforms: readonly StationPlatform[]) {
  if (platforms.length < 2) return [...platforms];
  const centers = platforms.map(platformCenter);
  const [centerLng, centerLat] = centers.reduce(([x, y], [nextX, nextY]) => [x + nextX, y + nextY], [0, 0])
    .map(value => value / centers.length);
  const angle = ([lng, lat]: Point) => Math.atan2(-(lat - centerLat), lng - centerLng);
  const startIndex = centers.reduce((best, point, index) =>
    point[0] < centers[best][0] || (point[0] === centers[best][0] && point[1] < centers[best][1]) ? index : best, 0);
  const start = angle(centers[startIndex]);
  const delta = (point: Point) => (angle(point) - start + Math.PI * 2) % (Math.PI * 2);
  return platforms.map((platform, index) => ({ platform, center: centers[index] }))
    .sort((a, b) => delta(a.center) - delta(b.center)
      || a.center[0] - b.center[0] || a.center[1] - b.center[1])
    .map(({ platform }) => platform);
}

export function stationPlatformsAt(name: string, origin: Point, visible: readonly ViewportPlatform[], selectedKey?: string) {
  const station = stopNameKey(name);
  const platforms: StationPlatform[] = visible
    .filter(platform => stopNameKey(platform.name) === station &&
      distanceMeters([platform.location.lng, platform.location.lat], origin) <= stationGroupRadius)
    .map(({ key, members, lines }) => ({
      key, locations: members.map(({ location: { lng, lat } }): Point => [lng, lat]), lines,
    }));
  const ordinals = new Map(orderStationPlatforms(platforms).map((platform, index) => [platform.key, index + 1]));
  const selected = platforms.find(platform => platform.key === selectedKey)
    ?? closestPlatform(origin, platforms)
    ?? { key: `point:${origin.join(',')}`, locations: [origin], lines: [] };
  return [selected, ...platforms.filter(platform => platform !== selected)]
    .map(platform => ({ ...platform, ordinal: ordinals.get(platform.key) ?? 1 }));
}

export function selectStationPlatforms(platforms: readonly StationPlatform[], key: string) {
  const normalized = platforms.map((platform, index) => ({ ...platform, ordinal: platform.ordinal ?? index + 1 }));
  const selected = normalized.find(platform => platform.key === key);
  if (!selected || normalized[0]?.key === key) return normalized;
  return [selected, ...normalized.filter(platform => platform !== selected)];
}

export function splitPlatformLines(stop: MapSelectedStop, groups: readonly RouteCardGroup[]) {
  const platforms = [...(stop.platforms ?? [])];
  const origin = platforms[0]?.locations[0];
  const name = stopNameKey(stop.name);
  const assigned = new Map<string, Map<string, RouteCardGroup>>();
  const tileLines = new Map<string, string[]>();
  const unlocated = new Map<string, RouteCardGroup>();
  for (const platform of platforms) {
    for (const line of platform.lines) {
      const keys = tileLines.get(line) ?? [];
      keys.push(platform.key);
      tileLines.set(line, keys);
    }
  }

  for (const group of groups) {
    for (const direction of group.directions) {
      const platformKeys = new Set<string>();
      const route = direction.saved ?? stop.platformRoutes?.get(direction.line);
      if (origin) for (const station of route?.via_stops ?? []) {
        if (stopNameKey(station.name) !== name) continue;
        const point: Point = [station.location.lng, station.location.lat];
        if (!point.every(Number.isFinite) || distanceMeters(point, origin) > stationGroupRadius) continue;
        let platform = closestPlatform(point, platforms);
        if (!platform) {
          platform = { key: `point:${point.join(',')}`, locations: [point], lines: [] };
          platforms.push(platform);
        }
        platformKeys.add(platform.key);
      }
      const destinations = platformKeys.size ? [...platformKeys] : tileLines.get(direction.line);
      for (const key of destinations ?? [undefined]) {
        const section = key === undefined ? unlocated : assigned.get(key) ?? new Map<string, RouteCardGroup>();
        const entry = section.get(group.key) ?? { ...group, directions: [] };
        entry.directions.push(direction);
        section.set(group.key, entry);
        if (key !== undefined) assigned.set(key, section);
      }
    }
  }

  const [selected, ...others] = platforms;
  if (origin) {
    others.sort((a, b) =>
      (a.ordinal ?? 0) - (b.ordinal ?? 0)
      || distanceMeters(a.locations[0], origin) - distanceMeters(b.locations[0], origin) || a.key.localeCompare(b.key));
  }
  return {
    platforms: (selected ? [selected, ...others] : []).map(({ key, ordinal }, index) => ({
      key, selected: index === 0, ordinal, groups: [...(assigned.get(key)?.values() ?? [])],
    })),
    unlocated: [...unlocated.values()],
  };
}
