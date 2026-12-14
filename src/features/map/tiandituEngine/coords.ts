import type { AMapBounds, AMapLngLat, AMapLngLatLike, AMapPixel, AMapSize } from '../../../types/amap';

const PI = Math.PI;
const A = 6378245.0;
const EE = 0.00669342162296594323;

function outOfChina(lng: number, lat: number): boolean {
  return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
}

function gcjDelta(lng: number, lat: number): [number, number] {
  const x = lng - 105.0;
  const y = lat - 35.0;
  let dLat = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  dLat += ((20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2) / 3;
  dLat += ((20 * Math.sin(y * PI) + 40 * Math.sin((y / 3) * PI)) * 2) / 3;
  dLat += ((160 * Math.sin((y / 12) * PI) + 320 * Math.sin((y * PI) / 30)) * 2) / 3;
  let dLng = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  dLng += ((20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2) / 3;
  dLng += ((20 * Math.sin(x * PI) + 40 * Math.sin((x / 3) * PI)) * 2) / 3;
  dLng += ((150 * Math.sin((x / 12) * PI) + 300 * Math.sin((x / 30) * PI)) * 2) / 3;
  const radLat = (lat / 180) * PI;
  let magic = Math.sin(radLat);
  magic = 1 - EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180) / (((A * (1 - EE)) / (magic * sqrtMagic)) * PI);
  dLng = (dLng * 180) / ((A / sqrtMagic) * Math.cos(radLat) * PI);
  return [dLng, dLat];
}

export function wgs84ToGcj02(point: [number, number]): [number, number] {
  const [lng, lat] = point;
  if (outOfChina(lng, lat)) return [lng, lat];
  const [dLng, dLat] = gcjDelta(lng, lat);
  return [lng + dLng, lat + dLat];
}

export function gcj02ToWgs84(point: [number, number]): [number, number] {
  const [lng, lat] = point;
  if (outOfChina(lng, lat)) return [lng, lat];
  let curLng = lng;
  let curLat = lat;
  for (let i = 0; i < 4; i++) {
    const [gLng, gLat] = wgs84ToGcj02([curLng, curLat]);
    curLng += lng - gLng;
    curLat += lat - gLat;
  }
  return [curLng, curLat];
}

export function extractPair(input: AMapLngLatLike | null | undefined): [number, number] | null {
  if (!input) return null;
  if (Array.isArray(input)) {
    const lng = Number(input[0]);
    const lat = Number(input[1]);
    return Number.isFinite(lng) && Number.isFinite(lat) ? [lng, lat] : null;
  }
  const lng = typeof input.getLng === 'function' ? input.getLng() : Number(input.lng);
  const lat = typeof input.getLat === 'function' ? input.getLat() : Number(input.lat);
  return Number.isFinite(lng) && Number.isFinite(lat) ? [lng, lat] : null;
}

export class TdtLngLat implements AMapLngLat {
  lng: number;
  lat: number;
  constructor(lng: number, lat: number) {
    this.lng = Number(lng);
    this.lat = Number(lat);
  }
  getLng() { return this.lng; }
  getLat() { return this.lat; }
  toArray(): [number, number] { return [this.lng, this.lat]; }
  toString() { return `${this.lng},${this.lat}`; }
}

export class TdtPixel implements AMapPixel {
  x: number;
  y: number;
  constructor(x: number, y: number) {
    this.x = Number(x);
    this.y = Number(y);
  }
  getX() { return this.x; }
  getY() { return this.y; }
}

export class TdtSize implements AMapSize {
  width: number;
  height: number;
  constructor(width: number, height: number) {
    this.width = Number(width);
    this.height = Number(height);
  }
  getWidth() { return this.width; }
  getHeight() { return this.height; }
}

export class TdtBounds implements AMapBounds {
  private sw: TdtLngLat;
  private ne: TdtLngLat;
  constructor(southWest: AMapLngLatLike, northEast: AMapLngLatLike) {
    const swPair = extractPair(southWest) ?? [0, 0];
    const nePair = extractPair(northEast) ?? [0, 0];
    this.sw = new TdtLngLat(Math.min(swPair[0], nePair[0]), Math.min(swPair[1], nePair[1]));
    this.ne = new TdtLngLat(Math.max(swPair[0], nePair[0]), Math.max(swPair[1], nePair[1]));
  }
  getSouthWest() { return this.sw; }
  getNorthEast() { return this.ne; }
  contains(point: AMapLngLatLike) {
    const pair = extractPair(point);
    if (!pair) return false;
    return pair[0] >= this.sw.lng && pair[0] <= this.ne.lng && pair[1] >= this.sw.lat && pair[1] <= this.ne.lat;
  }
}

export function haversineMeters(p1: AMapLngLatLike, p2: AMapLngLatLike): number {
  const a = extractPair(p1);
  const b = extractPair(p2);
  if (!a || !b) return 0;
  const toRad = (deg: number) => (deg * PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(s)));
}

export function pointInRing(point: AMapLngLatLike, ring: AMapLngLatLike[]): boolean {
  const p = extractPair(point);
  if (!p || ring.length < 3) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = extractPair(ring[i]);
    const b = extractPair(ring[j]);
    if (!a || !b) continue;
    const intersect = (a[1] > p[1]) !== (b[1] > p[1])
      && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0];
    if (intersect) inside = !inside;
  }
  return inside;
}
