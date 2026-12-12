import { nextWorkspaceBranchNumber, workspaceBranchBase } from '../utils/workspaceBranch';
import { orientPublishedRoute } from '../utils/routeDirectionOrder';
import { contestRouteEndpoints } from '../utils/contestRouteName';
import { AmapKeyStore, amapKeyFormat, isAmapKeyKind } from './amapKeyStore';
import { createContentModerator } from './contentModeration';
import { contributionSources, contributionVersion, requiresSourceNote, reviewerContributionVersion, reviewerCreditCutoff, type Contribution } from '../utils/contributionAgreement';
import express, { type Request, type Response } from 'express';
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { chmodSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { lineBaseIdentity, routeFamilyIdentity } from '../utils/lineIdentity';
import { accountBackendUrl } from '../utils/accountBackend';
import { cityDataKey } from '../utils/cityDataset';
import { renameStationOnLine, type StationToRename } from '../utils/stationRename';
import { stopNameKey } from '../utils/stopIdentity';
import type { BusLine } from '../types';
import { RouteEditBaseline, compareLine, lineHash, normalizeProposedRoute, type RouteDelta } from './routeEditBaseline';
import { NationalSearchService } from './searchIndex';
import { clearCityHistorySnapshots, deleteCitySnapshot, getCitySnapshotDetail, listCitySnapshots, restoreCitySnapshot } from './citySnapshots';
import { contributorProfiles, createRouteAttribution } from './routeAttribution';
import { createAccountNotifications } from './accountNotifications';
import { ServerBusPlanner } from './serverBusPlanner';

const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const fail = (status: number, message: string) => Object.assign(Error(message), { status });
const allowedMethods = new Set(['GET', 'HEAD']);
type User = { id: string; nickname: string };
type DirectoryUser = User & { createdAt?: string };
type Role = { admin: boolean; cities: string[]; suspended: boolean };
type Order = { id: string; author: string; city: string; mode: string; revision: string; state: string; superseded_by?: string | null };
type Row = Record<string, any>;
const nameKey = (name: string) => name.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
const digest = (value: string) => createHash('sha256').update(value).digest();
const secureEqual = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));
const cityKey = (value: unknown) => {
  try { return cityDataKey(value as string); }
  catch { throw fail(400, '城市名称无效。'); }
};
function cookie(req: Request, name: string) {
  const pair = req.headers.cookie?.split(';').map(value => value.trim()).find(value => value.startsWith(name + '='));
  try { return pair ? decodeURIComponent(pair.slice(name.length + 1)) : ''; }
  catch { return ''; }
}
function cleanReason(reason: unknown) {
  if (typeof reason !== 'string' || reason.length > 2000) throw fail(400, '理由最多 2000 字。');
  return reason.trim();
}

function readContribution(input: unknown): Contribution {
  if (!input || typeof input !== 'object' || !('accepted' in input) || input.accepted !== true
    || !('version' in input) || input.version !== contributionVersion) {
    throw fail(400, '请阅读并同意当前版本的贡献者协议后提交。');
  }
  const source = 'source' in input ? input.source : undefined;
  const note = 'sourceNote' in input ? input.sourceNote : undefined;
  if (typeof source !== 'string' || !Object.hasOwn(contributionSources, source))
    throw fail(400, '请选择资料来源。');
  const validSource = source as Contribution['source'];
  if (typeof note !== 'string' || note.length > 500 || (requiresSourceNote(validSource) && !note.trim()))
    throw fail(400, '请填写有效的来源说明，最多 500 字。');
  return { accepted: true, version: contributionVersion, source: validSource, sourceNote: note.trim() };
}

function decodeReviewPhoto(photo: unknown) {
  if (typeof photo !== 'string' || photo.length > 1500000) throw fail(400, '每张审核图片最多 1 MB。');
  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(photo);
  if (!match) throw fail(400, '审核图片须为 JPEG、PNG 或 WebP。');
  const bytes = Buffer.from(match[2], 'base64');
  const correctType = match[1] === 'jpeg' ? bytes.subarray(0,3).equals(Buffer.from([255,216,255]))
    : match[1] === 'png' ? bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
    : bytes.subarray(0,4).toString('ascii') === 'RIFF' && bytes.subarray(8,12).toString('ascii') === 'WEBP';
  if (!correctType || bytes.length > 1024 ** 2) throw fail(400, '请使用有效且不超过 1 MB 的图片。');
  return { bytes, extension: match[1] };
}

export function canReviewCity(role: Role, city: string) {
  return !role.suspended && role.admin && role.cities.includes(cityKey(city));
}

const REFRESH_COOKIE_MAX_AGE = 30 * 24 * 3600;
type RefreshedAuth = { user: User; accessToken: string; refreshToken: string; expiresIn: number };
const inFlightRouteRefresh = new Map<string, Promise<RefreshedAuth | null>>();

function sessionSetCookies(accessToken: string, refreshToken: string, expiresIn: number) {
  const accessMaxAge = Number.isFinite(expiresIn) && expiresIn >= 300 ? Math.min(Math.floor(expiresIn), 86400) : 3600;
  return [
    `busline_game_session=${encodeURIComponent(accessToken)}; Path=/; Max-Age=${accessMaxAge}; Secure; HttpOnly; SameSite=Lax`,
    `busline_game_refresh=${encodeURIComponent(refreshToken)}; Path=/; Max-Age=${REFRESH_COOKIE_MAX_AGE}; Secure; HttpOnly; SameSite=Lax`,
  ];
}

async function resolveProfileNickname(url: string, anonKey: string, token: string, _userId: string, fallback: string) {
  try {
    const response = await fetch(`${url}/rest/v1/rpc/current_game_profile`, {
      method: 'POST',
      headers: { apikey: anonKey, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(3000),
    });
    if (response.ok) {
      const data = await response.json().catch(() => null);
      const row = Array.isArray(data) ? data[0] : data;
      const name = String(row?.display_name || '').trim();
      if (name) return name.slice(0, 60);
    }
  } catch { /* fall back to auth user_metadata */ }
  return fallback.slice(0, 60);
}

async function refreshRouteUser(url: string, anonKey: string, refreshToken: string): Promise<RefreshedAuth | null> {
  const key = `${url}:${refreshToken}`;
  let pending = inFlightRouteRefresh.get(key);
  if (!pending) {
    pending = (async () => {
      try {
        const response = await fetch(url + '/auth/v1/token?grant_type=refresh_token', {
          method: 'POST',
          headers: { apikey: anonKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh_token: refreshToken }),
          signal: AbortSignal.timeout(8000),
        });
        if (!response.ok) return null;
        const data = await response.json().catch(() => ({}));
        const accessToken = typeof data?.access_token === 'string' ? data.access_token : '';
        const nextRefresh = typeof data?.refresh_token === 'string' && data.refresh_token ? data.refresh_token : refreshToken;
        const userId = String(data?.user?.id ?? '').toLowerCase();
        if (!accessToken || !idPattern.test(userId)) return null;
        const nickname = await resolveProfileNickname(url, anonKey, accessToken, userId, String(data.user.user_metadata?.display_name || ''));
        return {
          user: { id: userId, nickname },
          accessToken,
          refreshToken: nextRefresh,
          expiresIn: Number(data.expires_in) || 3600,
        };
      } catch {
        return null;
      }
    })().finally(() => {
      if (inFlightRouteRefresh.get(key) === pending) inFlightRouteRefresh.delete(key);
    });
    inFlightRouteRefresh.set(key, pending);
  }
  return pending;
}

async function authenticate(req: Request, env: NodeJS.ProcessEnv, res?: Response): Promise<User> {
  const token = cookie(req, 'busline_game_session');
  const refreshToken = cookie(req, 'busline_game_refresh');
  const hasAccess = Boolean(token && token.length <= 4096);
  const hasRefresh = Boolean(refreshToken && refreshToken.length <= 512);
  if (!hasAccess && !hasRefresh) throw fail(401, '请先登录。');
  const url = accountBackendUrl(env.SUPABASE_URL, env.BUSLINE_LOCAL_ACCOUNTS === 'true');
  if (!env.SUPABASE_ANON_KEY && env.ROUTE_AUTH_GATEWAY === 'https://upload.busline.cc') {
    const cookies = [
      hasAccess ? 'busline_game_session=' + encodeURIComponent(token) : '',
      hasRefresh ? 'busline_game_refresh=' + encodeURIComponent(refreshToken) : '',
    ].filter(Boolean).join('; ');
    const response = await fetch(env.ROUTE_AUTH_GATEWAY + '/game-auth/me', {
      headers: { Cookie: cookies, Origin: 'https://busline.cc' },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    }).catch(() => { throw fail(503, '暂时无法验证登录。'); });
    if ([401, 403].includes(response.status)) throw fail(401, '登录已过期，请重新登录。');
    if (!response.ok) throw fail(503, '暂时无法验证登录。');
    const { account } = await response.json();
    if (!idPattern.test(account?.id ?? '')) throw fail(401, '登录资料无效。');
    return { id: account.id.toLowerCase(), nickname: String(account.displayName || '').slice(0, 60) };
  }
  if (!url || !env.SUPABASE_ANON_KEY)
    throw fail(503, '账号验证服务尚未配置。');
  if (hasAccess) {
    const response = await fetch(url + '/auth/v1/user', {
      headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + token },
      signal: AbortSignal.timeout(8000),
    }).catch(() => { throw fail(503, '暂时无法验证登录。'); });
    if (response.ok) {
      const user = await response.json();
      if (!idPattern.test(user?.id ?? '')) throw fail(401, '登录资料无效。');
      const userId = user.id.toLowerCase();
      const nickname = await resolveProfileNickname(url, env.SUPABASE_ANON_KEY, token, userId, String(user.user_metadata?.display_name || ''));
      return { id: userId, nickname };
    }
    if (![401, 403].includes(response.status)) throw fail(503, '暂时无法验证登录。');
  }
  if (hasRefresh) {
    const refreshed = await refreshRouteUser(url, env.SUPABASE_ANON_KEY, refreshToken);
    if (refreshed) {
      for (const value of sessionSetCookies(refreshed.accessToken, refreshed.refreshToken, refreshed.expiresIn)) {
        res?.append('Set-Cookie', value);
      }
      return refreshed.user;
    }
  }
  throw fail(401, '登录已过期，请重新登录。');
}

function supabaseDirectory(env: NodeJS.ProcessEnv) {
  const origin = accountBackendUrl(env.SUPABASE_URL, env.BUSLINE_LOCAL_ACCOUNTS === 'true');
  const key = env.ROUTE_DIRECTORY_SECRET;
  if (!origin || !key) return;
  let pending: Promise<DirectoryUser[]> | undefined;
  let expires = 0;
  const read = async (): Promise<DirectoryUser[]> => {
    const users = new Map<string, DirectoryUser>();
    const headers = { apikey: key, ...(key.startsWith('eyJ') ? { Authorization: 'Bearer ' + key } : {}) };
    const signal = AbortSignal.timeout(12000);
    for (let page = 1; ; page++) {
      const response = await fetch(`${origin}/auth/v1/admin/users?page=${page}&per_page=100`, { headers, signal, redirect: 'error' });
      const result = await response.json();
      if (!response.ok || !Array.isArray(result.users)) throw Error('Directory response invalid');
      for (const entry of result.users) {
        if (!idPattern.test(entry?.id || '')) continue;
        const id = String(entry.id).toLowerCase();
        if (users.has(id)) throw Error('Directory pagination repeated');
        users.set(id, { id, nickname: String(entry.user_metadata?.display_name || entry.user_metadata?.account_name || '').slice(0, 60),
          createdAt: typeof entry.created_at === 'string' ? entry.created_at : undefined });
      }
      if (result.users.length < 100) return [...users.values()];
    }
  };
  return () => {
    if (!pending || Date.now() >= expires) {
      expires = Date.now() + 15_000;
      pending = read().catch(() => { pending = undefined; throw fail(503, '注册账号列表暂不可用，请重试。'); });
    }
    return pending;
  };
}

export type PublicationActivity = {
  phase: 'preparing' | 'publishing';
  cities: string[];
  startedAt: number;
};

export type PublicationStatus = {
  phase: PublicationActivity['phase'] | 'idle' | 'paused' | 'retrying' | 'checking';
  cities: string[];
  startedAt?: number;
  retryAt?: number;
};

export function createRouteEditApi(root: string, env: NodeJS.ProcessEnv,
  identify: (req: Request, res?: Response) => Promise<User> = (req, res) => authenticate(req, env, res),
  readDirectory = supabaseDirectory(env),
  readPublicationStatus?: () => Promise<PublicationStatus>,
  resolveIpGeo?: (ip: string) => Promise<string>,
  triggerSnapshotPublish?: (city: string) => Promise<void>) {
  const router = express.Router();
  const baseline = new RouteEditBaseline(root);
  const warmCities = ['北京', '上海', '广州', '深圳', '成都', '杭州', '重庆', '武汉', '南京', '西安'];
  void (async () => {
    for (const city of warmCities) {
      try { await baseline.get(city, { needHashes: false }); } catch { /* ignore warming failures */ }
    }
  })();
  const searchService = new NationalSearchService(root);
  const evidenceRoot = join(root, 'route-edit-evidence');
  const origin = new URL(env.BUSLINE_PUBLIC_ORIGIN || 'https://busline.cc').origin;
  const owners = new Set((env.ROUTE_ADMIN_OWNERS || '').split(',').map(id => id.trim().toLowerCase()).filter(id => idPattern.test(id)));
  const dbPath = join(root, 'route-edits.sqlite');
  const db = new DatabaseSync(dbPath);
  chmodSync(dbPath, 0o600);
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
  if (!orderColumns.some(column => column.name === 'superseded_by'))
    db.exec('ALTER TABLE edit_orders ADD COLUMN superseded_by TEXT');
  db.exec('CREATE INDEX IF NOT EXISTS edit_orders_superseded ON edit_orders(superseded_by)');
  const userColumns = db.prepare('PRAGMA table_info(edit_users)').all() as { name: string }[];
  if (!userColumns.some(column => column.name === 'public_contributor_id'))
    db.exec('ALTER TABLE edit_users ADD COLUMN public_contributor_id TEXT');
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
  const notifications = createAccountNotifications(db);
  const routeAttribution = createRouteAttribution(db, baseline, env);
  const isBanned = (id: string) => Boolean(one('SELECT 1 FROM account_bans WHERE user_id=?', id));
  const one = (sql: string, ...args: (string | number | null)[]) => db.prepare(sql).get(...args) as Row | undefined;
  const poolFor = (city: string, target: string) => {
    const row = one(`SELECT p.*, u.nickname AS author_name FROM edit_pool p
      LEFT JOIN edit_users u ON u.id=p.author WHERE p.city=? AND p.target=?
      ORDER BY p.created DESC,p.rowid DESC LIMIT 1`, city, target);
    if (!row) return null;
    try {
      const line = JSON.parse(String(row.line)) as BusLine;
      return { row, line, hash: lineHash(line) };
    } catch { return null; }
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
    id: row.id, city: row.city, mode: row.mode, state: row.state, updated: row.updated, decision: row.decision,
    count: row.count,
    authorName: one('SELECT author_name FROM edit_submission_details WHERE order_id=?', row.id)?.author_name
      ?? one('SELECT nickname FROM edit_users WHERE id=?', row.author ?? '')?.nickname,
    reviewerName: one('SELECT reviewer_name FROM edit_submission_details WHERE order_id=?', row.id)?.reviewer_name
      ?? row.reviewerName ?? one('SELECT nickname FROM edit_users WHERE id=?', row.reviewer ?? '')?.nickname,
    publicationError: one('SELECT publication_error FROM edit_submission_details WHERE order_id=?', row.id)?.publication_error,

  });
  const sign = (id: string, until: number) => createHmac('sha256', env.ROUTE_ADMIN_SESSION_SECRET!)
    .update(`${id}:${until}`).digest('hex');
  const adminConfigured = () => !!env.ROUTE_ADMIN_KEY && (env.ROUTE_ADMIN_SESSION_SECRET?.length ?? 0) >= 32;
  const isManager = (req: Request, user: User) => {
    if (!owners.has(user.id) || !adminConfigured()) return false;
    const [time, signature, ...rest] = cookie(req, '__Host-busline_route_admin').split('.');
    const expires = Number(time);
    return !rest.length && Number.isSafeInteger(expires) && expires > Date.now()
      && !!signature && secureEqual(signature, sign(user.id, expires));
  };

  const amapKeys = new AmapKeyStore(db);
  const findBannedWord = createContentModerator(env);
  const assertClean = (value: string, field: string, scope: 'general' | 'comments' = 'general') => {
    if (findBannedWord(value, scope)) throw fail(400, `${field}包含违禁词，请修改后再提交。`);
  };

  // Reviewers may review any submission in their cities, including their own; only owner edits stay manager-only.
  const restricted = (order: Order) => owners.has(order.author);
  const mayReview = (order: Order, user: User, role: Role) =>
    owners.has(user.id) || (!restricted(order) && canReviewCity(role, order.city));
  const sameName = (catalog: Awaited<ReturnType<typeof baseline.get>>, name: string) =>
    catalog.byBaseName.get(lineBaseIdentity(name)) ?? [];

  router.use(express.json({ limit: '10mb' }));
  const route = (fn: (req: Request, res: Response, user: User, role: Role, next: express.NextFunction) => unknown, inbox = false) => (req: Request, res: Response, next: express.NextFunction) => {
    res.set('Cache-Control', 'no-store');
    void Promise.resolve().then(async () => {
      if (!allowedMethods.has(req.method) && req.get('Origin') !== origin) throw fail(403, '此来源不允许提交。');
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

  router.get('/map/config', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ key: amapKeys.active('web')?.apiKey ?? null });
  });

  // The SDK sends the public Web key. Only the server supplies its security code.
  const mapPaths = new Set([
    '/v3/geocode/regeo', '/v3/geocode/geo', '/v3/config/district',
    '/v3/direction/driving', '/v3/direction/walking', '/v5/direction/driving', '/v5/direction/walking',
    '/v3/place/text', '/v3/place/around', '/v3/place/polygon', '/v3/place/detail', '/v3/assistant/inputtips',
    '/v3/bus/linename', '/v3/bus/stopname', '/v4/map/styles',
  ]);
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
      const upstream = new URL(req.path, req.path === '/v4/map/styles' ? 'https://webapi.amap.com' : 'https://restapi.amap.com');
      upstream.search = params.toString();
      upstream.searchParams.set('jscode', active.securityCode);
      let response: globalThis.Response;
      try {
        response = await fetch(upstream, {
          headers: { Referer: origin + '/' }, redirect: 'error', signal: AbortSignal.timeout(8000),
        });
      } catch {
        throw fail(502, '高德地图服务暂时不可用。');
      }
      if (!response.ok) throw fail(502, '高德地图服务暂时不可用。');
      const contentType = response.headers.get('Content-Type');
      if (contentType) res.set('Content-Type', contentType);
      res.send(await response.text());
    } catch (error) { next(error); }
  });

  router.get('/internal/amap-service-key', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const secret = env.CITY_UPDATE_AMAP_CONFIG_SECRET || '';
    const timestamp = req.get('X-Busline-Timestamp') ?? '';
    const signature = req.get('X-City-Signature') ?? '';
    if (secret.length < 32 || !/^\d{13}$/.test(timestamp)
      || Math.abs(Date.now() - Number(timestamp)) > 60_000
      || !secureEqual(signature, createHmac('sha256', secret).update('amap-service-key:' + timestamp).digest('hex'))) {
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
    if (!isAmapKeyKind(kind) || typeof label !== 'string' || !label.trim() || label.trim().length > 50
      || typeof key !== 'string' || !amapKeyFormat.test(key.trim())
      || (kind === 'web' && (typeof securityCode !== 'string' || !amapKeyFormat.test(securityCode.trim())))) {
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

  router.get('/notifications/unread', route((_req, res, user) =>
    res.json({ unread: notifications.unread(user.id) }), true));

  router.get('/notifications', route((req, res, user) => {
    const before = req.query.before === undefined ? undefined : Number(req.query.before);
    if (before !== undefined && (!Number.isSafeInteger(before) || before < 1)) throw fail(400, '通知分页无效。');
    res.json(notifications.list(user.id, before));
  }, true));

  router.post('/notifications/read', route((req, res, user) => {
    const id = req.body?.id;
    if (id !== undefined && (!Number.isSafeInteger(id) || id < 1)) throw fail(400, '通知编号无效。');
    if (id === undefined && req.body?.all !== true) throw fail(400, '请选择要标记的通知。');
    res.json({ unread: notifications.markRead(user.id, id) });
  }, true));

  router.get('/admin/notification-templates', route((req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    res.json({ templates: notifications.templates() });
  }));

  router.put('/admin/notification-templates/:type', route((req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    if (!notifications.saveTemplate(String(req.params.type), req.body?.title, req.body?.body))
      throw fail(400, '请填写标题和正文，并使用该模板支持的变量。标题最多 100 字，正文最多 2000 字。');
    res.json({ saved: true });
  }));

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
      const row = one('SELECT punctuality, headway, comfort, speed FROM route_ratings WHERE city = ? AND route_key = ? AND user_id = ?', city, routeKey, userId);
      if (row) mine = { punctuality: Number(row.punctuality), headway: Number(row.headway ?? 0), comfort: Number(row.comfort), speed: Number(row.speed) };
    }
    const commentCount = Number(one('SELECT count(*) AS count FROM route_comments WHERE city = ? AND route_key = ?', city, routeKey)?.count ?? 0);
    return { city, routeKey, count, overall, punctuality, headway, comfort, speed, mine, commentCount };
  };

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
        const lng = Number(raw?.location?.[0]), lat = Number(raw?.location?.[1]);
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
    } catch (error) { next(error); }
  });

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
            db.prepare('INSERT INTO edit_users(id, nickname) VALUES(?, ?) ON CONFLICT(id) DO UPDATE SET nickname = excluded.nickname').run(user.id, user.nickname);
          }
        }
      } catch { /* anonymous read is allowed */ }
      res.json(readRouteRatingSummary(city, routeKey, userId));
    } catch (error) { next(error); }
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
            db.prepare('INSERT INTO edit_users(id, nickname) VALUES(?, ?) ON CONFLICT(id) DO UPDATE SET nickname = excluded.nickname').run(user.id, user.nickname);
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
        id: number; userId: string; nickname: string; content: string; createdAt: number;
        punctuality: number | null; headway: number | null; comfort: number | null; speed: number | null;
      }[];
      const formatCommentRating = (r: { punctuality: number | null; headway: number | null; comfort: number | null; speed: number | null }) => {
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
        id: number; nickname: string; content: string; createdAt: number; isMine: boolean;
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
          id: number; userId: string; nickname: string; content: string; createdAt: number;
          punctuality: number | null; headway: number | null; comfort: number | null; speed: number | null;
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
    } catch (error) { next(error); }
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
      const dailyCount = Number(one('SELECT count(*) AS count FROM route_comments WHERE user_id = ? AND created_at > ?', user.id, now - 86_400_000)?.count ?? 0);
      if (dailyCount >= 50) {
        throw fail(429, '今日评论次数已达上限，明天再来吧。');
      }
      const result = db.prepare(
        'INSERT INTO route_comments(city, route_key, user_id, content, created_at) VALUES(?, ?, ?, ?, ?)',
      ).run(city, routeKey, user.id, content, now);
      id = Number(result.lastInsertRowid);
    }
    const total = Number(one('SELECT count(*) AS count FROM route_comments WHERE city = ? AND route_key = ?', city, routeKey)?.count ?? 0);
    const userRating = one('SELECT punctuality, headway, comfort, speed FROM route_ratings WHERE city = ? AND route_key = ? AND user_id = ?', city, routeKey, user.id);
    let rating: { overall: number; punctuality: number; headway: number | null; comfort: number; speed: number } | null = null;
    if (userRating && userRating.punctuality != null && userRating.comfort != null && userRating.speed != null) {
      const dims = [userRating.punctuality, userRating.headway, userRating.comfort, userRating.speed].filter((v): v is number => v != null).map(Number);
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
    const total = Number(one('SELECT count(*) AS count FROM route_comments WHERE city = ? AND route_key = ?', row.city, row.route_key)?.count ?? 0);
    res.json({ deleted: 1, total });
  }));

  router.get('/me', route((req, res, user, role) =>
    res.json({ id: user.id, nickname: user.nickname, reviewerCities: role.admin ? role.cities : [],
      canManage: owners.has(user.id), adminUnlocked: isManager(req, user) })));

  router.get('/me/stats', route((_req, res, user) => {
    const totalRow = one(
      'SELECT count(*) AS total, coalesce(sum(CASE WHEN state IN (\'approved\', \'published\') THEN 1 ELSE 0 END), 0) AS approved FROM edit_orders WHERE author = ?',
      user.id,
    );
    const cutoff = Date.now() - 180 * 86400 * 1000;
    const rows = db.prepare('SELECT created FROM edit_orders WHERE author = ? AND created >= ?').all(user.id, cutoff) as { created: number }[];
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

  router.get('/line/source', async (req, res, next) => {
    try {
      const city = cityKey(req.query.city);
      const id = typeof req.query.id === 'string' ? req.query.id : '';
      const name = typeof req.query.name === 'string' ? req.query.name.trim() : '';
      if (!name || name.length > 200 || id.length > 200) throw fail(400, '线路信息无效。');
      const source = await routeAttribution(city, id, name);
      res.set('Cache-Control', 'public, max-age=120').json(source);
    } catch (error) { next(error); }
  });

  router.get('/line/branch-number', route(async (req, res, user) => {
    const city = cityKey(req.query.city);
    const name = typeof req.query.name === 'string' ? req.query.name.trim() : '';
    const base = workspaceBranchBase(name);
    if (!base || name.length > 200) throw fail(400, '请填写有效的线路名称。');
    const catalog = await baseline.get(city, { needHashes: false }).catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    });
    const names = (catalog?.byBaseName.get(lineBaseIdentity(base)) ?? []).map(line => line.name);
    const submissions = db.prepare(`SELECT i.name FROM edit_items i JOIN edit_orders o ON o.id=i.order_id
      WHERE o.city=? AND i.kind='new'
        AND (o.state IN ('pending','approved','merged','published') OR (o.state='draft' AND o.author=?))`).all(city, user.id);
    for (const row of submissions) names.push(String(row.name));
    res.set('Cache-Control', 'private, no-store').json({ number: nextWorkspaceBranchNumber(base, names) });
  }));

  router.get('/line', route(async (req, res) => {
    const city = cityKey(req.query.city);
    const catalog = await baseline.get(city, { needHashes: false });
    const result = await baseline.route(catalog, String(req.query.id ?? ''), String(req.query.name ?? ''));
    if (!result) throw fail(404, '无法确定要编辑的线路方向。');
    const overlay = (line: BusLine, target: string, lineCity: string) => {
      const pool = poolFor(lineCity, target);
      const next = pool ? pool.line : line;
      return {
        line: next,
        baseHash: lineHash(next),
        pool: pool ? {
          orderId: String(pool.row.order_id), itemId: String(pool.row.item_id),
          authorName: pool.row.author_name ?? '', updated: Number(pool.row.created), action: String(pool.row.action),
        } : undefined,
      };
    };
    const main = overlay(result.line, result.target, city);
    const siblings = result.siblings.map(sibling => ({
      ...sibling,
      ...overlay(sibling.line, sibling.target, sibling.city ? cityKey(sibling.city) : city),
    }));
    return res.json({ ...result, line: main.line, baseHash: main.baseHash, pool: main.pool, siblings, revision: catalog.revision });
  }));

  function proposed(city: string, input: unknown) {
    try {
      const line = normalizeProposedRoute(city, input);
      assertClean([line.name, ...(line.via_stops ?? []).map(stop => stop.name), line.scheduleDescription || ''].join('\n'), '线路信息');
      return line;
    } catch (error) { throw fail(400, error instanceof Error ? error.message : '线路数据无效。'); }
  }
  async function stationPlan(input: any) {
    const city = cityKey(input?.city);
    const name = typeof input?.name === 'string' ? input.name.trim() : '';
    const location = input?.location;
    if (!stopNameKey(name) || name.length > 200 || !Array.isArray(location) || location.length !== 2
      || !location.every(Number.isFinite) || Math.abs(location[0]) > 180 || Math.abs(location[1]) > 90) {
      throw fail(400, '站点信息无效。');
    }
    const station: StationToRename = { city, name, location: [location[0], location[1]] };
    const groups = await baseline.stationRoutes(station);
    if (!groups.length) throw fail(404, '已收录线网中找不到这个站点。');
    const version = digest(JSON.stringify(groups.map(group =>
      [group.city, group.revision, group.lines.map(line => [line.target, line.indices])]))).toString('hex');
    return { station, groups, version };
  }

  router.post('/station-rename/preview', route(async (req, res) => {
    const { groups, version } = await stationPlan(req.body);
    res.json({ version, cities: groups.map(group => ({ city: group.city, directions: group.lines.length })) });
  }));

  function stationRenameName(value: unknown) {
    const newName = typeof value === 'string' ? value.trim() : '';
    if (!stopNameKey(newName) || newName.length > 100 || /[\u0000-\u001f\u007f]/u.test(newName)) {
      throw fail(400, '请输入有效的站名，最多 100 字。');
    }
    return newName;
  }

  router.post('/station-rename/workspace', route(async (req, res) => {
    stationRenameName(req.body?.newName);
    const { groups } = await stationPlan(req.body);
    if (!Array.isArray(req.body?.cities) || !Array.isArray(req.body?.completedCities)) throw fail(400, '请先核对途经城市。');
    const expected = new Map<string, unknown>(req.body.cities.map((entry: { city?: unknown; directions?: unknown }) =>
      [cityKey(entry?.city), entry?.directions]));
    const completed = new Set<string>(req.body.completedCities.map(cityKey));
    const selected = groups.filter(group => !completed.has(group.city));
    if (selected.length !== expected.size || selected.some(group => expected.get(group.city) !== group.lines.length))
      throw fail(409, '站点途经线路已变化，请在工作区重新核对站名修改。');
    res.json({ groups: selected.map(group => ({
      city: group.city,
      lines: group.lines.map(({ line, target }) => ({ line, target, base: lineHash(line) })),
    })) });
  }));

  const recordContribution = db.prepare(
    'INSERT INTO edit_contributions(order_id,version,accepted_at,source,source_note) VALUES(?,?,?,?,?)');
  router.post('/station-rename', route(async (req, res, user) => {
    const contribution = readContribution(req.body?.contribution);
    const newName = stationRenameName(req.body?.newName);
    const reason = cleanReason(req.body?.reason ?? '');
    assertClean(newName, '站名');
    assertClean(reason, '变更理由');
    if (!reason) throw fail(400, '请填写修改理由。');
    const inputPhotos: unknown = req.body?.photos ?? [];
    if (!Array.isArray(inputPhotos) || inputPhotos.length > 5) throw fail(400, '最多上传五张审核图片。');
    const photos = inputPhotos.map(decodeReviewPhoto);
    const { groups, version } = await stationPlan(req.body);
    if (req.body?.version !== version) throw fail(409, '站点线路已更新，请重新确认后提交。');
    const ready = groups.map(group => ({
      ...group,
      changes: group.lines.flatMap(({ line, target, indices }) => {
        const proposedLine = renameStationOnLine(line, indices, newName);
        if (proposedLine.name.length > 200) throw fail(400, '新站名会使部分线路名称超过 200 字，请缩短站名。');
        const changed = compareLine(line, proposedLine, target);
        return changed.kind === 'modified' ? [{ target, lineName: changed.name, fields: JSON.stringify(changed.fields),
          before: changed.before!, data: JSON.stringify(proposedLine) }] : [];
      }),
    })).filter(group => group.changes.length);
    if (!ready.length) throw fail(400, '站名没有变化。');
    const now = Date.now();
    const orders: string[] = [];
    const insertOrder = db.prepare("INSERT INTO edit_orders(id,author,city,mode,revision,state,created,updated) VALUES(?,?,?,'mixed',?,'pending',?,?)");
    const insertDetails = db.prepare('INSERT INTO edit_submission_details(order_id,author_name,manager_only) VALUES(?,?,?)');
    const insertItem = db.prepare("INSERT INTO edit_items(order_id,item_id,target,name,kind,fields,before,reason,line) VALUES(?,?,?,?,'modified',?,?,?,?)");
    const insertPool = db.prepare("INSERT INTO edit_pool(id,city,target,name,action,line,order_id,item_id,author,created) VALUES(?,?,?,?,'modify',?,?,?,?,?)");
    const pending = db.prepare('SELECT 1 FROM edit_pool WHERE city=? AND target=? LIMIT 1');
    db.exec('BEGIN IMMEDIATE');
    try {
      if (!owners.has(user.id) && (isBanned(user.id) || readRole(user.id).suspended))
        throw fail(403, '该账号无法提交线路修改。');
      for (const group of ready) {
        if (group.changes.some(item => pending.get(group.city, item.target))) {
          throw fail(409, '部分方向已有待审修改。请等审核完成后，再一起提交该站的更名。');
        }
        const id = randomUUID();
        insertOrder.run(id, user.id, group.city, group.revision, now, now);
        recordContribution.run(id, contribution.version, now, contribution.source, contribution.sourceNote);
        insertDetails.run(id, user.nickname || '未设置昵称', Number(owners.has(user.id)));
        for (const item of group.changes) {
          const itemId = randomUUID();
          insertItem.run(id, itemId, item.target, item.lineName, item.fields, item.before, reason, item.data);
          insertPool.run(id + ':' + itemId, group.city, item.target, item.lineName, item.data, id, itemId, user.id, now);
        }
        orders.push(id);
        if (photos.length) {
          const folder = join(evidenceRoot, id);
          mkdirSync(folder, { recursive: true, mode: 0o700 });
          for (const { bytes, extension } of photos) {
            writeFileSync(join(folder, randomUUID() + '.' + extension), bytes, { mode: 0o600, flag: 'wx' });
          }
        }
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      if (photos.length) for (const id of orders) {
        rmSync(join(evidenceRoot, id), { recursive: true, force: true });
      }
      throw error;
    }
    res.status(201).json({ orders, directions: ready.reduce((count, group) => count + group.changes.length, 0) });
  }));

  router.post('/preview', route(async (req, res) => {
    const city = cityKey(req.body?.city);
    const lines = req.body?.lines;
    if (!Array.isArray(lines) || !lines.length || lines.length > 32) throw fail(400, '每组比对可包含 1 到 32 个方向。');
    const catalog = await baseline.get(city);
    res.json({ revision: catalog.revision, changes: lines.map(line => {
      const parsed = proposed(city, line);
      const delta = baseline.compare(catalog, parsed, undefined, undefined, { skipSuspended: true });
      if (delta.target && (delta.kind === 'modified' || delta.kind === 'deleted')) {
        const pool = poolFor(city, delta.target);
        if (pool) return compareLine(pool.line, parsed, delta.target);
      }
      return delta;
    }) });
  }));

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

  router.get('/returned-drafts', route((req, res, user) => {
    const offset = Number(req.query.offset ?? 0);
    if (!Number.isSafeInteger(offset) || offset < 0) throw fail(400, '分页无效。');
    const rows = db.prepare(`SELECT o.id AS orderId,i.item_id AS itemId,o.city,i.name,o.decision AS rejectionReason,i.kind
      FROM edit_orders o JOIN edit_items i ON i.order_id=o.id
      WHERE o.author=? AND o.state='rejected' AND NOT EXISTS (${alreadyResubmitted}) AND ${notDismissed}
      ORDER BY o.updated DESC,o.id DESC,i.rowid LIMIT 31 OFFSET ?`).all(user.id, offset);
    res.json({ drafts: rows.slice(0,30), next: rows.length > 30 ? offset + 30 : null });
  }));

  router.get('/returned-drafts/:id/:item', route(async (req, res, user) => {
    const { id, item } = req.params;
    const initial = returnedItem(id, item, user);
    const catalog = await baseline.get(initial.city);
    const row = returnedItem(id, item, user);
    const line = JSON.parse(row.line);
    // Target identifiers depend on the published part order. Match the original
    // direction by its saved fingerprint when its identifier has moved.
    const target = row.target ? baseline.findReturnedTarget(catalog, row.target, row.before) : undefined;
    const folder = join(evidenceRoot, row.order_id);
    let photos: string[] = [];
    try {
      photos = readdirSync(folder).filter(file => evidenceName.test(file)
        && (file.startsWith(row.item_id + '_') || !file.includes('_')))
        .sort((a, b) => Number(b.includes('_')) - Number(a.includes('_'))).slice(0, 5)
        .map(file => `data:${media(file)};base64,${readFileSync(join(folder, file)).toString('base64')}`);
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    let base: string | undefined;
    if (target) {
      const entry = catalog.byTarget.get(target);
      base = poolFor(row.city, target)?.hash
        ?? (entry ? lineHash((await catalog.readPart(entry.part)).lines[entry.index]) : undefined);
    }
    res.json({ city: row.city, line, target, base, missingTarget: Boolean(row.target && !target),
      action: row.kind === 'deleted' ? 'delete' : undefined, revision: target ? catalog.revision : undefined,
      reason: row.reason, photos, rejectionReason: row.decision, source: { orderId: id, itemId: item } });
  }));

  router.post('/returned-drafts/:id/:item/dismiss', route((req, res, user) => {
    const row = returnedItem(req.params.id, req.params.item, user);
    db.prepare(`INSERT OR IGNORE INTO edit_returned_dismissals(order_id,item_id,author,dismissed_at)
      VALUES(?,?,?,?)`).run(row.order_id, row.item_id, user.id, Date.now());
    res.json({ dismissed: true });
  }));

  router.post('/orders', route(async (req, res, user) => {
    const city = cityKey(req.body?.city), mode = req.body?.mode;
    if (!['batch', 'draw', 'edit', 'mixed'].includes(mode)) throw fail(400, '提交类型无效。');
    const catalog = await baseline.get(city);
    // Editor drafts carry a per-line base hash; writeItems validates that against
    // the current catalog. Only batch imports need the whole-city revision gate.
    if (mode !== 'mixed' && req.body.revision && req.body.revision !== catalog.revision)
      throw fail(409, '城市数据已更新，请重新比对。');
    const id = randomUUID(), now = Date.now();
    db.prepare('INSERT INTO edit_orders(id,author,city,mode,revision,state,created,updated) VALUES(?,?,?,?,?,?,?,?)')
      .run(id, user.id, city, mode, catalog.revision, 'draft', now, now);
    res.status(201).json({ id });
  }));

  async function writeItems(req: Request, user: User, items: { id: unknown; reason?: unknown; line?: unknown; target?: unknown; action?: unknown; base?: unknown; confirmedRenameFrom?: unknown; source?: { orderId?: unknown; itemId?: unknown } }[]) {
    const order = draftOf(req, user);
    if (!Array.isArray(items) || !items.length || items.length > 32 || (['draw', 'edit'].includes(order.mode) && items.length > 1))
      throw fail(400, '提交条目数量无效。');
    const catalog = await baseline.get(order.city);
    if (order.mode !== 'mixed' && catalog.revision !== order.revision)
      throw fail(409, '城市数据已更新，请重新比对。');
    draftOf(req, user);
    if (readRole(user.id).suspended) throw fail(403, '该账号已暂停线路编辑。');
    const write = db.prepare(`INSERT INTO edit_items(order_id,item_id,target,name,kind,fields,before,reason,line) VALUES(?,?,?,?,?,?,?,?,?)
      ON CONFLICT(order_id,item_id) DO UPDATE SET target=excluded.target,name=excluded.name,kind=excluded.kind,
      fields=excluded.fields,before=excluded.before,reason=excluded.reason,line=excluded.line`);
    db.exec('BEGIN IMMEDIATE');
    try {
      const newNames = new Map(db.prepare("SELECT name,item_id FROM edit_items WHERE order_id=? AND kind='new'").all(order.id)
        .map(row => [nameKey(String(row.name)), row.item_id]));
      const updated = items.map(input => {
        const item = input?.id;
        if (typeof item !== 'string' || !idPattern.test(item)) throw fail(400, '提交条目无效。');
        const reason = cleanReason(input.reason ?? '');
        assertClean(reason, '变更理由');
        if (order.mode === 'batch' && !reason) throw fail(400, '批量新增和修改每条都需要理由。');
        const line = proposed(order.city, input.line);
        const requestedTarget = typeof input.target === 'string' ? input.target : undefined;
        let target = requestedTarget;
        if (requestedTarget && ['edit', 'mixed'].includes(order.mode)) {
          target = baseline.findSubmittedTarget(catalog, requestedTarget, line.id, input.base);
          if (!target || (target !== requestedTarget && poolFor(order.city, requestedTarget))) {
            throw fail(409, '该方向的版本已更新，请重新打开线路后再提交。工作区里的修改仍会保留。');
          }
        }
        const source = input.source;
        if (source !== undefined) {
          const previous = returnedItem(source?.orderId, source?.itemId, user);
          if (previous.city !== order.city || (previous.target
            ? baseline.findReturnedTarget(catalog, previous.target, previous.before) !== target || !target
            : Boolean(target))) throw fail(409, '原线路已更新，请重新打开退回的线路。');
          if (one('SELECT 1 FROM edit_resubmission_items WHERE order_id=? AND source_order=? AND source_item=? AND item_id!=?',
            order.id, previous.order_id, previous.item_id, item)) throw fail(409, '退回线路不能重复提交。');
        }
        const action = input.action === 'delete' ? 'delete' : undefined;
        if (order.mode === 'edit' && !target) throw fail(400, '请选择要修改的线路方向。');
        if (!['edit','mixed'].includes(order.mode) && target) throw fail(400, '该提交方式不支持指定替换目标。');
        if (action === 'delete' && (!target || !['edit', 'mixed'].includes(order.mode)))
          throw fail(400, '仅支持对已有线路提交不存在删除。');
        let delta: RouteDelta = order.mode === 'draw' || (order.mode === 'mixed' && !target)
          ? { kind: 'new', name: line.name, fields: [], target: undefined, before: undefined }
          : baseline.compare(catalog, line, target, action, { skipSuspended: order.mode === 'batch' });
        if (delta.target && ['modified', 'deleted', 'unchanged'].includes(delta.kind)) {
          const pool = poolFor(order.city, delta.target);
          const originalName = pool?.line.name ?? catalog.byTarget.get(delta.target)?.name;
          if (pool) {
            if (typeof input.base === 'string' && input.base !== pool.hash)
              throw fail(409, '该线路已有新的待审修改，请重新打开线路后再提交。');
            delta = compareLine(pool.line, line, delta.target, action);
          } else if (typeof input.base === 'string' && delta.before && input.base !== delta.before) {
            throw fail(409, '该线路已有新的待审修改，请重新打开线路后再提交。');
          }
          if (order.mode !== 'batch' && delta.kind === 'modified' && originalName
            && routeFamilyIdentity(originalName) !== routeFamilyIdentity(line.name) && input.confirmedRenameFrom !== originalName) {
            throw Object.assign(fail(409, `这次提交会把「${originalName}」改为「${line.name}」。如需另建，请使用「基于此线路新建」。`), {
              routeRename: { item, from: originalName, to: line.name },
            });
          }
        }
        if (delta.kind === 'new') {
          const key = nameKey(line.name);
          if (newNames.has(key) && newNames.get(key) !== item) throw fail(409, '同一方向不能重复提交。');
          newNames.set(key, item);
        }
        if (delta.kind === 'ambiguous') throw fail(409, '线路匹配不明确，请单独选择线路方向后修改。');
        if (delta.kind === 'unchanged') throw fail(400, '线路没有变化。');
        if (order.mode === 'edit' && !['modified', 'deleted'].includes(delta.kind)) throw fail(409, '原线路已改变，请重新打开线路详情。');
        if (['draw','edit'].includes(order.mode) && one('SELECT item_id FROM edit_items WHERE order_id=? AND item_id!=?', order.id, item))
          throw fail(409, '单线路提交只能包含一个方向。');
        if (delta.target && one('SELECT item_id FROM edit_items WHERE order_id=? AND target=? AND item_id!=?', order.id, delta.target, item))
          throw fail(409, '一次提交只能修改同一方向一次。');
        write.run(order.id, item, delta.target ?? null, delta.name ?? line.name, delta.kind, JSON.stringify(delta.fields),
          delta.before ?? null, reason, JSON.stringify(line));
        db.prepare('DELETE FROM edit_resubmission_items WHERE order_id=? AND item_id=?').run(order.id, item);
        if (source) db.prepare('INSERT INTO edit_resubmission_items VALUES(?,?,?,?)')
          .run(order.id, item, source.orderId as string, source.itemId as string);
        return { item, kind: delta.kind, fields: delta.fields };
      });
      if (one('SELECT count(*) AS count FROM edit_items WHERE order_id=?', order.id)!.count > 10000)
        throw fail(400, '一次提交最多包含 10000 个方向。');
      db.exec('COMMIT');
      return updated;
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  router.put('/orders/:id/items/:item', route(async (req, res, user) => {
    const [item] = await writeItems(req, user, [{ ...req.body, id: req.params.item }]);
    res.json(item);
  }));
  router.put('/orders/:id/items', route(async (req, res, user) => {
    res.json({ items: await writeItems(req, user, req.body?.items) });
  }));

  const evidenceName = /^(?:[a-f0-9-]{36}_)?[a-f0-9-]{36}\.(?:jpeg|png|webp)$/i;
  const media = (name: string) => name.endsWith('.png') ? 'image/png' : name.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
  router.post('/orders/:id/evidence', route((req, res, user) => {
    const order = draftOf(req, user), photo = req.body?.image;
    const { bytes, extension } = decodeReviewPhoto(photo);
    const folder = join(evidenceRoot, order.id);
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const item = req.body?.item;
    if (item !== undefined && (typeof item !== 'string' || !idPattern.test(item)
      || !one('SELECT 1 FROM edit_items WHERE order_id=? AND item_id=?', order.id, item)))
      throw fail(400, '请选择图片所属线路。');
    const prefix = item ? item + '_' : '';
    const files = readdirSync(folder);
    if (files.filter(file => item ? file.startsWith(prefix) : !file.includes('_')).length >= 5 || files.length >= 500)
      throw fail(400, '每条线路最多上传五张审核图片，一次提交最多五百张。');
    const name = prefix + randomUUID() + '.' + extension;
    writeFileSync(join(folder, name), bytes, { mode: 0o600, flag: 'wx' });
    res.status(201).json({ name });
  }));

  const mayReadOrder = (order: Order, user: User, role: Role) => {
    if (order.author !== user.id && (order.state === 'draft' || (!owners.has(user.id) && (restricted(order) || !canReviewCity(role, order.city)))))
      throw fail(404, '提交记录不存在。');
  };
  router.get('/orders/:id/evidence/:file', route((req, res, user, role) => {
    const order = orderFor(req.params.id);
    mayReadOrder(order, user, role);
    const file = String(req.params.file);
    if (!['draft', 'pending'].includes(order.state) || !evidenceName.test(file))
      throw fail(404, '图片已过期。');
    try {
      const data = readFileSync(join(evidenceRoot, order.id, file));
      res.set({ 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' }).type(media(file)).send(data);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw fail(404, '图片已过期。');
      throw error;
    }
  }));

  router.post('/orders/:id/submit', route(async (req, res, user) => {
    const order = draftOf(req, user);
    const contribution = readContribution(req.body?.contribution);
    const catalog = await baseline.get(order.city);
    if (order.mode !== 'mixed' && catalog.revision !== order.revision)
      throw fail(409, '城市数据已更新，请重新比对。');
    if (!one('SELECT 1 FROM edit_items WHERE order_id=? LIMIT 1', order.id)) throw fail(400, '请先添加要提交的线路。');
    const retargeted: { item: string; target: string; previousTarget: string }[] = [];
    if (order.mode === 'mixed') {
      const items = db.prepare(`SELECT item_id,target,kind,before,json_extract(line,'$.id') AS line_id FROM edit_items
        WHERE order_id=? AND target IS NOT NULL AND kind IN ('modified','deleted')`).all(order.id) as
        { item_id: string; target: string; kind: string; before: string | null; line_id?: string }[];
      const usedTargets = new Set<string>();
      for (const item of items) {
        const target = baseline.findSubmittedTarget(catalog, item.target, item.line_id ?? '', item.before);
        if (!target) {
          if (item.kind === 'deleted' && !catalog.byId.has(item.line_id ?? '')) continue;
          throw fail(409, '该线路已有新的修改，请重新打开线路后再提交。');
        }
        if (usedTargets.has(target)) throw fail(409, '一次提交只能修改同一方向一次。');
        usedTargets.add(target);
        if (target !== item.target) retargeted.push({ item: item.item_id, target, previousTarget: item.target });
        // A pending pool is the merge base; its own check below validates it.
        if (poolFor(order.city, target)) continue;
        const entry = catalog.byTarget.get(target)!;
        const current = lineHash((await catalog.readPart(entry.part)).lines[entry.index]);
        if (item.before && current !== item.before)
          throw fail(409, '该线路已有新的修改，请重新打开线路后再提交。');
      }
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      const sources = db.prepare('SELECT source_order,source_item FROM edit_resubmission_items WHERE order_id=?').all(order.id);
      for (const source of sources) returnedItem(source.source_order, source.source_item, user);
      for (const { item, target, previousTarget } of retargeted) {
        if (poolFor(order.city, previousTarget))
          throw fail(409, '该线路已有新的待审修改，请重新打开线路后再提交。');
        db.prepare('UPDATE edit_items SET target=? WHERE order_id=? AND item_id=?').run(target, order.id, item);
      }
      const now = Date.now();
      const pooled = db.prepare(`SELECT item_id,target,name,kind,line,before FROM edit_items
        WHERE order_id=? AND target IS NOT NULL AND kind IN ('modified','deleted') ORDER BY rowid`).all(order.id) as Row[];
      for (const [index, item] of pooled.entries()) {
        const pool = poolFor(order.city, String(item.target));
        if (pool && item.before !== pool.hash)
          throw fail(409, '该线路已有新的待审修改，请重新打开线路后再提交。');
        if (pool && pool.row.order_id !== order.id) {
          const owner = one('SELECT state FROM edit_orders WHERE id=?', String(pool.row.order_id));
          if (owner?.state === 'pending') {
            db.prepare("UPDATE edit_orders SET state='merged',superseded_by=?,updated=? WHERE id=? AND state='pending'")
              .run(order.id, now, String(pool.row.order_id));
          }
        }
        db.prepare('DELETE FROM edit_pool WHERE order_id=? AND item_id=?').run(order.id, String(item.item_id));
        db.prepare(`INSERT INTO edit_pool(id,city,target,name,action,line,order_id,item_id,author,created)
          VALUES(?,?,?,?,?,?,?,?,?,?)`).run(
          `${order.id}:${item.item_id}`, order.city, String(item.target), String(item.name),
          item.kind === 'deleted' ? 'delete' : 'modify', String(item.line), order.id, String(item.item_id),
          user.id, now + index);
      }
      const result = db.prepare("UPDATE edit_orders SET state='pending',updated=? WHERE id=? AND state='draft'").run(now, order.id);
      if (!result.changes) throw fail(409, '已送审。');
      recordContribution.run(order.id, contribution.version, now, contribution.source, contribution.sourceNote);
      db.prepare('INSERT INTO edit_submission_details(order_id,author_name,manager_only) VALUES(?,?,?)')
        .run(order.id, user.nickname || '未设置昵称', Number(restricted(order)));
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    res.json({ id: order.id, state: 'pending' });
  }));

  router.get('/reviewer-contribution', route((req, res, user) => {
    const row = one('SELECT version,accepted_at AS acceptedAt FROM edit_reviewer_contributions WHERE reviewer=?', user.id);
    res.json({ accepted: row?.version === reviewerContributionVersion, version: row?.version, acceptedAt: row?.acceptedAt });
  }));

  router.post('/reviewer-contribution', route((req, res, user) => {
    if (req.body?.accepted !== true || req.body?.version !== reviewerContributionVersion)
      throw fail(400, '请确认当前版本的审核贡献署名说明。');
    const now = Date.now();
    db.prepare(`INSERT INTO edit_reviewer_contributions(reviewer,version,accepted_at) VALUES(?,?,?)
      ON CONFLICT(reviewer) DO UPDATE SET version=excluded.version,accepted_at=excluded.accepted_at`)
      .run(user.id, reviewerContributionVersion, now);
    res.json({ accepted: true, version: reviewerContributionVersion, acceptedAt: now });
  }));

  router.delete('/orders/:id', route((req, res, user) => {
    const order = draftOf(req, user);
    db.prepare("DELETE FROM edit_orders WHERE id=? AND state='draft'").run(order.id);
    rmSync(join(evidenceRoot, order.id), { recursive: true, force: true });
    res.json({ deleted: true });
  }));

  router.get('/orders', route((req, res, user, role) => {
    if (req.query.review === '1') {
      const manager = owners.has(user.id);
      if (!manager && (!role.admin || !role.cities.length)) throw fail(403, '暂无审核权限。');
      const selected = req.query.city === undefined ? '' : cityKey(req.query.city);
      if (selected && !manager && !canReviewCity(role, selected)) throw fail(403, '你无权审核这个城市。');
      const cities = selected ? [selected] : role.cities;
      const scope = manager && !selected ? '' : ' AND o.city IN (' + cities.map(() => '?').join(',') + ')';
      const restriction = manager || !owners.size ? '' : `AND o.author NOT IN (${[...owners].map(() => '?').join(',')})`;
      const offset = Math.max(0, Number.parseInt(String(req.query.offset), 10) || 0);
      const rows = db.prepare(`SELECT o.*,(SELECT count(*) FROM edit_items WHERE order_id=o.id) AS count FROM edit_orders o
        WHERE o.state='pending' ${scope} ${restriction} ORDER BY updated DESC,id DESC LIMIT 51 OFFSET ?`)
        .all(...(scope ? cities : []), ...(manager ? [] : [...owners]), offset);
      return res.json({ orders: rows.slice(0, 50).map(shownOrder), hasMore: rows.length > 50 });
    }
    const rows = db.prepare(`SELECT o.*,(SELECT count(*) FROM edit_items WHERE order_id=o.id) AS count FROM edit_orders o
      WHERE author=? AND state!='draft' ORDER BY updated DESC LIMIT 100`).all(user.id);
    res.json({ orders: rows.map(shownOrder) });
  }));

  router.get('/orders/:id', route(async (req, res, user, role) => {
    const order = orderFor(req.params.id);
    mayReadOrder(order, user, role);
    const offset = Math.max(0, Math.min(10000, Number.parseInt(String(req.query.offset), 10) || 0));
    const kind = ['new','modified','deleted'].includes(String(req.query.kind)) ? String(req.query.kind) : '';
    const field = ['name','geometry','stops','schedule','status'].includes(String(req.query.field)) ? String(req.query.field) : '';
    const where = "order_id=? AND (?='' OR kind=?) AND (?='' OR EXISTS(SELECT 1 FROM json_each(edit_items.fields) WHERE value=?))";
    const filters = [order.id, kind, kind, field, field];
    const catalog = order.state === 'pending' ? await baseline.get(order.city) : undefined;
    mayReadOrder(orderFor(order.id), user, readRole(user.id));
    const items = db.prepare(`SELECT item_id,name,kind,fields,reason FROM edit_items WHERE ${where} ORDER BY rowid LIMIT 100 OFFSET ?`)
      .all(...filters, offset).map(row => ({ ...row, fields: JSON.parse(String(row.fields)),
        sameName: catalog && row.kind === 'new' ? sameName(catalog, String(row.name)).length : 0 }));
    let evidence: string[] = [];
    if (order.state === 'pending') {
      try { evidence = readdirSync(join(evidenceRoot, order.id)); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    }
    const contribution = one('SELECT version,accepted_at AS acceptedAt,source,source_note AS sourceNote FROM edit_contributions WHERE order_id=?', order.id);
    res.set('Cache-Control', 'private, no-store').json({ order: shownOrder(order), contribution, canReview: mayReview(order, user, role), items, evidence,
      total: one(`SELECT count(*) AS count FROM edit_items WHERE ${where}`, ...filters)?.count });
  }));

  router.get('/orders/:id/items/:item', route(async (req, res, user, role) => {
    const order = orderFor(req.params.id);
    mayReadOrder(order, user, role);
    const item = one(`SELECT i.line,i.name,i.kind,i.target,i.before,i.reason,
      r.target AS replacement,r.before AS replacementBefore
      FROM edit_items i LEFT JOIN edit_replacements r USING(order_id,item_id)
      WHERE i.order_id=? AND i.item_id=?`, order.id, String(req.params.item));
    if (!item) throw fail(404, '提交条目不存在。');
    const catalog = await baseline.get(order.city);
    const proposedLine = JSON.parse(item.line);
    const replacementTarget = item.replacement
      ? (catalog.byTarget.has(item.replacement)
        ? item.replacement
        : baseline.findReturnedTarget(catalog, item.replacement, item.replacementBefore || ''))
      : undefined;
    let entry = replacementTarget ? catalog.byTarget.get(replacementTarget) : undefined;
    if (!entry && item.target) {
      const target = baseline.findReturnedTarget(catalog, item.target, item.before || '');
      entry = target ? catalog.byTarget.get(target) : undefined;
    }
    if (!entry && proposedLine?.id) {
      const sameId = catalog.byId.get(proposedLine.id) ?? [];
      if (sameId.length === 1) entry = sameId[0];
    }
    const valid = entry && (!item.replacement ||
      baseline.compare(catalog, proposedLine, entry.target).before === item.replacementBefore);
    const old = valid ? (await catalog.readPart(entry.part)).lines[entry.index] : null;
    const fresh = orderFor(order.id), currentRole = readRole(user.id);
    mayReadOrder(fresh, user, currentRole);
    const options = fresh.state === 'pending' && item.kind === 'new' && mayReview(fresh, user, currentRole)
      ? sameName(catalog, item.name).map(({ target, name }) => ({ target, name })) : [];
    res.json({ old, proposed: item.kind === 'deleted' ? null : proposedLine, kind: item.kind,
      baselineChanged: catalog.revision !== order.revision,
      options, replacement: item.replacement ?? null, revision: catalog.revision });
  }));

  router.put('/orders/:id/items/:item/replacement', route(async (req, res, user) => {
    const order = orderFor(req.params.id);
    const catalog = await baseline.get(order.city);
    const fresh = orderFor(order.id);
    if (!mayReview(fresh, user, readRole(user.id))) throw fail(403, '你无权审核此提交。');
    if (fresh.state !== 'pending' || req.body?.revision !== catalog.revision)
      throw fail(409, '提交或城市线路已更新，请重新打开。');
    const item = one('SELECT item_id,name,kind,line FROM edit_items WHERE order_id=? AND item_id=?', order.id, String(req.params.item));
    if (!item || item.kind !== 'new') throw fail(404, '新增线路不存在。');
    const target = req.body?.target;
    if (target === null) {
      db.prepare('DELETE FROM edit_replacements WHERE order_id=? AND item_id=?').run(order.id, item.item_id);
    } else {
      if (typeof target !== 'string' || !sameName(catalog, item.name).some(entry => entry.target === target))
        throw fail(400, '请选择同名线路的覆盖方向。');
      if (one('SELECT 1 FROM edit_replacements WHERE order_id=? AND target=? AND item_id!=?', order.id, target, item.item_id)
        || one('SELECT 1 FROM edit_items WHERE order_id=? AND target=?', order.id, target))
        throw fail(409, '该方向已在本次提交中被修改或覆盖。');
      const delta = baseline.compare(catalog, JSON.parse(item.line), target);
      db.prepare(`INSERT INTO edit_replacements(order_id,item_id,target,before) VALUES(?,?,?,?)
        ON CONFLICT(order_id,item_id) DO UPDATE SET target=excluded.target,before=excluded.before`)
        .run(order.id, item.item_id, target, delta.before!);
    }
    res.json({ ok: true });
  }));

  async function reviewOrders(user: User, role: Role, ids: unknown, decision: unknown, reason: unknown) {
    if (!Array.isArray(ids) || !ids.length || ids.length > 50) throw fail(400, '请选择 1 到 50 条审核记录。');
    if (decision !== 'approved' && decision !== 'rejected') throw fail(400, '审核结论无效。');
    const note = cleanReason(reason ?? '');
    if (decision === 'rejected' && !note) throw fail(400, '请填写拒绝理由。');
    const orders = [...new Set(ids)].map(orderFor);
    for (const order of orders) {
      if (!mayReview(order, user, role)) throw fail(403, '你无权审核其中一项提交。');
      if (order.state !== 'pending') throw fail(409, '其中一项提交已审核。');
    }
    const reviewedAt = Date.now();
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const order of orders) {
        if (!mayReview(order, user, readRole(user.id))) throw fail(403, '审核权限已变更。');
        const result = db.prepare("UPDATE edit_orders SET state=?,reviewer=?,decision=?,updated=? WHERE id=? AND state='pending'")
          .run(decision, user.id, note, reviewedAt, order.id);
        if (!result.changes) throw fail(409, '其中一项提交已审核。');
        db.prepare(`INSERT INTO edit_submission_details(order_id,author_name,manager_only,reviewer_name,publish_requested) VALUES(?,?,?,?,?)
          ON CONFLICT(order_id) DO UPDATE SET reviewer_name=excluded.reviewer_name,publish_requested=excluded.publish_requested`)
          .run(order.id, one('SELECT nickname FROM edit_users WHERE id=?', order.author)?.nickname || '未设置昵称',
            Number(restricted(order)), user.nickname || '未设置昵称', decision === 'approved' ? reviewedAt : null);
        notifications.send(order.author, decision === 'approved' ? 'route_approved' : 'route_rejected', {
          city: order.city, reference: order.id, reason: decision === 'rejected' ? note : '', sender: user.id,
        });
        if (decision === 'approved') {
          db.prepare('INSERT INTO edit_change_history(order_id,city,approved_at) VALUES(?,?,?)').run(order.id, order.city, reviewedAt);
          db.prepare(`DELETE FROM edit_change_history WHERE city=? AND order_id NOT IN (
            SELECT order_id FROM edit_change_history WHERE city=? ORDER BY approved_at DESC,order_id DESC LIMIT 5
          )`).run(order.city, order.city);
        } else {
          const superseded = db.prepare(`SELECT o.id,
            (SELECT publish_requested FROM edit_submission_details WHERE order_id=o.id) AS publish_requested
            FROM edit_orders o WHERE o.superseded_by=? AND o.state='merged'`).all(order.id) as Row[];
          for (const row of superseded) {
            db.prepare("UPDATE edit_orders SET state=?,superseded_by=NULL,updated=? WHERE id=? AND state='merged'")
              .run(row.publish_requested != null ? 'approved' : 'pending', reviewedAt, row.id);
          }
          db.prepare('DELETE FROM edit_pool WHERE order_id=?').run(order.id);
        }
      }
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    if (decision === 'approved') for (const order of orders) {
      try { rmSync(join(evidenceRoot, order.id), { recursive: true, force: true }); }
      catch (error) { console.error('Could not remove review evidence', order.id, error); }
    }
    return { state: decision, count: orders.length };
  }

  router.post('/orders/review', route(async (req, res, user, role) =>
    res.json(await reviewOrders(user, role, req.body?.ids, 'approved', ''))));
  router.post('/orders/:id/review', route(async (req, res, user, role) =>
    res.json(await reviewOrders(user, role, [req.params.id], req.body?.decision, req.body?.reason))));

  router.get('/applications', route((_req, res, user) =>
    res.json({ applications: db.prepare('SELECT id,city,status,created FROM reviewer_applications WHERE author=? ORDER BY created DESC LIMIT 100').all(user.id) })));

  router.post('/applications', route(async (req, res, user, role) => {
    const city = cityKey(req.body?.city);
    const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    const reason = cleanReason(req.body?.reason);
    if (!reason || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw fail(400, '请填写有效的联系邮箱和申请理由。');
    if (owners.has(user.id) || canReviewCity(role, city)) throw fail(409, '此账号已拥有该城市的审核权限。');
    if (!(await baseline.get(city)).byTarget.size) throw fail(400, '请选择已收录线路的城市。');
    if (one("SELECT 1 FROM reviewer_applications WHERE author=? AND city=? AND status='pending'", user.id, city))
      throw fail(409, '该城市已有待处理的申请。');
    if (one("SELECT count(*) AS count FROM reviewer_applications WHERE author=? AND status='pending'", user.id)!.count >= 10)
      throw fail(409, '请等待已有申请处理完成。');
    const id = randomUUID();
    db.prepare("INSERT INTO reviewer_applications(id,author,city,email,reason,status,created) VALUES(?,?,?,?,?,'pending',?)")
      .run(id,user.id,city,email,reason,Date.now());
    res.status(201).json({ id });
  }));

  router.post('/admin/city-replacement', route((req, _res, user, _role, next) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    next();
  }), express.raw({ type: 'application/octet-stream', limit: '512mb', inflate: false }), route((req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    const city = cityKey(req.query.city), crs = String(req.query.crs ?? ''), format = req.query.format === 'dataset-gz' ? 'dataset-gz' : 'bundle';
    if (!['wgs84', 'gcj02', 'bd09'].includes(crs) || !Buffer.isBuffer(req.body) || !req.body.length)
      throw fail(400, '请选择坐标系和有效的 Bundle 文件。');
    if (format === 'dataset-gz' && (req.body.length < 2 || req.body[0] !== 0x1f || req.body[1] !== 0x8b))
      throw fail(400, '压缩数据包格式无效，请重新选择文件。');
    const id = randomUUID(), now = Date.now();
    db.exec('BEGIN IMMEDIATE');
    try {
      if (one("SELECT 1 FROM edit_orders WHERE mode='replace' AND state='approved' AND city=?", city))
        throw fail(409, '这个城市已有整城覆盖正在发布。');
      db.prepare("INSERT INTO edit_orders(id,author,city,mode,revision,state,created,updated,reviewer,decision) VALUES(?,?,?,'replace','','approved',?,?,?,'整城 Bundle 覆盖')")
        .run(id, user.id, city, now, now, user.id);
      db.prepare('INSERT INTO edit_submission_details(order_id,author_name,manager_only,reviewer_name,publish_requested) VALUES(?,?,1,?,?)')
        .run(id, user.nickname, user.nickname, now);
      db.prepare('INSERT INTO edit_city_replacements(order_id,crs,bundle) VALUES(?,?,?)').run(id, format === 'dataset-gz' ? 'dataset-gz' : crs, req.body);
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    res.status(202).json({ id });
  }));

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
    res.json({ applications: db.prepare(`SELECT a.*,u.nickname FROM reviewer_applications a JOIN edit_users u ON a.author=u.id
      WHERE a.status='pending' ORDER BY a.created LIMIT 100`).all() });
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
          .run(JSON.stringify([...new Set([...role.cities, application.city])]),application.author);
      }
      const result = db.prepare("UPDATE reviewer_applications SET status=? WHERE id=? AND status='pending'")
        .run(status, String(req.params.id));
      if (!result.changes) throw fail(409, '该申请已经处理。');
      notifications.send(application.author, status === 'approved' ? 'reviewer_approved' : 'reviewer_rejected', {
        city: application.city, reference: String(req.params.id), reason: status === 'rejected' ? reason : '', sender: user.id,
      });
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    res.json({ status });
  }));

  const beijingDay = (offsetDays = 0) => {
    const ms = Date.now() + (8 * 3600 + offsetDays * 86400) * 1000;
    return new Date(ms).toISOString().slice(0, 10);
  };
  const visitSalt = env.RATE_LIMIT_SALT || env.ROUTE_ADMIN_SESSION_SECRET || 'busline-visit-v1';
  const botPattern = /bot|spider|crawl|headless|slurp|mediapartners|facebookexternalhit|curl|wget|python|go-http-client/i;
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
              db.prepare('UPDATE site_visit_logs SET location = ? WHERE day = ? AND ip = ? AND location = \'\'').run(normalized, day, ip);
            }
            db.prepare('UPDATE site_feedback SET location = ? WHERE ip = ? AND location = \'\'').run(normalized, ip);
          } catch { /* ignore */ }
        }
        return normalized;
      })
      .catch(() => '')
      .finally(() => { ipGeoInflight.delete(ip); });
    ipGeoInflight.set(ip, task);
    return task;
  };

  const FEEDBACK_COOLDOWN_MS = 12 * 60 * 60 * 1000;
  const feedbackIpLastSubmit = new Map<string, number>();

  router.post('/feedback', (req, res, next) => {
    try {
      const rawContent = typeof req.body?.content === 'string' ? req.body.content : '';
      const content = rawContent.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
      const charLen = Array.from(content).length;
      if (charLen < 1) throw fail(400, '反馈内容不能为空。');
      if (charLen > 100) throw fail(400, '反馈内容最多 100 字。');
      assertClean(content, '反馈内容', 'comments');
      const forwarded = typeof req.headers['x-forwarded-for'] === 'string' ? req.headers['x-forwarded-for'].split(',')[0].trim() : '';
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
    } catch (error) { next(error); }
  });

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
      id: number; ip: string; location: string; content: string; createdAt: number;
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

  router.post('/visit', (req, res) => {
    try {
      const ua = String(req.headers['user-agent'] || '').slice(0, 200);
      if (!ua || botPattern.test(ua)) {
        res.status(204).end();
        return;
      }
      const forwarded = typeof req.headers['x-forwarded-for'] === 'string' ? req.headers['x-forwarded-for'].split(',')[0].trim() : '';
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
    const uniqueIps = Number(one('SELECT count(DISTINCT ip) AS count FROM site_visit_logs WHERE day = ?', day)?.count ?? 0);
    const lastPage = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, lastPage);
    const rows = db.prepare(
      `SELECT id, visited_at AS visitedAt, ip, location, path FROM site_visit_logs ${where} ORDER BY visited_at DESC, id DESC LIMIT ? OFFSET ?`
    ).all(...params, limit, (safePage - 1) * limit) as { id: number; visitedAt: number; ip: string; location: string; path: string }[];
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
    res.json({ day, total, uniqueIps, page: safePage, lastPage, records: rows });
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
      clauses.push('(r.city LIKE ? OR r.route_key LIKE ? OR r.user_id LIKE ? OR coalesce(u.nickname, \'\') LIKE ?)');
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
      const result = db.prepare('DELETE FROM route_ratings WHERE city = ? AND route_key = ? AND user_id = ?').run(city, routeKey, userId);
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
    const where = q ? 'WHERE (c.city LIKE ? OR c.route_key LIKE ? OR c.content LIKE ? OR c.user_id LIKE ? OR coalesce(u.nickname, \'\') LIKE ?)' : '';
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
      id: number; city: string; routeKey: string; userId: string; nickname: string; content: string; createdAt: number;
      punctuality: number | null; headway: number | null; comfort: number | null; speed: number | null;
    }[];
    const records = rawRecords.map(r => {
      let overall: number | null = null;
      if (r.punctuality != null && r.comfort != null && r.speed != null) {
        const dims = [r.punctuality, r.headway, r.comfort, r.speed].filter((v): v is number => v != null);
        overall = round1((dims.reduce((sum, v) => sum + v, 0) / dims.length) * 2);
      }
      return { id: r.id, city: r.city, routeKey: r.routeKey, userId: r.userId, nickname: r.nickname, content: r.content, createdAt: r.createdAt, overall };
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
    const rawDaily = db.prepare('SELECT day, pv, uv FROM site_daily_stats WHERE day >= ? ORDER BY day ASC').all(day14) as { day: string; pv: number; uv: number }[];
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
    } catch (error) { next(error); }
  });

  router.get('/search/directions', async (req, res, next) => {
    try {
      const city = cityKey(req.query.city);
      const name = typeof req.query.name === 'string' ? req.query.name.trim() : '';
      if (!name || name.length > 200) throw fail(400, '缺少线路名称。');
      const indexed = searchService.getDirections(city, name);
      const directions = indexed.length ? indexed : await baseline.directions(city, name);
      res.set('Cache-Control', 'public, max-age=60').json({ directions: directions.map(direction => {
        const named = contestRouteEndpoints(direction.name);
        if (!named || stopNameKey(named.start) !== stopNameKey(direction.endStop ?? '')
          || stopNameKey(named.end) !== stopNameKey(direction.startStop ?? '')) return direction;
        return { ...direction, startStop: direction.endStop, endStop: direction.startStop };
      }) });
    } catch (error) { next(error); }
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
    } catch (error) { next(error); }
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
  const publicRoles = (roles: unknown) => String(roles ?? '').split(',').filter((role): role is 'author' | 'reviewer' =>
    role === 'author' || role === 'reviewer').sort();
  const publicContributor = async (id: string, nickname: string | undefined, publicId: string, roles: ('author' | 'reviewer')[]) => {
    const profile = await publicContributorProfile(id);
    const hasAvatar = profile.avatarUrl?.startsWith('https://') || profile.avatarUrl?.startsWith('/account-gateway/');
    return { id: publicId, name: profile.name || nickname || '线路贡献者', roles,
      avatarUrl: hasAvatar ? `/route-editor/public-contributors/${encodeURIComponent(publicId)}/avatar` : undefined };
  };
  const publicIdPattern = /^[A-Za-z0-9_-]{16,32}$/;

  router.get('/public-contributors', async (req, res, next) => {
    try {
      const city = cityKey(req.query.city);
      const offset = Math.max(0, Math.min(10000, Number.parseInt(String(req.query.offset), 10) || 0));
      const limit = 24;
      const rows = publicCityContributors.all(city, city, reviewerCreditCutoff, limit + 1, offset) as
        { id: string; roles?: string; nickname?: string; public_contributor_id?: string | null }[];
      const contributors = await Promise.all(rows.slice(0, limit).map(row => {
        const publicId = publicIdFor(row.id, row.public_contributor_id);
        return publicContributor(row.id, row.nickname, publicId, publicRoles(row.roles));
      }));
      res.set('Cache-Control', 'public, max-age=60').json({ contributors, next: rows.length > limit ? offset + limit : null });
    } catch (error) { next(error); }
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
    } catch (error) { next(error); }
  });

  router.get('/public-contributors/:id', async (req, res, next) => {
    try {
      const publicId = req.params.id;
      if (!publicIdPattern.test(publicId)) throw fail(404, '未找到贡献者。');
      const user = one('SELECT id,nickname FROM edit_users WHERE public_contributor_id=?', publicId);
      if (!user) throw fail(404, '未找到贡献者。');
      const cities = publicContributorCities.all(user.id, user.id, user.id, user.id, reviewerCreditCutoff)
        .map(row => {
          const authorCount = Number(row.authorCount) || 0, reviewerCount = Number(row.reviewerCount) || 0;
          const roles = [...(authorCount ? ['author'] : []), ...(reviewerCount ? ['reviewer'] : [])] as ('author' | 'reviewer')[];
          return { city: String(row.city), count: Number(row.count) || 0, roles };
        }).filter(row => row.count > 0);
      if (!cities.length) throw fail(404, '未找到贡献者。');
      const roles = [...new Set(cities.flatMap(row => row.roles))].sort() as ('author' | 'reviewer')[];
      const contributor = await publicContributor(String(user.id), typeof user.nickname === 'string' ? user.nickname : undefined,
        publicId, roles);
      res.set('Cache-Control', 'public, max-age=60').json({ ...contributor, cities });
    } catch (error) { next(error); }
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
    } catch (error) { next(error); }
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

  router.get('/admin/orders', route((req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    const state = ['pending', 'approved', 'rejected', 'published', 'conflict'].includes(String(req.query.state)) ? String(req.query.state) : '';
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
      db.prepare('INSERT OR REPLACE INTO edit_admin_attempts VALUES(?,?,?)').run(user.id, attempts + 1, attempts ? row!.expires : now + 900000);
      throw fail(401, '管理员密钥不正确。');
    }
    db.prepare('DELETE FROM edit_admin_attempts WHERE id=?').run(user.id);
    const until = now + 3600000;
    res.cookie('__Host-busline_route_admin', until + '.' + sign(user.id, until),
      { secure: true, httpOnly: true, sameSite: 'strict', path: '/', maxAge: 3600000 });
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
      return { ...account, nickname: row?.nickname || account.nickname, admin: row?.admin === 1,
        banned: !owners.has(account.id) && row?.banned === 1, suspended: !owners.has(account.id) && row?.suspended === 1, cities: JSON.parse(row?.cities ?? '[]') as string[], owner: owners.has(account.id) };
    });
    const reviewers = users.filter(row => row.owner || (row.admin && !row.suspended && !row.banned && row.cities.length > 0)).length;
    const suspended = users.filter(row => row.suspended).length;
    const pending = Number(one("SELECT count(*) AS total FROM edit_orders WHERE state='pending'")?.total ?? 0);
    const waitingPublication = Number(one("SELECT count(*) AS total FROM edit_orders WHERE state='approved'")?.total ?? 0);
    const filter = req.query.filter;
    const filtered = users.filter(row => (row.id.includes(search) || row.nickname.toLowerCase().includes(search) ||
      row.cities.some(city => city.toLowerCase().includes(search))) &&
      (filter === 'reviewers' ? row.owner || (row.admin && !row.suspended && !row.banned && row.cities.length > 0) : filter === 'banned' ? row.banned : filter !== 'suspended' || row.suspended));
    filtered.sort((a, b) => Number(b.owner) - Number(a.owner) || a.nickname.localeCompare(b.nickname, 'zh-CN') || a.id.localeCompare(b.id));
    const lastPage = Math.max(1, Math.ceil(filtered.length / 20));
    const page = Math.max(1, Math.min(lastPage, Number.parseInt(String(req.query.page ?? ''), 10) || 1));
    res.json({ users: filtered.slice((page - 1) * 20, page * 20), page, lastPage, matches: filtered.length,
      directory: Boolean(accountRows), summary: { total: users.length, reviewers, suspended, pending, waitingPublication } });
  }));

  router.post('/admin/users/:id/moderation', route(async (req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    const id = String(req.params.id).toLowerCase();
    const action = req.body?.action;
    if (!idPattern.test(id) || !['warn', 'ban', 'unban'].includes(action)) throw fail(400, '账号操作无效。');
    if (owners.has(id)) throw fail(400, '不能对后台管理员执行此操作。');
    const reason = action === 'unban' ? '' : cleanReason(req.body?.reason ?? '');
    if (action !== 'unban' && !reason) throw fail(400, '请填写理由。');
    const known = readDirectory ? (await readDirectory()).find(candidate => candidate.id === id)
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
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    res.json({ banned: isBanned(id) });
  }));

  router.put('/admin/users/:id', route(async (req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    const id = String(req.params.id).toLowerCase();
    const { admin, cities, suspended } = req.body ?? {};
    if (!idPattern.test(id) || typeof admin !== 'boolean' || !Array.isArray(cities) || cities.length > 400
      || typeof suspended !== 'boolean') throw fail(400, '用户标签无效。');
    if (suspended && owners.has(id)) throw fail(400, '后台管理账号不能在此暂停。');
    const tags = [...new Set(cities.map(cityKey))];
    const known = readDirectory ? (await readDirectory()).find(candidate => candidate.id === id)
      : one('SELECT nickname FROM edit_users WHERE id=?', id);
    if (!known) throw fail(404, '找不到此账号。');
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    db.prepare(`INSERT INTO edit_users(id,nickname,admin,cities,suspended) VALUES(?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET admin=excluded.admin,cities=excluded.cities,suspended=excluded.suspended`)
      .run(id, known.nickname, Number(admin), JSON.stringify(tags), Number(suspended));
    res.json({ saved: true });
  }));

  router.use((error: any, _req: Request, res: Response, _next: express.NextFunction) => {
    const status = [400, 401, 403, 404, 409, 413, 429, 503].includes(error.status) ? error.status : 500;
    if (status === 500) console.error('Route edit request failed', error);
    res.status(status).json({ error: status === 500 ? '线路编辑服务遇到错误。' : error.message,
      ...(status === 409 && error.routeRename ? { routeRename: error.routeRename } : {}) });
  });
  return router;
}
