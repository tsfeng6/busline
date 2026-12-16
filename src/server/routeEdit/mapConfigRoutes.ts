import type { Router } from 'express';
import { createHash } from 'node:crypto';
import { ServerBusPlanner } from '../serverBusPlanner';
import { fail } from './auth';
import type { RouteEditContext } from './context';

export function mountMapConfigRoutes(router: Router, ctx: RouteEditContext) {
  const { root, env, origin } = ctx;

  const tencentKey = () => (env.TENCENT_MAP_KEY || env.VITE_TENCENT_MAP_KEY || '').trim();
  const tencentSk = () => (env.TENCENT_MAP_SK || '').trim();
  const tencentCache = new Map<string, { body: string; expiresAt: number }>();
  const tencentRateMap = new Map<string, { count: number; resetAt: number }>();

  function guardTencentProxy(req: import('express').Request, maxPerMinute = 60) {
    const referrer = req.get('Referer') || '';
    if (req.get('Sec-Fetch-Site') !== 'same-origin' && !referrer.startsWith(origin + '/')) {
      throw fail(403, '禁止跨站调用地图代理接口。');
    }
    const ip = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '').split(',')[0].trim() || 'unknown';
    const now = Date.now();
    const bucket = tencentRateMap.get(ip);
    if (!bucket || now >= bucket.resetAt) {
      tencentRateMap.set(ip, { count: 1, resetAt: now + 60_000 });
      if (tencentRateMap.size > 2000) tencentRateMap.clear();
    } else {
      bucket.count += 1;
      if (bucket.count > maxPerMinute) throw fail(429, '地图服务请求过于频繁，请稍后再试。');
    }
  }

  function readCache(key: string): string | null {
    const entry = tencentCache.get(key);
    if (!entry) return null;
    if (Date.now() >= entry.expiresAt) {
      tencentCache.delete(key);
      return null;
    }
    return entry.body;
  }

  function writeCache(key: string, body: string, ttlMs = 24 * 60 * 60 * 1000) {
    if (tencentCache.size >= 2000) tencentCache.delete(tencentCache.keys().next().value!);
    tencentCache.set(key, { body, expiresAt: Date.now() + ttlMs });
  }

  function buildTencentWsUrl(apiPath: string, params: Record<string, string>) {
    const key = tencentKey();
    if (!key) throw fail(503, '服务端未配置腾讯地图密钥。');
    const all: Record<string, string> = { ...params, key };
    const sortedKeys = Object.keys(all).sort();
    const rawQuery = sortedKeys.map(k => `${k}=${all[k]}`).join('&');
    const encodedQuery = sortedKeys.map(k => `${k}=${encodeURIComponent(all[k])}`).join('&');
    const sk = tencentSk();
    const sigPart = sk
      ? `&sig=${createHash('md5').update(`${apiPath}?${rawQuery}${sk}`).digest('hex')}`
      : '';
    return `https://apis.map.qq.com${apiPath}?${encodedQuery}${sigPart}`;
  }

  function decodeTencentPolyline(raw: unknown): [number, number][] {
    if (!Array.isArray(raw) || raw.length < 2) return [];
    const coors = raw.map(Number);
    for (let i = 2; i < coors.length; i++) {
      coors[i] = coors[i - 2] + coors[i] / 1_000_000;
    }
    const pts: [number, number][] = [];
    for (let i = 0; i + 1 < coors.length; i += 2) {
      const lat = coors[i];
      const lng = coors[i + 1];
      if (Number.isFinite(lng) && Number.isFinite(lat)) pts.push([lng, lat]);
    }
    return pts;
  }

  router.get('/map/tencent-config', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ key: tencentKey() || null });
  });

  router.get('/map/tencent/driving', async (req, res, next) => {
    try {
      res.set('Cache-Control', 'no-store');
      guardTencentProxy(req, 90);
      const from = typeof req.query.from === 'string' ? req.query.from.trim() : '';
      const to = typeof req.query.to === 'string' ? req.query.to.trim() : '';
      const waypoints = typeof req.query.waypoints === 'string' ? req.query.waypoints.trim() : '';
      const policy = typeof req.query.policy === 'string' ? req.query.policy.trim() : '';
      if (!from || !to) throw fail(400, '缺少起终点坐标。');
      const params: Record<string, string> = { from, to };
      if (waypoints) params.waypoints = waypoints;
      if (policy) params.policy = policy;
      const upstream = buildTencentWsUrl('/ws/direction/v1/driving/', params);
      const response = await fetch(upstream, { signal: AbortSignal.timeout(8000) });
      const data = await response.json().catch(() => null) as any;
      if (!response.ok || !data || data.status !== 0) {
        throw fail(502, data?.message || `腾讯地图驾车规划异常（HTTP ${response.status}）。`);
      }
      const route = data?.result?.routes?.[0];
      const coords = decodeTencentPolyline(route?.polyline);
      res.json({
        coords,
        distance: Number(route?.distance ?? 0),
        duration: Number(route?.duration ?? 0) * 60,
      });
    } catch (error) {
      next(error);
    }
  });

  router.get('/map/tencent/walking', async (req, res, next) => {
    try {
      res.set('Cache-Control', 'no-store');
      guardTencentProxy(req, 60);
      const from = typeof req.query.from === 'string' ? req.query.from.trim() : '';
      const to = typeof req.query.to === 'string' ? req.query.to.trim() : '';
      if (!from || !to) throw fail(400, '缺少起终点坐标。');
      const upstream = buildTencentWsUrl('/ws/direction/v1/walking/', { from, to });
      const response = await fetch(upstream, { signal: AbortSignal.timeout(8000) });
      const data = await response.json().catch(() => null) as any;
      if (!response.ok || !data || data.status !== 0) {
        throw fail(502, data?.message || `腾讯地图步行规划异常（HTTP ${response.status}）。`);
      }
      const route = data?.result?.routes?.[0];
      const coords = decodeTencentPolyline(route?.polyline);
      res.json({
        coords,
        distance: Number(route?.distance ?? 0),
        duration: Number(route?.duration ?? 0) * 60,
      });
    } catch (error) {
      next(error);
    }
  });

  router.get('/map/tencent/geocoder', async (req, res, next) => {
    try {
      res.set('Cache-Control', 'no-store');
      guardTencentProxy(req, 30);
      const location = typeof req.query.location === 'string' ? req.query.location.trim() : '';
      if (!location) throw fail(400, '缺少坐标参数。');
      const cacheKey = `geo:${location.split(',').map(n => Number(n).toFixed(4)).join(',')}`;
      const cached = readCache(cacheKey);
      if (cached) {
        res.type('application/json').send(cached);
        return;
      }
      const upstream = buildTencentWsUrl('/ws/geocoder/v1/', { location, get_poi: '0' });
      const response = await fetch(upstream, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw fail(502, '腾讯地图逆地理编码服务暂时不可用。');
      const body = await response.text();
      writeCache(cacheKey, body);
      res.type('application/json').send(body);
    } catch (error) {
      next(error);
    }
  });

  router.get('/map/tencent/district', async (req, res, next) => {
    try {
      res.set('Cache-Control', 'no-store');
      guardTencentProxy(req, 30);
      const keyword = typeof req.query.keyword === 'string' ? req.query.keyword.trim() : '';
      if (!keyword) throw fail(400, '缺少行政区关键词。');
      const cacheKey = `dist:${keyword}`;
      const cached = readCache(cacheKey);
      if (cached) {
        res.type('application/json').send(cached);
        return;
      }
      const upstream = buildTencentWsUrl('/ws/district/v1/search', { keyword, get_polygon: '2' });
      const response = await fetch(upstream, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw fail(502, '腾讯地图行政区划服务暂时不可用。');
      const body = await response.text();
      writeCache(cacheKey, body);
      res.type('application/json').send(body);
    } catch (error) {
      next(error);
    }
  });

  const serverPlanner = new ServerBusPlanner(root);
  const plannerRateMap = new Map<string, { count: number; resetAt: number }>();

  router.post('/planner/route', async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    try {
      const ip = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '').split(',')[0].trim() || 'unknown';
      const now = Date.now();
      const bucket = plannerRateMap.get(ip);
      if (!bucket || now >= bucket.resetAt) {
        plannerRateMap.set(ip, { count: 1, resetAt: now + 60_000 });
        if (plannerRateMap.size > 2000) plannerRateMap.clear();
      } else {
        bucket.count += 1;
        if (bucket.count > 20) throw fail(429, '路径规划请求过于频繁，请稍后再试。');
      }
      const parsePoint = (raw: any, label: string) => {
        const lng = Number(raw?.location?.[0]);
        const lat = Number(raw?.location?.[1]);
        if (!Number.isFinite(lng) || !Number.isFinite(lat) || lng < 70 || lng > 140 || lat < 0 || lat > 60) {
          throw fail(400, `${label}坐标无效。`);
        }
        return {
          city: String(raw?.city ?? '').trim().slice(0, 60),
          name: String(raw?.name ?? '').trim().slice(0, 80) || label,
          location: [lng, lat] as [number, number],
        };
      };
      const from = parsePoint(req.body?.from, '起点');
      const to = parsePoint(req.body?.to, '终点');
      const allowLongBridge = req.body?.allowLongBridge === true;
      const maxWalk = allowLongBridge ? 2_000_000 : 100_000;
      const rawWalk = Number(req.body?.walkingLimit);
      const walkingLimit = Number.isFinite(rawWalk) ? Math.max(500, Math.min(maxWalk, Math.round(rawWalk))) : 2_000;
      const excluded = Array.isArray(req.body?.excluded)
        ? req.body.excluded.filter((item: unknown): item is string => typeof item === 'string' && item.trim().length > 0).slice(0, 20)
        : [];
      const result = await serverPlanner.plan(from, to, walkingLimit, excluded, allowLongBridge);
      res.json(result);
    } catch (error) {
      next(error);
    }
  });
}
