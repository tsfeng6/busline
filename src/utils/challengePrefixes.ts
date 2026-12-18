import { classifyCityLines } from './cityExplore';
import type { CityDataset } from './cityDataset';

// Classify the complete snapshot before district or service filters alter regional groups.
const cache = new WeakMap<CityDataset, ReturnType<typeof build>>();
function build(data: CityDataset) {
  return classifyCityLines(data.lines).flatMap((group) => [
    { prefix: group.label, routes: group.routes },
    ...(group.subgroups ?? []).map((sub) => ({ prefix: group.label + ' · ' + sub.label, routes: sub.routes })),
  ]);
}
export function challengePrefixes(data: CityDataset) {
  let groups = cache.get(data);
  if (!groups) {
    groups = build(data);
    cache.set(data, groups);
  }
  return groups;
}
export function prefixDirections(data: CityDataset, selected: string[]) {
  const labels = new Set(selected);
  return new Set(
    challengePrefixes(data)
      .filter((g) => labels.has(g.prefix))
      .flatMap((g) => g.routes.flatMap((r) => r.directions)),
  );
}
