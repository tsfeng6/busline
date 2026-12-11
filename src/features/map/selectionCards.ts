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
};
export type AddressLookup = { point: Point; status: 'loading' | 'error' };
export type CoverageSelection = { stop: { name: string; city: string; location: Point }; depth: StationCoverageDepth };
export type CoverageRoutePlan = { target: string; legs: CoveragePathLeg[] };
export type LineCardInfo = { name: string; start: string; end: string };
export type RouteCardDirection = { key: string; line: string; info: LineCardInfo; route?: ViewportRoute; saved?: BusLine };
export type RouteCardGroup = { key: string; city: string; name: string; directions: RouteCardDirection[] };
