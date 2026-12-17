import type { Request, Response, Router } from 'express';
import { isMaintenanceKey, maintenanceNames } from '../../maintenance';
import type { RouteEditContext } from './context';
import { cookie, fail } from './auth';

export function mountMaintenance(router: Router, { db, route, isManager, identify }: RouteEditContext) {
  db.exec('CREATE TABLE IF NOT EXISTS maintenance_flags (feature TEXT PRIMARY KEY)');
  const list = db.prepare('SELECT feature FROM maintenance_flags ORDER BY feature');
  const state = () => ({ closed: list.all().map(row => row.feature).filter(isMaintenanceKey) });
  async function manager(req: Request, res: Response) {
    if (!cookie(req, '__Host-busline_route_admin')) return false;
    try { return isManager(req, await identify(req, res)); }
    catch { return false; }
  }
  router.get('/maintenance', async (req, res) => {
    const flags = state();
    const bypass = flags.closed.length > 0 && await manager(req, res);
    res.set('Cache-Control', 'private, no-store').vary('Cookie').json({ ...flags, bypass });
  });
  router.post('/admin/maintenance', route((req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    const { feature, closed } = req.body ?? {};
    if (!isMaintenanceKey(feature) || typeof closed !== 'boolean') throw fail(400, '维护设置无效。');
    db.prepare(closed ? 'INSERT OR IGNORE INTO maintenance_flags(feature) VALUES (?)'
      : 'DELETE FROM maintenance_flags WHERE feature = ?').run(feature);
    res.json(state());
  }));

  // Previously opened editors may still attempt a write between status checks.
  const editClosed = db.prepare("SELECT 1 FROM maintenance_flags WHERE feature = 'edit'");
  router.use(['/orders', '/station-rename', '/reviewer-contribution'], async (req, res, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && editClosed.get() && !await manager(req, res)) {
      res.status(503).json({ error: maintenanceNames.edit + ' 当前正在维护，请稍后访问。', maintenance: 'edit' });
      return;
    }
    next();
  });
}
