export interface PolygonRing {
  points: [number, number][];
  minLng: number;
  minLat: number;
  maxLng: number;
  maxLat: number;
}

const ETHNIC_GROUPS = [
  '哈尼族彝族', '布依族苗族', '土家族苗族', '苗族侗族', '壮族苗族', '傣族景颇族',
  '蒙古族藏族', '藏族羌族', '维吾尔族', '柯尔克孜族', '哈萨克族', '朝鲜族',
  '傈僳族', '景颇族', '土家族', '布依族', '蒙古族', '哈尼族', '藏族', '羌族',
  '回族', '白族', '傣族', '彝族', '壮族', '苗族', '侗族', '瑶族', '畲族',
  '满族', '黎族', '水族', '拉祜族', '佤族', '纳西族', '东乡族', '撒拉族',
  '保安族', '裕固族', '锡伯族', '塔吉克族', '鄂温克族', '鄂伦春族', '达斡尔族',
  '仫佬族', '毛南族', '仡佬族', '独龙族', '怒族', '普米族', '阿昌族', '德昂族',
  '基诺族', '京族', '高山族', '门巴族', '珞巴族', '塔塔尔族', '俄罗斯族', '赫哲族',
  '乌孜别克族', '蒙古', '哈萨克', '柯尔克孜',
];

const AUTONOMOUS_PATTERN = new RegExp(`(?:${ETHNIC_GROUPS.join('|')})*(?:自治州|自治县|自治旗)$`);

export function shortCityName(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const name = trimmed
    .replace(/特别行政区$/, '')
    .replace(AUTONOMOUS_PATTERN, '')
    .replace(/(?:林区|地区|新区|矿区|特区|盟|市)$/, '');
  return name || trimmed;
}

export function toRing(rawRing: any[]): PolygonRing | null {
  const points: [number, number][] = [];
  let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
  for (let i = 0; i < rawRing.length; i++) {
    const pt = rawRing[i];
    const lng = Array.isArray(pt) ? Number(pt[0]) : Number(pt?.lng ?? pt?.R);
    const lat = Array.isArray(pt) ? Number(pt[1]) : Number(pt?.lat ?? pt?.Q);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    points.push([lng, lat]);
    if (lng < minLng) minLng = lng;
    if (lat < minLat) minLat = lat;
    if (lng > maxLng) maxLng = lng;
    if (lat > maxLat) maxLat = lat;
  }
  return points.length >= 3 ? { points, minLng, minLat, maxLng, maxLat } : null;
}

export function pointInRing(lng: number, lat: number, ring: PolygonRing): boolean {
  if (lng < ring.minLng || lng > ring.maxLng || lat < ring.minLat || lat > ring.maxLat) return false;
  let inside = false;
  const pts = ring.points;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], yi = pts[i][1];
    const xj = pts[j][0], yj = pts[j][1];
    if (((yi > lat) !== (yj > lat)) && (lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi)) {
      inside = !inside;
    }
  }
  return inside;
}
