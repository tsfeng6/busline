import type { BusLine } from '../types';
import { contestRouteEndpoints } from './contestRouteName';
import { stopNameKey } from './stopIdentity';

/** Recover a published direction only when both named terminals exactly match in reverse. */
export function orientPublishedRoute(line: BusLine): BusLine {
  const declared = contestRouteEndpoints(line.name);
  const first = line.via_stops?.[0];
  const last = line.via_stops?.at(-1);
  if (!declared || !first || !last) return line;
  const start = stopNameKey(declared.start), end = stopNameKey(declared.end);
  if (!start || start === end || stopNameKey(last.name) !== start || stopNameKey(first.name) !== end) return line;
  const distance = (point: [number, number], stop: typeof first) =>
    (point[0] - stop.location.lng) ** 2 + (point[1] - stop.location.lat) ** 2;
  const pathStart = line.path[0], pathEnd = line.path.at(-1);
  const reversePath = pathStart && pathEnd && distance(pathStart, first) + distance(pathEnd, last)
    < distance(pathStart, last) + distance(pathEnd, first);
  return { ...line, start_stop: last.name, end_stop: first.name, via_stops: [...(line.via_stops ?? [])].reverse(),
    path: reversePath ? [...line.path].reverse() : line.path };
}
