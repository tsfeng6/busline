import type { RouteDirection } from '../../utils/routeEditClient';
import type { BusLine } from '../../types';
import { contestRouteEndpoints, fullContestRouteName } from '../../utils/contestRouteName';
import type { RouteFamily } from './RouteFamilyWindow';

export function directionForLine(line: BusLine, city: string): RouteDirection {
  const endpoints = contestRouteEndpoints(line.name);
  return {
    city, id: line.id || '', name: line.name,
    startStop: line.start_stop || line.via_stops?.[0]?.name || endpoints?.start,
    endStop: line.end_stop || line.via_stops?.at(-1)?.name || endpoints?.end,
    stime: line.stime, etime: line.etime, suspended: line.suspended,
    fixedSchedule: Boolean(line.departures?.length || line.serviceCalendar?.mode === 'fixed'),
    datedSchedule: Boolean(line.serviceCalendar),
    busCategory: line.busCategory, stopMode: line.stopMode,
  };
}

export function familyForLine(line: BusLine, currentCity: string): RouteFamily {
  const city = line.city || currentCity;
  return {
    city, name: fullContestRouteName(line.name) || line.name, initial: line,
    local: [directionForLine(line, city)],
  };
}

export function createRouteCardActions({ closeActiveLine, closeStopOrSegment }: {
  closeActiveLine: () => void;
  closeStopOrSegment: () => void;
}) {
  return {
    backFromRouteFamily: closeActiveLine,
    closeRouteCards() {
      closeActiveLine();
      closeStopOrSegment();
    },
  };
}
