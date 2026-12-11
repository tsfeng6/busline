import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createTokyoAccountGateway } from '../scripts/tokyo-account-gateway';

test('Tokyo proxies existing account sessions and preserves the public callback address', async () => {
  const state = await mkdtemp(join(tmpdir(), 'busline-tokyo-account-'));
  const user = '8ba148b1-ddd5-4a3c-8a96-2efdb47796ab';
  const callbackToken = 'testCallbackToken123';
  const server = createTokyoAccountGateway({
    SUPABASE_URL: 'https://project.supabase.co',
    SUPABASE_ANON_KEY: 'test-public-key',
    SUPABASE_SECRET_KEY: 'test-service-key',
    WECHAT_CALLBACK_TOKEN: callbackToken,
  }, state, async (input, init) => {
    if (new URL(String(input)).pathname === '/v3/geocode/regeo') {
      return Response.json({ ok: true, data: { status: '1' } });
    }
    assert.equal(String(input), 'https://project.supabase.co/rest/v1/rpc/current_game_profile');
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer test-session');
    return Response.json({ id: user, display_name: '巴士用户' });
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  try {
    const origin = 'https://busline.cc';
    const profile = await fetch(base + '/game-auth/me', {
      headers: { Origin: origin, Cookie: 'busline_game_session=test-session' },
    });
    assert.equal(profile.status, 200);
    assert.equal(profile.headers.get('access-control-allow-origin'), origin);
    assert.equal((await profile.json()).account.id, user);
    const logout = await fetch(base + '/game-auth/logout', { method: 'POST', headers: { Origin: origin } });
    const cookie = logout.headers.get('set-cookie') ?? '';
    assert.match(cookie, /Path=\/; Max-Age=0; Secure; HttpOnly/);
    assert.doesNotMatch(cookie, /Domain=/i);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHash('sha1').update([callbackToken, timestamp, '20'].sort().join('')).digest('hex');
    const query = new URLSearchParams({ timestamp, nonce: '20', echostr: 'verified', signature });
    const callback = await fetch(base + '/wechat/callback?' + query);
    assert.equal(callback.status, 200);
    assert.equal(await callback.text(), 'verified');
    assert.equal((await fetch(base + '/wechat/callback')).status, 401);
    assert.equal((await fetch(base + '/uploads', { method: 'POST' })).status, 404);
    const search = (path: string, params: Record<string, string>) => fetch(base + '/amap/cocomap', {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', Authorization: 'Bearer sk_coco_test' },
      body: JSON.stringify({ path, params }),
    });
    assert.equal((await search('/v3/bus/linename', { keywords: '6路' })).status, 403);
    assert.equal((await search('/v3/place/around', { types: '150700' })).status, 403);
    assert.equal((await search('/v3/geocode/regeo', { location: '116.4,39.9' })).status, 200);
    assert.deepEqual(await fetch(base + '/health').then(response => response.json()), { platform: 'tokyo', configured: true });
  } finally {
    server.close();
    await once(server, 'close');
    await rm(state, { recursive: true, force: true });
  }
});

test('Tokyo serves self-hosted account verification and avatars without exposing other Auth routes', async () => {
  const state = await mkdtemp(join(tmpdir(), 'busline-local-gateway-'));
  const id = '8ba148b1-ddd5-4a3c-8a96-2efdb47796ab';
  const served: string[] = [];
  const server = createTokyoAccountGateway({
    BUSLINE_LOCAL_ACCOUNTS: 'true', SUPABASE_URL: 'http://127.0.0.1:8790',
    SUPABASE_ANON_KEY: 'test-local-key', SUPABASE_SERVICE_ROLE_KEY: 'test-local-service',
  }, state, async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, 'http://127.0.0.1:8790');
    served.push(url.pathname);
    if (url.pathname === '/rest/v1/rpc/current_game_profile') {
      return Response.json({ id, display_name: '自托管测试', avatar_path: id + '/avatar.webp' });
    }
    if (url.pathname === '/auth/v1/verify') {
      assert.equal(init?.redirect, 'manual');
      assert.equal(url.searchParams.get('redirect_to'), 'https://busline.cc/?wechat=logged-in');
      return new Response(null, { status: 302, headers: { Location: 'https://busline.cc/?wechat=logged-in#access_token=test' } });
    }
    return new Response('avatar');
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  try {
    const profile = await fetch(base + '/game-auth/me', { headers: { Cookie: 'busline_game_session=test' } }).then(r => r.json());
    const publicAvatar = 'https://busline.cc/account-gateway/storage/v1/object/public/game-avatars/' + id + '/avatar.webp';
    assert.equal(profile.account.avatarUrl, publicAvatar);
    assert.equal(await fetch(base + new URL(publicAvatar).pathname.replace('/account-gateway', '')).then(r => r.text()), 'avatar');
    const verified = await fetch(base + '/auth/v1/verify?type=magiclink&token=test&redirect_to=https://other.invalid', { redirect: 'manual' });
    assert.equal(verified.status, 303);
    assert.equal(verified.headers.get('location'), 'https://busline.cc/?wechat=logged-in#access_token=test');
    assert.equal((await fetch(base + '/auth/v1/admin/users')).status, 404);
    assert.equal(served.length, 3);
  } finally {
    server.close();
    await once(server, 'close');
    await rm(state, { recursive: true, force: true });
  }
});

test('Tokyo account gateway stores 30-day refresh cookie and silently renews expired access sessions', async () => {
  const state = await mkdtemp(join(tmpdir(), 'busline-gateway-refresh-'));
  const userId = '11111111-1111-4111-8111-111111111111';
  const transport: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const auth = new Headers(init?.headers).get('Authorization');
    if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password') {
      return new Response(JSON.stringify({
        access_token: 'access-initial', refresh_token: 'refresh-initial', expires_in: 3600,
        user: { id: userId },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'refresh_token') {
      const body = JSON.parse(String(init?.body || '{}'));
      assert.equal(body.refresh_token, 'refresh-initial');
      return new Response(JSON.stringify({
        access_token: 'access-renewed', refresh_token: 'refresh-renewed', expires_in: 3600,
        user: { id: userId },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.pathname === '/rest/v1/rpc/current_game_profile') {
      if (auth === 'Bearer access-initial' || auth === 'Bearer access-renewed') {
        return new Response(JSON.stringify([{ id: userId, display_name: '测试乘客' }]),
          { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({ message: 'JWT expired' }), { status: 401 });
    }
    throw Error(`Unexpected upstream call: ${url.href}`);
  };
  const app = createTokyoAccountGateway({
    BUSLINE_LOCAL_ACCOUNTS: 'true',
    SUPABASE_URL: 'http://127.0.0.1:8790',
    SUPABASE_ANON_KEY: 'local-anon-key',
    SUPABASE_SECRET_KEY: 'local-secret-key',
    WECHAT_CALLBACK_TOKEN: '0123456789abcdef',
  }, state, transport);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as { port: number };
  const base = `http://127.0.0.1:${port}`;
  try {
    const login = await fetch(`${base}/game-auth/password-login`, {
      method: 'POST',
      headers: { Origin: 'https://busline.cc', 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountName: 'demo_user', password: 'password123' }),
    });
    assert.equal(login.status, 200);
    const loginCookies = login.headers.getSetCookie();
    assert.ok(loginCookies.some(c => c.startsWith('busline_game_session=access-initial;') && !/Domain=/i.test(c)));
    assert.ok(loginCookies.some(c => c.startsWith('busline_game_refresh=refresh-initial;') && c.includes('Max-Age=2592000') && !/Domain=/i.test(c)));

    const renewed = await fetch(`${base}/game-auth/me`, {
      headers: { Origin: 'https://busline.cc', Cookie: 'busline_game_session=expired-token; busline_game_refresh=refresh-initial' },
    });
    assert.equal(renewed.status, 200);
    const renewedBody = await renewed.json();
    assert.equal(renewedBody.account.displayName, '测试乘客');
    const renewedCookies = renewed.headers.getSetCookie();
    assert.ok(renewedCookies.some(c => c.startsWith('busline_game_session=access-renewed;')));
    assert.ok(renewedCookies.some(c => c.startsWith('busline_game_refresh=refresh-renewed;') && c.includes('Max-Age=2592000')));

    const logout = await fetch(`${base}/game-auth/logout`, {
      method: 'POST',
      headers: { Origin: 'https://busline.cc' },
    });
    assert.equal(logout.status, 200);
    const logoutCookies = logout.headers.getSetCookie();
    assert.ok(logoutCookies.some(c => c.startsWith('busline_game_session=;') && c.includes('Max-Age=0')));
    assert.ok(logoutCookies.some(c => c.startsWith('busline_game_refresh=;') && c.includes('Max-Age=0')));
  } finally {
    server.close();
    await once(server, 'close');
    await rm(state, { recursive: true, force: true });
  }
});


test('Tokyo blocks ranked play and profile writes for a banned account while keeping login available', async () => {
  const root = await mkdtemp(join(tmpdir(), 'busline-gateway-ban-'));
  const user = '11111111-1111-4111-8111-111111111111';
  const db = new DatabaseSync(join(root, 'route-edits.sqlite'));
  db.exec('CREATE TABLE account_bans (user_id TEXT PRIMARY KEY)');
  db.prepare('INSERT INTO account_bans VALUES(?)').run(user);
  const server = createTokyoAccountGateway({
    BUSLINE_DATA_ROOT: root, SUPABASE_URL: 'https://project.supabase.co',
    SUPABASE_ANON_KEY: 'test-anon', SUPABASE_SERVICE_ROLE_KEY: 'test-service',
  }, root, async input => {
    const { pathname } = new URL(String(input));
    if (pathname === '/rest/v1/rpc/current_game_profile') return Response.json({ id: user, display_name: '测试用户' });
    if (pathname === '/auth/v1/user') return Response.json({ id: user });
    if (pathname === '/rest/v1/rpc/ranked_game_action') return Response.json({ started: true });
    throw Error('Unexpected upstream request: ' + pathname);
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as { port: number };
  const request = (path: string, body?: object) => fetch(`http://127.0.0.1:${port}${path}`, {
    method: body ? 'POST' : 'GET', headers: { Origin: 'https://busline.cc',
      Cookie: 'busline_game_session=test', 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  try {
    assert.equal((await request('/game-auth/me')).status, 200);
    assert.equal((await request('/ranked-game-runs', {})).status, 403);
    assert.equal((await request('/contest-results', {})).status, 403);
    assert.equal((await request('/game-profile', { displayName: '测试昵称' })).status, 403);
    db.prepare('DELETE FROM account_bans WHERE user_id=?').run(user);
    assert.equal((await request('/ranked-game-runs', { game: 'city' })).status, 201);
  } finally {
    server.close();
    await once(server, 'close');
    db.close();
    await rm(root, { recursive: true, force: true });
  }
});
