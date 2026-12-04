import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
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
