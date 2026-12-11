import type { Point } from './localTransit';

type MapCoordinate = {
  lng?: number | string;
  lat?: number | string;
  getLng?: () => number;
  getLat?: () => number;
};

export const getLatLng = (value: unknown): [number, number] => {
  if (!value) return [0, 0];
  if (Array.isArray(value)) return [Number(value[0] || 0), Number(value[1] || 0)];
  const loc = value as MapCoordinate;
  const lng = typeof loc.getLng === 'function' ? loc.getLng() : (typeof loc.lng === 'number' ? loc.lng : parseFloat(loc.lng || '0'));
  const lat = typeof loc.getLat === 'function' ? loc.getLat() : (typeof loc.lat === 'number' ? loc.lat : parseFloat(loc.lat || '0'));
  return [lng || 0, lat || 0];
};

export const squaredMapDistance = (p1: Point, p2: Point) => {
  const dx = p1[0] - p2[0];
  const dy = p1[1] - p2[1];
  return dx * dx + dy * dy;
};

export const projectMapPointToSegment = (p: Point, v: Point, w: Point): Point => {
  const l2 = squaredMapDistance(v, w);
  if (l2 === 0) return v;
  let t = ((p[0] - v[0]) * (w[0] - v[0]) + (p[1] - v[1]) * (w[1] - v[1])) / l2;
  t = Math.max(0, Math.min(1, t));
  return [
    v[0] + t * (w[0] - v[0]),
    v[1] + t * (w[1] - v[1])
  ];
};
