import type { BusLine } from '../types';
import { isRangeOperating, parseOperatingRange, type OperatingRange } from './timeline';
import type { TimelineCity } from './transitTiles';

// One continuous evening-to-morning slider, with midnight in the middle.
export const slots = Array.from({ length: 191 }, (_, i) => (17 * 60 + 5 + i * 5) % 1440);

export function supportsTimeGame({hours}: TimelineCity) {
  return hours.some(([stime, etime, count]) => {
    const range = parseOperatingRange({stime, etime});
    return count > 0 && range && slots.some(time => isRangeOperating(range, time));
  });
}

type Direction = { range: OperatingRange; path: BusLine['path'] };

export function prepareNetwork(lines: BusLine[]): Direction[] {
  return lines.flatMap(line => {
    const range = parseOperatingRange(line);
    return range && !line.suspended && line.path?.length > 1 ? [{ range, path: line.path }] : [];
  });
}

export function drawTimes(network: Direction[]) {
  const pool = slots.filter(time => network.some(({range}) => isRangeOperating(range, time)));
  const times: number[] = [];
  while (pool.length && times.length < 10) {
    times.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  }
  return times;
}

export function pathsAt(network: Direction[], time: number) {
  return network.filter(({range}) => isRangeOperating(range, time)).map(line => line.path);
}

export function gradeTime(answer: number, guess: number) {
  const delta = Math.abs(answer - guess);
  const error = Math.min(delta, 1440 - delta);
  const points = error === 0 ? 5 : error <= 5 ? 3 : error <= 10 ? 2.5 : error <= 15 ? 2 : error <= 30 ? 1 : 0;
  return { error, points };
}
