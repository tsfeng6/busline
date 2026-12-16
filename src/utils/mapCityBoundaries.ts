import { pointInRing, toRing, type PolygonRing } from './geoPolygon';
import { decodeDeltaE6, decodeVarintDelta } from './geometryEncoding';
import type { Point } from './localTransit';

type EncodedCity = [name: string, center: Point, polygons: string[][]];
export type CityBoundary = { name: string; center: Point; polygons: PolygonRing[][] };

export function decodeMapCityBoundaries(entries: EncodedCity[]): CityBoundary[] {
  return entries.map(([name, center, polygons]) => ({
    name, center,
    polygons: polygons.map(rings => rings.map(encoded => {
      const bytes = Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
      const ring = toRing(decodeDeltaE6(decodeVarintDelta(bytes)));
      if (!ring) throw Error('城市边界数据无效。');
      return ring;
    })),
  }));
}

export function findMapCity(boundaries: CityBoundary[], [lng, lat]: Point): CityBoundary | undefined {
  let matched: CityBoundary | undefined;
  let smallest = Infinity;
  for (const city of boundaries) {
    for (const [outer, ...holes] of city.polygons) {
      if (!pointInRing(lng, lat, outer) || holes.some(hole => pointInRing(lng, lat, hole))) continue;
      const area = (outer.maxLng - outer.minLng) * (outer.maxLat - outer.minLat);
      if (area < smallest) {
        smallest = area;
        matched = city;
      }
    }
  }
  return matched;
}

let boundaryTask: Promise<CityBoundary[]> | undefined;

export function loadMapCityBoundaries() {
  boundaryTask ??= fetch(import.meta.env.BASE_URL + 'city-boundaries-v1.json')
    .then(response => {
      if (!response.ok) throw Error('城市边界暂时不可用。');
      return response.json();
    })
    .then(decodeMapCityBoundaries)
    .catch(error => {
      boundaryTask = undefined;
      throw error;
    });
  return boundaryTask;
}
