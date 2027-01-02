import type express from 'express';
import type { Request, Response } from 'express';
import { createHmac } from 'node:crypto';
import { chmodSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { BusLine } from '../../types';
import { lineBaseIdentity } from '../../utils/lineIdentity';
import { createAccountNotifications } from '../accountNotifications';
import { createContentModerator } from '../contentModeration';
import { createRouteAttribution } from '../routeAttribution';
import { RouteEditBaseline, lineHash, normalizeProposedRoute } from '../routeEditBaseline';
import { NationalSearchService } from '../searchIndex';
import {
  allowedMethods,
  canReviewCity,
  cookie,
  fail,
  idPattern,
  secureEqual,
  type DirectoryUser,
  type Order,
  type PublicationStatus,
  type Role,
  type Row,
  type User,
} from './auth';

export type RouteHandler = (
  req: Request,
  res: Response,
  user: User,
  role: Role,
  next: express.NextFunction,
) => unknown;

export interface RouteEditContextOptions {
  root: string;
  env: NodeJS.ProcessEnv;
  identify: (req: Request, res?: Response) => Promise<User>;
  readDirectory?: () => Promise<DirectoryUser[]>;
  readPublicationStatus?: () => Promise<PublicationStatus>;
  resolveIpGeo?: (ip: string) => Promise<string>;
  triggerSnapshotPublish?: (city: string) => Promise<void>;
}

function initDatabase(db: DatabaseSync, env: NodeJS.ProcessEnv) {
  db.exec(`
    PRAGMA foreign_keys=ON;
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS edit_users (
      id TEXT PRIMARY KEY, nickname TEXT NOT NULL, admin INTEGER NOT NULL DEFAULT 0,
      cities TEXT NOT NULL DEFAULT '[]', suspended INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS edit_orders (
      id TEXT PRIMARY KEY, author TEXT NOT NULL REFERENCES edit_users(id), city TEXT NOT NULL,
      mode TEXT NOT NULL, revision TEXT NOT NULL, state TEXT NOT NULL, created INTEGER NOT NULL,
      updated INTEGER NOT NULL, reviewer TEXT, decision TEXT, superseded_by TEXT
    );
    CREATE TABLE IF NOT EXISTS edit_submission_details (
      order_id TEXT PRIMARY KEY REFERENCES edit_orders(id) ON DELETE CASCADE,
      author_name TEXT NOT NULL, manager_only INTEGER NOT NULL,
      reviewer_name TEXT, publish_requested INTEGER, publication_error TEXT
    );
    CREATE TABLE IF NOT EXISTS edit_contributions (
      order_id TEXT PRIMARY KEY REFERENCES edit_orders(id) ON DELETE CASCADE,
      version TEXT NOT NULL, accepted_at INTEGER NOT NULL, source TEXT NOT NULL, source_note TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS edit_reviewer_contributions (
      reviewer TEXT PRIMARY KEY REFERENCES edit_users(id) ON DELETE CASCADE,
      version TEXT NOT NULL, accepted_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS edit_publication_queue ON edit_submission_details(publish_requested);
    CREATE TABLE IF NOT EXISTS reviewer_applications (
      id TEXT PRIMARY KEY, author TEXT NOT NULL REFERENCES edit_users(id), city TEXT NOT NULL,
      email TEXT NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL, created INTEGER NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS reviewer_pending_city ON reviewer_applications(author,city) WHERE status='pending';
    CREATE INDEX IF NOT EXISTS reviewer_pending ON reviewer_applications(status,created);
    CREATE INDEX IF NOT EXISTS edit_orders_scope ON edit_orders(city,state,updated);
    CREATE TABLE IF NOT EXISTS site_daily_stats (
      day TEXT PRIMARY KEY,
      pv INTEGER NOT NULL DEFAULT 0,
      uv INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS site_daily_visitors (
      day TEXT NOT NULL,
      visitor_hash TEXT NOT NULL,
      PRIMARY KEY (day, visitor_hash)
    );
    CREATE TABLE IF NOT EXISTS site_visit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      day TEXT NOT NULL,
      visited_at INTEGER NOT NULL,
      ip TEXT NOT NULL,
      location TEXT NOT NULL DEFAULT '',
      path TEXT NOT NULL DEFAULT '/'
    );
    CREATE INDEX IF NOT EXISTS site_visit_logs_day_time ON site_visit_logs(day, visited_at DESC);
    CREATE TABLE IF NOT EXISTS route_ratings (
      city TEXT NOT NULL,
      route_key TEXT NOT NULL,
      user_id TEXT NOT NULL,
      punctuality INTEGER NOT NULL CHECK(punctuality BETWEEN 1 AND 5),
      headway INTEGER CHECK(headway BETWEEN 1 AND 5),
      comfort INTEGER NOT NULL CHECK(comfort BETWEEN 1 AND 5),
      speed INTEGER NOT NULL CHECK(speed BETWEEN 1 AND 5),
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (city, route_key, user_id)
    );
    CREATE INDEX IF NOT EXISTS route_ratings_lookup ON route_ratings(city, route_key);
    CREATE TABLE IF NOT EXISTS route_comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      city TEXT NOT NULL,
      route_key TEXT NOT NULL,
      user_id TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS route_comments_lookup ON route_comments(city, route_key, created_at DESC);
    CREATE INDEX IF NOT EXISTS route_comments_user ON route_comments(user_id, created_at DESC);
    DELETE FROM route_comments
    WHERE id NOT IN (
      SELECT MAX(id) FROM route_comments GROUP BY city, route_key, user_id
    );
    CREATE UNIQUE INDEX IF NOT EXISTS route_comments_unique_user_route ON route_comments(city, route_key, user_id);
    CREATE TABLE IF NOT EXISTS site_feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ip TEXT NOT NULL,
      location TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS site_feedback_ip_time ON site_feedback(ip, created_at DESC);
    CREATE INDEX IF NOT EXISTS site_feedback_created ON site_feedback(created_at DESC);
    CREATE INDEX IF NOT EXISTS site_daily_visitors_hash ON site_daily_visitors(visitor_hash);
    CREATE INDEX IF NOT EXISTS edit_orders_author ON edit_orders(author,updated);
    CREATE TABLE IF NOT EXISTS edit_items (
      order_id TEXT NOT NULL REFERENCES edit_orders(id) ON DELETE CASCADE, item_id TEXT NOT NULL,
      target TEXT, name TEXT NOT NULL, kind TEXT NOT NULL, fields TEXT NOT NULL,
      before TEXT, reason TEXT NOT NULL, line TEXT NOT NULL,
      PRIMARY KEY(order_id,item_id), UNIQUE(order_id,target)
    );
    CREATE TABLE IF NOT EXISTS edit_pool (
      id TEXT PRIMARY KEY,
      city TEXT NOT NULL,
      target TEXT NOT NULL,
      name TEXT NOT NULL,
      action TEXT NOT NULL,
      line TEXT NOT NULL,
      order_id TEXT NOT NULL REFERENCES edit_orders(id) ON DELETE CASCADE,
      item_id TEXT NOT NULL,
      author TEXT NOT NULL,
      created INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS edit_returned_dismissals (
      order_id TEXT NOT NULL,
      item_id TEXT NOT NULL,
      author TEXT NOT NULL,
      dismissed_at INTEGER NOT NULL,
      PRIMARY KEY(order_id,item_id,author),
      FOREIGN KEY(order_id,item_id) REFERENCES edit_items(order_id,item_id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS edit_pool_target ON edit_pool(city,target,created DESC);
    CREATE INDEX IF NOT EXISTS edit_pool_order ON edit_pool(order_id);
    CREATE INDEX IF NOT EXISTS edit_rejected_author ON edit_orders(author, updated DESC, id DESC) WHERE state='rejected';
    CREATE TABLE IF NOT EXISTS edit_resubmission_items (
      order_id TEXT NOT NULL, item_id TEXT NOT NULL, source_order TEXT NOT NULL, source_item TEXT NOT NULL,
      PRIMARY KEY(order_id,item_id), UNIQUE(order_id,source_order,source_item),
      FOREIGN KEY(order_id,item_id) REFERENCES edit_items(order_id,item_id) ON DELETE CASCADE,
      FOREIGN KEY(source_order,source_item) REFERENCES edit_items(order_id,item_id)
    );
    CREATE INDEX IF NOT EXISTS edit_resubmission_source ON edit_resubmission_items(source_order,source_item);
    CREATE TABLE IF NOT EXISTS edit_replacements (
      order_id TEXT NOT NULL, item_id TEXT NOT NULL, target TEXT NOT NULL, before TEXT NOT NULL,
      PRIMARY KEY(order_id,item_id), UNIQUE(order_id,target),
      FOREIGN KEY(order_id,item_id) REFERENCES edit_items(order_id,item_id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS edit_city_replacements (
      order_id TEXT PRIMARY KEY REFERENCES edit_orders(id) ON DELETE CASCADE,
      crs TEXT NOT NULL, bundle BLOB NOT NULL
    );
    CREATE TABLE IF NOT EXISTS edit_admin_attempts (id TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS edit_change_history (
      order_id TEXT PRIMARY KEY REFERENCES edit_orders(id) ON DELETE CASCADE,
      city TEXT NOT NULL, approved_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS edit_change_history_city ON edit_change_history(city,approved_at DESC);
    INSERT OR IGNORE INTO edit_change_history(order_id,city,approved_at)
      SELECT id,city,updated FROM (
        SELECT id,city,updated,row_number() OVER (PARTITION BY city ORDER BY updated DESC,id DESC) AS position
        FROM edit_orders WHERE state IN ('approved','published')
      ) WHERE position<=5;
    DELETE FROM edit_change_history WHERE order_id IN (
      SELECT order_id FROM (
        SELECT order_id,row_number() OVER (PARTITION BY city ORDER BY approved_at DESC,order_id DESC) AS position
        FROM edit_change_history
      ) WHERE position>5
    );
  `);

  const orderColumns = db.prepare('PRAGMA table_info(edit_orders)').all() as { name: string }[];
  if (!orderColumns.some(column => column.name === 'superseded_by')) {
    db.exec('ALTER TABLE edit_orders ADD COLUMN superseded_by TEXT');
  }
  db.exec('CREATE INDEX IF NOT EXISTS edit_orders_superseded ON edit_orders(superseded_by)');

  const userColumns = db.prepare('PRAGMA table_info(edit_users)').all() as { name: string }[];
  if (!userColumns.some(column => column.name === 'public_contributor_id')) {
    db.exec('ALTER TABLE edit_users ADD COLUMN public_contributor_id TEXT');
  }

  const publicContributorSecret = env.CONTRIBUTOR_PUBLIC_SECRET || env.ROUTE_DIRECTORY_SECRET
    || env.SUPABASE_SERVICE_ROLE_KEY || 'busline-public-contributor-v1';
  const publicContributorId = (id: string) =>
    createHmac('sha256', publicContributorSecret).update(id).digest('base64url').slice(0, 22);

  const missingPublicIds = db.prepare('SELECT id FROM edit_users WHERE public_contributor_id IS NULL').all() as { id: string }[];
  if (missingPublicIds.length) {
    const setPublicId = db.prepare('UPDATE edit_users SET public_contributor_id=? WHERE id=? AND public_contributor_id IS NULL');
    for (const row of missingPublicIds) setPublicId.run(publicContributorId(row.id), row.id);
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS edit_users_public_id ON edit_users(public_contributor_id)');

  return { publicContributorId };
}

export function createRouteEditContext(options: RouteEditContextOptions) {
  const { root, env, identify, readDirectory, readPublicationStatus, resolveIpGeo, triggerSnapshotPublish } = options;

  const baseline = new RouteEditBaseline(root);
  const warmCities = ['北京', '上海', '广州', '深圳', '成都', '杭州', '重庆', '武汉', '南京', '西安'];
  void (async () => {
    for (const city of warmCities) {
      try {
        await baseline.get(city, { needHashes: false });
      } catch { /* ignore warming failures */ }
    }
  })();

  const searchService = new NationalSearchService(root);
  const evidenceRoot = join(root, 'route-edit-evidence');
  const origin = new URL(env.BUSLINE_PUBLIC_ORIGIN || 'https://busline.cc').origin;
  const owners = new Set(
    (env.ROUTE_ADMIN_OWNERS || '')
      .split(',')
      .map(id => id.trim().toLowerCase())
      .filter(id => idPattern.test(id)),
  );

  const dbPath = join(root, 'route-edits.sqlite');
  const db = new DatabaseSync(dbPath);
  chmodSync(dbPath, 0o600);
  const { publicContributorId } = initDatabase(db, env);

  const notifications = createAccountNotifications(db);
  const routeAttribution = createRouteAttribution(db, baseline, env);
  const findBannedWord = createContentModerator(env);

  const one = (sql: string, ...args: (string | number | null)[]) => db.prepare(sql).get(...args) as Row | undefined;
  const isBanned = (id: string) => Boolean(one('SELECT 1 FROM account_bans WHERE user_id=?', id));

  const poolFor = (city: string, target: string) => {
    const row = one(`SELECT p.*, u.nickname AS author_name FROM edit_pool p
      LEFT JOIN edit_users u ON u.id=p.author WHERE p.city=? AND p.target=?
      ORDER BY p.created DESC,p.rowid DESC LIMIT 1`, city, target);
    if (!row) return null;
    try {
      const line = JSON.parse(String(row.line)) as BusLine;
      return { row, line, hash: lineHash(line) };
    } catch {
      return null;
    }
  };

  const readRole = (id: string): Role => {
    const row = one('SELECT admin,cities,suspended FROM edit_users WHERE id=?', id);
    return { admin: row?.admin === 1, cities: row ? JSON.parse(row.cities) : [], suspended: row?.suspended === 1 };
  };

  const orderFor = (id: unknown) => {
    const row = typeof id === 'string' && idPattern.test(id) && one('SELECT * FROM edit_orders WHERE id=?', id);
    if (!row) throw fail(404, '提交记录不存在。');
    return row as Order;
  };

  const belong = (order: Order, user: User) => {
    if (order.author !== user.id) throw fail(404, '提交记录不存在。');
  };

  const draftOf = (req: Request, user: User) => {
    const order = orderFor(req.params.id);
    belong(order, user);
    if (order.state !== 'draft') throw fail(409, '已送审。');
    return order;
  };

  const shownOrder = (row: Row) => ({
    id: row.id,
    city: row.city,
    mode: row.mode,
    state: row.state,
    updated: row.updated,
    decision: row.decision,
    count: row.count,
    authorName: one('SELECT author_name FROM edit_submission_details WHERE order_id=?', row.id)?.author_name
      ?? one('SELECT nickname FROM edit_users WHERE id=?', row.author ?? '')?.nickname,
    reviewerName: one('SELECT reviewer_name FROM edit_submission_details WHERE order_id=?', row.id)?.reviewer_name
      ?? row.reviewerName
      ?? one('SELECT nickname FROM edit_users WHERE id=?', row.reviewer ?? '')?.nickname,
    publicationError: one('SELECT publication_error FROM edit_submission_details WHERE order_id=?', row.id)?.publication_error,
  });

  const sign = (id: string, until: number) =>
    createHmac('sha256', env.ROUTE_ADMIN_SESSION_SECRET!).update(`${id}:${until}`).digest('hex');

  const adminConfigured = () => !!env.ROUTE_ADMIN_KEY && (env.ROUTE_ADMIN_SESSION_SECRET?.length ?? 0) >= 32;

  const isManager = (req: Request, user: User) => {
    if (!owners.has(user.id) || !adminConfigured()) return false;
    const [time, signature, ...rest] = cookie(req, '__Host-busline_route_admin').split('.');
    const expires = Number(time);
    return !rest.length
      && Number.isSafeInteger(expires)
      && expires > Date.now()
      && !!signature
      && secureEqual(signature, sign(user.id, expires));
  };

  const assertClean = (value: string, field: string, scope: 'general' | 'comments' = 'general') => {
    if (findBannedWord(value, scope)) throw fail(400, `${field}包含违禁词，请修改后再提交。`);
  };

  // Reviewers may review any submission in their cities, including their own; only owner edits stay manager-only.
  const restricted = (order: Order) => owners.has(order.author);
  const mayReview = (order: Order, user: User, role: Role) =>
    owners.has(user.id) || (!restricted(order) && canReviewCity(role, order.city));
  const sameName = (catalog: Awaited<ReturnType<typeof baseline.get>>, name: string) =>
    catalog.byBaseName.get(lineBaseIdentity(name)) ?? [];

  const route = (fn: RouteHandler, inbox = false) =>
    (req: Request, res: Response, next: express.NextFunction) => {
      res.set('Cache-Control', 'no-store');
      void Promise.resolve().then(async () => {
        const source = req.get('Origin');
        const newSite = origin === 'https://busline.cc' && source === 'https://bus.cnlines.top';
        if (!allowedMethods.has(req.method) && source !== origin && !newSite) throw fail(403, '此来源不允许提交。');
        const user = await identify(req, res);
        if (!idPattern.test(user.id)) throw fail(401, '登录资料无效。');
        db.prepare(`INSERT INTO edit_users(id,nickname) VALUES(?,?)
          ON CONFLICT(id) DO UPDATE SET nickname=excluded.nickname
          WHERE excluded.nickname!='' AND edit_users.nickname!=excluded.nickname`)
          .run(user.id, user.nickname);
        const role = readRole(user.id);
        if (!inbox && !owners.has(user.id)) {
          if (isBanned(user.id)) throw fail(403, '该账号已封禁，详情请查看通知。');
          if (role.suspended) throw fail(403, '该账号已暂停线路编辑和审核。');
        }
        return fn(req, res, user, role, next);
      }).catch(next);
    };

  const ratingRouteKey = (value: unknown) => {
    const raw = String(value ?? '').trim();
    const base = raw
      .split(/[（(]/)[0]
      .normalize('NFKC')
      .replace(/\s+/g, '')
      .replace(/(?:上行|下行|去程|返程|往程|回程)$/u, '')
      .replace(/(?<=[0-9A-Za-z])路$/u, '')
      .toUpperCase()
      .slice(0, 60);
    if (!base) throw fail(400, '缺少线路名称。');
    return base;
  };
  try { db.exec('ALTER TABLE route_ratings ADD COLUMN headway INTEGER CHECK(headway BETWEEN 1 AND 5)'); } catch { /* column already exists */ }
  try {
    const legacyRows = db.prepare('SELECT DISTINCT route_key FROM route_ratings').all() as { route_key: string }[];
    for (const row of legacyRows) {
      const normalized = ratingRouteKey(row.route_key);
      if (normalized && normalized !== row.route_key) {
        db.prepare('UPDATE OR IGNORE route_ratings SET route_key = ? WHERE route_key = ?').run(normalized, row.route_key);
      }
    }
  } catch { /* ignore migration errors */ }

  const round1 = (value: number) => Math.round(value * 10) / 10;

  const readRouteRatingSummary = (city: string, routeKey: string, userId?: string) => {
    const agg = one(
      'SELECT count(*) AS count, avg(punctuality) AS p, avg(headway) AS h, avg(comfort) AS c, avg(speed) AS s FROM route_ratings WHERE city = ? AND route_key = ?',
      city, routeKey,
    );
    const count = Number(agg?.count ?? 0);
    const punctuality = count > 0 && agg?.p != null ? round1(Number(agg.p) * 2) : null;
    const headway = count > 0 && agg?.h != null ? round1(Number(agg.h) * 2) : null;
    const comfort = count > 0 && agg?.c != null ? round1(Number(agg.c) * 2) : null;
    const speed = count > 0 && agg?.s != null ? round1(Number(agg.s) * 2) : null;
    const dims = [agg?.p, agg?.h, agg?.c, agg?.s].filter(v => v != null).map(Number);
    const overall = count > 0 && dims.length > 0 ? round1((dims.reduce((sum, v) => sum + v, 0) / dims.length) * 2) : null;
    let mine: { punctuality: number; headway: number; comfort: number; speed: number } | null = null;
    if (userId) {
      const row = one(
        'SELECT punctuality, headway, comfort, speed FROM route_ratings WHERE city = ? AND route_key = ? AND user_id = ?',
        city, routeKey, userId,
      );
      if (row) {
        mine = {
          punctuality: Number(row.punctuality),
          headway: Number(row.headway ?? 0),
          comfort: Number(row.comfort),
          speed: Number(row.speed),
        };
      }
    }
    const commentCount = Number(
      one('SELECT count(*) AS count FROM route_comments WHERE city = ? AND route_key = ?', city, routeKey)?.count ?? 0,
    );
    return { city, routeKey, count, overall, punctuality, headway, comfort, speed, mine, commentCount };
  };

  const proposed = (city: string, input: unknown) => {
    try {
      const line = normalizeProposedRoute(city, input);
      assertClean(
        [line.name, ...(line.via_stops ?? []).flatMap(stop => [stop.name, stop.timedNote || '']), line.scheduleDescription || '', line.routeNote || '', line.directionNote || ''].join('\n'),
        '线路信息',
      );
      return line;
    } catch (error) {
      throw fail(400, error instanceof Error ? error.message : '线路数据无效。');
    }
  };

  const recordContribution = db.prepare(
    'INSERT INTO edit_contributions(order_id,version,accepted_at,source,source_note) VALUES(?,?,?,?,?)',
  );
  const evidenceName = /^(?:[a-f0-9-]{36}_)?[a-f0-9-]{36}\.(?:jpeg|png|webp)$/i;
  const media = (name: string) =>
    name.endsWith('.png') ? 'image/png' : name.endsWith('.webp') ? 'image/webp' : 'image/jpeg';

  const mayReadOrder = (order: Order, user: User, role: Role) => {
    if (
      order.author !== user.id
      && (order.state === 'draft' || (!owners.has(user.id) && (restricted(order) || !canReviewCity(role, order.city))))
    ) {
      throw fail(404, '提交记录不存在。');
    }
  };

  const alreadyResubmitted = `SELECT 1 FROM edit_resubmission_items r JOIN edit_orders next ON next.id=r.order_id
    WHERE r.source_order=o.id AND r.source_item=i.item_id AND next.state!='draft'`;
  const notDismissed = `NOT EXISTS (SELECT 1 FROM edit_returned_dismissals x
    WHERE x.order_id=o.id AND x.item_id=i.item_id AND x.author=o.author)`;
  const returnedItem = (orderId: unknown, itemId: unknown, user: User) => {
    const row = typeof orderId === 'string' && idPattern.test(orderId) && typeof itemId === 'string' && idPattern.test(itemId)
      && one(`SELECT i.*, o.city, o.decision FROM edit_orders o JOIN edit_items i ON i.order_id=o.id
        WHERE o.id=? AND i.item_id=? AND o.author=? AND o.state='rejected' AND NOT EXISTS (${alreadyResubmitted}) AND ${notDismissed}`,
      orderId, itemId, user.id);
    if (!row) throw fail(404, '没有可重新修改的线路。');
    return row;
  };

  const beijingDay = (offsetDays = 0) => {
    const ms = Date.now() + (8 * 3600 + offsetDays * 86400) * 1000;
    return new Date(ms).toISOString().slice(0, 10);
  };
  const isPrivateIp = (ip: string) =>
    !ip || ip === 'unknown' || ip === '::1' || ip === 'localhost'
    || /^127\./.test(ip) || /^10\./.test(ip) || /^192\.168\./.test(ip)
    || /^172\.(1[6-9]|2\d|3[01])\./.test(ip) || /^fc|^fd|^fe80:/i.test(ip);
  const formatGeoParts = (parts: (string | undefined)[]) => {
    const deduped: string[] = [];
    for (const raw of parts) {
      const text = String(raw || '').trim();
      if (!text) continue;
      const key = text.replace(/[省市]$/, '');
      if (deduped.some(existing => existing.replace(/[省市]$/, '') === key)) continue;
      deduped.push(text);
    }
    return deduped.join(' ');
  };
  const ipGeoCache = new Map<string, string>();
  const ipGeoInflight = new Map<string, Promise<string>>();
  let lastVisitLogPurgeDay = '';
  const purgeOldVisitLogs = (today: string) => {
    if (lastVisitLogPurgeDay === today) return;
    try {
      db.prepare('DELETE FROM site_visit_logs WHERE day < ?').run(today);
    } catch { /* ignore cleanup error */ }
    ipGeoCache.clear();
    lastVisitLogPurgeDay = today;
  };
  purgeOldVisitLogs(beijingDay(0));
  const purgeTimer = setInterval(() => purgeOldVisitLogs(beijingDay(0)), 30 * 60 * 1000);
  purgeTimer.unref?.();

  const defaultResolveIpGeo = async (ip: string): Promise<string> => {
    try {
      const res = await fetch(`http://ip-api.com/json/${encodeURIComponent(ip)}?lang=zh-CN&fields=status,country,regionName,city,isp`, {
        signal: AbortSignal.timeout(3000),
      });
      if (res.ok) {
        const data = await res.json() as { status?: string; country?: string; regionName?: string; city?: string };
        if (data.status === 'success') {
          const text = formatGeoParts([data.country, data.regionName, data.city]);
          if (text) return text;
        }
      }
    } catch { /* fallback below */ }
    try {
      const res = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}`, {
        signal: AbortSignal.timeout(3000),
      });
      if (res.ok) {
        const data = await res.json() as { success?: boolean; country?: string; region?: string; city?: string };
        if (data.success) {
          const text = formatGeoParts([data.country, data.region, data.city]);
          if (text) return text;
        }
      }
    } catch { /* give up */ }
    return '';
  };

  const lookupIpLocation = (ip: string, day?: string): Promise<string> => {
    if (isPrivateIp(ip)) return Promise.resolve('本地 / 内网');
    const cached = ipGeoCache.get(ip);
    if (cached !== undefined) return Promise.resolve(cached);
    const existing = ipGeoInflight.get(ip);
    if (existing) return existing;
    const task = (resolveIpGeo ?? defaultResolveIpGeo)(ip)
      .then(loc => {
        const normalized = String(loc || '').trim().slice(0, 120);
        if (normalized) {
          ipGeoCache.set(ip, normalized);
          try {
            if (day) {
              db.prepare("UPDATE site_visit_logs SET location = ? WHERE day = ? AND ip = ? AND location = ''").run(normalized, day, ip);
            }
            db.prepare("UPDATE site_feedback SET location = ? WHERE ip = ? AND location = ''").run(normalized, ip);
          } catch { /* ignore */ }
        }
        return normalized;
      })
      .catch(() => '')
      .finally(() => { ipGeoInflight.delete(ip); });
    ipGeoInflight.set(ip, task);
    return task;
  };

  return {
    root,
    env,
    identify,
    readDirectory,
    readPublicationStatus,
    triggerSnapshotPublish,
    baseline,
    searchService,
    evidenceRoot,
    origin,
    owners,
    db,
    publicContributorId,
    notifications,
    routeAttribution,
    one,
    isBanned,
    poolFor,
    readRole,
    orderFor,
    belong,
    draftOf,
    shownOrder,
    sign,
    adminConfigured,
    isManager,
    assertClean,
    restricted,
    mayReview,
    sameName,
    route,
    ratingRouteKey,
    round1,
    readRouteRatingSummary,
    proposed,
    recordContribution,
    evidenceName,
    media,
    mayReadOrder,
    alreadyResubmitted,
    notDismissed,
    returnedItem,
    beijingDay,
    isPrivateIp,
    ipGeoCache,
    purgeOldVisitLogs,
    lookupIpLocation,
  };
}

export type RouteEditContext = ReturnType<typeof createRouteEditContext>;
