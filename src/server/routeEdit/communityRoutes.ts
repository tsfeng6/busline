import type { Router } from 'express';
import { createHash } from 'node:crypto';
import { accountBackendUrl } from '../../utils/accountBackend';
import { reviewerCreditCutoff } from '../../utils/contributionAgreement';
import { contributorProfiles } from '../routeAttribution';
import { canReviewCity, cityKey, fail, idPattern } from './auth';
import type { RouteEditContext } from './context';

const botPattern = /bot|spider|crawl|headless|slurp|mediapartners|facebookexternalhit|curl|wget|python|go-http-client/i;
const FEEDBACK_COOLDOWN_MS = 12 * 60 * 60 * 1000;
const publicIdPattern = /^[A-Za-z0-9_-]{16,32}$/;

export function mountCommunityRoutes(router: Router, ctx: RouteEditContext) {
  const {
    env,
    identify,
    owners,
    db,
    publicContributorId,
    one,
    shownOrder,
    isManager,
    assertClean,
    route,
    ratingRouteKey,
    round1,
    readRouteRatingSummary,
    beijingDay,
    isPrivateIp,
    ipGeoCache,
    purgeOldVisitLogs,
    lookupIpLocation,
  } = ctx;

  router.get('/ratings', async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    try {
      const city = cityKey(req.query.city);
      const routeKey = ratingRouteKey(req.query.route);
      let userId: string | undefined;
      try {
        const user = await identify(req, res);
        if (idPattern.test(user.id)) {
          userId = user.id;
          if (user.nickname) {
            db.prepare('INSERT INTO edit_users(id, nickname) VALUES(?, ?) ON CONFLICT(id) DO UPDATE SET nickname = excluded.nickname')
              .run(user.id, user.nickname);
          }
        }
      } catch { /* anonymous read is allowed */ }
      res.json(readRouteRatingSummary(city, routeKey, userId));
    } catch (error) {
      next(error);
    }
  });

  router.post('/ratings', route((req, res, user) => {
    const city = cityKey(req.body?.city);
    const routeKey = ratingRouteKey(req.body?.route);
    const parseStars = (value: unknown, label: string) => {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 1 || n > 5) throw fail(400, `${label}评分须为 1–5 星。`);
      return n;
    };
    const punctuality = parseStars(req.body?.punctuality, '准点率');
    const headway = parseStars(req.body?.headway, '间隔');
    const comfort = parseStars(req.body?.comfort, '舒适度');
    const speed = parseStars(req.body?.speed, '速度');
    db.prepare(`
      INSERT INTO route_ratings(city, route_key, user_id, punctuality, headway, comfort, speed, updated_at)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(city, route_key, user_id) DO UPDATE SET
        punctuality = excluded.punctuality,
        headway = excluded.headway,
        comfort = excluded.comfort,
        speed = excluded.speed,
        updated_at = excluded.updated_at
    `).run(city, routeKey, user.id, punctuality, headway, comfort, speed, Date.now());
    res.json(readRouteRatingSummary(city, routeKey, user.id));
  }));

  router.get('/comments', async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    try {
      const city = cityKey(req.query.city);
      const routeKey = ratingRouteKey(req.query.route);
      const limit = Math.max(5, Math.min(50, Number(req.query.limit) || 20));
      const page = Math.max(1, Number(req.query.page) || 1);
      let userId: string | undefined;
      try {
        const user = await identify(req, res);
        if (idPattern.test(user.id)) {
          userId = user.id;
          if (user.nickname) {
            db.prepare('INSERT INTO edit_users(id, nickname) VALUES(?, ?) ON CONFLICT(id) DO UPDATE SET nickname = excluded.nickname')
              .run(user.id, user.nickname);
          }
        }
      } catch { /* anonymous read is allowed */ }
      const total = Number(one('SELECT count(*) AS count FROM route_comments WHERE city = ? AND route_key = ?', city, routeKey)?.count ?? 0);
      const lastPage = Math.max(1, Math.ceil(total / limit));
      const safePage = Math.min(page, lastPage);
      const rows = db.prepare(`
        SELECT c.id, c.user_id AS userId, coalesce(u.nickname, '') AS nickname, c.content, c.created_at AS createdAt,
               r.punctuality, r.headway, r.comfort, r.speed
        FROM route_comments c
        LEFT JOIN edit_users u ON u.id = c.user_id
        LEFT JOIN route_ratings r ON r.city = c.city AND r.route_key = c.route_key AND r.user_id = c.user_id
        WHERE c.city = ? AND c.route_key = ?
        ORDER BY c.created_at DESC, c.id DESC
        LIMIT ? OFFSET ?
      `).all(city, routeKey, limit, (safePage - 1) * limit) as {
        id: number;
        userId: string;
        nickname: string;
        content: string;
        createdAt: number;
        punctuality: number | null;
        headway: number | null;
        comfort: number | null;
        speed: number | null;
      }[];
      const formatCommentRating = (r: {
        punctuality: number | null;
        headway: number | null;
        comfort: number | null;
        speed: number | null;
      }) => {
        if (r.punctuality == null || r.comfort == null || r.speed == null) return null;
        const dims = [r.punctuality, r.headway, r.comfort, r.speed].filter((v): v is number => v != null);
        const overall = round1((dims.reduce((sum, v) => sum + v, 0) / dims.length) * 2);
        return {
          overall,
          punctuality: round1(r.punctuality * 2),
          headway: r.headway != null ? round1(r.headway * 2) : null,
          comfort: round1(r.comfort * 2),
          speed: round1(r.speed * 2),
        };
      };
      let myComment: {
        id: number;
        nickname: string;
        content: string;
        createdAt: number;
        isMine: boolean;
        rating: { overall: number; punctuality: number; headway: number | null; comfort: number; speed: number } | null;
      } | null = null;
      if (userId) {
        const mineRow = db.prepare(`
          SELECT c.id, c.user_id AS userId, coalesce(u.nickname, '') AS nickname, c.content, c.created_at AS createdAt,
                 r.punctuality, r.headway, r.comfort, r.speed
          FROM route_comments c
          LEFT JOIN edit_users u ON u.id = c.user_id
          LEFT JOIN route_ratings r ON r.city = c.city AND r.route_key = c.route_key AND r.user_id = c.user_id
          WHERE c.city = ? AND c.route_key = ? AND c.user_id = ?
          ORDER BY c.created_at DESC, c.id DESC
          LIMIT 1
        `).get(city, routeKey, userId) as {
          id: number;
          userId: string;
          nickname: string;
          content: string;
          createdAt: number;
          punctuality: number | null;
          headway: number | null;
          comfort: number | null;
          speed: number | null;
        } | undefined;
        if (mineRow) {
          myComment = {
            id: mineRow.id,
            nickname: mineRow.nickname || '匿名用户',
            content: mineRow.content,
            createdAt: mineRow.createdAt,
            isMine: true,
            rating: formatCommentRating(mineRow),
          };
        }
      }
      res.json({
        city,
        routeKey,
        total,
        page: safePage,
        lastPage,
        myComment,
        comments: rows.map(r => ({
          id: r.id,
          nickname: r.nickname || '匿名用户',
          content: r.content,
          createdAt: r.createdAt,
          isMine: Boolean(userId && r.userId === userId),
          rating: formatCommentRating(r),
        })),
      });
    } catch (error) {
      next(error);
    }
  });

  router.post('/comments', route((req, res, user) => {
    const city = cityKey(req.body?.city);
    const routeKey = ratingRouteKey(req.body?.route);
    const rawContent = typeof req.body?.content === 'string' ? req.body.content : '';
    const content = rawContent.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    const charLen = Array.from(content).length;
    if (charLen < 1) throw fail(400, '评论内容不能为空。');
    if (charLen > 100) throw fail(400, '评论最多 100 字。');
    assertClean(content, '评论内容', 'comments');
    const now = Date.now();
    const existing = one(
      'SELECT id, created_at FROM route_comments WHERE city = ? AND route_key = ? AND user_id = ? ORDER BY created_at DESC, id DESC LIMIT 1',
      city, routeKey, user.id,
    );
    let id: number;
    let updated = false;
    if (existing) {
      if (now - Number(existing.created_at) < 3_000) {
        throw fail(429, '修改太快了，请稍后再试。');
      }
      id = Number(existing.id);
      db.prepare('UPDATE route_comments SET content = ?, created_at = ? WHERE id = ?').run(content, now, id);
      db.prepare('DELETE FROM route_comments WHERE city = ? AND route_key = ? AND user_id = ? AND id != ?').run(city, routeKey, user.id, id);
      updated = true;
    } else {
      const recent = one('SELECT created_at FROM route_comments WHERE user_id = ? ORDER BY created_at DESC LIMIT 1', user.id);
      if (recent && now - Number(recent.created_at) < 10_000) {
        throw fail(429, '发评论太快了，请稍后再试。');
      }
      const dailyCount = Number(
        one('SELECT count(*) AS count FROM route_comments WHERE user_id = ? AND created_at > ?', user.id, now - 86_400_000)?.count ?? 0,
      );
      if (dailyCount >= 50) {
        throw fail(429, '今日评论次数已达上限，明天再来吧。');
      }
      const result = db.prepare(
        'INSERT INTO route_comments(city, route_key, user_id, content, created_at) VALUES(?, ?, ?, ?, ?)',
      ).run(city, routeKey, user.id, content, now);
      id = Number(result.lastInsertRowid);
    }
    const total = Number(one('SELECT count(*) AS count FROM route_comments WHERE city = ? AND route_key = ?', city, routeKey)?.count ?? 0);
    const userRating = one(
      'SELECT punctuality, headway, comfort, speed FROM route_ratings WHERE city = ? AND route_key = ? AND user_id = ?',
      city, routeKey, user.id,
    );
    let rating: { overall: number; punctuality: number; headway: number | null; comfort: number; speed: number } | null = null;
    if (userRating && userRating.punctuality != null && userRating.comfort != null && userRating.speed != null) {
      const dims = [userRating.punctuality, userRating.headway, userRating.comfort, userRating.speed]
        .filter((v): v is number => v != null)
        .map(Number);
      rating = {
        overall: round1((dims.reduce((sum, v) => sum + v, 0) / dims.length) * 2),
        punctuality: round1(Number(userRating.punctuality) * 2),
        headway: userRating.headway != null ? round1(Number(userRating.headway) * 2) : null,
        comfort: round1(Number(userRating.comfort) * 2),
        speed: round1(Number(userRating.speed) * 2),
      };
    }
    res.status(updated ? 200 : 201).json({
      comment: {
        id,
        nickname: user.nickname || '匿名用户',
        content,
        createdAt: now,
        isMine: true,
        rating,
      },
      total,
      updated,
    });
  }));

  router.delete('/comments/:id', route((req, res, user) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw fail(400, '评论 ID 无效。');
    const row = one('SELECT id, city, route_key, user_id FROM route_comments WHERE id = ?', id);
    if (!row) throw fail(404, '评论不存在。');
    if (row.user_id !== user.id && !isManager(req, user)) {
      throw fail(403, '只能删除自己的评论。');
    }
    db.prepare('DELETE FROM route_comments WHERE id = ?').run(id);
    const total = Number(
      one('SELECT count(*) AS count FROM route_comments WHERE city = ? AND route_key = ?', row.city, row.route_key)?.count ?? 0,
    );
    res.json({ deleted: 1, total });
  }));

  router.get('/me', route((req, res, user, role) =>
    res.json({
      id: user.id,
      nickname: user.nickname,
      reviewerCities: role.admin ? role.cities : [],
      canManage: owners.has(user.id),
      adminUnlocked: isManager(req, user),
    })));

  router.get('/me/stats', route((_req, res, user) => {
    const totalRow = one(
      "SELECT count(*) AS total, coalesce(sum(CASE WHEN state IN ('approved', 'published') THEN 1 ELSE 0 END), 0) AS approved FROM edit_orders WHERE author = ?",
      user.id,
    );
    const cutoff = Date.now() - 180 * 86400 * 1000;
    const rows = db.prepare('SELECT created FROM edit_orders WHERE author = ? AND created >= ?')
      .all(user.id, cutoff) as { created: number }[];
    const daily: Record<string, number> = {};
    for (const row of rows) {
      const day = new Date(Number(row.created) + 8 * 3600 * 1000).toISOString().slice(0, 10);
      daily[day] = (daily[day] ?? 0) + 1;
    }
    res.json({
      submissionCount: Number(totalRow?.total ?? 0),
      approvedCount: Number(totalRow?.approved ?? 0),
      daily,
    });
  }));

  const feedbackIpLastSubmit = new Map<string, number>();
  router.post('/feedback', (req, res, next) => {
    try {
      const rawContent = typeof req.body?.content === 'string' ? req.body.content : '';
      const content = rawContent.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
      const charLen = Array.from(content).length;
      if (charLen < 1) throw fail(400, '反馈内容不能为空。');
      if (charLen > 100) throw fail(400, '反馈内容最多 100 字。');
      assertClean(content, '反馈内容', 'comments');
      const forwarded = typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0].trim()
        : '';
      const ip = (forwarded || req.ip || 'unknown').replace(/^::ffff:/, '').slice(0, 64);
      const now = Date.now();
      const memLast = feedbackIpLastSubmit.get(ip) ?? 0;
      const dbRow = one('SELECT created_at FROM site_feedback WHERE ip = ? ORDER BY created_at DESC LIMIT 1', ip);
      const lastAt = Math.max(memLast, dbRow ? Number(dbRow.created_at) : 0);
      if (lastAt > 0 && now - lastAt < FEEDBACK_COOLDOWN_MS) {
        const remainMs = FEEDBACK_COOLDOWN_MS - (now - lastAt);
        const remainHours = Math.floor(remainMs / 3_600_000);
        const remainMins = Math.max(1, Math.ceil((remainMs % 3_600_000) / 60_000));
        const waitText = remainHours > 0 ? `${remainHours} 小时 ${remainMins} 分钟` : `${remainMins} 分钟`;
        throw fail(429, `同一网络 12 小时内仅可提交一次意见反馈，请 ${waitText}后再试。`);
      }
      const knownLocation = isPrivateIp(ip) ? '本地 / 内网' : (ipGeoCache.get(ip) ?? '');
      const result = db.prepare(
        'INSERT INTO site_feedback(ip, location, content, created_at) VALUES(?, ?, ?, ?)',
      ).run(ip, knownLocation, content, now);
      feedbackIpLastSubmit.set(ip, now);
      if (feedbackIpLastSubmit.size > 5000) {
        for (const [k, ts] of feedbackIpLastSubmit) {
          if (now - ts >= FEEDBACK_COOLDOWN_MS) feedbackIpLastSubmit.delete(k);
        }
      }
      if (!knownLocation) void lookupIpLocation(ip);
      res.status(201).json({ ok: true, id: Number(result.lastInsertRowid) });
    } catch (error) {
      next(error);
    }
  });

  const visitSalt = env.RATE_LIMIT_SALT || env.ROUTE_ADMIN_SESSION_SECRET || 'busline-visit-v1';
  router.post('/visit', (req, res) => {
    try {
      const ua = String(req.headers['user-agent'] || '').slice(0, 200);
      if (!ua || botPattern.test(ua)) {
        res.status(204).end();
        return;
      }
      const forwarded = typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0].trim()
        : '';
      const ip = (forwarded || req.ip || 'unknown').replace(/^::ffff:/, '').slice(0, 64);
      const day = beijingDay(0);
      purgeOldVisitLogs(day);
      const visitorHash = createHash('sha256').update(`${visitSalt}:${ip}:${ua}`).digest('hex').slice(0, 24);
      const inserted = db.prepare('INSERT OR IGNORE INTO site_daily_visitors(day, visitor_hash) VALUES(?, ?)').run(day, visitorHash);
      const uvDelta = Number(inserted.changes) > 0 ? 1 : 0;
      db.prepare(`
        INSERT INTO site_daily_stats(day, pv, uv) VALUES(?, 1, ?)
        ON CONFLICT(day) DO UPDATE SET pv = pv + 1, uv = uv + excluded.uv
      `).run(day, uvDelta);
      let visitPath = '/';
      try {
        const ref = typeof req.headers.referer === 'string' ? req.headers.referer : '';
        if (ref) visitPath = new URL(ref).pathname.slice(0, 80) || '/';
      } catch { /* ignore invalid referer */ }
      const knownLocation = isPrivateIp(ip) ? '本地 / 内网' : (ipGeoCache.get(ip) ?? '');
      db.prepare('INSERT INTO site_visit_logs(day, visited_at, ip, location, path) VALUES(?, ?, ?, ?, ?)')
        .run(day, Date.now(), ip, knownLocation, visitPath);
      if (!knownLocation) void lookupIpLocation(ip, day);
    } catch { /* analytics must never fail page loads */ }
    res.status(204).end();
  });

  const publicContributorProfile = contributorProfiles(env);
  const publicCityContributors = db.prepare(`
    WITH people(id, role) AS (
      SELECT author, 'author' FROM edit_orders WHERE city=? AND state='published'
      UNION
      SELECT reviewer, 'reviewer' FROM edit_orders o WHERE city=? AND state='published' AND reviewer IS NOT NULL
        AND (o.updated < ? OR EXISTS (SELECT 1 FROM edit_reviewer_contributions rc WHERE rc.reviewer=o.reviewer))
    )
    SELECT people.id, group_concat(DISTINCT people.role) AS roles, u.nickname, u.public_contributor_id
    FROM people LEFT JOIN edit_users u ON u.id=people.id
    GROUP BY people.id ORDER BY people.id LIMIT ? OFFSET ?
  `);
  const publicContributorCities = db.prepare(`
    SELECT city, count(DISTINCT id) AS count,
      sum(CASE WHEN author=? THEN 1 ELSE 0 END) AS authorCount,
      sum(CASE WHEN reviewer=? THEN 1 ELSE 0 END) AS reviewerCount
    FROM edit_orders
    WHERE state='published' AND (author=? OR (reviewer=? AND (updated < ? OR EXISTS (
      SELECT 1 FROM edit_reviewer_contributions rc WHERE rc.reviewer=edit_orders.reviewer
    ))))
    GROUP BY city ORDER BY city
  `);
  const setMissingPublicId = db.prepare('UPDATE edit_users SET public_contributor_id=? WHERE id=? AND public_contributor_id IS NULL');
  const publicIdFor = (id: string, current?: string | null) => {
    if (current) return String(current);
    const next = publicContributorId(id);
    setMissingPublicId.run(next, id);
    return next;
  };
  const publicRoles = (roles: unknown) =>
    String(roles ?? '').split(',').filter((role): role is 'author' | 'reviewer' =>
      role === 'author' || role === 'reviewer').sort();
  const publicContributor = async (
    id: string,
    nickname: string | undefined,
    publicId: string,
    roles: ('author' | 'reviewer')[],
  ) => {
    const profile = await publicContributorProfile(id);
    const hasAvatar = profile.avatarUrl?.startsWith('https://') || profile.avatarUrl?.startsWith('/account-gateway/');
    return {
      id: publicId,
      name: profile.name || nickname || '线路贡献者',
      roles,
      avatarUrl: hasAvatar ? `/route-editor/public-contributors/${encodeURIComponent(publicId)}/avatar` : undefined,
    };
  };

  router.get('/public-contributors', async (req, res, next) => {
    try {
      const city = cityKey(req.query.city);
      const offset = Math.max(0, Math.min(10000, Number.parseInt(String(req.query.offset), 10) || 0));
      const limit = 24;
      const rows = publicCityContributors.all(city, city, reviewerCreditCutoff, limit + 1, offset) as {
        id: string;
        roles?: string;
        nickname?: string;
        public_contributor_id?: string | null;
      }[];
      const contributors = await Promise.all(rows.slice(0, limit).map(row => {
        const publicId = publicIdFor(row.id, row.public_contributor_id);
        return publicContributor(row.id, row.nickname, publicId, publicRoles(row.roles));
      }));
      res.set('Cache-Control', 'public, max-age=60').json({ contributors, next: rows.length > limit ? offset + limit : null });
    } catch (error) {
      next(error);
    }
  });

  router.get('/public-contributors/:id/avatar', async (req, res, next) => {
    try {
      if (!publicIdPattern.test(req.params.id)) throw fail(404, '未找到贡献者。');
      const user = one('SELECT id FROM edit_users WHERE public_contributor_id=?', req.params.id);
      if (!user) throw fail(404, '未找到贡献者。');
      const profile = await publicContributorProfile(String(user.id));
      const accountOrigin = accountBackendUrl(env.SUPABASE_URL, env.BUSLINE_LOCAL_ACCOUNTS === 'true');
      const target = profile.avatarUrl?.startsWith('/account-gateway/') && accountOrigin
        ? accountOrigin + profile.avatarUrl.slice('/account-gateway'.length)
        : profile.avatarUrl;
      if (!target || !/^https?:\/\//i.test(target)) throw fail(404, '未找到头像。');
      const response = await fetch(target, { redirect: 'error', signal: AbortSignal.timeout(8000) });
      const type = response.headers.get('content-type') || '';
      if (!response.ok || !type.startsWith('image/')) throw fail(404, '未找到头像。');
      res.set('Content-Type', type);
      res.set('Cache-Control', 'public, max-age=3600');
      res.send(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      next(error);
    }
  });

  router.get('/public-contributors/:id', async (req, res, next) => {
    try {
      const publicId = req.params.id;
      if (!publicIdPattern.test(publicId)) throw fail(404, '未找到贡献者。');
      const user = one('SELECT id,nickname FROM edit_users WHERE public_contributor_id=?', publicId);
      if (!user) throw fail(404, '未找到贡献者。');
      const cities = publicContributorCities.all(user.id, user.id, user.id, user.id, reviewerCreditCutoff)
        .map(row => {
          const authorCount = Number(row.authorCount) || 0;
          const reviewerCount = Number(row.reviewerCount) || 0;
          const roles = [
            ...(authorCount ? ['author'] : []),
            ...(reviewerCount ? ['reviewer'] : []),
          ] as ('author' | 'reviewer')[];
          return { city: String(row.city), count: Number(row.count) || 0, roles };
        })
        .filter(row => row.count > 0);
      if (!cities.length) throw fail(404, '未找到贡献者。');
      const roles = [...new Set(cities.flatMap(row => row.roles))].sort() as ('author' | 'reviewer')[];
      const contributor = await publicContributor(
        String(user.id),
        typeof user.nickname === 'string' ? user.nickname : undefined,
        publicId,
        roles,
      );
      res.set('Cache-Control', 'public, max-age=60').json({ ...contributor, cities });
    } catch (error) {
      next(error);
    }
  });

  router.get('/public-history', (req, res, next) => {
    res.set('Cache-Control', 'public, max-age=60');
    try {
      const selected = cityKey(req.query.city);
      const rows = db.prepare(`SELECT h.order_id AS id,h.city,h.approved_at AS updated,o.mode,
        (SELECT count(*) FROM edit_items WHERE order_id=o.id) AS count
        FROM edit_change_history h JOIN edit_orders o ON o.id=h.order_id
        WHERE h.city=? AND o.state IN ('approved','published')
        ORDER BY h.approved_at DESC,h.order_id DESC LIMIT 5`).all(selected);
      const sampleStmt = db.prepare('SELECT name,kind FROM edit_items WHERE order_id=? ORDER BY rowid LIMIT 3');
      const records = rows.map(row => {
        const samples = sampleStmt.all(row.id) as { name: string; kind: string }[];
        const names = samples.map(s => String(s.name).replace(/[（(].*$/, '').trim()).filter(Boolean);
        const uniqueNames = [...new Set(names)];
        const count = Number(row.count) || 0;
        const summary = row.mode === 'city_replace'
          ? `整城线路数据更新（${count} 个方向）`
          : uniqueNames.length
            ? `${uniqueNames.join('、')}${count > uniqueNames.length ? ` 等 ${count} 个方向` : ''}`
            : `更新 ${count} 个线路方向`;
        return {
          id: String(row.id),
          city: String(row.city),
          updated: Number(row.updated),
          mode: String(row.mode),
          count,
          summary,
        };
      });
      res.json({ records });
    } catch (error) {
      next(error);
    }
  });

  router.get('/history', route((req, res, user, role) => {
    const selected = req.query.city === undefined ? '' : cityKey(req.query.city);
    const manager = owners.has(user.id);
    if (selected ? !manager && !canReviewCity(role, selected) : !manager) throw fail(403, '无权查看此变更记录。');
    const offset = Math.max(0, Number.parseInt(String(req.query.offset), 10) || 0);
    const records = db.prepare(`SELECT h.order_id AS id,h.city,h.approved_at AS updated,o.state,o.decision,o.mode,u.nickname AS reviewerName,
      (SELECT count(*) FROM edit_items WHERE order_id=o.id) AS count
      FROM edit_change_history h JOIN edit_orders o ON o.id=h.order_id LEFT JOIN edit_users u ON u.id=o.reviewer
      WHERE (?='' OR h.city=?) ORDER BY h.approved_at DESC,h.order_id DESC LIMIT 51 OFFSET ?`).all(selected, selected, offset);
    const cities = manager ? db.prepare('SELECT DISTINCT city FROM edit_change_history ORDER BY city').all().map(row => row.city) : [];
    res.json({ records: records.slice(0, 50).map(shownOrder), cities, hasMore: records.length > 50 });
  }));
}
