import { distanceMeters } from '../../utils/localTransit';
import { stopNameKey } from '../../utils/stopIdentity';
import type { ViewportRoute } from '../../components/ViewportTransitLayer';
import type { BusLine } from '../../types';
import type { Point } from '../../utils/localTransit';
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
  platformLocations?: readonly Point[];
  platformLines?: readonly string[];
};
export type AddressLookup = { point: Point; status: 'loading' | 'error' };
export type CoverageSelection = { stop: { name: string; city: string; location: Point }; depth: StationCoverageDepth };
export type CoverageRoutePlan = { target: string; legs: CoveragePathLeg[] };
export type LineCardInfo = { name: string; start: string; end: string };
export type RouteCardDirection = { key: string; line: string; info: LineCardInfo; route?: ViewportRoute; saved?: BusLine };
export type RouteCardGroup = { key: string; city: string; name: string; directions: RouteCardDirection[] };

export function splitPlatformLines(stop: MapSelectedStop, groups: readonly RouteCardGroup[]) {
  const platform: RouteCardGroup[] = [], others: RouteCardGroup[] = [];
  const lines = new Set(stop.platformLines);
  const name = stopNameKey(stop.name);
  for (const group of groups) {
    const here: RouteCardDirection[] = [], elsewhere: RouteCardDirection[] = [];
    for (const direction of group.directions) {
      const matching = direction.saved?.via_stops?.filter(station => stopNameKey(station.name) === name);
      const isHere = matching?.length ? matching.some(station => stop.platformLocations?.some(point =>
        distanceMeters([station.location.lng, station.location.lat], point) <= 4)) : lines.has(direction.line);
      (isHere ? here : elsewhere).push(direction);
    }
    if (here.length) platform.push({ ...group, directions: here });
    if (elsewhere.length) others.push({ ...group, directions: elsewhere });
  }
  return { platform, others };
}
