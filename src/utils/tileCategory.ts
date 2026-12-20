import { inferBusCategory } from './autoRouteTags';
import { normalizeBusCategory, type BusCategory } from './routeTags';
import type { TileRoute } from './transitTiles';

export function createTileCategoryResolver(signal: AbortSignal, repaint: () => void) {
  const cities = new Map<string, Map<string, BusCategory>>();
  const retryAfter = new Map<string, number>();
  return ({ city, id, name, busCategory }: Pick<TileRoute, 'city' | 'id' | 'name' | 'busCategory'>): BusCategory => {
    if (busCategory) return busCategory;
    if (city && id && !cities.has(city) && (retryAfter.get(city) ?? 0) <= Date.now()) {
      const overrides = new Map<string, BusCategory>();
      cities.set(city, overrides);
      void fetch('/route-editor/search/categories?' + new URLSearchParams({ city }), { signal })
        .then(response => {
          if (!response.ok) throw Error('线路类别暂不可用');
          return response.json();
        }).then(rows => {
          if (signal.aborted) return;
          for (const [key, value] of rows) {
            const category = normalizeBusCategory(value);
            if (category && typeof key === 'string') overrides.set(key, category);
          }
          if (overrides.size) repaint();
        }).catch(() => {
          cities.delete(city);
          retryAfter.set(city, Date.now() + 30000);
        });
    }
    return cities.get(city)?.get(id) ?? inferBusCategory(name) ?? '城市城乡公交';
  };
}
