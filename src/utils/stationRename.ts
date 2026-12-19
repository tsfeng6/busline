import type { StopTags } from './stopTags';
import type { BusLine } from '../types';
import { isRouteEndpointAnnotation, routeAnnotations } from './contestRouteName';
import { distanceMeters, type Point } from './localTransit';
import { stationGroupRadius, stopNameKey } from './stopIdentity';

export type StationToRename = { city: string; name: string; location: Point };

export function stationStopMatches(stop: { name?: string; location?: { lng: number; lat: number } | Point } | null | undefined,
  key: string, location: Point) {
  const coordinates = stop?.location;
  const point = Array.isArray(coordinates) ? coordinates : [coordinates?.lng, coordinates?.lat] as Point;
  return stopNameKey(stop?.name) === key && point.every(Number.isFinite)
    && distanceMeters(location, point) <= stationGroupRadius;
}

export function renameStationOnLine(line: BusLine, indices: number[], name: string, tags?: StopTags, keepName = false): BusLine {
  const old = line.via_stops ?? [];
  const selected = new Set(indices);
  const via_stops = old.map((stop, index) => selected.has(index) ? {
    ...stop, name: keepName ? stop.name : name,
    ...(tags && { stopType: tags.stopType, timedNote: tags.stopType === 'timed' ? tags.timedNote : undefined }),
  } : stop);
  if (keepName) return { ...line, via_stops };
  const first = selected.has(0);
  const last = selected.has(old.length - 1);
  let routeName = line.name;
  if (first || last) {
    const groups = routeAnnotations(routeName) ?? [];
    for (const annotation of groups.reverse()) {
      if (!isRouteEndpointAnnotation(annotation.detail)) continue;
      const match = /^(.+?)(--+|—+|→|↔)(.+)$/s.exec(annotation.detail);
      if (!match) continue;
      const [, start, separator, end] = match;
      const nextStart = first && stopNameKey(start) === stopNameKey(old[0]?.name) ? name : start;
      const nextEnd = last && stopNameKey(end) === stopNameKey(old.at(-1)?.name) ? name : end;
      if (nextStart !== start || nextEnd !== end) {
        routeName = routeName.slice(0, annotation.start + 1) + nextStart + separator + nextEnd + routeName.slice(annotation.end - 1);
      }
      break;
    }
  }
  return { ...line, name: routeName, via_stops, start_stop: first ? name : line.start_stop, end_stop: last ? name : line.end_stop };
}
