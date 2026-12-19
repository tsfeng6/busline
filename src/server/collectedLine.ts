import { stopTags } from '../utils/stopTags';
import { createHash, randomUUID } from 'node:crypto';
import type { BusLine } from '../types';

export type CollectedReplacement = BusLine & { collectedBase?: { id: string; hash: string } };

export function rebuildCollectedLine(line: BusLine, originalId: string, hashes: object | string): CollectedReplacement {
  const hash = typeof hashes === 'string' ? hashes : createHash('sha256').update(JSON.stringify(hashes)).digest('hex');
  return {
    ...line, id: randomUUID(), collectedBase: { id: originalId, hash },
    sourceQueries: [], scheduleDataVersion: undefined,
    via_stops: line.via_stops?.map(stop => ({ name: stop.name, location: stop.location, ...stopTags(stop) })),
  };
}
