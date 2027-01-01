import type { ServiceCalendar } from './utils/routeServiceCalendar';
import type { BusCategory, StopMode } from './utils/routeTags';

export interface BusLine {
  v2RouteId?: import("./utils/buslineIds").RouteId;
  id: string;
  name: string;
  path: [number, number][];
  stops?: BusStop[];
  start_stop?: string;
  end_stop?: string;
  via_stops?: any[];
  scheduleFetched?: boolean;
  scheduleDataVersion?: number;
  routeNote?: string;
  directionNote?: string;
  busCategory?: BusCategory;
  stopMode?: StopMode;
  scheduleDescription?: string;
  departures?: string[];
  serviceCalendar?: ServiceCalendar;
  sourceQueries?: string[];
  stime?: string;
  etime?: string;
  isUserSubmitted?: boolean;
  communityAdded?: boolean;
  suspended?: boolean;
  creatorNickname?: string;
  district?: string;
  city?: string;
  status?: string;
}

export interface BusStop {
  id: string;
  name: string;
  location: [number, number];
  lines: string[];
}

export interface LineSegment {
  id: string;
  start: [number, number];
  end: [number, number];
  lineNames: string[];
}
