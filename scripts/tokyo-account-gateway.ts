import { buslineDataRoot } from './scriptRuntime';
import express from 'express';
import { accountBackendUrl } from '../src/utils/accountBackend';
import { randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { handleAccountGateway, type UploadStore } from '../src/server/accountGateway/handler';

const gatewayOrigin = 'https://upload.busline.cc';
const paths = new Set([
  '/game-auth/me', '/game-auth/session', '/game-auth/logout', '/game-auth/delete',
  '/game-auth/password-login', '/game-auth/otp', '/game-auth/verify', '/game-profile', '/game-profile/best-rank',
  '/wechat/callback', '/wechat/login', '/wechat/web-login', '/wechat/qr-login', '/wechat/registration', '/wechat/complete',
  '/contest-leaderboards', '/contest-results', '/transit/realtime/beijing', '/admin/verify',
]);
const runs = /^\/(?:ranked-)?game-runs(?:\/[a-f0-9-]{36}\/(?:pack|question|answer|hint|finish))?$/;

function createAttemptStore(directory: string): UploadStore {
  const pathFor = (key: string) => {
    if (!/^admin-login\/[a-f0-9]{40}\.json$/.test(key)) throw Error('Invalid gateway storage key');
    return join(directory, key.slice('admin-login/'.length));
  };
  return {
    async get(key) {
      try { return JSON.parse(await readFile(pathFor(key), 'utf8')); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; return null; }
    },
    async set(key, value) {
      const target = pathFor(key);
      const temporary = target + '.' + randomUUID();
      await mkdir(directory, { recursive: true, mode: 0o700 });
      try {
        await writeFile(temporary, typeof value === 'string' ? value : Buffer.from(value), { mode: 0o600 });
        await rename(temporary, target);
      } finally { await rm(temporary, { force: true }); }
    },
    async delete(key) { await rm(pathFor(key), { force: true }); },
    async list() { throw Error('Gateway uploads are handled by the Tokyo data service'); },
  };
}

export function createTokyoAccountGateway(env: NodeJS.ProcessEnv, storage: string, transport = fetch) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');
  const config: NodeJS.ProcessEnv = { ...env, ALLOWED_ORIGINS: env.ALLOWED_ORIGINS || 'https://bus.cnlines.top,https://busline.cc,https://www.busline.cc', PUBLIC_APP_URL: 'https://bus.cnlines.top', PUBLIC_GATEWAY_URL: gatewayOrigin,
    DISABLE_ONLINE_TRANSIT_SEARCH: 'true' };
  const store = createAttemptStore(join(storage, 'admin-attempts'));
  const bansPath = join(buslineDataRoot(env), 'route-edits.sqlite');
  let bansDb: DatabaseSync | undefined;
  let banLookup: StatementSync | undefined;
  let bansFile: { dev: number; ino: number } | undefined;
  const isAccountBanned = (id: string) => {
    let currentFile;
    try { currentFile = statSync(bansPath); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if (!currentFile || currentFile.dev !== bansFile?.dev || currentFile.ino !== bansFile?.ino) {
      bansDb?.close();
      bansDb = currentFile ? new DatabaseSync(bansPath, { readOnly: true }) : undefined;
      bansFile = currentFile;
      banLookup = undefined;
    }
    if (!bansDb) return false;
    if (!banLookup) {
      // During a rolling release the route editor may not have run its migration yet.
      if (!bansDb.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='account_bans'").get()) return false;
      banLookup = bansDb.prepare('SELECT 1 FROM account_bans WHERE user_id=?');
    }
    return Boolean(banLookup.get(id));
  };
  app.get('/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ platform: 'tokyo', configured: Boolean(config.SUPABASE_URL && config.SUPABASE_ANON_KEY &&
      (config.SUPABASE_SECRET_KEY || config.SUPABASE_SERVICE_ROLE_KEY) && (config.WECHAT_CALLBACK_TOKEN?.length ?? 0) >= 16) });
  });
  const upstream = accountBackendUrl(config.SUPABASE_URL, config.BUSLINE_LOCAL_ACCOUNTS === 'true');
  if (config.BUSLINE_LOCAL_ACCOUNTS === 'true' && upstream?.startsWith('http://127.0.0.1:')) {
    const origin = 'https://bus.cnlines.top';
    app.get('/auth/v1/verify', async (req, res) => {
      res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
      try {
        const query = new URL(req.originalUrl, origin).searchParams;
        if (query.get('type') !== 'magiclink' || !query.get('token') || req.originalUrl.length > 4096) {
          res.sendStatus(400); return;
        }
        query.set('redirect_to', origin + '/?wechat=logged-in');
        const verified = await transport(upstream + '/auth/v1/verify?' + query, {
          headers: { apikey: config.SUPABASE_ANON_KEY || '' }, redirect: 'manual', signal: AbortSignal.timeout(8000),
        });
        const result = verified.headers.get('location');
        const destination = result && new URL(result);
        if (verified.status < 300 || verified.status >= 400 || !destination || destination.origin !== origin || destination.pathname !== '/') {
          res.sendStatus(400); return;
        }
        res.redirect(303, destination.href);
      } catch { res.sendStatus(503); }
    });
    app.get(/^\/storage\/v1\/object\/public\/game-avatars\/[a-f0-9-]{36}\/avatar\.(?:webp|jpeg)$/i, async (req, res) => {
      try {
        const preview = await transport(upstream + req.path, { headers: { apikey: config.SUPABASE_ANON_KEY || '' }, redirect: 'error', signal: AbortSignal.timeout(10000) });
        if (!preview.ok) { res.sendStatus(preview.status === 404 ? 404 : 502); return; }
        const type = req.path.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
        const bytes = Buffer.from(await preview.arrayBuffer());
        if (bytes.length > 180 * 1024) { res.sendStatus(502); return; }
        res.set({ 'Cache-Control': 'public, max-age=60', 'X-Content-Type-Options': 'nosniff' }).type(type).send(bytes);
      } catch { res.sendStatus(503); }
    });
  }
  app.use(express.raw({ type: () => true, limit: '1mb' }));
  app.use(async (req, res, next) => {
    try {
      const url = new URL(req.url, gatewayOrigin);
      if (url.origin !== gatewayOrigin || (!paths.has(url.pathname) && !runs.test(url.pathname))) {
        res.status(404).json({ error: '接口不存在。' });
        return;
      }
      if (req.method === 'POST' && (url.pathname === '/contest-results' || url.pathname.startsWith('/ranked-game-runs'))) {
        res.status(410).json({ error: '巴士猜线测试挑战赛已结束。' });
        return;
      }
      const headers = new Headers();
      for (const [name, value] of Object.entries(req.headers)) {
        if (typeof value === 'string') headers.set(name, value);
      }
      const response = await handleAccountGateway(new Request(url, {
        method: req.method, headers,
        body: req.method !== 'GET' && req.method !== 'HEAD' && req.body?.length
          ? new Uint8Array(req.body) : undefined,
      }), config, store, transport, req.ip, undefined, isAccountBanned);
      res.status(response.status);
      response.headers.forEach((value, name) => {
        if (name !== 'set-cookie') res.setHeader(name, value);
      });
      const cookies = response.headers.getSetCookie();
      // Keep the session scoped to whichever public host served the request.
      if (cookies.length) res.setHeader('Set-Cookie', cookies.map(cookie =>
        cookie.startsWith('busline_game_session=') || cookie.startsWith('busline_game_refresh=')
          ? cookie.replace(/;\s*Domain=busline\.cc(?=;|$)/i, '') : cookie));
      if (response.body) Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]).pipe(res);
      else res.end();
    } catch (error) { next(error); }
  });
  app.use((error: { status?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const status = error.status === 413 ? 413 : 500;
    res.status(status).json({ error: status === 413 ? '请求内容过大。' : '账号网关暂时不可用。' });
  });
  return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.BUSLINE_ACCOUNT_PORT || 8472);
  createTokyoAccountGateway(process.env, process.env.STATE_DIRECTORY || '/var/lib/busline-gateway')
    .listen(port, '127.0.0.1', () => console.log(`Tokyo account gateway listening on ${port}`));
}
