import { inferBusCategory } from '../../utils/autoRouteTags';
import type { Router } from 'express';
import { contestRouteEndpoints } from '../../utils/contestRouteName';
import { orientPublishedRoute } from '../../utils/routeDirectionOrder';
import { stopNameKey } from '../../utils/stopIdentity';
import { cityKey, fail } from './auth';
import type { RouteEditContext } from './context';

export function mountSearchRoutes(router: Router, ctx: RouteEditContext) {
  const { searchService, baseline } = ctx;

  router.get('/search', (req, res, next) => {
    res.set('Cache-Control', 'public, max-age=30');
    try {
      const q = String(req.query.q ?? '').trim().slice(0, 80);
      if (!q) {
        res.json({ results: [], scope: req.query.scope === 'all' ? 'all' : 'city' });
        return;
      }
      const city = typeof req.query.city === 'string' ? req.query.city.trim().slice(0, 40) : '';
      const scope = req.query.scope === 'all' ? 'all' : 'city';
      const type = req.query.type === 'busstop' ? 'busstop' : undefined;
      const lng = req.query.lng !== undefined ? Number(req.query.lng) : undefined;
      const lat = req.query.lat !== undefined ? Number(req.query.lat) : undefined;
      res.json(searchService.search({ q, city, scope, type, lng, lat }));
    } catch (error) {
      next(error);
    }
  });

  // Old packs have no category bits. Only send exceptions to the name heuristic.
  router.get('/search/categories', (req, res, next) => {
    try {
      const rows = searchService.categoryOverrides(cityKey(req.query.city));
      res.set('Cache-Control', 'public, max-age=120').json(rows
        .filter(row => row.id && row.category !== (inferBusCategory(row.name) ?? '城市城乡公交'))
        .map(row => [row.id, row.category]));
    } catch (error) { next(error); }
  });

  router.get('/search/directions', async (req, res, next) => {
    try {
      const city = cityKey(req.query.city);
      const name = typeof req.query.name === 'string' ? req.query.name.trim() : '';
      if (!name || name.length > 200) throw fail(400, '缺少线路名称。');
      const indexed = searchService.getDirections(city, name);
      const directions = indexed.length ? indexed : await baseline.directions(city, name);
      res.set('Cache-Control', 'public, max-age=60').json({
        directions: directions.map(direction => {
          const named = contestRouteEndpoints(direction.name);
          if (
            !named
            || stopNameKey(named.start) !== stopNameKey(direction.endStop ?? '')
            || stopNameKey(named.end) !== stopNameKey(direction.startStop ?? '')
          ) {
            return direction;
          }
          return { ...direction, startStop: direction.endStop, endStop: direction.startStop };
        }),
      });
    } catch (error) {
      next(error);
    }
  });

  router.get('/search/line', async (req, res, next) => {
    res.set('Cache-Control', 'public, max-age=60');
    try {
      const city = cityKey(req.query.city);
      const id = String(req.query.id ?? '').trim().slice(0, 120);
      const name = String(req.query.name ?? '').trim().slice(0, 200);
      if (!id && !name) throw fail(400, '缺少线路标识。');
      let line = await searchService.getLineDetail(city, id, name);
      if (!line && name) {
        const catalog = await baseline.get(city, { needHashes: false }).catch(error => {
          if (error.code !== 'ENOENT') throw error;
          return null;
        });
        if (catalog) line = (await baseline.publishedDirection(catalog, id, name))?.line ?? null;
      }
      if (!line) throw fail(404, '未找到该线路。');
      res.json({ line: orientPublishedRoute(line) });
    } catch (error) {
      next(error);
    }
  });
}
