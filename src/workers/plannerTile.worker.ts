import type { PlannerPoint } from '../utils/busPlanner';
import { searchPlannerTiles } from '../utils/lazyBusPlanner';

self.onmessage = async ({ data }: MessageEvent<{ base: string; from: PlannerPoint; to: PlannerPoint;
  walkingLimit: number; excluded: string[] }>) => {
  try {
    const rides = await searchPlannerTiles(data.base, data.from, data.to, data.walkingLimit, data.excluded,
      new AbortController().signal);
    self.postMessage(rides);
  } catch {
    self.postMessage(null);
  }
};
