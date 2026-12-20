import type { BusLine } from '../types';
import { stopNameKey } from './stopIdentity';

type Named = { name: string };

// Only use unambiguous shared stops. Short routes need both terminals;
// on longer routes require substantial agreement, not one swapped pair.
export function reversedStops(before: readonly Named[], after: readonly Named[]) {
  const a = before.map(stop => stopNameKey(stop.name));
  const b = after.map(stop => stopNameKey(stop.name));
  if (a.length < 2 || b.length < 2 || a[0] === a.at(-1) || b[0] === b.at(-1)) return false;
  const rank = new Map<string, number>();
  a.forEach((name, i) => rank.set(name, rank.has(name) ? -1 : i));
  const unique = new Set(b);
  const repeated = new Set<string>();
  for (const name of b) {
    if (!unique.delete(name)) repeated.add(name);
  }
  const positions = b.filter(name => name && !repeated.has(name) && (rank.get(name) ?? -1) >= 0)
    .map(name => rank.get(name)!);
  if (positions.length < Math.max(2, Math.ceil(Math.max(a.length,b.length) * .65))) return false;
  const descending = positions.slice(1).filter((pos,i) => pos < positions[i]).length;
  return descending >= (positions.length - 1) * .9;
}

export function directionConflict(before?: BusLine | null, after?: BusLine | null) {
  return reversedStops(before?.via_stops ?? [], after?.via_stops ?? []);
}

export function restoreDirection(line: BusLine): BusLine {
  const via = [...(line.via_stops ?? [])].reverse();
  const first = via[0]?.location, last = via.at(-1)?.location;
  const distance = (point: number[], stop: typeof first) =>
    (point[0] - stop.lng) ** 2 + (point[1] - stop.lat) ** 2;
  const start = line.path[0], end = line.path.at(-1);
  if (!first || !last || !start || !end) throw Error('缺少站点或轨迹，无法修正方向。');
  const backward = distance(start,last) + distance(end,first) < distance(start,first) + distance(end,last);
  return { ...line, via_stops: via, start_stop: via[0].name, end_stop: via.at(-1).name,
    stops: line.stops?.slice().reverse(), path: backward ? line.path.slice().reverse() : line.path };
}
