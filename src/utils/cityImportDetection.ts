import { PROVINCE_CITIES } from '../data/provinceCities';
import type { CityImportGeometry } from './cityImportFormats';
import { cityTouchesRadius, distanceMeters, type Point, type PublishedCity } from './localTransit';
import { resolveSearchCity } from './searchCity';

export type ImportCityMatch =
  | { kind: 'matched'; city: string }
  | { kind: 'mixed' | 'unknown'; candidates: string[] };

const cityKey = (city: string) => city.trim().replace(/市$/, '');
const administrativeCities = Object.values(PROVINCE_CITIES).flat();

function sampleRouteLocations({ lines }: CityImportGeometry): Point[] {
  // Sample the middle of each direction so one outlying terminus does not decide where a line belongs.
  const locations = lines.map(line => {
    const stops = line.via_stops ?? [];
    const middle = stops[Math.floor(stops.length / 2)]?.location;
    return middle ? [middle.lng, middle.lat] as Point : line.path[Math.floor(line.path.length / 2)];
  });
  if (!locations.length) return [];
  const byAxis = [0, 1].map(axis => [...locations].sort((a, b) => a[axis] - b[axis]));
  const percentile = (axis: number, at: number) => byAxis[axis][Math.round(at * (locations.length - 1))];
  const center: Point = [percentile(0, 0.5)[0], percentile(1, 0.5)[1]];
  const central = locations.reduce((best, point) => distanceMeters(point, center) < distanceMeters(best, center) ? point : best);
  const ranked = [central, percentile(0, 0.1), percentile(0, 0.9), percentile(1, 0.1), percentile(1, 0.9)];
  const samples: Point[] = [];
  for (const point of ranked) if (samples.every(sample => distanceMeters(sample, point) > 500)) samples.push(point);
  return samples;
}

function classify(votes: string[]): ImportCityMatch {
  const counts = new Map<string, { city: string; count: number }>();
  for (const city of votes) {
    if (!city) continue;
    const key = cityKey(city);
    const previous = counts.get(key);
    counts.set(key, { city: previous?.city ?? city, count: (previous?.count ?? 0) + 1 });
  }
  const ranked = [...counts.values()].sort((a, b) => b.count - a.count);
  const [first, second] = ranked;
  if (first && first.count >= votes.length * 0.8) return { kind: 'matched', city: first.city };
  return { kind: second ? 'mixed' : 'unknown', candidates: ranked.map(item => item.city) };
}

function cityNameHints(geometry: CityImportGeometry, catalog: PublishedCity[], fileName?: string) {
  const explicitNames = [
    ...geometry.agencyNames,
    ...geometry.lines.map(line => line.name),
    ...geometry.stops.map(stop => stop.name).filter(name => /^[^\s]{2,18}(?:公交公司|汽车站|客运站|机场|火车站|高铁站|人民政府)$/.test(name)),
  ];
  const cities = new Map([...administrativeCities, ...catalog.map(item => item.city)].map(city => [cityKey(city), city]));
  const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const candidates = [...cities.values()].sort((a, b) => b.length - a.length);
  const full = candidates.filter(city => city !== cityKey(city)).map(escape).join('|');
  const short = candidates.map(city => escape(cityKey(city))).join('|');
  const pattern = new RegExp(`${full}|(?:${short})(?=公交|公共交通|汽车站|客运站|火车站|高铁站|机场)`, 'gu');
  const matched = [...explicitNames.join('\n').matchAll(pattern)].map(match => cities.get(cityKey(match[0]))!);
  if (fileName) {
    const stem = fileName.replace(/\.[^.]+$/, '');
    const filePattern = new RegExp(`${full}|${short}`, 'gu');
    for (const match of stem.matchAll(filePattern)) {
      const resolved = cities.get(cityKey(match[0]));
      if (resolved) matched.push(resolved);
    }
  }
  return [...new Set(matched)];
}

function nearestCityPointDistance(city: PublishedCity, point: Point) {
  let best = distanceMeters(city.center, point);
  for (const seat of city.countySeats ?? []) {
    const distance = distanceMeters(seat.center, point);
    if (distance < best) best = distance;
  }
  return best;
}

export async function detectImportCity(
  geometry: CityImportGeometry,
  catalog: PublishedCity[],
  lookup?: (point: Point) => Promise<string>,
  fileName?: string,
): Promise<ImportCityMatch> {
  const samples = sampleRouteLocations(geometry);
  const hints = cityNameHints(geometry, catalog, fileName);
  const touching = samples.map(point => catalog.filter(city => cityTouchesRadius(city, point, 2000)));
  const spatial = classify(touching.map(candidates => (candidates.length === 1 ? candidates[0].city : '')));
  if (spatial.kind === 'matched' && hints.some(city => cityKey(city) === cityKey(spatial.city))
    && samples.length >= 2) return spatial;

  if (lookup) {
    const checked = classify(await Promise.all(samples.map(point => lookup(point).catch(() => ''))));
    if (checked.kind !== 'unknown') return checked;
    if (checked.candidates.length) {
      if (spatial.kind === 'matched' && checked.candidates.every(city => cityKey(city) === cityKey(spatial.city))) return spatial;
      return { kind: 'unknown', candidates: checked.candidates };
    }
  }

  if (spatial.kind === 'mixed' || (spatial.kind === 'matched' && samples.length >= 2)) return spatial;
  if (hints.length) {
    const hintKeys = new Set(hints.map(cityKey));
    const hintedSpatial = classify(touching.map(candidates => {
      const narrowed = candidates.filter(city => hintKeys.has(cityKey(city.city)));
      return narrowed.length === 1 ? narrowed[0].city : '';
    }));
    if (hintedSpatial.kind === 'matched') return hintedSpatial;
  }
  if (samples.length >= 2) {
    const nearestSpatial = classify(samples.map((point, index) => {
      const candidates = touching[index];
      if (!candidates.length) return '';
      if (candidates.length === 1) return candidates[0].city;
      let best = candidates[0], bestDist = nearestCityPointDistance(best, point);
      for (let i = 1; i < candidates.length; i++) {
        const dist = nearestCityPointDistance(candidates[i], point);
        if (dist < bestDist) { best = candidates[i]; bestDist = dist; }
      }
      return best.city;
    }));
    if (nearestSpatial.kind === 'matched') return nearestSpatial;
  }
  if (spatial.kind === 'matched') return { kind: 'unknown', candidates: [spatial.city] };
  return { kind: 'unknown', candidates: [...new Set([...spatial.candidates, ...hints])].slice(0, 3) };
}

export function makeImportCityLookup(): ((point: Point) => Promise<string>) | undefined {
  const Geocoder = (window as any).AMap?.Geocoder;
  if (!Geocoder) return undefined;
  let geocoder: any;
  try { geocoder = new Geocoder({ extensions: 'base' }); } catch { return undefined; }
  return point => new Promise(resolve => {
    const timeout = window.setTimeout(() => resolve(''), 4200);
    geocoder.getAddress(point, (status: string, result: any) => {
      window.clearTimeout(timeout);
      resolve(status === 'complete' ? resolveSearchCity(result?.regeocode?.addressComponent) : '');
    });
  });
}
