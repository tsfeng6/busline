import centers from '../data/gameAreas/centers.json';
import { contestDistrictPolygons, hasContestDistricts } from './contestQuestions';
import { radiusRing, type Point } from './localTransit';
import { decodeMapCityBoundaries } from './mapCityBoundaries';

type District = [string, Point, string[][]];
const index = centers as unknown as Record<string, [string, Point]>;
let last: { city: string; polygons: Point[][][] } | undefined;

export function gameCityCenter(name: string): Point | undefined {
  return (index[name] ?? index[name + '市'])?.[1];
}

export async function gameUrbanArea(name: string): Promise<Point[][][]> {
  const city = [name, name + '市'].find(key => hasContestDistricts(key) || Object.hasOwn(index, key));
  if (!city) throw Error('暂无该城市的市区边界，请勾选“加入郊区”后重试。');
  if (hasContestDistricts(city)) return contestDistrictPolygons(city);
  if (last?.city === city) return last.polygons;
  const [province, center] = index[city];
  // Cities without subordinate districts use the administrative seat as the origin.
  if (!province) return [[radiusRing(center, 12000)]];
  const areas: Record<string, District[]> = (await import(`../data/gameAreas/province-${province}.json`)).default;
  const polygons = decodeMapCityBoundaries(areas[city]).flatMap(area =>
    area.polygons.map(polygon => polygon.map(ring => ring.points)));
  last = { city, polygons };
  return polygons;
}
