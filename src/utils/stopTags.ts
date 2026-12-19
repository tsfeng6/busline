import type { BusLine } from '../types';
import { STOP_TYPES, normalizeTimedNote, type StopType } from './cityDatasetV2';
import { BUS_CATEGORIES, STOP_MODES, normalizeBusCategory, normalizeStopMode } from './routeTags';

export type StopTags = { stopType?: StopType; timedNote?: string };

export function stopTags(stop: StopTags): StopTags {
  const type = stop.stopType ?? 'standard';
  if (!STOP_TYPES.includes(type)) throw Error('请选择有效的站点类型。');
  const note = type === 'timed' ? normalizeTimedNote(stop.timedNote) : undefined;
  return { ...(type !== 'standard' && { stopType: type }), ...(note && { timedNote: note }) };
}

export function stopTagKey(stop: StopTags) {
  const tags = stopTags(stop);
  return tags.stopType ? tags.stopType + ':' + (tags.timedNote ?? '') : '';
}

export function taggedSubmission(line: BusLine): BusLine {
  const busCategory = normalizeBusCategory(line.busCategory ?? BUS_CATEGORIES[0]);
  const stopMode = normalizeStopMode(line.stopMode ?? STOP_MODES[0]);
  if (!busCategory || !stopMode) throw Error('请选择巴士类别和停靠方式。');
  return { ...line, busCategory, stopMode, via_stops: line.via_stops?.map(stop => {
    const tags = stopTags(stop);
    return { ...stop, stopType: tags.stopType ?? STOP_TYPES[0], timedNote: tags.timedNote };
  }) };
}
