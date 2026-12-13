import type { CityDataset } from '../utils/cityDataset';
import type { ExploreChangeRecord } from '../utils/cityExplore';
import type { PublishedCity } from '../utils/localTransit';
import { loadPublishedCities } from '../utils/publishedTransit';
import { cityDataCache } from '../utils/spatialLoader';

// Browsing uses the catalog only. Full city snapshots are for explicit requests.
export interface TransitSource {
  listCities(): Promise<PublishedCity[]>;
  peekCity(city: string): CityDataset | null;
  loadCity(city: string): Promise<CityDataset | null>;
  recentChanges(city: string): Promise<ExploreChangeRecord[]>;
}

export const publishedTransitSource: TransitSource = {
  listCities: loadPublishedCities,
  peekCity: city => cityDataCache.peek(city),
  loadCity: city => cityDataCache.get(city),
  async recentChanges(city) {
    const response = await fetch('/route-editor/public-history?city=' + encodeURIComponent(city), {
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return [];
    const body = await response.json();
    return Array.isArray(body?.records) ? body.records.slice(0, 5) : [];
  },
};
