const WORLD_EXTENT = 65536;
const DEG2RAD = Math.PI / 180;

export function toMercatorX(lng: number): number {
  return ((lng + 180) / 360) * WORLD_EXTENT;
}

export function toMercatorY(lat: number): number {
  const clamped = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const sin = Math.sin(clamped * DEG2RAD);
  return (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * WORLD_EXTENT;
}

type GeoPoint = { lng: number; lat: number };

interface ExploreMap {
  getCenter(): GeoPoint;
  getBounds(): { getSouthWest(): GeoPoint; getNorthEast(): GeoPoint };
  lngLatToContainer(point: [number, number]): { x: number; y: number };
}

// Tencent's flat, north-up map is locally linear. Projecting distant city corners
// and interpolating between them introduces large errors at street zoom.
export function exploreProjection(map: ExploreMap) {
  const center = map.getCenter();
  const bounds = map.getBounds();
  const sw = bounds.getSouthWest();
  const ne = bounds.getNorthEast();
  const a = map.lngLatToContainer([sw.lng, sw.lat]);
  const b = map.lngLatToContainer([ne.lng, ne.lat]);
  const c = map.lngLatToContainer([center.lng, center.lat]);
  const scaleX = (b.x - a.x) / (toMercatorX(ne.lng) - toMercatorX(sw.lng));
  const scaleY = (a.y - b.y) / (toMercatorY(sw.lat) - toMercatorY(ne.lat));
  const mx = toMercatorX(center.lng);
  const my = toMercatorY(center.lat);
  if (scaleX <= 0 || scaleY <= 0 || ![scaleX, scaleY, mx, my, c.x, c.y].every(Number.isFinite)) return null;
  return { scaleX, scaleY, mx, my, cx: c.x, cy: c.y };
}
