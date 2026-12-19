import { stopTagKey } from '../../utils/stopTags';
import type { BusLine } from '../../types';
import { distanceMeters, type Point } from '../../utils/localTransit';
import { graphFromBusLine, type LatLngPoint } from '../../utils/routeDrawingGraph';

type Stop = NonNullable<BusLine['via_stops']>[number];
type StopCell = { stop: Stop; index: number };
export type StopChange = 'same' | 'added' | 'removed' | 'changed' | 'rerouted';
export type StopComparisonRow = {
  before?: StopCell;
  after?: StopCell;
  change: StopChange;
  fromPrevious: StopChange;
};

function point({ lng, lat }: LatLngPoint): Point {
  return [lng, lat];
}

function stationKey(stop: Stop) {
  return stop.name.normalize('NFKC').replace(/\s+/g, '');
}

function anchorPairs(before: Stop[], after: Stop[]) {
  const oldNames = before.map(stationKey), newNames = after.map(stationKey);
  const match = (i: number, j: number) => {
    const a = before[i], b = after[j];
    const nearby = Math.abs(a.location.lng - b.location.lng) < .00009 && Math.abs(a.location.lat - b.location.lat) < .00009;
    return nearby || (oldNames[i] === newNames[j] && (!a.id || !b.id || a.id === b.id
      || distanceMeters(point(a.location), point(b.location)) <= 200));
  };
  let prefix = 0, suffix = 0;
  while (prefix < Math.min(before.length, after.length) && match(prefix, prefix)) prefix++;
  while (suffix + prefix < Math.min(before.length, after.length)
    && match(before.length - suffix - 1, after.length - suffix - 1)) suffix++;
  const pairs: [number, number][] = Array.from({ length: prefix }, (_, i) => [i, i]);
  const oldSize = before.length - prefix - suffix, newSize = after.length - prefix - suffix;
  if (oldSize > 0 && newSize > 0 && oldSize * newSize <= 1_000_000) {
    const width = newSize + 1;
    const lengths = new Uint16Array((oldSize + 1) * width);
    for (let i = oldSize - 1; i >= 0; i--) for (let j = newSize - 1; j >= 0; j--) {
      const slot = i * width + j;
      lengths[slot] = match(prefix + i, prefix + j) ? 1 + lengths[slot + width + 1]
        : Math.max(lengths[slot + width], lengths[slot + 1]);
    }
    let i = 0, j = 0;
    while (i < oldSize && j < newSize) {
      if (match(prefix + i, prefix + j)) pairs.push([prefix + i++, prefix + j++]);
      else if (lengths[(i + 1) * width + j] >= lengths[i * width + j + 1]) i++;
      else j++;
    }
  }
  for (let i = suffix; i > 0; i--) pairs.push([before.length - i, after.length - i]);
  return pairs;
}

function stationSegments(line: BusLine) {
  const stops = line.via_stops ?? [];
  if (stops.length * line.path.length > 5_000_000) return [];
  const graph = graphFromBusLine(line);
  const edges = new Map(graph.edges.map(edge => [edge.toId, edge.path]));
  return graph.nodes.filter(node => node.isStop).map(node => edges.get(node.id));
}

function segmentProfile(path: LatLngPoint[]) {
  const distances = [0];
  for (let i = 1; i < path.length; i++) distances.push(distances[i - 1] + distanceMeters(point(path[i - 1]), point(path[i])));
  const length = distances.at(-1)!;
  let i = 1;
  const samples = Array.from({ length: 13 }, (_, sample): Point => {
    const target = length * sample / 12;
    while (i < path.length - 1 && distances[i] < target) i++;
    const fraction = (target - distances[i - 1]) / (distances[i] - distances[i - 1] || 1);
    const a = path[i - 1], b = path[i];
    return [a.lng + (b.lng - a.lng) * fraction, a.lat + (b.lat - a.lat) * fraction];
  });
  return { length, samples };
}

function segmentChanged(before?: LatLngPoint[], after?: LatLngPoint[]) {
  if (!before || before.length < 2 || !after || after.length < 2) return false;
  const a = segmentProfile(before), b = segmentProfile(after);
  return Math.abs(a.length - b.length) > 25 || a.samples.some((sample, i) => distanceMeters(sample, b.samples[i]) > 18);
}

export function reviewStopDiff(oldLine: BusLine | null, newLine: BusLine | null, checkGeometry: boolean): StopComparisonRow[] {
  const before = oldLine?.via_stops ?? [], after = newLine?.via_stops ?? [];
  const pairs = anchorPairs(before, after);
  const beforeSegments = checkGeometry && oldLine ? stationSegments(oldLine) : [];
  const afterSegments = checkGeometry && newLine ? stationSegments(newLine) : [];
  const rows: StopComparisonRow[] = [];
  let i = 0, j = 0;
  function append(oldIndex?: number, newIndex?: number) {
    const left = oldIndex === undefined ? undefined : { stop: before[oldIndex], index: oldIndex };
    const right = newIndex === undefined ? undefined : { stop: after[newIndex], index: newIndex };
    const change = !left ? 'added' : !right ? 'removed' : left.stop.name !== right.stop.name
      || stopTagKey(left.stop) !== stopTagKey(right.stop)
      || distanceMeters(point(left.stop.location), point(right.stop.location)) > 2 ? 'changed' : 'same';
    const prev = rows.at(-1);
    let fromPrevious: StopChange = change === 'same' ? prev?.change ?? 'same' : change;
    if (fromPrevious === 'same' && oldIndex !== undefined && newIndex !== undefined
      && prev?.before?.index === oldIndex - 1 && prev?.after?.index === newIndex - 1
      && segmentChanged(beforeSegments[oldIndex], afterSegments[newIndex])) fromPrevious = 'rerouted';
    rows.push({ before: left, after: right, change, fromPrevious });
  }
  for (const [oldIndex, newIndex] of [...pairs, [before.length, after.length]]) {
    while (i < oldIndex) append(i++);
    while (j < newIndex) append(undefined, j++);
    if (i < before.length && j < after.length) append(i++, j++);
  }
  return rows;
}
