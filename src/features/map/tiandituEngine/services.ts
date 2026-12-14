import type { AMapLngLatLike } from '../../../types/amap';
import { extractPair, gcj02ToWgs84, TdtLngLat, wgs84ToGcj02 } from './coords';

const TIANDITU_API_BASE = '/route-editor/map/tianditu';

let activeBrowserTk = '';
export function setTiandituBrowserTk(tk: string) {
  activeBrowserTk = tk.trim();
}

function parseDriveXml(text: string): { coords: [number, number][]; distanceKm: number | null; durationSec: number | null } {
  const routeMatch = text.match(/<routelatlon>([\s\S]*?)<\/routelatlon>/i);
  const distMatch = text.match(/<distance>([\s\S]*?)<\/distance>/i);
  const durMatch = text.match(/<duration>([\s\S]*?)<\/duration>/i);
  const coords = routeMatch?.[1]
    ? routeMatch[1]
        .trim()
        .split(';')
        .map(pair => pair.split(',').map(Number) as [number, number])
        .filter(([lng, lat]) => Number.isFinite(lng) && Number.isFinite(lat))
    : [];
  return {
    coords,
    distanceKm: distMatch ? Number(distMatch[1]) : null,
    durationSec: durMatch ? Number(durMatch[1]) : null,
  };
}

async function fetchDriveRoute(
  originGcj: [number, number],
  destGcj: [number, number],
  waypointsGcj: [number, number][],
  style: string,
): Promise<{ path: TdtLngLat[]; distance: number; time: number }> {
  const orig = gcj02ToWgs84(originGcj);
  const dest = gcj02ToWgs84(destGcj);
  const mid = waypointsGcj
    .map(pt => gcj02ToWgs84(pt))
    .map(([lng, lat]) => `${lng.toFixed(6)},${lat.toFixed(6)}`)
    .join(';');
  const postStr = JSON.stringify({
    orig: `${orig[0].toFixed(6)},${orig[1].toFixed(6)}`,
    dest: `${dest[0].toFixed(6)},${dest[1].toFixed(6)}`,
    ...(mid ? { mid } : {}),
    style,
  });

  let coords: [number, number][] = [];
  let distanceKm: number | null = null;
  let durationSec: number | null = null;

  if (activeBrowserTk) {
    const directUrl = `https://api.tianditu.gov.cn/drive?postStr=${encodeURIComponent(postStr)}&type=search&tk=${encodeURIComponent(activeBrowserTk)}`;
    const resp = await fetch(directUrl, { cache: 'no-store' });
    if (resp.ok) {
      const parsed = parseDriveXml(await resp.text());
      coords = parsed.coords;
      distanceKm = parsed.distanceKm;
      durationSec = parsed.durationSec;
    }
  }

  if (coords.length < 2) {
    const response = await fetch(`${TIANDITU_API_BASE}/drive?postStr=${encodeURIComponent(postStr)}`, {
      cache: 'no-store',
    });
    const data = await response.json().catch(() => null) as {
      coords?: [number, number][];
      distanceKm?: number | null;
      durationSec?: number | null;
      error?: string;
    } | null;
    if (!response.ok || !data || !Array.isArray(data.coords) || data.coords.length < 2) {
      throw new Error(data?.error || '天地图路径规划失败');
    }
    coords = data.coords;
    distanceKm = data.distanceKm ?? null;
    durationSec = data.durationSec ?? null;
  }

  const path = coords.map(pair => {
    const [gLng, gLat] = wgs84ToGcj02(pair);
    return new TdtLngLat(gLng, gLat);
  });
  return {
    path,
    distance: Math.round((distanceKm ?? 0) * 1000),
    time: Math.round(durationSec ?? 0),
  };
}

export class TdtDriving {
  private policyStyle: string;
  constructor(options?: Record<string, unknown>) {
    // Tianditu drive style: '0' fastest, '1' shortest, '2' avoid highway
    this.policyStyle = options?.policy === 2 ? '1' : '0';
  }
  search(
    origin: AMapLngLatLike,
    destination: AMapLngLatLike,
    optsOrCb: { waypoints?: AMapLngLatLike[] } | ((status: string, result: unknown) => void),
    maybeCb?: (status: string, result: unknown) => void,
  ) {
    const cb = typeof optsOrCb === 'function' ? optsOrCb : maybeCb;
    const waypointsRaw = typeof optsOrCb === 'function' ? [] : (optsOrCb?.waypoints ?? []);
    if (!cb) return;
    const start = extractPair(origin);
    const end = extractPair(destination);
    if (!start || !end) {
      cb('error', '起点或终点坐标无效');
      return;
    }
    const waypoints = waypointsRaw
      .map(pt => extractPair(pt))
      .filter((pt): pt is [number, number] => pt !== null);
    void fetchDriveRoute(start, end, waypoints, this.policyStyle)
      .then(({ path, distance, time }) => {
        cb('complete', {
          routes: [{ distance, time, steps: [{ path, distance, time }] }],
        });
      })
      .catch(err => {
        cb('error', err instanceof Error ? err.message : '天地图路径规划失败');
      });
  }
}

export class TdtWalking {
  constructor(_options?: Record<string, unknown>) {}
  search(
    origin: AMapLngLatLike,
    destination: AMapLngLatLike,
    cb: (status: string, result: unknown) => void,
  ) {
    const start = extractPair(origin);
    const end = extractPair(destination);
    if (!start || !end) {
      cb('error', '起点或终点坐标无效');
      return;
    }
    void fetchDriveRoute(start, end, [], '1')
      .then(({ path, distance }) => {
        const walkSeconds = Math.max(60, Math.round(distance / 1.25));
        cb('complete', {
          routes: [{ distance, time: walkSeconds, steps: [{ path, distance, time: walkSeconds }] }],
        });
      })
      .catch(err => {
        cb('error', err instanceof Error ? err.message : '天地图步行规划失败');
      });
  }
}

export class TdtGeocoder {
  constructor(_options?: Record<string, unknown>) {}
  getAddress(location: AMapLngLatLike, cb: (status: string, result: unknown) => void) {
    const pair = extractPair(location);
    if (!pair) {
      cb('error', '坐标无效');
      return;
    }
    const [lng, lat] = gcj02ToWgs84(pair);
    const postStr = JSON.stringify({ lon: lng, lat, ver: 1 });
    const url = activeBrowserTk
      ? `https://api.tianditu.gov.cn/geocoder?postStr=${encodeURIComponent(postStr)}&type=geocode&tk=${encodeURIComponent(activeBrowserTk)}`
      : `${TIANDITU_API_BASE}/geocoder?postStr=${encodeURIComponent(postStr)}`;
    void fetch(url, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data: any) => {
        const comp = data?.result?.addressComponent ?? {};
        cb('complete', {
          regeocode: {
            formattedAddress: data?.result?.formatted_address || comp.address || '',
            addressComponent: {
              province: comp.province || '',
              city: comp.city || comp.province || '',
              district: comp.county || '',
              township: comp.town || '',
              adcode: comp.county_code || comp.city_code || '',
            },
          },
        });
      })
      .catch(err => cb('error', err instanceof Error ? err.message : '逆地理编码失败'));
  }
}

export class TdtGeolocation {
  private timeout: number;
  constructor(options?: Record<string, unknown>) {
    this.timeout = typeof options?.timeout === 'number' ? options.timeout : 10000;
  }
  getCurrentPosition(cb: (status: string, result: unknown) => void) {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      cb('error', { message: '当前浏览器不支持地理定位' });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      pos => {
        const wgs: [number, number] = [pos.coords.longitude, pos.coords.latitude];
        const [gLng, gLat] = wgs84ToGcj02(wgs);
        const position = new TdtLngLat(gLng, gLat);
        const geocoder = new TdtGeocoder();
        geocoder.getAddress(position, (geoStatus, geoResult: any) => {
          const addressComponent = geoStatus === 'complete'
            ? geoResult?.regeocode?.addressComponent
            : undefined;
          cb('complete', {
            position,
            accuracy: pos.coords.accuracy,
            addressComponent,
          });
        });
      },
      err => {
        cb('error', { message: err.message || '定位失败' });
      },
      { enableHighAccuracy: true, timeout: this.timeout },
    );
  }
}

function parseWktBoundaries(wkt: unknown): TdtLngLat[][] {
  if (typeof wkt !== 'string' || !wkt.trim()) return [];
  const rings: TdtLngLat[][] = [];
  const matches = wkt.matchAll(/\(([^()]+)\)/g);
  for (const match of matches) {
    const pts: TdtLngLat[] = [];
    for (const pair of match[1].split(',')) {
      const [lng, lat] = pair.trim().split(/\s+/).map(Number);
      if (Number.isFinite(lng) && Number.isFinite(lat)) {
        const [gLng, gLat] = wgs84ToGcj02([lng, lat]);
        pts.push(new TdtLngLat(gLng, gLat));
      }
    }
    if (pts.length >= 3) rings.push(pts);
  }
  return rings;
}

export class TdtDistrictSearch {
  constructor(_options?: Record<string, unknown>) {}
  search(keyword: string, cb: (status: string, result: unknown) => void) {
    const url = activeBrowserTk
      ? `https://api.tianditu.gov.cn/v2/administrative?keyword=${encodeURIComponent(keyword)}&childLevel=1&extensions=true&tk=${encodeURIComponent(activeBrowserTk)}`
      : `${TIANDITU_API_BASE}/administrative?keyword=${encodeURIComponent(keyword)}`;
    void fetch(url, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data: any) => {
        const list = Array.isArray(data?.data?.district) ? data.data.district : [];
        const mapNode = (item: any): Record<string, unknown> => {
          const centerPair = item?.center ? [Number(item.center.lng), Number(item.center.lat)] as [number, number] : null;
          const centerGcj = centerPair && Number.isFinite(centerPair[0]) && Number.isFinite(centerPair[1])
            ? wgs84ToGcj02(centerPair)
            : null;
          const children = Array.isArray(item.children) ? item.children : Array.isArray(item.child) ? item.child : [];
          return {
            name: item.name || keyword,
            adcode: item.gb ? String(item.gb).replace(/^156/, '') : '',
            level: item.level || 'city',
            center: centerGcj ? new TdtLngLat(centerGcj[0], centerGcj[1]) : undefined,
            boundaries: parseWktBoundaries(item.boundary),
            districtList: children.map(mapNode),
          };
        };
        const districtList = list.map(mapNode);
        cb(districtList.length ? 'complete' : 'no_data', { districtList });
      })
      .catch(err => cb('error', err instanceof Error ? err.message : '行政区划查询失败'));
  }
}

export class TdtPlaceSearch {
  private city: string;
  constructor(options?: Record<string, unknown>) {
    this.city = typeof options?.city === 'string' ? options.city : '';
  }
  search(keyword: string, cb: (status: string, result: unknown) => void) {
    const postStr = JSON.stringify({
      keyWord: keyword,
      level: 12,
      mapBound: '73,18,135,54',
      queryType: 1,
      start: 0,
      count: 15,
      ...(this.city ? { specify: this.city } : {}),
    });
    const url = activeBrowserTk
      ? `https://api.tianditu.gov.cn/v2/search?postStr=${encodeURIComponent(postStr)}&type=query&tk=${encodeURIComponent(activeBrowserTk)}`
      : `${TIANDITU_API_BASE}/search?postStr=${encodeURIComponent(postStr)}`;
    void fetch(url, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data: any) => {
        const pois = (Array.isArray(data?.pois) ? data.pois : []).map((poi: any) => {
          const [lng, lat] = String(poi.lonlat || '').split(/[,\s]+/).map(Number);
          const gcj = Number.isFinite(lng) && Number.isFinite(lat) ? wgs84ToGcj02([lng, lat]) : [0, 0];
          return {
            id: poi.hotPointID || poi.name,
            name: poi.name || '',
            address: poi.address || '',
            location: new TdtLngLat(gcj[0], gcj[1]),
          };
        });
        cb(pois.length ? 'complete' : 'no_data', { poiList: { pois } });
      })
      .catch(err => cb('error', err instanceof Error ? err.message : '地点搜索失败'));
  }
}

export class TdtStationSearch {
  constructor(_options?: Record<string, unknown>) {}
  search(_keyword: string, cb: (status: string, result: unknown) => void) {
    cb('no_data', { stationInfo: [] });
  }
}
