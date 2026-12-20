import type { Router } from 'express';
import { directionConflict, restoreDirection } from '../../utils/routeDirectionGuard';
import { compareLine, lineHash } from '../routeEditBaseline';
import { fail } from './auth';
import type { RouteEditContext } from './context';

export function mountDirectionCorrection(router: Router, ctx: RouteEditContext) {
  const { route, orderFor, mayReview, baseline, one, readRole, db, poolFor } = ctx;
  router.put('/orders/:id/items/:item/direction', route(async (req, res, user, role) => {
    const order = orderFor(req.params.id);
    if (!mayReview(order, user, role)) throw fail(403, '无权审核此提交。');
    const itemId = String(req.params.item);
    const item = one("SELECT target,line,before FROM edit_items WHERE order_id=? AND item_id=? AND kind='modified'", order.id, itemId);
    if (!item?.target) throw fail(409, '仅支持修正已有线路。');
    const catalog = await baseline.get(order.city);
    const entry = catalog.byTarget.get(item.target);
    if (!entry || catalog.revision !== req.body?.revision) throw fail(409, '请刷新审核页。');
    const original = (await catalog.readPart(entry.part)).lines[entry.index];
    const proposed = JSON.parse(item.line);
    if (lineHash(original) !== item.before || !directionConflict(original, proposed))
      throw fail(409, '基准已变更或方向不明确，请人工核实。');
    const corrected = restoreDirection(proposed);
    const delta = compareLine(original, corrected, item.target);
    if (delta.kind === 'unchanged') throw fail(409, '修正后没有其他修改，请退回该提交。');
    const fresh = orderFor(order.id);
    if (!mayReview(fresh, user, readRole(user.id))) throw fail(403, '审核权限已变更。');
    const pool = poolFor(order.city, item.target);
    if (fresh.state !== 'pending' || pool?.row.order_id !== order.id || pool.row.item_id !== itemId ||
      pool.hash !== lineHash(proposed)) throw fail(409, '待审内容已变更，请刷新。');
    const line = JSON.stringify(corrected);
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(`CREATE TABLE IF NOT EXISTS edit_direction_fixes (
        order_id TEXT, item_id TEXT, reviewer TEXT, corrected_at INTEGER, original_line TEXT,
        PRIMARY KEY (order_id,item_id))`);
      db.prepare('INSERT INTO edit_direction_fixes VALUES (?,?,?,?,?)').run(order.id,itemId,user.id,Date.now(),item.line);
      const result = db.prepare('UPDATE edit_items SET line=?,fields=? WHERE order_id=? AND item_id=? AND line=?')
        .run(line,JSON.stringify(delta.fields),order.id,itemId,item.line);
      if (!result.changes) throw fail(409, '待审内容已变更，请刷新。');
      db.prepare('UPDATE edit_pool SET line=? WHERE order_id=? AND item_id=?').run(line,order.id,itemId);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    res.json({ ok: true });
  }));
}
