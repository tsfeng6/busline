import type { AMapLngLatLike } from '../../../types/amap';
import { extractPair, QqLngLat, wgs84ToGcj02 } from './coords';

const TENCENT_API_BASE = '/route-editor/map/tencent';

async function fetchTencentRoute(
  mode: 'driving' | 'walking',
  origin: [number, number],
  dest: [number, number],
  waypoints: [number, number][],
  policy?: string,
): Promise<{ path: QqLngLat[]; distance: number; time: number }> {
  const params = new URLSearchParams({
    from: `${origin[1].toFixed(6)},${origin[0].toFixed(6)}`,
    to: `${dest[1].toFixed(6)},${dest[0].toFixed(6)}`,
  });
  if (mode === 'driving' && waypoints.length) {
    params.set(
      'waypoints',
      waypoints.map(([lng, lat]) => `${lat.toFixed(6)},${lng.toFixed(6)}`).join(';'),
    );
  }
  if (mode === 'driving' && policy) params.set('policy', policy);
  const response = await fetch(`${TENCENT_API_BASE}/${mode}?${params.toString()}`, {
    cache: 'no-store',
  });
  const data = await response.json().catch(() => null) as {
    coords?: [number, number][];
    distance?: number;
    duration?: number;
    error?: string;
  } | null;
  if (!response.ok || !data || !Array.isArray(data.coords) || data.coords.length < 2) {
    throw new Error(data?.error || '腾讯地图路径规划失败');
  }
  return {
    path: data.coords.map(([lng, lat]) => new QqLngLat(lng, lat)),
    distance: Math.round(data.distance ?? 0),
    time: Math.round(data.duration ?? 0),
  };
}

export class TencentDriving {
  private policy: string;
  constructor(options?: Record<string, unknown>) {
    this.policy = options?.policy === 2 ? 'SHORTEST_DISTANCE' : 'LEAST_TIME';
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
    void fetchTencentRoute('driving', start, end, waypoints, this.policy)
      .then(({ path, distance, time }) => {
        cb('complete', {
          routes: [{ distance, time, steps: [{ path, distance, time }] }],
        });
      })
      .catch(err => cb('error', err instanceof Error ? err.message : '腾讯地图驾车规划失败'));
  }
}

export class TencentWalking {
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
    void fetchTencentRoute('walking', start, end, [])
      .then(({ path, distance, time }) => {
        cb('complete', {
          routes: [{ distance, time, steps: [{ path, distance, time }] }],
        });
      })
      .catch(err => cb('error', err instanceof Error ? err.message : '腾讯地图步行规划失败'));
  }
}

export class TencentGeocoder {
  constructor(_options?: Record<string, unknown>) {}
  getAddress(location: AMapLngLatLike, cb: (status: string, result: unknown) => void) {
    const pair = extractPair(location);
    if (!pair) {
      cb('error', '坐标无效');
      return;
    }
    const params = new URLSearchParams({ location: `${pair[1].toFixed(6)},${pair[0].toFixed(6)}` });
    void fetch(`${TENCENT_API_BASE}/geocoder?${params.toString()}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data: any) => {
        if (data?.status !== 0) throw new Error(data?.message || '逆地理编码失败');
        const comp = data?.result?.address_component ?? {};
        const adInfo = data?.result?.ad_info ?? {};
        cb('complete', {
          regeocode: {
            formattedAddress: data?.result?.address || '',
            addressComponent: {
              province: comp.province || adInfo.province || '',
              city: comp.city || adInfo.city || comp.province || '',
              district: comp.district || adInfo.district || '',
              township: comp.street || '',
              adcode: adInfo.adcode ? String(adInfo.adcode) : '',
            },
          },
        });
      })
      .catch(err => cb('error', err instanceof Error ? err.message : '逆地理编码失败'));
  }
}

export class TencentGeolocation {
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
        const [gLng, gLat] = wgs84ToGcj02([pos.coords.longitude, pos.coords.latitude]);
        const position = new QqLngLat(gLng, gLat);
        const geocoder = new TencentGeocoder();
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
      err => cb('error', { message: err.message || '定位失败' }),
      { enableHighAccuracy: true, timeout: this.timeout },
    );
  }
}

function parseTencentPolygon(raw: unknown): QqLngLat[][] {
  if (!Array.isArray(raw)) return [];
  const rings: QqLngLat[][] = [];
  for (const ring of raw) {
    if (!Array.isArray(ring) || ring.length < 6) continue;
    const pts: QqLngLat[] = [];
    for (let i = 0; i + 1 < ring.length; i += 2) {
      const lng = Number(ring[i]);
      const lat = Number(ring[i + 1]);
      if (Number.isFinite(lng) && Number.isFinite(lat)) pts.push(new QqLngLat(lng, lat));
    }
    if (pts.length >= 3) rings.push(pts);
  }
  return rings;
}

export class TencentDistrictSearch {
  constructor(_options?: Record<string, unknown>) {}
  search(keyword: string, cb: (status: string, result: unknown) => void) {
    const params = new URLSearchParams({ keyword });
    void fetch(`${TENCENT_API_BASE}/district?${params.toString()}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data: any) => {
        if (data?.status !== 0) throw new Error(data?.message || '行政区查询失败');
        const items = Array.isArray(data?.result?.[0]) ? data.result[0] : [];
        const districtList = items.map((item: any) => ({
          name: item.fullname || item.name || keyword,
          adcode: item.id ? String(item.id) : '',
          level: 'city',
          center: item.location ? new QqLngLat(Number(item.location.lng), Number(item.location.lat)) : undefined,
          boundaries: parseTencentPolygon(item.polygon),
          districtList: [],
        }));
        cb(districtList.length ? 'complete' : 'no_data', { districtList });
      })
      .catch(err => cb('error', err instanceof Error ? err.message : '行政区划查询失败'));
  }
}

export class TencentPlaceSearch {
  private city: string;
  constructor(options?: Record<string, unknown>) {
    this.city = typeof options?.city === 'string' ? options.city : '';
  }
  search(keyword: string, cb: (status: string, result: unknown) => void) {
    const params = new URLSearchParams({ keyword });
    if (this.city) params.set('region', this.city);
    void fetch(`${TENCENT_API_BASE}/search?${params.toString()}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data: any) => {
        if (data?.status !== 0) throw new Error(data?.message || '地点搜索失败');
        const pois = (Array.isArray(data?.data) ? data.data : []).map((poi: any) => ({
          id: poi.id || poi.title,
          name: poi.title || '',
          address: poi.address || '',
          location: poi.location
            ? new QqLngLat(Number(poi.location.lng), Number(poi.location.lat))
            : new QqLngLat(0, 0),
        }));
        cb(pois.length ? 'complete' : 'no_data', { poiList: { pois } });
      })
      .catch(err => cb('error', err instanceof Error ? err.message : '地点搜索失败'));
  }
}

export class TencentStationSearch {
  constructor(_options?: Record<string, unknown>) {}
  search(_keyword: string, cb: (status: string, result: unknown) => void) {
    cb('no_data', { stationInfo: [] });
  }
}
