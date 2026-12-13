import type { Router } from 'express';
import { createHmac } from 'node:crypto';
import { amapKeyFormat, isAmapKeyKind } from '../amapKeyStore';
import { ServerBusPlanner } from '../serverBusPlanner';
import { fail, idPattern, secureEqual } from './auth';
import type { RouteEditContext } from './context';

// The SDK sends the public Web key. Only the server supplies its security code.
const mapPaths = new Set([
  '/v3/geocode/regeo',
  '/v3/geocode/geo',
  '/v3/config/district',
  '/v3/direction/driving',
  '/v3/direction/walking',
  '/v5/direction/driving',
  '/v5/direction/walking',
  '/v3/place/text',
  '/v3/place/around',
  '/v3/place/polygon',
  '/v3/place/detail',
  '/v3/assistant/inputtips',
  '/v3/bus/linename',
  '/v3/bus/stopname',
  '/v4/map/styles',
]);

export function mountMapConfigRoutes(router: Router, ctx: RouteEditContext) {
  const { root, env, origin, amapKeys, isManager, route } = ctx;

  router.get('/map/config', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ key: amapKeys.active('web')?.apiKey ?? null });
  });

  router.use('/map/_AMapService', async (req, res, next) => {
    try {
      res.set('Cache-Control', 'no-store');
      if (req.method !== 'GET' || !mapPaths.has(req.path)) throw fail(404, '地图服务接口不存在。');
      const referrer = req.get('Referer');
      if (req.get('Sec-Fetch-Site') !== 'same-origin' && (!referrer || !referrer.startsWith(origin + '/'))) {
        throw fail(403, '地图服务来源无效。');
      }
      const active = amapKeys.active('web');
      const params = new URL(req.originalUrl, origin).searchParams;
      if (!active || params.get('key') !== active.apiKey) throw fail(403, '地图配置已更新，请刷新页面。');
      const upstream = new URL(
        req.path,
        req.path === '/v4/map/styles' ? 'https://webapi.amap.com' : 'https://restapi.amap.com',
      );
      upstream.search = params.toString();
      upstream.searchParams.set('jscode', active.securityCode);
      let response: globalThis.Response;
      try {
        response = await fetch(upstream, {
          headers: { Referer: origin + '/' },
          redirect: 'error',
          signal: AbortSignal.timeout(8000),
        });
      } catch {
        throw fail(502, '高德地图服务暂时不可用。');
      }
      if (!response.ok) throw fail(502, '高德地图服务暂时不可用。');
      const contentType = response.headers.get('Content-Type');
      if (contentType) res.set('Content-Type', contentType);
      res.send(await response.text());
    } catch (error) {
      next(error);
    }
  });

  router.get('/internal/amap-service-key', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const secret = env.CITY_UPDATE_AMAP_CONFIG_SECRET || '';
    const timestamp = req.get('X-Busline-Timestamp') ?? '';
    const signature = req.get('X-City-Signature') ?? '';
    if (
      secret.length < 32
      || !/^\d{13}$/.test(timestamp)
      || Math.abs(Date.now() - Number(timestamp)) > 60_000
      || !secureEqual(signature, createHmac('sha256', secret).update('amap-service-key:' + timestamp).digest('hex'))
    ) {
      res.status(401).json({ error: '采集任务认证失败。' });
      return;
    }
    res.json({ key: amapKeys.active('service')?.apiKey ?? null });
  });

  router.get('/admin/amap-keys', route((req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    res.json({ keys: amapKeys.list() });
  }));

  router.post('/admin/amap-keys', route((req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    const { kind, label, key, securityCode } = req.body ?? {};
    if (
      !isAmapKeyKind(kind)
      || typeof label !== 'string'
      || !label.trim()
      || label.trim().length > 50
      || typeof key !== 'string'
      || !amapKeyFormat.test(key.trim())
      || (kind === 'web' && (typeof securityCode !== 'string' || !amapKeyFormat.test(securityCode.trim())))
    ) {
      throw fail(400, '请检查名称、Key 和 Web 端安全密钥格式。');
    }
    if (!amapKeys.add(kind, label.trim(), key.trim(), kind === 'web' ? securityCode.trim() : '')) {
      throw fail(409, '此类型下已添加这个 Key。');
    }
    res.status(201).json({ keys: amapKeys.list() });
  }));

  router.put('/admin/amap-keys/active', route((req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    const { kind, id } = req.body ?? {};
    if (!isAmapKeyKind(kind) || (id !== null && (typeof id !== 'string' || !idPattern.test(id)))) {
      throw fail(400, '请选择要切换的 Key。');
    }
    if (!amapKeys.activate(kind, id)) throw fail(404, '此类型下找不到该 Key。');
    res.json({ keys: amapKeys.list() });
  }));

  router.delete('/admin/amap-keys/:id', route((req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    if (!amapKeys.remove(String(req.params.id))) throw fail(409, '请先切换到其他 Key，再移除当前 Key。');
    res.json({ keys: amapKeys.list() });
  }));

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
