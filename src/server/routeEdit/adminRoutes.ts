import { visitRegions } from './visitRegions';
import express, { type Router } from 'express';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import {
  clearCityHistorySnapshots,
  deleteCitySnapshot,
  getCitySnapshotDetail,
  listCitySnapshots,
  restoreCitySnapshot,
} from '../citySnapshots';
import { cityKey, cleanReason, fail, idPattern, secureEqual, type DirectoryUser, type Row } from './auth';
import type { RouteEditContext } from './context';

export function mountAdminRoutes(router: Router, ctx: RouteEditContext) {
  const {
    root,
    env,
    readDirectory,
    readPublicationStatus,
    triggerSnapshotPublish,
    owners,
    db,
    notifications,
    one,
    isBanned,
    readRole,
    shownOrder,
    sign,
    adminConfigured,
    isManager,
    route,
    ratingRouteKey,
    round1,
    beijingDay,
    isPrivateIp,
    purgeOldVisitLogs,
    lookupIpLocation,
  } = ctx;

  router.post(
    '/admin/city-replacement',
    route((req, _res, user, _role, next) => {
      if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
      next();
    }),
    express.raw({ type: 'application/octet-stream', limit: '512mb', inflate: false }),
    route((req, res, user) => {
      if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
      const city = cityKey(req.query.city);
      const crs = String(req.query.crs ?? '');
      const format = req.query.format === 'dataset-gz' ? 'dataset-gz' : 'bundle';
      if (!['wgs84', 'gcj02', 'bd09'].includes(crs) || !Buffer.isBuffer(req.body) || !req.body.length) {
        throw fail(400, '请选择坐标系和有效的 Bundle 文件。');
      }
      if (format === 'dataset-gz' && (req.body.length < 2 || req.body[0] !== 0x1f || req.body[1] !== 0x8b)) {
        throw fail(400, '压缩数据包格式无效，请重新选择文件。');
      }
      const id = randomUUID();
      const now = Date.now();
      db.exec('BEGIN IMMEDIATE');
      try {
        if (one("SELECT 1 FROM edit_orders WHERE mode='replace' AND state='approved' AND city=?", city)) {
          throw fail(409, '这个城市已有整城覆盖正在发布。');
        }
        db.prepare("INSERT INTO edit_orders(id,author,city,mode,revision,state,created,updated,reviewer,decision) VALUES(?,?,?,'replace','','approved',?,?,?,'整城 Bundle 覆盖')")
          .run(id, user.id, city, now, now, user.id);
        db.prepare('INSERT INTO edit_submission_details(order_id,author_name,manager_only,reviewer_name,publish_requested) VALUES(?,?,1,?,?)')
          .run(id, user.nickname, user.nickname, now);
        db.prepare('INSERT INTO edit_city_replacements(order_id,crs,bundle) VALUES(?,?,?)')
          .run(id, format === 'dataset-gz' ? 'dataset-gz' : crs, req.body);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      res.status(202).json({ id });
    }),
  );

  router.get('/admin/server-status', route(async (req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    if (!readPublicationStatus) throw fail(503, '当前服务器没有提供发布进度。');
    const status = await readPublicationStatus();
    const queued = one("SELECT count(*) AS count FROM edit_orders WHERE state='approved'")?.count ?? 0;
    const lastPublished = one("SELECT city, updated FROM edit_orders WHERE state='published' ORDER BY updated DESC LIMIT 1");
    res.json({ ...status, queued, lastPublished });
  }));

  router.get('/admin/applications', route((req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    res.json({
      applications: db.prepare(`SELECT a.*,u.nickname FROM reviewer_applications a JOIN edit_users u ON a.author=u.id
        WHERE a.status='pending' ORDER BY a.created LIMIT 100`).all(),
    });
  }));

  router.post('/admin/applications/:id', route((req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    const status = req.body?.decision;
    if (status !== 'approved' && status !== 'rejected') throw fail(400, '请输入有效的审核结果。');
    const reason = cleanReason(req.body?.reason ?? '');
    if (status === 'rejected' && !reason) throw fail(400, '请填写驳回理由。');
    const application = one("SELECT author,city FROM reviewer_applications WHERE id=? AND status='pending'", String(req.params.id));
    if (!application) throw fail(409, '该申请已经处理。');
    db.exec('BEGIN IMMEDIATE');
    try {
      if (status === 'approved') {
        const role = readRole(application.author);
        if (role.suspended || isBanned(application.author)) throw fail(409, '该账号当前无法获得审核权限。');
        db.prepare('UPDATE edit_users SET admin=1,cities=? WHERE id=?')
          .run(JSON.stringify([...new Set([...role.cities, application.city])]), application.author);
      }
      const result = db.prepare("UPDATE reviewer_applications SET status=? WHERE id=? AND status='pending'")
        .run(status, String(req.params.id));
      if (!result.changes) throw fail(409, '该申请已经处理。');
      notifications.send(application.author, status === 'approved' ? 'reviewer_approved' : 'reviewer_rejected', {
        city: application.city,
        reference: String(req.params.id),
        reason: status === 'rejected' ? reason : '',
        sender: user.id,
      });
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    res.json({ status });
  }));

  router.get('/admin/feedback', route(async (req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    const limit = Math.max(10, Math.min(100, Number(req.query.limit) || 30));
    const page = Math.max(1, Number(req.query.page) || 1);
    const q = String(req.query.q ?? '').trim().slice(0, 80);
    const where = q ? 'WHERE ip LIKE ? OR location LIKE ? OR content LIKE ?' : '';
    const params = q ? [`%${q}%`, `%${q}%`, `%${q}%`] : [];
    const total = Number(one(`SELECT count(*) AS count FROM site_feedback ${where}`, ...params)?.count ?? 0);
    const stats = one('SELECT count(*) AS totalAll, count(DISTINCT ip) AS uniqueIps FROM site_feedback');
    const lastPage = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, lastPage);
    const rows = db.prepare(
      `SELECT id, ip, location, content, created_at AS createdAt FROM site_feedback ${where} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
    ).all(...params, limit, (safePage - 1) * limit) as {
      id: number;
      ip: string;
      location: string;
      content: string;
      createdAt: number;
    }[];
    const missingIps = [...new Set(rows.filter(r => !r.location && !isPrivateIp(r.ip)).map(r => r.ip))].slice(0, 10);
    if (missingIps.length) {
      const resolved = new Map<string, string>();
      await Promise.all(missingIps.map(async ip => {
        const loc = await lookupIpLocation(ip);
        if (loc) resolved.set(ip, loc);
      }));
      for (const row of rows) {
        if (!row.location && resolved.has(row.ip)) row.location = resolved.get(row.ip)!;
      }
    }
    res.json({
      total,
      totalAll: Number(stats?.totalAll ?? 0),
      uniqueIps: Number(stats?.uniqueIps ?? 0),
      page: safePage,
      lastPage,
      items: rows,
    });
  }));

  router.delete('/admin/feedback/:id', route((req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw fail(400, '反馈 ID 无效。');
    const result = db.prepare('DELETE FROM site_feedback WHERE id = ?').run(id);
    res.json({ deleted: Number(result.changes) });
  }));

  router.delete('/admin/feedback', route((req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    if (req.body?.clearAll === true) {
      const result = db.prepare('DELETE FROM site_feedback').run();
      res.json({ deleted: Number(result.changes) });
      return;
    }
    const ids = Array.isArray(req.body?.ids)
      ? req.body.ids.map(Number).filter((n: number) => Number.isInteger(n) && n > 0)
      : [];
    if (!ids.length) throw fail(400, '请指定要删除的反馈。');
    const placeholders = ids.map(() => '?').join(',');
    const result = db.prepare(`DELETE FROM site_feedback WHERE id IN (${placeholders})`).run(...ids);
    res.json({ deleted: Number(result.changes) });
  }));

  router.get('/admin/visits', route(async (req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    const day = beijingDay(0);
    purgeOldVisitLogs(day);
    const limit = Math.max(10, Math.min(200, Number(req.query.limit) || 100));
    const page = Math.max(1, Number(req.query.page) || 1);
    const q = String(req.query.q ?? '').trim().slice(0, 80);
    const where = q ? 'WHERE day = ? AND (ip LIKE ? OR location LIKE ? OR path LIKE ?)' : 'WHERE day = ?';
    const params = q ? [day, `%${q}%`, `%${q}%`, `%${q}%`] : [day];
    const total = Number(one(`SELECT count(*) AS count FROM site_visit_logs ${where}`, ...params)?.count ?? 0);

    const lastPage = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, lastPage);
    const rows = db.prepare(
      `SELECT id, visited_at AS visitedAt, ip, location, path FROM site_visit_logs ${where} ORDER BY visited_at DESC, id DESC LIMIT ? OFFSET ?`,
    ).all(...params, limit, (safePage - 1) * limit) as {
      id: number;
      visitedAt: number;
      ip: string;
      location: string;
      path: string;
    }[];
    const missingIps = [...new Set(rows.filter(r => !r.location && !isPrivateIp(r.ip)).map(r => r.ip))].slice(0, 10);
    if (missingIps.length) {
      const resolved = new Map<string, string>();
      await Promise.all(missingIps.map(async ip => {
        const loc = await lookupIpLocation(ip, day);
        if (loc) resolved.set(ip, loc);
      }));
      for (const row of rows) {
        if (!row.location && resolved.has(row.ip)) row.location = resolved.get(row.ip)!;
      }
    }
    const regions = visitRegions(db.prepare(
      `SELECT max(location) AS location, count(*) AS views FROM site_visit_logs ${where} GROUP BY ip`,
    ).iterate(...params) as Iterable<{ location: string; views: number }>);
    const uniqueIps = regions.provinces.reduce((sum, row) => sum + row.ips, 0);
    res.json({ day, total, uniqueIps, regions, page: safePage, lastPage, records: rows });
  }));

  router.get('/admin/ratings', route((req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    const limit = Math.max(10, Math.min(200, Number(req.query.limit) || 50));
    const page = Math.max(1, Number(req.query.page) || 1);
    const q = String(req.query.q ?? '').trim().slice(0, 80);
    const cityFilter = String(req.query.city ?? '').trim().slice(0, 40);
    const clauses: string[] = [];
    const params: (string | number)[] = [];
    if (cityFilter) {
      clauses.push('r.city = ?');
      params.push(cityFilter);
    }
    if (q) {
      clauses.push("(r.city LIKE ? OR r.route_key LIKE ? OR r.user_id LIKE ? OR coalesce(u.nickname, '') LIKE ?)");
      params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const total = Number(one(
      `SELECT count(*) AS count FROM route_ratings r LEFT JOIN edit_users u ON u.id = r.user_id ${where}`,
      ...params,
    )?.count ?? 0);
    const summaryRow = one(
      'SELECT count(*) AS totalAll, count(DISTINCT city || char(31) || route_key) AS routeCount, count(DISTINCT user_id) AS userCount FROM route_ratings',
    );
    const lastPage = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, lastPage);
    const rows = db.prepare(`
      SELECT r.city, r.route_key AS routeKey, r.user_id AS userId, coalesce(u.nickname, '') AS nickname,
             r.punctuality, r.headway, r.comfort, r.speed, r.updated_at AS updatedAt
      FROM route_ratings r
      LEFT JOIN edit_users u ON u.id = r.user_id
      ${where}
      ORDER BY r.updated_at DESC, r.city ASC, r.route_key ASC
      LIMIT ? OFFSET ?
    `).all(...params, limit, (safePage - 1) * limit) as {
      city: string;
      routeKey: string;
      userId: string;
      nickname: string;
      punctuality: number;
      headway: number | null;
      comfort: number;
      speed: number;
      updatedAt: number;
    }[];
    const records = rows.map(row => {
      const dims = [row.punctuality, row.headway, row.comfort, row.speed].filter((v): v is number => v != null);
      const overall = dims.length > 0 ? round1((dims.reduce((sum, v) => sum + v, 0) / dims.length) * 2) : 0;
      return {
        ...row,
        overall,
        punctualityScore: round1(row.punctuality * 2),
        headwayScore: row.headway != null ? round1(row.headway * 2) : null,
        comfortScore: round1(row.comfort * 2),
        speedScore: round1(row.speed * 2),
      };
    });
    res.json({
      total,
      totalAll: Number(summaryRow?.totalAll ?? 0),
      routeCount: Number(summaryRow?.routeCount ?? 0),
      userCount: Number(summaryRow?.userCount ?? 0),
      page: safePage,
      lastPage,
      records,
    });
  }));

  router.delete('/admin/ratings', route((req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    const city = cityKey(req.body?.city ?? req.query.city);
    const routeKey = ratingRouteKey(req.body?.routeKey ?? req.body?.route ?? req.query.routeKey ?? req.query.route);
    const userId = String(req.body?.userId ?? req.query.userId ?? '').trim().toLowerCase();
    const allForRoute = req.body?.allForRoute === true || req.query.allForRoute === '1' || req.query.allForRoute === 'true';
    if (userId) {
      const result = db.prepare('DELETE FROM route_ratings WHERE city = ? AND route_key = ? AND user_id = ?')
        .run(city, routeKey, userId);
      return res.json({ deleted: Number(result.changes ?? 0), city, routeKey, userId });
    }
    if (allForRoute) {
      const result = db.prepare('DELETE FROM route_ratings WHERE city = ? AND route_key = ?').run(city, routeKey);
      return res.json({ deleted: Number(result.changes ?? 0), city, routeKey, allForRoute: true });
    }
    throw fail(400, '缺少要删除的用户 ID 或清空线路标识。');
  }));

  router.get('/admin/comments', route((req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    const limit = Math.max(10, Math.min(200, Number(req.query.limit) || 50));
    const page = Math.max(1, Number(req.query.page) || 1);
    const q = String(req.query.q ?? '').trim().slice(0, 80);
    const where = q ? "WHERE (c.city LIKE ? OR c.route_key LIKE ? OR c.content LIKE ? OR c.user_id LIKE ? OR coalesce(u.nickname, '') LIKE ?)" : '';
    const params = q ? [`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`] : [];
    const total = Number(one(
      `SELECT count(*) AS count FROM route_comments c LEFT JOIN edit_users u ON u.id = c.user_id ${where}`,
      ...params,
    )?.count ?? 0);
    const summaryRow = one(
      'SELECT count(*) AS totalAll, count(DISTINCT city || char(31) || route_key) AS routeCount, count(DISTINCT user_id) AS userCount FROM route_comments',
    );
    const lastPage = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, lastPage);
    const rawRecords = db.prepare(`
      SELECT c.id, c.city, c.route_key AS routeKey, c.user_id AS userId, coalesce(u.nickname, '') AS nickname,
             c.content, c.created_at AS createdAt,
             r.punctuality, r.headway, r.comfort, r.speed
      FROM route_comments c
      LEFT JOIN edit_users u ON u.id = c.user_id
      LEFT JOIN route_ratings r ON r.city = c.city AND r.route_key = c.route_key AND r.user_id = c.user_id
      ${where}
      ORDER BY c.created_at DESC, c.id DESC
      LIMIT ? OFFSET ?
    `).all(...params, limit, (safePage - 1) * limit) as {
      id: number;
      city: string;
      routeKey: string;
      userId: string;
      nickname: string;
      content: string;
      createdAt: number;
      punctuality: number | null;
      headway: number | null;
      comfort: number | null;
      speed: number | null;
    }[];
    const records = rawRecords.map(r => {
      let overall: number | null = null;
      if (r.punctuality != null && r.comfort != null && r.speed != null) {
        const dims = [r.punctuality, r.headway, r.comfort, r.speed].filter((v): v is number => v != null);
        overall = round1((dims.reduce((sum, v) => sum + v, 0) / dims.length) * 2);
      }
      return {
        id: r.id,
        city: r.city,
        routeKey: r.routeKey,
        userId: r.userId,
        nickname: r.nickname,
        content: r.content,
        createdAt: r.createdAt,
        overall,
      };
    });
    res.json({
      total,
      totalAll: Number(summaryRow?.totalAll ?? 0),
      routeCount: Number(summaryRow?.routeCount ?? 0),
      userCount: Number(summaryRow?.userCount ?? 0),
      page: safePage,
      lastPage,
      records,
    });
  }));

  router.delete('/admin/comments/:id', route((req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw fail(400, '评论 ID 无效。');
    const result = db.prepare('DELETE FROM route_comments WHERE id = ?').run(id);
    res.json({ deleted: Number(result.changes ?? 0), id });
  }));

  router.delete('/admin/comments', route((req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    const city = cityKey(req.body?.city ?? req.query.city);
    const routeKey = ratingRouteKey(req.body?.routeKey ?? req.body?.route ?? req.query.routeKey ?? req.query.route);
    const allForRoute = req.body?.allForRoute === true || req.query.allForRoute === '1' || req.query.allForRoute === 'true';
    if (!allForRoute) throw fail(400, '缺少清空线路标识。');
    const result = db.prepare('DELETE FROM route_comments WHERE city = ? AND route_key = ?').run(city, routeKey);
    res.json({ deleted: Number(result.changes ?? 0), city, routeKey, allForRoute: true });
  }));

  const snapshotsRepo = join(root, 'snapshots');
  const assertNotPublishing = async () => {
    if (!readPublicationStatus) return;
    const status = await readPublicationStatus().catch(() => null);
    if (status && (status.phase === 'preparing' || status.phase === 'publishing')) {
      throw fail(409, `服务器正在发布 ${status.cities.join('、') || '城市数据'}，请稍后再试。`);
    }
  };

  router.get('/admin/snapshots', route((req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    const q = String(req.query.q ?? '').trim().slice(0, 80);
    const onlyHistory = req.query.onlyHistory === '1' || req.query.onlyHistory === 'true';
    const cities = listCitySnapshots(snapshotsRepo, q, onlyHistory);
    res.json({ cities });
  }));

  router.get('/admin/snapshots/:city', route((req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    const detail = getCitySnapshotDetail(snapshotsRepo, String(req.params.city || ''));
    if (!detail) throw fail(404, '找不到该城市快照目录。');
    res.json(detail);
  }));

  router.post('/admin/snapshots/:city/restore', route(async (req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    await assertNotPublishing();
    const snapshotId = String(req.body?.snapshotId ?? '').trim();
    if (!snapshotId) throw fail(400, '缺少快照 ID。');
    const restored = restoreCitySnapshot(snapshotsRepo, String(req.params.city || ''), snapshotId);
    if (triggerSnapshotPublish) await triggerSnapshotPublish(restored.city);
    const detail = getCitySnapshotDetail(snapshotsRepo, restored.cityKey);
    res.json({ restored, publishing: Boolean(triggerSnapshotPublish), detail });
  }));

  router.delete('/admin/snapshots/:city/:snapshotId', route(async (req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    await assertNotPublishing();
    const result = deleteCitySnapshot(snapshotsRepo, String(req.params.city || ''), String(req.params.snapshotId || ''));
    const detail = getCitySnapshotDetail(snapshotsRepo, result.cityKey);
    res.json({ ...result, detail });
  }));

  router.delete('/admin/snapshots/:city', route(async (req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    await assertNotPublishing();
    const result = clearCityHistorySnapshots(snapshotsRepo, String(req.params.city || ''));
    const detail = getCitySnapshotDetail(snapshotsRepo, result.cityKey);
    res.json({ ...result, detail });
  }));

  router.get('/admin/analytics', route((req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    const todayDay = beijingDay(0);
    const yesterdayDay = beijingDay(-1);
    const day7 = beijingDay(-6);
    const day30 = beijingDay(-29);
    const day14 = beijingDay(-13);

    const dayRow = (day: string) => {
      const row = one('SELECT pv, uv FROM site_daily_stats WHERE day = ?', day);
      return { day, pv: Number(row?.pv ?? 0), uv: Number(row?.uv ?? 0) };
    };
    const rangeStats = (sinceDay?: string) => {
      if (sinceDay) {
        const pv = Number(one('SELECT coalesce(sum(pv), 0) AS pv FROM site_daily_stats WHERE day >= ?', sinceDay)?.pv ?? 0);
        const uv = Number(one('SELECT count(DISTINCT visitor_hash) AS uv FROM site_daily_visitors WHERE day >= ?', sinceDay)?.uv ?? 0);
        return { pv, uv };
      }
      const pv = Number(one('SELECT coalesce(sum(pv), 0) AS pv FROM site_daily_stats')?.pv ?? 0);
      const uv = Number(one('SELECT count(DISTINCT visitor_hash) AS uv FROM site_daily_visitors')?.uv ?? 0);
      return { pv, uv };
    };
    const rawDaily = db.prepare('SELECT day, pv, uv FROM site_daily_stats WHERE day >= ? ORDER BY day ASC')
      .all(day14) as { day: string; pv: number; uv: number }[];
    const dailyMap = new Map(rawDaily.map(r => [r.day, { day: r.day, pv: Number(r.pv), uv: Number(r.uv) }]));
    const daily = Array.from({ length: 14 }, (_, i) => {
      const d = beijingDay(i - 13);
      return dailyMap.get(d) ?? { day: d, pv: 0, uv: 0 };
    });

    res.json({
      today: dayRow(todayDay),
      yesterday: dayRow(yesterdayDay),
      last7d: rangeStats(day7),
      last30d: rangeStats(day30),
      total: rangeStats(),
      daily,
    });
  }));

  router.get('/admin/orders', route((req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    const state = ['pending', 'approved', 'rejected', 'published', 'conflict'].includes(String(req.query.state))
      ? String(req.query.state)
      : '';
    const city = req.query.city ? cityKey(req.query.city) : '';
    const offset = Math.max(0, Number.parseInt(String(req.query.offset), 10) || 0);
    const orders = db.prepare(`SELECT o.*,(SELECT count(*) FROM edit_items WHERE order_id=o.id) AS count FROM edit_orders o
      WHERE state!='draft' AND (?='' OR state=?) AND (?='' OR city=?)
      ORDER BY updated DESC,id DESC LIMIT 51 OFFSET ?`).all(state, state, city, city, offset);
    res.json({ orders: orders.slice(0, 50).map(shownOrder), hasMore: orders.length > 50 });
  }));

  router.post('/admin/session', route((req, res, user) => {
    if (!owners.has(user.id)) throw fail(403, '此账号无后台管理权限。');
    if (!adminConfigured()) throw fail(503, '后台密钥尚未配置。');
    const now = Date.now();
    const row = one('SELECT attempts,expires FROM edit_admin_attempts WHERE id=?', user.id);
    const attempts = row && row.expires > now ? row.attempts : 0;
    if (attempts >= 5) throw fail(429, '尝试过多，请 15 分钟后重试。');
    if (typeof req.body?.key !== 'string' || !secureEqual(req.body.key, env.ROUTE_ADMIN_KEY!)) {
      db.prepare('INSERT OR REPLACE INTO edit_admin_attempts VALUES(?,?,?)')
        .run(user.id, attempts + 1, attempts ? row!.expires : now + 900000);
      throw fail(401, '管理员密钥不正确。');
    }
    db.prepare('DELETE FROM edit_admin_attempts WHERE id=?').run(user.id);
    const until = now + 3600000;
    res.cookie('__Host-busline_route_admin', until + '.' + sign(user.id, until), {
      secure: true,
      httpOnly: true,
      sameSite: 'strict',
      path: '/',
      maxAge: 3600000,
    });
    res.json({ unlocked: true });
  }));

  router.get('/admin/users', route(async (req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    const search = String(req.query.q ?? '').slice(0, 80).trim().toLowerCase();
    const accountRows = await readDirectory?.();
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    const local = db.prepare(`SELECT u.id,u.nickname,u.admin,u.cities,u.suspended,b.user_id IS NOT NULL AS banned
      FROM edit_users u LEFT JOIN account_bans b ON b.user_id=u.id`).all() as Row[];
    const localById = new Map(local.map(row => [row.id, row]));
    const accounts: DirectoryUser[] = accountRows ?? local.map(row => ({ id: row.id, nickname: row.nickname }));
    const users = accounts.map(account => {
      const row = localById.get(account.id);
      return {
        ...account,
        nickname: row?.nickname || account.nickname,
        admin: row?.admin === 1,
        banned: !owners.has(account.id) && row?.banned === 1,
        suspended: !owners.has(account.id) && row?.suspended === 1,
        cities: JSON.parse(row?.cities ?? '[]') as string[],
        owner: owners.has(account.id),
      };
    });
    const reviewers = users.filter(row => row.owner || (row.admin && !row.suspended && !row.banned && row.cities.length > 0)).length;
    const suspended = users.filter(row => row.suspended).length;
    const pending = Number(one("SELECT count(*) AS total FROM edit_orders WHERE state='pending'")?.total ?? 0);
    const waitingPublication = Number(one("SELECT count(*) AS total FROM edit_orders WHERE state='approved'")?.total ?? 0);
    const filter = req.query.filter;
    const filtered = users.filter(row =>
      (row.id.includes(search) || row.nickname.toLowerCase().includes(search) || row.cities.some(city => city.toLowerCase().includes(search)))
      && (filter === 'reviewers'
        ? row.owner || (row.admin && !row.suspended && !row.banned && row.cities.length > 0)
        : filter === 'banned'
          ? row.banned
          : filter !== 'suspended' || row.suspended),
    );
    filtered.sort((a, b) => Number(b.owner) - Number(a.owner) || a.nickname.localeCompare(b.nickname, 'zh-CN') || a.id.localeCompare(b.id));
    const lastPage = Math.max(1, Math.ceil(filtered.length / 20));
    const page = Math.max(1, Math.min(lastPage, Number.parseInt(String(req.query.page ?? ''), 10) || 1));
    res.json({
      users: filtered.slice((page - 1) * 20, page * 20),
      page,
      lastPage,
      matches: filtered.length,
      directory: Boolean(accountRows),
      summary: { total: users.length, reviewers, suspended, pending, waitingPublication },
    });
  }));

  router.post('/admin/users/:id/moderation', route(async (req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    const id = String(req.params.id).toLowerCase();
    const action = req.body?.action;
    if (!idPattern.test(id) || !['warn', 'ban', 'unban'].includes(action)) throw fail(400, '账号操作无效。');
    if (owners.has(id)) throw fail(400, '不能对后台管理员执行此操作。');
    const reason = action === 'unban' ? '' : cleanReason(req.body?.reason ?? '');
    if (action !== 'unban' && !reason) throw fail(400, '请填写理由。');
    const known = readDirectory
      ? (await readDirectory()).find(candidate => candidate.id === id)
      : one('SELECT nickname FROM edit_users WHERE id=?', id);
    if (!known) throw fail(404, '找不到此账号。');
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('INSERT OR IGNORE INTO edit_users(id,nickname) VALUES(?,?)').run(id, known.nickname);
      if (action === 'unban') {
        db.prepare('DELETE FROM account_bans WHERE user_id=?').run(id);
      } else {
        if (action === 'ban') {
          const result = db.prepare('INSERT OR IGNORE INTO account_bans(user_id,created,administrator) VALUES(?,?,?)')
            .run(id, Date.now(), user.id);
          if (!result.changes) throw fail(409, '此账号已封禁。');
        }
        notifications.send(id, action === 'ban' ? 'account_banned' : 'account_warning', { reason, sender: user.id });
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    res.json({ banned: isBanned(id) });
  }));

  router.put('/admin/users/:id', route(async (req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    const id = String(req.params.id).toLowerCase();
    const { admin, cities, suspended } = req.body ?? {};
    if (
      !idPattern.test(id)
      || typeof admin !== 'boolean'
      || !Array.isArray(cities)
      || cities.length > 400
      || typeof suspended !== 'boolean'
    ) {
      throw fail(400, '用户标签无效。');
    }
    if (suspended && owners.has(id)) throw fail(400, '后台管理账号不能在此暂停。');
    const tags = [...new Set(cities.map(cityKey))];
    const known = readDirectory
      ? (await readDirectory()).find(candidate => candidate.id === id)
      : one('SELECT nickname FROM edit_users WHERE id=?', id);
    if (!known) throw fail(404, '找不到此账号。');
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    db.prepare(`INSERT INTO edit_users(id,nickname,admin,cities,suspended) VALUES(?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET admin=excluded.admin,cities=excluded.cities,suspended=excluded.suspended`)
      .run(id, known.nickname, Number(admin), JSON.stringify(tags), Number(suspended));
    res.json({ saved: true });
  }));
}
