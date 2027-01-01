import { createWorkspaceBranch, nextWorkspaceBranchNumber, workspaceBranchBase } from '../src/utils/workspaceBranch';
import { uploadVersion, contributionVersion, reviewerContributionVersion, reviewerCreditCutoff } from '../src/utils/contributionAgreement';
import { createContentModerator } from '../src/server/contentModeration';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import test from 'node:test';
import { createHmac, randomUUID } from 'node:crypto';
import { createRouteEditApi } from '../src/server/routeEditApi';
import { syncSearchIndex } from '../src/server/searchIndex';
import type { BusLine } from '../src/types';

const ids = { owner: randomUUID(), author: randomUUID(), tagged: randomUUID(), reviewer: randomUUID() };
const inactiveId = randomUUID();
const origin = 'https://busline.cc';
const baseLine: BusLine = {
  id: 'test-route-1', name: '1路(甲--乙)', city: '上海市', path: [[121.4, 31.2], [121.5, 31.3]], stops: [],
  via_stops: [{ id: 'first', name: '甲', location: { lng: 121.4, lat: 31.2 } },
    { id: 'last', name: '乙', location: { lng: 121.5, lat: 31.3 } }],
  stime: '06:00', etime: '21:00',
};

const consent = { contribution: { accepted: true, version: contributionVersion, source: 'firsthand', sourceNote: '现场调查' } };

test('content moderation catches normalized banned words and accepts configured extras', () => {
  const check = createContentModerator({} as NodeJS.ProcessEnv);
  assert.ok(check('这是傻逼'));
  assert.ok(check('代 开 发 票'));
  assert.equal(check('1路(甲--乙)'), undefined);
  assert.equal(check('颠覆国家政权'), undefined);
  assert.ok(check('颠覆国家政权', 'comments'));
  assert.ok(check('泄露军事秘密', 'comments'));
  const extra = createContentModerator({
    CONTENT_BANNED_WORDS: '测试违禁', CONTENT_POLITICAL_WORDS: '测试政治', CONTENT_MILITARY_WORDS: '测试军事',
  } as NodeJS.ProcessEnv);
  assert.ok(extra('这是一条测试违禁内容'));
  assert.ok(extra('这是一条测试政治内容', 'comments'));
  assert.ok(extra('这是一条测试军事内容', 'comments'));
  assert.equal(extra('这是一条测试政治内容'), undefined);
});

test('the editor accepts a session verified by the existing Busline gateway', async t => {
  const root = await mkdtemp(join(tmpdir(), 'route-edit-auth-'));
  const realFetch = globalThis.fetch;
  const session = 'test-session';
  t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    if (url !== 'https://upload.busline.cc/game-auth/me') return realFetch(url, init);
    const headers = new Headers(init?.headers);
    assert.equal(headers.get('cookie'), 'busline_game_session=' + session);
    assert.equal(init?.redirect, 'error');
    return Response.json({ account: { id: ids.author, displayName: '测试用户' } });
  });
  const app = express();
  app.use('/route-editor', createRouteEditApi(root, { ROUTE_AUTH_GATEWAY: 'https://upload.busline.cc' }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  try {
    const endpoint = `http://127.0.0.1:${address.port}/route-editor/me`;
    assert.equal((await realFetch(endpoint)).status, 401);
    assert.equal((await realFetch(endpoint, { headers: { Cookie: 'busline_game_session=' + session } })).status, 200);
  } finally {
    server.close();
    await once(server, 'close');
    await rm(root, { recursive: true, force: true });
  }
});

test('editing requires login, and review requires both role and matching city permissions', async t => {
  const root = await mkdtemp(join(tmpdir(), 'route-edit-api-'));
  const city = join(root, 'release', 'city-data', 'v2', '上海');
  await mkdir(city, { recursive: true });
  await symlink('release', join(root, 'current'));
  await writeFile(join(city, 'latest.json'), JSON.stringify({ city: '上海市', lines: [baseLine] }));
  const app = express();
  const key = 'test-owner-key';
  app.use('/route-editor', createRouteEditApi(root, {
    ROUTE_ADMIN_OWNERS: ids.owner, ROUTE_ADMIN_KEY: key, ROUTE_ADMIN_SESSION_SECRET: 'a'.repeat(40),
  }, async req => {
    const id = req.headers.cookie?.match(/(?:^|; *)test-user=([^;]+)/)?.[1] ?? '';
    if (!(Object.values(ids) as string[]).includes(id)) throw Object.assign(Error('请先登录。'), { status: 401 });
    return { id, nickname: '测试用户' };
  }, async () => [
    ...Object.values(ids).map(id => ({ id, nickname: '测试用户' })),
    { id: inactiveId, nickname: '尚未访问的用户' },
  ], async () => ({ phase: 'publishing', cities: ['石家庄'], startedAt: 123 }),
    async addr => addr === '114.114.114.114' ? '中国 山东 济南市' : ''));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const ip = server.address();
  assert.ok(ip && typeof ip !== 'string');
  let adminCookie = '';
  const request = (subject: keyof typeof ids | '', path: string, method = 'GET', body?: unknown) =>
    fetch(`http://127.0.0.1:${ip.port}/route-editor${path}`, {
      method, headers: { 'Content-Type': 'application/json', Origin: origin,
        Cookie: subject ? `test-user=${ids[subject]}${subject === 'owner' && adminCookie ? '; ' + adminCookie : ''}` : '' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  try {
    assert.equal((await request('', '/me')).status, 401);
    for (const who of ['owner', 'author', 'tagged', 'reviewer'] as const) assert.equal((await request(who, '/me')).status, 200);
    assert.equal((await request('author', '/admin/session', 'POST', { key })).status, 403);
    assert.equal((await request('owner', '/admin/users')).status, 403);
    assert.equal((await request('owner', '/admin/server-status')).status, 403);
    const opened = await request('owner', '/admin/session', 'POST', { key });
    assert.equal(opened.status, 200);
    adminCookie = opened.headers.get('set-cookie')!.split(';')[0];
    assert.match(opened.headers.get('set-cookie')!, /HttpOnly/);
    const flag = { feature: 'edit', closed: true };
    assert.equal((await request('reviewer', '/admin/maintenance', 'POST', flag)).status, 403);
    assert.equal((await request('owner', '/admin/maintenance', 'POST', { ...flag, feature: 'admin' })).status, 400);
    assert.equal((await request('owner', '/admin/maintenance', 'POST', flag)).status, 200);
    assert.deepEqual(await request('', '/maintenance').then(r => r.json()), { closed: ['edit'], bypass: false });
    assert.deepEqual(await request('owner', '/maintenance').then(r => r.json()), { closed: ['edit'], bypass: true });
    assert.equal((await request('author', '/orders', 'POST', {})).status, 503);
    assert.notEqual((await request('owner', '/orders/unknown/submit', 'POST', {})).status, 503);
    assert.equal((await request('owner', '/admin/maintenance', 'POST', { ...flag, closed: false })).status, 200);
    assert.deepEqual(await request('', '/maintenance').then(r => r.json()), { closed: [], bypass: false });
    {
      const config = {name:'湖南',type:'province',province:'湖南省',modes:['line','station'],start:Date.now()-1000,end:Date.now()+3600000};
      const manage = (action:string,id='',data:unknown=config) => request('owner','/admin/challenges','POST',{action,id,config:data});
      assert.equal((await request('reviewer','/admin/challenges','POST',{action:'create',config})).status,403);
      assert.equal((await manage('create','',{...config,modes:['line','city']})).status,400);
      assert.equal((await manage('create','',{...config,labels:['重复','重复']})).status,400);
      const drawing = (await (await manage('create','',{...config,modes:['memory','freehand']})).json()).challenges[0];
      const drawPath = '/challenges/'+drawing.id;
      const drawSettings = {tags:[],excluded:[]};
      assert.equal((await request('author',drawPath+'/start','POST',drawSettings)).status,409);
      const run = await (await request('author',drawPath+'/start','POST',{...drawSettings,drawingVersion:1})).json();
      assert.deepEqual(run.challenge.modes,['memory','freehand']);
      assert.equal((await (await request('author',drawPath+'/finish','POST',{token:run.token,correct:1})).json()).score,1);
      await manage('delete',drawing.id);
      const {id} = (await (await manage('create','',{...config,labels:['周度挑战']})).json()).challenges[0];
      const changed=(await (await manage('edit',id,{...config,labels:['猎奇挑战','周度挑战']})).json()).challenges[0];
      assert.deepEqual(changed.labels,['猎奇挑战','周度挑战']);
      assert.equal((await (await manage('rename',id,{name:'湖南赛'})).json()).challenges[0].name,'湖南赛');
      const play = (part:string,body:unknown) => request('author','/challenges/'+id+'/'+part,'POST',body);
      const settings = {tags:['expand'],excluded:[]};
      assert.equal((await play('start',{...settings,expectedMultiplier:6})).status,409);
      const {token,multiplier} = await (await play('start',{...settings,expectedMultiplier:2})).json();
      assert.equal(multiplier,2);
      assert.ok(token);
      assert.equal((await (await play('finish',{token,correct:1,multiplier:6})).json()).score,2);
      assert.equal((await play('finish',{token,correct:1})).status,409);
      assert.equal((await manage('end',id)).status,200);
      assert.equal((await play('start',settings)).status,409);
      const board='/challenges/'+id+'/board';
      const preview=await (await request('',board)).json();
      assert.equal(preview.total,1);
      assert.deepEqual(Object.keys(preview.entries[0]).sort(),['name','score']);
      const detail=(await (await request('',board+'?page=1')).json()).entries[0];
      assert.equal(detail.correct,1);
      assert.equal(detail.multiplier,2);
      assert.deepEqual(detail.tags,['expand']);
      assert.deepEqual(detail.excluded,[]);
      assert.deepEqual(Object.keys(detail).sort(),['achieved','correct','excluded','multiplier','name','score','tags']);
      assert.equal((await (await request('',board+'?page=2')).json()).entries.length,0);
      assert.equal((await request('',board+'?page=0')).status,400);
      assert.equal((await (await manage('delete',id)).json()).challenges.length,0);
      const design = {colors:['#136699','#112233'],minutes:12,seconds:60,limit:2,
        tags:{expand:{state:'locked',factor:1.5}},stages:[{from:2,name:'进阶',force:['fill'],seconds:20,factor:2}]};
      const entry={kind:'draft',title:'草稿',config:{...config,design,name:'',id:'old',ended:true}};
      const listEntries=async()=> (await (await manage('library')).json()).entries;
      assert.equal((await request('reviewer','/admin/challenges','POST',{action:'library'})).status,403);
      const draft=await (await manage('saveEntry','',entry)).json();
      const template=await (await manage('saveEntry','',{...entry,kind:'template'})).json();
      assert.equal((await listEntries()).length,2);
      assert.equal((await (await request('','/challenges')).json()).challenges.length,0);
      const updated=await (await manage('saveEntry','',{...entry,...draft,title:'更新'})).json();
      assert.equal(updated.revision,2);
      assert.equal((await manage('saveEntry','',{...entry,...draft})).status,409);
      const publish=(source:unknown,name='湖南')=>request('owner','/admin/challenges','POST',{
        action:'create',config:{...config,design,name},draft:source
      });
      assert.equal((await publish(template)).status,409);
      assert.equal((await publish(draft)).status,409);
      assert.equal((await publish(updated,'')).status,400);
      assert.equal((await listEntries()).length,2);
      const custom = (await (await publish(updated)).json()).challenges[0];
      assert.equal((await publish(updated)).status,409);
      const remaining=await listEntries();
      assert.equal(remaining.length,1);
      assert.equal(remaining[0].config.id,'');
      assert.equal(remaining[0].config.ended,false);
      assert.deepEqual(remaining[0].config.design,design);
      assert.equal((await manage('removeEntry','',{...template,kind:'template'})).status,200);
      assert.equal((await listEntries()).length,0);
      const startPath='/challenges/'+custom.id+'/start';
      assert.equal((await request('author',startPath,'POST',{...settings,rulesVersion:1,tags:[]})).status,400);
      const edited=await (await manage('edit',custom.id,{...config,design:{...design,limit:10}})).json();
      assert.equal(edited.challenges[0].design.limit,2);
      const started=await (await request('author',startPath,'POST',{...settings,rulesVersion:1})).json();
      await new Promise(resolve=>setTimeout(resolve,480));
      const finished=await request('author','/challenges/'+custom.id+'/finish','POST',{token:started.token,correct:2,multiplier:50});
      assert.equal((await finished.json()).score,5);
    }
    assert.equal((await request('reviewer', '/admin/server-status')).status, 403);
    assert.deepEqual(await request('owner', '/admin/server-status').then(response => response.json()),
      { phase: 'publishing', cities: ['石家庄'], startedAt: 123, queued: 0 });
    assert.equal((await request('reviewer', '/admin/analytics')).status, 403);
    assert.equal((await request('reviewer', '/admin/visits')).status, 403);
    const visitA1 = await fetch(`http://127.0.0.1:${ip.port}/route-editor/visit`, { method: 'POST', headers: { 'User-Agent': 'Mozilla/5.0 TestBrowserA' } });
    const visitA2 = await fetch(`http://127.0.0.1:${ip.port}/route-editor/visit`, { method: 'POST', headers: { 'User-Agent': 'Mozilla/5.0 TestBrowserA', 'X-Forwarded-For': '114.114.114.114', Referer: 'https://busline.cc/edit/' } });
    const visitB1 = await fetch(`http://127.0.0.1:${ip.port}/route-editor/visit`, { method: 'POST', headers: { 'User-Agent': 'Mozilla/5.0 TestBrowserB' } });
    assert.equal(visitA1.status, 204);
    assert.equal(visitA2.status, 204);
    assert.equal(visitB1.status, 204);
    const analytics = await request('owner', '/admin/analytics').then(r => r.json());
    assert.equal(analytics.today.uv, 3);
    assert.equal(analytics.today.pv, 3);
    assert.equal(analytics.total.uv, 3);
    assert.equal(analytics.daily.length, 14);
    const visits = await request('owner', '/admin/visits').then(r => r.json());
    assert.equal(visits.total, 3);
    assert.equal(visits.uniqueIps, 2);
    assert.equal(visits.records.length, 3);
    const pubRecord = visits.records.find((row: { ip: string }) => row.ip === '114.114.114.114');
    assert.equal(pubRecord?.location, '中国 山东 济南市');
    assert.equal(pubRecord?.path, '/edit/');
    const filteredVisits = await request('owner', '/admin/visits?q=济南').then(r => r.json());
    assert.equal(filteredVisits.total, 1);
    assert.equal(filteredVisits.uniqueIps, 1);
    assert.deepEqual(filteredVisits.regions.cities, [{ name: '山东 · 济南', ips: 1, views: 1 }]);
    assert.deepEqual(visits.regions.provinces, [
      { name: '山东', ips: 1, views: 1 }, { name: '未知地区', ips: 1, views: 2 },
    ]);
    assert.equal(filteredVisits.records[0].ip, '114.114.114.114');
    // Route ratings: 5 stars = 10.0, averages across users & dimensions
    const emptyRating = await request('', '/ratings?city=%E4%B8%8A%E6%B5%B7&route=1%E8%B7%AF(%E7%94%B2--%E4%B9%99)').then(r => r.json());
    assert.equal(emptyRating.count, 0);
    assert.equal(emptyRating.overall, null);
    assert.equal((await request('', '/ratings', 'POST', { city: '上海', route: '1路', punctuality: 5, headway: 4, comfort: 4, speed: 3 })).status, 401);
    const rated1 = await request('author', '/ratings', 'POST', { city: '上海市', route: '1路(甲--乙)', punctuality: 5, headway: 4, comfort: 4, speed: 3 }).then(r => r.json());
    assert.equal(rated1.count, 1);
    assert.equal(rated1.punctuality, 10);
    assert.equal(rated1.headway, 8);
    assert.equal(rated1.comfort, 8);
    assert.equal(rated1.speed, 6);
    assert.equal(rated1.overall, 8);
    assert.deepEqual(rated1.mine, { punctuality: 5, headway: 4, comfort: 4, speed: 3 });
    const rated2 = await request('reviewer', '/ratings', 'POST', { city: '上海', route: '1(乙--甲)', punctuality: 3, headway: 2, comfort: 5, speed: 4 }).then(r => r.json());
    assert.equal(rated2.count, 2);
    assert.equal(rated2.punctuality, 8);
    assert.equal(rated2.headway, 6);
    assert.equal(rated2.comfort, 9);
    assert.equal(rated2.speed, 7);
    assert.equal(rated2.overall, 7.5);
    // Interval variant stays isolated from the main route rating
    const intervalRating = await request('', '/ratings?city=%E4%B8%8A%E6%B5%B7&route=1%E8%B7%AF%E5%8C%BA%E9%97%B4(%E7%94%B2--%E4%B8%99)').then(r => r.json());
    assert.equal(intervalRating.count, 0);
    assert.equal(intervalRating.overall, null);
    // Admin can list and delete individual ratings or clear a route's ratings
    const adminRatings1 = await request('owner', '/admin/ratings?q=1').then(r => r.json());
    assert.equal(adminRatings1.total, 2);
    assert.equal(adminRatings1.routeCount, 1);
    const delOne = await request('owner', '/admin/ratings', 'DELETE', {
      city: '上海',
      routeKey: '1',
      userId: adminRatings1.records[0].userId,
    }).then(r => r.json());
    assert.equal(delOne.deleted, 1);
    const afterDelOne = await request('', '/ratings?city=%E4%B8%8A%E6%B5%B7&route=1%E8%B7%AF').then(r => r.json());
    assert.equal(afterDelOne.count, 1);
    const delRoute = await request('owner', '/admin/ratings', 'DELETE', {
      city: '上海',
      routeKey: '1',
      allForRoute: true,
    }).then(r => r.json());
    assert.equal(delRoute.deleted, 1);
    const afterDelRoute = await request('', '/ratings?city=%E4%B8%8A%E6%B5%B7&route=1%E8%B7%AF').then(r => r.json());
    assert.equal(afterDelRoute.count, 0);
    assert.equal(afterDelRoute.overall, null);
    // Route comments: <=100 chars, shared across same-name directions, isolated from interval variants, admin deletable
    const tooLong = await request('author', '/comments', 'POST', { city: '上海', route: '1路(甲--乙)', content: '测'.repeat(101) });
    assert.equal(tooLong.status, 400);
    const posted1 = await request('author', '/comments', 'POST', { city: '上海', route: '1路(甲--乙)', content: '早高峰车很准时' });
    assert.equal(posted1.status, 201);
    const posted1Body = await posted1.json();
    assert.equal(posted1Body.total, 1);
    assert.equal(posted1Body.comment.rating, null);
    // Rate as reviewer, then post comment — comment should include reviewer's rating
    await request('reviewer', '/ratings', 'POST', { city: '上海', route: '1(乙--甲)', punctuality: 4, headway: 3, comfort: 5, speed: 4 });
    const posted2 = await request('reviewer', '/comments', 'POST', { city: '上海', route: '1(乙--甲)', content: '空调很凉快' });
    assert.equal(posted2.status, 201);
    const posted2Body = await posted2.json();
    assert.equal(posted2Body.comment.rating?.overall, 8);
    const commentList = await request('author', '/comments?city=%E4%B8%8A%E6%B5%B7&route=1%E8%B7%AF').then(r => r.json());
    assert.equal(commentList.total, 2);
    const reviewerComment = commentList.comments.find((c: { content: string }) => c.content === '空调很凉快');
    assert.equal(reviewerComment?.rating?.overall, 8);
    assert.equal(reviewerComment?.rating?.comfort, 10);
    const intervalComments = await request('', '/comments?city=%E4%B8%8A%E6%B5%B7&route=1%E8%B7%AF%E5%8C%BA%E9%97%B4').then(r => r.json());
    assert.equal(intervalComments.total, 0);
    const ratingWithCommentCount = await request('', '/ratings?city=%E4%B8%8A%E6%B5%B7&route=1%E8%B7%AF').then(r => r.json());
    assert.equal(ratingWithCommentCount.commentCount, 2);
    const delOwn = await request('author', `/comments/${posted1Body.comment.id}`, 'DELETE').then(r => r.json());
    assert.equal(delOwn.deleted, 1);
    assert.equal(delOwn.total, 1);
    const adminComments = await request('owner', '/admin/comments?q=%E7%A9%BA%E8%B0%83').then(r => r.json());
    assert.equal(adminComments.total, 1);
    const adminDelComment = await request('owner', `/admin/comments/${adminComments.records[0].id}`, 'DELETE').then(r => r.json());
    assert.equal(adminDelComment.deleted, 1);
    const commentsAfterAdminDel = await request('', '/comments?city=%E4%B8%8A%E6%B5%B7&route=1%E8%B7%AF').then(r => r.json());
    assert.equal(commentsAfterAdminDel.total, 0);
    const inactive = await request('owner', '/admin/users?q=' + inactiveId).then(r => r.json());
    assert.equal(inactive.summary.total, 5);
    assert.equal(inactive.users[0].id, inactiveId);
    assert.equal((await request('owner', '/admin/users/' + inactiveId, 'PUT', { admin: true, cities: ['上海市'], suspended: false })).status, 200);
    const eligible = await request('owner', '/admin/users?filter=reviewers').then(r => r.json());
    assert.deepEqual(eligible.users.map((row: { id: string }) => row.id), [ids.owner, inactiveId]);
    assert.equal((await request('owner', '/admin/users/' + randomUUID(), 'PUT', { admin: true, cities: [], suspended: false })).status, 404);
    const roles = (who: keyof typeof ids, admin: boolean, cities: string[]) =>
      request('owner', '/admin/users/' + ids[who], 'PUT', { admin, cities, suspended: false });
    assert.equal((await roles('tagged', false, ['上海市'])).status, 200);
    assert.equal((await roles('reviewer', true, ['苏州市'])).status, 200);

    const line = { ...baseLine, stime: '06:10' };
    const newLine = { ...baseLine, id: 'test-route-2', name: '2路(甲--乙)' };
    const preview = await request('author', '/preview', 'POST', { city: '上海', lines: [baseLine, line, newLine] });
    assert.equal(preview.status, 200);
    const { revision, changes } = await preview.json();
    assert.deepEqual(changes.map((change: { kind: string; fields: string[] }) => [change.kind, change.fields]),
      [['unchanged', []], ['modified', ['schedule']], ['new', []]]);

    const order = await request('author', '/orders', 'POST', { city: '上海', mode: 'batch', revision });
    assert.equal(order.status, 201);
    const { id } = await order.json(), updatePath = `/orders/${id}/items/${randomUUID()}`;
    assert.equal((await request('author', updatePath, 'PUT', { line, reason: '' })).status, 400);
    assert.equal((await request('author', updatePath, 'PUT', { line, reason: '发车时间公告' })).status, 200);
    const batch = `/orders/${id}/items`;
    const batchItem = { id: randomUUID(), line: newLine, reason: '新增线路公告' };
    assert.equal((await request('author', batch, 'PUT', { items: [batchItem, { id: randomUUID(), line }] })).status, 400);
    const draft = await request('author', `/orders/${id}`).then(r => r.json());
    assert.equal(draft.total, 1, 'a partially invalid batch must not persist any rows');
    assert.equal((await request('author', batch, 'PUT', { items: [batchItem] })).status, 200);
    const image = await request('author', `/orders/${id}/evidence`, 'POST', {
      image: 'data:image/png;base64,iVBORw0KGgo=',
    });
    assert.equal(image.status, 201);
    const { name } = await image.json();
    const photo = `/orders/${id}/evidence/${name}`;
    const branchOrder = await request('author', '/orders', 'POST', { city: '上海', mode: 'mixed' }).then(r => r.json());
    const branch = { ...newLine, id: 'branch-2', name: '1路（分支2）' };
    assert.equal((await request('author', `/orders/${branchOrder.id}/items`, 'PUT', {
      items: [{ id: randomUUID(), line: branch, reason: '分支' }],
    })).status, 200);
    const branchQuery = '/line/branch-number?' + new URLSearchParams({ city: '上海市', name: baseLine.name });
    assert.equal((await request('author', branchQuery).then(r => r.json())).number, 3);
    assert.equal((await request('owner', branchQuery).then(r => r.json())).number, 1);
    assert.equal((await request('author', `/orders/${branchOrder.id}`, 'DELETE')).status, 200);

    const submitPath = `/orders/${id}/submit`;
    for (const body of [{}, { contribution: { ...consent.contribution, accepted: false } },
      { contribution: { ...consent.contribution, version: 'old' } },
      { contribution: { ...consent.contribution, source: 'thirdParty', sourceNote: ' ' } },
      { contribution: { ...consent.contribution, source: 'constructor' } }]) {
      assert.equal((await request('author', submitPath, 'POST', body)).status, 400);
    }
    const unsigned = await request('author', `/orders/${id}`).then(r => r.json());
    assert.equal(unsigned.order.state, 'draft');
    assert.equal(unsigned.contribution, undefined);
    const agreement = '/upload-consent';
    const sign = { accepted: true, version: uploadVersion, account: ids.author };
    const signed = { contribution: { ...consent.contribution, version: uploadVersion } };
    assert.equal((await request('', agreement)).status, 401);
    assert.equal((await request('author', submitPath, 'POST', signed)).status, 403);
    for (const invalid of [{ accepted: false }, { version: 'old' }, { account: ids.owner }]) {
      assert.equal((await request('author', agreement, 'POST', { ...sign, ...invalid })).status, 400);
    }
    assert.equal((await request('author', agreement).then(r => r.json())).acceptedAt, null);
    const first = await request('author', agreement, 'POST', sign).then(r => r.json());
    assert.ok(first.acceptedAt > 0);
    assert.deepEqual(await request('author', agreement, 'POST', sign).then(r => r.json()), first);
    assert.deepEqual(await request('author', agreement).then(r => r.json()), first);
    assert.equal((await request('owner', agreement).then(r => r.json())).acceptedAt, null);
    assert.equal((await request('author', submitPath, 'POST', { contribution: {
      ...signed.contribution, source: 'operator', sourceNote: '',
    } })).status, 400);
    assert.equal((await request('author', submitPath, 'POST', signed)).status, 409);
    assert.equal((await request('author', updatePath, 'PUT', { line, reason: '发车时间公告', roadVerified: true })).status, 200);
    assert.equal((await request('author', submitPath, 'POST', signed)).status, 200);
    const receipt = (await request('owner', `/orders/${id}`).then(r => r.json())).contribution;
    assert.equal(receipt.version, uploadVersion);
    assert.equal(receipt.source, 'firsthand');
    assert.equal(receipt.sourceNote, '现场调查');
    assert.equal(receipt.acceptedAt, first.acceptedAt);
    const review = `/orders/${id}/review`;
    assert.equal((await request('tagged', '/orders?review=1')).status, 403);
    assert.equal((await request('tagged', review, 'POST', { decision: 'approved' })).status, 403);
    assert.equal((await request('reviewer', `/orders/${id}`)).status, 404);
    assert.equal((await request('reviewer', '/orders?review=1&city=上海')).status, 403);
    assert.equal((await request('owner', `/orders/${id}`)).status, 200);
    assert.equal((await request('', photo)).status, 401);
    const authorizedPhoto = await request('owner', photo);
    assert.equal(authorizedPhoto.status, 200);
    assert.equal(authorizedPhoto.headers.get('cache-control'), 'private, no-store');
    assert.equal((await request('reviewer', photo)).status, 404);
    assert.equal((await request('reviewer', review, 'POST', { decision: 'approved' })).status, 403);
    assert.equal((await roles('reviewer', true, ['上海市'])).status, 200);
    assert.equal((await request('reviewer', '/orders?review=1').then(r => r.json())).orders.length, 1);
    assert.equal((await request('reviewer', photo)).status, 200);
    const { items } = await request('reviewer', `/orders/${id}?field=schedule`).then(r => r.json());
    assert.equal(items.length, 1);
    const pair = await request('reviewer', `/orders/${id}/items/${items[0].item_id}`).then(r => r.json());
    assert.equal(items[0].kind, 'new');
    assert.ok(items[0].fromCollected);
    assert.notEqual(pair.proposed.id, baseLine.id);
    assert.deepEqual(pair.options, []);
    assert.equal(pair.old.stime, '06:00');
    assert.equal(pair.proposed.stime, '06:10');
    assert.equal((await request('reviewer', review, 'POST', { decision: 'approved' })).status, 200);
    assert.equal((await request('author', photo)).status, 404);
    assert.equal((await request('reviewer', review, 'POST', { decision: 'approved' })).status, 409);
    const initialHistory = await request('reviewer', '/history?city=上海').then(response => response.json());
    assert.equal(initialHistory.records.length, 1);
    assert.equal(initialHistory.records[0].id, id);
    assert.equal((await request('author', '/history?city=上海')).status, 403);
    for (let i = 0; i < 6; i++) {
      const draft = await request('author', '/orders', 'POST', { city: '上海市', mode: 'edit', revision }).then(response => response.json());
      assert.equal((await request('author', `/orders/${draft.id}/items/${randomUUID()}`, 'PUT', {
        line: { ...baseLine, stime: `06:2${i}` }, roadVerified: true, reason: '运营调整', target: changes[1].target,
      })).status, 200);
      assert.equal((await request('author', `/orders/${draft.id}/submit`, 'POST', consent)).status, 200);
      assert.equal((await request('reviewer', `/orders/${draft.id}/review`, 'POST', { decision: 'approved' })).status, 200);
    }
    const retained = await request('owner', '/history?city=上海').then(response => response.json());
    assert.equal(retained.records.length, 5);
    assert.ok(retained.records.every((record: { id: string }) => record.id !== id));
    const approved = await request('owner', '/admin/orders?state=approved').then(response => response.json());
    assert.equal(approved.orders.length, 7);

    const application = await request('author', '/applications', 'POST', { city: '上海', email: 'author@example.invalid', reason: '长期记录公交动态' });
    assert.equal(application.status, 201);
    const applicationId = (await application.json()).id;
    assert.equal((await request('reviewer', '/admin/applications')).status, 403);
    assert.equal((await request('owner', '/admin/applications').then(r => r.json())).applications[0].id, applicationId);

    const rejected = (await request('author', '/orders', 'POST', { city: '上海', mode: 'mixed' }).then(r => r.json())).id;
    const second = { ...baseLine, id: 'test-route-3', name: '3路(甲--乙)' };
    const itemId = randomUUID();
    const uploads = await request('author', `/orders/${rejected}/items`, 'PUT', { items: [
      { id: itemId, line: second, reason: '公告' },
      { id: randomUUID(), line, roadVerified: true, target: changes[1].target, reason: '发车时间' },
    ] });
    assert.equal(uploads.status, 200);
    const overlapId = randomUUID();
    assert.equal((await request('author', `/orders/${rejected}/items/${overlapId}`, 'PUT', { line: { ...baseLine, id: 'new-id', name: '1路(甲--丙)' } })).status, 200);
    const itemPhoto = await request('author', `/orders/${rejected}/evidence`, 'POST', {
      item: itemId, image: 'data:image/png;base64,iVBORw0KGgo=',
    });
    assert.equal(itemPhoto.status, 201);
    assert.match((await itemPhoto.json()).name, new RegExp('^' + itemId + '_'));
    await roles('author', true, ['上海']);
    assert.equal((await request('author', `/orders/${rejected}/submit`, 'POST', consent)).status, 200);
    assert.ok((await request('author', '/orders?review=1').then(r => r.json())).orders.some((row: { id: string }) => row.id === rejected));
    assert.equal((await request('author', `/orders/${rejected}`).then(r => r.json())).canReview, true);
    await roles('author', false, []);
    assert.ok((await request('reviewer', '/orders?review=1').then(r => r.json())).orders.some((row: { id: string }) => row.id === rejected));
    assert.ok((await request('owner', '/orders?review=1').then(r => r.json())).orders.some((row: { id: string }) => row.id === rejected));
    assert.equal((await request('reviewer', `/orders/${rejected}`).then(r => r.json())).canReview, true);
    const overlap = await request('owner', `/orders/${rejected}`).then(r => r.json());
    assert.equal(overlap.items.find((item: { item_id: string }) => item.item_id === overlapId).sameName, 1);
    const overwrite = await request('owner', `/orders/${rejected}/items/${overlapId}`).then(r => r.json());
    assert.equal(overwrite.options.length, 1);
    const replacementPath = `/orders/${rejected}/items/${overlapId}/replacement`;
    const selection = { target: overwrite.options[0].target, revision: overwrite.revision };
    assert.equal((await request('reviewer', replacementPath, 'PUT', selection)).status, 409);
    assert.equal((await request('owner', replacementPath, 'PUT', selection)).status, 409);
    assert.equal((await request('owner', `/orders/${rejected}/review`, 'POST', { decision: 'rejected' })).status, 400);
    assert.equal((await request('owner', `/orders/${rejected}/review`, 'POST', { decision: 'rejected', reason: '请补发车公告' })).status, 200);
    const personal = await request('author', `/orders/${rejected}`).then(r => r.json());
    assert.equal(personal.order.decision, '请补发车公告');
    assert.equal(personal.order.reviewerName, '测试用户');
    assert.equal(personal.order.authorName, '测试用户');
    assert.deepEqual(personal.evidence, []);
    const returned = '/returned-drafts';
    const returnedLine = `${returned}/${rejected}/${itemId}`;
    assert.equal((await request('', returned)).status, 401);
    assert.equal((await request('owner', returnedLine)).status, 404);
    assert.equal((await request('reviewer', returnedLine)).status, 404);
    const queued = await request('author', returned).then(r => r.json());
    assert.equal(queued.drafts.length, 3);
    assert.ok(queued.drafts.every((draft: { rejectionReason: string }) => draft.rejectionReason === '请补发车公告'));
    const restored = await request('author', returnedLine).then(r => r.json());
    assert.deepEqual(restored.line.path, second.path);
    assert.deepEqual(restored.line.via_stops.map((stop: { name: string }) => stop.name), ['甲', '乙']);
    assert.equal(restored.reason, '公告');
    assert.deepEqual(restored.photos, ['data:image/png;base64,iVBORw0KGgo=']);
    const returnedModification = queued.drafts.find((draft: { name: string }) => draft.name === line.name);
    const restoredModification = await request('author', `${returned}/${rejected}/${returnedModification.itemId}`).then(r => r.json());
    assert.equal(restoredModification.target, changes[1].target);
    assert.equal(restoredModification.line.stime, '06:10');
    const retryDraft = async (subject: 'author' | 'tagged') => (await request(subject, '/orders', 'POST', { city: '上海', mode: 'mixed' }).then(r => r.json())).id;
    const resubmitItem = { line: { ...restored.line, etime: '22:00' }, reason: '已补充公告', source: restored.source };
    const foreignDraft = await retryDraft('tagged');
    assert.equal((await request('tagged', `/orders/${foreignDraft}/items/${randomUUID()}`, 'PUT', resubmitItem)).status, 404);
    const retry = await retryDraft('author');
    const racingRetry = await retryDraft('author');
    for (const draftId of [retry, racingRetry]) {
      assert.equal((await request('author', `/orders/${draftId}/items/${randomUUID()}`, 'PUT', resubmitItem)).status, 200);
    }
    assert.equal((await request('author', returnedLine)).status, 200);
    assert.equal((await request('author', `/orders/${retry}/submit`, 'POST', consent)).status, 200);
    assert.equal((await request('author', `/orders/${racingRetry}/submit`, 'POST', consent)).status, 404);
    assert.equal((await request('author', returnedLine)).status, 404);
    assert.equal((await request('author', returned).then(r => r.json())).drafts.length, 2);
    assert.equal((await request('author', `/orders/${rejected}`).then(r => r.json())).order.state, 'rejected');

    assert.equal((await request('owner', '/admin/applications/' + applicationId, 'POST', { decision: 'approved' })).status, 200);
    assert.deepEqual((await request('author', '/me').then(r => r.json())).reviewerCities, ['上海']);

    const templatesPath = '/admin/notification-templates';
    const warningTemplate = templatesPath + '/account_warning';
    const moderationPath = '/admin/users/' + ids.author + '/moderation';
    const inbox = () => request('author', '/notifications').then(response => response.json());
    assert.equal((await request('', '/notifications')).status, 401);
    assert.equal((await request('reviewer', templatesPath)).status, 403);
    assert.equal((await request('owner', templatesPath).then(response => response.json())).templates.length, 6);
    assert.equal((await request('owner', warningTemplate, 'PUT', { title: '违规提醒', body: '{city}' })).status, 400);
    assert.equal((await request('owner', warningTemplate, 'PUT', { title: '违规提醒', body: '请遵守社区规则。' })).status, 200);
    assert.equal((await request('reviewer', moderationPath, 'POST', { action: 'warn', reason: '测试' })).status, 403);
    assert.equal((await request('owner', '/admin/users/' + ids.owner + '/moderation', 'POST', { action: 'ban', reason: '测试' })).status, 400);
    assert.equal((await request('owner', moderationPath, 'POST', { action: 'warn', reason: '请核对提交资料' })).status, 200);

    const declinedApplication = await request('reviewer', '/applications', 'POST', {
      city: '上海', email: 'reviewer@example.invalid', reason: '审核线路',
    });
    // Use an account without the existing Shanghai reviewer role.
    assert.equal(declinedApplication.status, 409);
    const newApplication = await request('tagged', '/applications', 'POST', {
      city: '上海', email: 'tagged@example.invalid', reason: '审核线路',
    });
    assert.equal(newApplication.status, 201);
    const decide = '/admin/applications/' + (await newApplication.json()).id;
    assert.equal((await request('owner', decide, 'POST', { decision: 'rejected', reason: ' ' })).status, 400);
    assert.equal((await request('owner', decide, 'POST', { decision: 'rejected', reason: '请补充审核经验' })).status, 200);
    assert.equal((await request('owner', decide, 'POST', { decision: 'rejected', reason: '请补充审核经验' })).status, 409);
    const taggedInbox = await request('tagged', '/notifications').then(response => response.json());
    assert.equal(taggedInbox.messages.length, 1);
    assert.equal(taggedInbox.messages[0].type, 'reviewer_rejected');
    assert.equal(taggedInbox.messages[0].reason, '请补充审核经验');

    const notices = await inbox();
    assert.deepEqual(notices.messages.slice(0, 3).map((item: { type: string }) => item.type),
      ['account_warning', 'reviewer_approved', 'route_rejected']);
    const [warning, , rejection] = notices.messages;
    assert.equal(warning.title, '违规提醒');
    assert.equal(warning.reason, '请核对提交资料');
    assert.equal(rejection.reference, rejected);
    assert.equal(rejection.reason, '请补发车公告');
    assert.ok(notices.messages.some((item: { type: string; reference: string }) => item.type === 'route_approved' && item.reference === id));
    assert.equal((await request('owner', warningTemplate, 'PUT', { title: '新模板', body: '新文案' })).status, 200);
    assert.equal((await inbox()).messages[0].title, '违规提醒');
    const readPath = '/notifications/read';
    assert.equal((await request('tagged', readPath, 'POST', { id: warning.id }).then(response => response.json())).unread, 1);
    assert.equal((await inbox()).messages[0].readAt, null);
    assert.equal((await request('author', readPath, 'POST', { id: warning.id }).then(response => response.json())).unread, notices.unread - 1);
    assert.ok((await inbox()).messages[0].readAt);
    assert.equal((await request('author', '/notifications?before=' + warning.id).then(response => response.json())).messages[0].type, 'reviewer_approved');

    assert.equal((await request('owner', moderationPath, 'POST', { action: 'ban', reason: '重复违规' })).status, 200);
    assert.equal((await request('owner', moderationPath, 'POST', { action: 'ban', reason: '重复违规' })).status, 409);
    const bannedListing = await request('owner', '/admin/users?filter=banned').then(response => response.json());
    assert.deepEqual(bannedListing.users.map((row: { id: string }) => row.id), [ids.author]);
    assert.equal((await request('author', '/me')).status, 403);
    const bannedNotice = (await inbox()).messages[0];
    assert.equal(bannedNotice.type, 'account_banned');
    assert.equal(bannedNotice.reason, '重复违规');
    assert.equal((await request('author', readPath, 'POST', { all: true }).then(response => response.json())).unread, 0);
    assert.equal((await request('owner', moderationPath, 'POST', { action: 'unban' })).status, 200);
    assert.equal((await request('author', '/me')).status, 200);

    // Global announcements reach all users (including accounts with no prior notifications)
    assert.equal((await request('reviewer', '/admin/announcements', 'POST', { title: '越权', body: '内容' })).status, 403);
    assert.equal((await request('owner', '/admin/announcements', 'POST', { title: ' ', body: '内容' })).status, 400);
    const createdAnnouncement = await request('owner', '/admin/announcements', 'POST', {
      title: '系统升级公告',
      body: '今晚 23:00 进行例行维护。',
    });
    assert.equal(createdAnnouncement.status, 201);
    const announcementId = (await createdAnnouncement.json()).announcement.id;
    assert.equal((await request('reviewer', '/notifications/unread').then(r => r.json())).unread, 1);
    const reviewerInbox = await request('reviewer', '/notifications').then(r => r.json());
    assert.equal(reviewerInbox.messages[0].type, 'global_announcement');
    assert.equal(reviewerInbox.messages[0].title, '系统升级公告');
    assert.equal(reviewerInbox.messages[0].id, -announcementId);
    assert.equal((await request('reviewer', readPath, 'POST', { all: true }).then(r => r.json())).unread, 0);
    const adminAnnouncements = await request('owner', '/admin/announcements').then(r => r.json());
    assert.equal(adminAnnouncements.announcements[0].id, announcementId);
    assert.equal(adminAnnouncements.announcements[0].readCount, 1);
    assert.equal((await request('owner', '/admin/announcements/' + announcementId, 'DELETE')).status, 200);
    assert.equal((await request('author', '/notifications/unread').then(r => r.json())).unread, 0);

    adminCookie = '';
    const lockedOwner = await request('owner', '/me').then(response => response.json());
    assert.equal(lockedOwner.adminUnlocked, false);
    assert.deepEqual(lockedOwner.reviewerCities, []);
    assert.equal((await request('owner', '/orders?review=1&city=北京')).status, 200);
    assert.equal((await request('owner', '/history')).status, 200);
    assert.equal((await request('owner', '/admin/users')).status, 403);

    const own = (await request('owner', '/orders', 'POST', { city: '上海', mode: 'draw' }).then(response => response.json())).id;
    assert.equal((await request('owner', `/orders/${own}/items/${randomUUID()}`, 'PUT', { line: { ...baseLine, id: 'owner-route', name: '8路(甲--乙)' } })).status, 200);
    assert.equal((await request('owner', `/orders/${own}/submit`, 'POST', consent)).status, 200);
    assert.ok((await request('owner', '/orders?review=1&city=上海').then(response => response.json())).orders.some((row: { id: string }) => row.id === own));
    assert.equal((await request('owner', `/orders/${own}`).then(response => response.json())).canReview, true);
    assert.equal((await request('reviewer', `/orders/${own}/review`, 'POST', { decision: 'approved' })).status, 403);
    assert.equal((await request('owner', '/orders/review', 'POST', { ids: [own] })).status, 200);

    const beijing = join(root, 'release', 'city-data', 'v2', '北京');
    await mkdir(beijing, { recursive: true });
    await writeFile(join(beijing, 'latest.json'), JSON.stringify({
      city: '北京市', lines: [{ ...baseLine, city: '北京市' }],
    }));
    const apply = (subject: 'author' | 'tagged' | 'owner', city: string) =>
      request(subject, '/applications', 'POST', { city, email: 'test@example.invalid', reason: '持续记录公交线路' });
    assert.equal((await apply('tagged', '上海')).status, 201);
    assert.equal((await apply('tagged', '北京')).status, 201);
    assert.equal((await apply('tagged', '北京市')).status, 409);
    assert.equal((await apply('author', '上海')).status, 409);
    assert.equal((await apply('author', '北京')).status, 201);
    assert.equal((await apply('owner', '北京')).status, 409);

    const selfOrder = (await request('reviewer', '/orders', 'POST', { city: '上海', mode: 'draw', revision }).then(r => r.json())).id;
    assert.equal((await request('reviewer', `/orders/${selfOrder}/items/${randomUUID()}`, 'PUT', {
      line: { ...baseLine, id: 'reviewer-route', name: '9路(甲--乙)' },
    })).status, 200);
    assert.equal((await request('reviewer', `/orders/${selfOrder}/submit`, 'POST', consent)).status, 200);
    assert.ok((await request('reviewer', '/orders').then(r => r.json())).orders.some((row: { id: string }) => row.id === selfOrder));
    assert.ok((await request('reviewer', '/orders?review=1').then(r => r.json())).orders.some((row: { id: string }) => row.id === selfOrder));
    assert.equal((await request('reviewer', `/orders/${selfOrder}`).then(r => r.json())).canReview, true);
    assert.equal((await request('reviewer', `/orders/${selfOrder}/review`, 'POST', { decision: 'approved' })).status, 200);

  } finally {
    server.close();
    await once(server, 'close');
    await rm(root, { recursive: true, force: true });
  }
});

test('batch updates ignore already-suspended routes even when incoming bundle changes them', async () => {
  const root = await mkdtemp(join(tmpdir(), 'route-edit-suspended-batch-'));
  const city = join(root, 'release', 'city-data', 'v2', '上海');
  await mkdir(city, { recursive: true });
  await symlink('release', join(root, 'current'));
  const suspendedLine: BusLine = { ...baseLine, id: 'suspended-route-1', name: '停运1路(甲--乙)', suspended: true };
  await writeFile(join(city, 'latest.json'), JSON.stringify({ city: '上海市', lines: [baseLine, suspendedLine] }));
  const app = express();
  app.use('/route-editor', createRouteEditApi(root, {}, async () => ({ id: ids.author, nickname: '测试用户' })));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const ip = server.address();
  assert.ok(ip && typeof ip !== 'string');
  const request = (path: string, method = 'GET', body?: unknown) =>
    fetch(`http://127.0.0.1:${ip.port}/route-editor${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  try {
    const incomingChangedNormal: BusLine = { ...baseLine, stime: '05:30' };
    const incomingChangedSuspended: BusLine = { ...suspendedLine, stime: '05:30', suspended: false };
    const incomingRenamedSuspended: BusLine = { ...suspendedLine, name: '停运1路改名(甲--乙)', suspended: false };
    const previewRes = await request('/preview', 'POST', {
      city: '上海市',
      lines: [incomingChangedNormal, incomingChangedSuspended, incomingRenamedSuspended],
    });
    assert.equal(previewRes.status, 200);
    const { revision, changes } = await previewRes.json();
    assert.equal(changes[0].kind, 'modified');
    assert.equal(changes[1].kind, 'unchanged');
    assert.equal(changes[2].kind, 'unchanged');

    // Direct batch write for the suspended line must also be rejected as unchanged
    const batchOrder = await request('/orders', 'POST', { city: '上海市', mode: 'batch', revision }).then(r => r.json());
    const batchWrite = await request(`/orders/${batchOrder.id}/items/${randomUUID()}`, 'PUT', {
      line: incomingChangedSuspended,
      reason: '批量导入',
    });
    assert.equal(batchWrite.status, 400);

    // Explicit single-route edit (with target) can still restore/modify the suspended route
    const routeInfo = await request('/line?city=上海市&id=suspended-route-1&name=' + encodeURIComponent(suspendedLine.name)).then(r => r.json());
    const editOrder = await request('/orders', 'POST', { city: '上海市', mode: 'edit', revision }).then(r => r.json());
    const editWrite = await request(`/orders/${editOrder.id}/items/${randomUUID()}`, 'PUT', {
      line: incomingChangedSuspended,
      target: routeInfo.target,
      reason: '恢复运营',
    });
    assert.equal(editWrite.status, 200);
  } finally {
    server.close();
    await once(server, 'close');
    await rm(root, { recursive: true, force: true });
  }
});


test('public attribution identifies the latest contributor to the currently published direction', async t => {
  const root = await mkdtemp(join(tmpdir(), 'route-attribution-api-'));
  const directory = join(root, 'release', 'city-data', 'v2', '上海');
  await mkdir(directory, { recursive: true });
  await symlink('release', join(root, 'current'));
  const edited = { ...baseLine, stime: '06:10' };
  const opposite = { ...baseLine, id: 'opposite', name: '1路(乙--甲)' };
  const migrated = { ...edited, id:'BLD_Q856GY28YHHHB2FJ', name:'9路', busCategory:'城市城乡公交', routeNote:'共享备注' };
  const reverse = { ...migrated, id:'BLD_59PRB351THKR1RQ1', path:[...edited.path].reverse(), via_stops:[...edited.via_stops!].reverse() };
  const twins = [migrated,reverse].map(l=>({...migrated,id:l.id.replace('BLD_', 'BLD_1'),name:'10路'}));
  await writeFile(join(directory, 'latest.json'), JSON.stringify({ city: '上海市', lines: [edited, opposite, migrated, reverse, ...twins] }));
  const config = { SUPABASE_URL: 'http://127.0.0.1:8790', BUSLINE_LOCAL_ACCOUNTS: 'true', ROUTE_DIRECTORY_SECRET: 'profile-test-key' };
  const realFetch = globalThis.fetch;
  const profileId = randomUUID();
  let profileCalls = 0;
  t.mock.method(globalThis, 'fetch', (input: string, init?: RequestInit) => {
    if (!input.startsWith(config.SUPABASE_URL + '/rest/v1/game_profiles')) return realFetch(input, init);
    assert.equal(new URL(input).searchParams.get('id'), 'eq.' + profileId);
    profileCalls++;
    return Promise.resolve(Response.json([{ display_name: '当前昵称', avatar_path: profileId + '/avatar.webp' }]));
  });
  const app = express();
  app.use('/route-editor', createRouteEditApi(root, config));
  const db = new DatabaseSync(join(root, 'route-edits.sqlite'));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const older = randomUUID();
  const add = (author: string, when: number, line: BusLine, state = 'published') => {
    const order = randomUUID();
    db.prepare('INSERT INTO edit_orders(id,author,city,mode,revision,state,created,updated) VALUES(?,?,?,?,?,?,?,?)')
      .run(order, author, '上海', 'mixed', 'revision', state, when, when);
    db.prepare(`INSERT INTO edit_items(order_id,item_id,name,kind,fields,reason,line) VALUES(?,?,?,?,?,?,?)`)
      .run(order, randomUUID(), line.name, 'modified', '["schedule"]', '', JSON.stringify(line));
  };
  const source = async (line: Pick<BusLine, "name" | "id">) => {
    const params = new URLSearchParams({ city: '上海', id: line.id, name: line.name });
    const response = await realFetch(`http://127.0.0.1:${address.port}/route-editor/line/source?${params}`);
    assert.equal(response.status, 200);
    return response.json();
  };
  try {
    for (const id of [older, profileId]) db.prepare('INSERT INTO edit_users(id,nickname) VALUES(?,?)').run(id,'提交时的昵称');
    add(older, 10, edited);
    add(profileId, 20, edited);
    add(older, 30, edited, 'pending');
    add(older, 40, { ...edited, stime: '06:20' });
    assert.deepEqual(await source(opposite), { type: 'map_base' });
    const credit = { type: 'contributor', name: '当前昵称', avatarUrl: '/account-gateway/storage/v1/object/public/game-avatars/' + profileId + '/avatar.webp' };
    assert.deepEqual(await source(edited), { ...credit, updatedAt: 20 });
    assert.deepEqual(await source(edited), { ...credit, updatedAt: 20 });
    add(profileId, 21, {...edited,name:'9路',id:'legacy-9'});
    add(older, 22, {...edited,name:'9路',id:'legacy-9',stime:'06:30'});
    add(older, 23, {...edited,name:'9路',id:reverse.id});
    add(profileId, 24, {...edited,name:'10路',id:'legacy-10'});
    assert.deepEqual(await source(migrated), { ...credit, updatedAt: 21 });
    assert.deepEqual(await source(reverse),{type:'map_base'});
    assert.deepEqual(await source(twins[0]),{type:'map_base'});
    db.prepare("INSERT INTO route_amap_attribution_overrides VALUES('上海','legacy-9',21)").run();
    assert.deepEqual(await source(migrated),{type:'map_base'});
    add(profileId, 25, {...edited,name:'9路(甲--乙)',id:'legacy-9'});
    assert.deepEqual(await source(migrated), { ...credit, updatedAt: 25 });
    assert.equal(profileCalls, 1);
    db.prepare("INSERT INTO edit_orders(id,author,city,mode,revision,state,created,updated) VALUES(?,?,'上海','replace','revision','published',50,50)")
      .run(randomUUID(), older);
    assert.deepEqual(await source(edited), { type: 'map_base' });
  } finally {
    server.close();
    await once(server,'close');
    db.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('pending route edits share an edit pool and later submissions supersede older pending ones', async t => {
  const root = await mkdtemp(join(tmpdir(), 'route-edit-pool-'));
  const city = join(root, 'release', 'city-data', 'v2', '上海');
  await mkdir(city, { recursive: true });
  await symlink('release', join(root, 'current'));
  await writeFile(join(city, 'latest.json'), JSON.stringify({ city: '上海市', lines: [baseLine] }));
  const users = { author: randomUUID(), tagged: randomUUID(), reviewer: randomUUID() };
  const app = express();
  app.use('/route-editor', createRouteEditApi(root, {
    ROUTE_ADMIN_OWNERS: randomUUID(), ROUTE_ADMIN_KEY: 'pool-owner-key', ROUTE_ADMIN_SESSION_SECRET: 'p'.repeat(40),
  }, async req => {
    const subject = String(req.headers['x-test-user'] || '');
    if (!(subject in users)) throw Object.assign(Error('请先登录。'), { status: 401 });
    return { id: users[subject as keyof typeof users], nickname: subject };
  }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const request = (subject: keyof typeof users, path: string, method = 'GET', body?: unknown) =>
    fetch(`http://127.0.0.1:${address.port}/route-editor${path}`, {
      method, headers: { 'Content-Type': 'application/json', Origin: 'https://busline.cc', 'x-test-user': subject },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const db = new DatabaseSync(join(root, 'route-edits.sqlite'));
  db.prepare('INSERT INTO edit_users(id,nickname,admin,cities,suspended) VALUES(?,?,1,?,0)')
    .run(users.reviewer, 'reviewer', JSON.stringify(['上海']));
  try {
    const lineUrl = '/line?' + new URLSearchParams({ city: '上海', id: baseLine.id, name: baseLine.name });
    const info = (subject: keyof typeof users = 'author') => request(subject, lineUrl).then(r => r.json());
    const published = await info();
    assert.equal(published.fromCollected, true);
    for (const field of ['routeNote', 'directionNote']) {
      const shared = await request('author', '/orders', 'POST', { city: '上海', mode: 'mixed' }).then(r=>r.json());
      const infoResult = await request('author', '/orders/'+shared.id+'/items/'+randomUUID(), 'PUT', {
        line:{...published.line, [field]:'公开备注'},target:published.target,base:published.baseHash,
      }).then(r=>r.json());
      assert.equal(infoResult.redraw,false);
      assert.ok(infoResult.fields.includes(field));
      assert.equal((await request('author', '/orders/'+shared.id+'/submit', 'POST', consent)).status,200);
      assert.equal((await info()).line[field],'公开备注');
      assert.equal(db.prepare('SELECT kind FROM edit_items WHERE order_id=?').get(shared.id)?.kind,'modified');
      db.prepare('DELETE FROM edit_pool WHERE order_id=?').run(shared.id);
      db.prepare('DELETE FROM edit_orders WHERE id=?').run(shared.id);
    }
    const tagOrder = await request('author', '/orders', 'POST', { city: '上海', mode: 'edit', revision: published.revision }).then(r => r.json());
    const tagged = structuredClone(published.line);
    tagged.via_stops[0].stopType = 'timed';
    tagged.via_stops[0].timedNote = '仅早高峰';
    const tagResult = await request('author', `/orders/${tagOrder.id}/items/${randomUUID()}`, 'PUT', {
      line: tagged, target: published.target, base: published.baseHash,
    }).then(r => r.json());
    assert.ok(tagResult.fields.includes('stops'));
    const saved = db.prepare('SELECT line FROM edit_items WHERE order_id=?').get(tagOrder.id)!;
    assert.equal(JSON.parse(String(saved.line)).via_stops[0].timedNote, '仅早高峰');
    await request('author', `/orders/${tagOrder.id}`, 'DELETE');
    const pause = await request('author', '/orders', 'POST', { city: '上海', mode: 'edit', revision: published.revision }).then(r => r.json());
    const paused = await request('author', `/orders/${pause.id}/items/${randomUUID()}`, 'PUT', {
      line: { ...published.line, suspended: true }, target: published.target, base: published.baseHash,
    }).then(r => r.json());
    assert.equal(paused.redraw, false);
    assert.equal(paused.kind, 'modified');
    await request('author', `/orders/${pause.id}`, 'DELETE');
    assert.equal(published.line.stime, '06:00');
    assert.equal(typeof published.baseHash, 'string');

    // Simulate a pending community correction written by a legacy client.
    const wrong = { ...published.line, stime:'06:05', path:published.line.path.slice().reverse(),
      via_stops:published.line.via_stops.slice().reverse() };
    const oid = randomUUID(), iid = randomUUID();
    db.prepare("INSERT INTO edit_orders(id,author,city,mode,revision,state,created,updated) VALUES(?,?,'上海','edit',?,'pending',1,1)")
      .run(oid,users.author,published.revision);
    db.prepare("INSERT INTO edit_items(order_id,item_id,target,name,kind,fields,before,reason,line) VALUES(?,?,?,?,'modified','[]',?,'',?)")
      .run(oid,iid,published.target,wrong.name,published.baseHash,JSON.stringify(wrong));
    db.prepare("INSERT INTO edit_pool(id,city,target,name,action,line,order_id,item_id,author,created) VALUES(?,'上海',?,?,'modified',?,?,?,?,1)")
      .run(randomUUID(),published.target,wrong.name,JSON.stringify(wrong),oid,iid,users.author);
    const fix = '/orders/'+oid+'/items/'+iid+'/direction';
    const body = {revision:published.revision};
    assert.equal((await request('tagged',fix,'PUT',body)).status,403);
    assert.equal((await request('reviewer',fix,'PUT',{revision:'stale'})).status,409);
    assert.equal((await request('reviewer',fix,'PUT',body)).status,200);
    assert.equal((await request('reviewer',fix,'PUT',body)).status,409);
    const corrected = await info();
    assert.equal(corrected.line.via_stops[0].name,'甲');
    assert.equal(corrected.line.stime,'06:05');
    assert.equal(db.prepare('SELECT state FROM edit_orders WHERE id=?').get(oid)?.state,'pending');
    db.prepare('DELETE FROM edit_pool WHERE order_id=?').run(oid);
    db.prepare('DELETE FROM edit_orders WHERE id=?').run(oid);

    const orderA = (await request('author', '/orders', 'POST', { city: '上海', mode: 'edit', revision: published.revision }).then(r => r.json())).id;
    assert.equal((await request('author', `/orders/${orderA}/items/${randomUUID()}`, 'PUT', {
      line: { ...published.line, stime: '06:10' }, target: published.target, base: published.baseHash, roadVerified: true, reason: 'A 调整首班',
    })).status, 200);
    assert.equal((await request('author', `/orders/${orderA}/submit`, 'POST', consent)).status, 200);

    const pooled = await info('tagged');
    assert.equal(pooled.line.stime, '06:10');
    assert.equal(pooled.line.etime, '21:00');
    assert.equal(pooled.pool?.authorName, 'author');
    assert.notEqual(pooled.baseHash, published.baseHash);

    const renamed = { ...pooled.line, name: '75路(甲--乙)' };
    const renameOrder = (await request('tagged', '/orders', 'POST', { city: '上海', mode: 'mixed' }).then(r => r.json())).id;
    const renameId = randomUUID(), renameItem = `/orders/${renameOrder}/items/${renameId}`;
    const overwrite = await request('tagged', renameItem, 'PUT', {
      line: renamed, target: pooled.target, base: pooled.baseHash, reason: '复制为另一条线路',
    });
    assert.equal(overwrite.status, 409);
    assert.deepEqual((await overwrite.json()).routeRename, { item: renameId, from: pooled.line.name, to: renamed.name });

    const newId = randomUUID();
    const branch = createWorkspaceBranch({ ...pooled, localId: randomUUID(), city: '上海', reason: '' }, newId, renamed.name);
    assert.equal(branch.target, undefined);
    assert.equal(branch.line.id, newId);
    assert.equal((await request('tagged', renameItem, 'PUT', branch)).status, 200);
    assert.equal((await request('tagged', `/orders/${renameOrder}/submit`, 'POST', consent)).status, 200);
    assert.equal((await request('author', `/orders/${orderA}`).then(r => r.json())).order.state, 'pending');
    const branchDetails = await request('reviewer', renameItem).then(r => r.json());
    assert.equal(branchDetails.kind, 'new');
    assert.equal(branchDetails.old, null);

    const confirmedOrder = (await request('tagged', '/orders', 'POST', { city: '上海', mode: 'mixed' }).then(r => r.json())).id;
    assert.equal((await request('tagged', `/orders/${confirmedOrder}/items/${randomUUID()}`, 'PUT', {
      line: renamed, target: pooled.target, base: pooled.baseHash, reason: '正式改号', confirmedRenameFrom: pooled.line.name,
    })).status, 200);
    assert.equal((await request('tagged', `/orders/${confirmedOrder}`, 'DELETE')).status, 200);

    const stale = (await request('tagged', '/orders', 'POST', { city: '上海', mode: 'edit', revision: pooled.revision }).then(r => r.json())).id;
    assert.equal((await request('tagged', `/orders/${stale}/items/${randomUUID()}`, 'PUT', {
      line: { ...published.line, etime: '23:00' }, target: published.target, base: published.baseHash, reason: '旧页面',
    })).status, 409);
    assert.equal((await request('tagged', `/orders/${stale}`, 'DELETE')).status, 200);

    const orderB = (await request('tagged', '/orders', 'POST', { city: '上海', mode: 'edit', revision: pooled.revision }).then(r => r.json())).id;
    assert.equal((await request('tagged', `/orders/${orderB}/items/${randomUUID()}`, 'PUT', {
      line: { ...pooled.line, etime: '22:00' }, target: pooled.target, base: pooled.baseHash, roadVerified: true, reason: 'B 调整末班',
    })).status, 200);
    assert.equal((await request('tagged', `/orders/${orderB}/submit`, 'POST', consent)).status, 200);

    assert.equal((await request('author', `/orders/${orderA}`).then(r => r.json())).order.state, 'merged');
    const queue = await request('reviewer', '/orders?review=1&city=上海').then(r => r.json());
    assert.ok(queue.orders.some((order: { id: string }) => order.id === orderB));
    assert.ok(!queue.orders.some((order: { id: string }) => order.id === orderA));

    const detail = await request('reviewer', `/orders/${orderB}`).then(r => r.json());
    const compare = await request('reviewer', `/orders/${orderB}/items/${detail.items[0].item_id}`).then(r => r.json());
    assert.equal(compare.old.stime, '06:00');
    assert.equal(compare.proposed.stime, '06:10');
    assert.equal(compare.proposed.etime, '22:00');

    assert.equal((await request('reviewer', `/orders/${orderB}/review`, 'POST', { decision: 'rejected', reason: '测试驳回' })).status, 200);
    assert.equal((await request('author', `/orders/${orderA}`).then(r => r.json())).order.state, 'pending');
    const restored = await info('tagged');
    assert.equal(restored.line.stime, '06:10');
    assert.equal(restored.line.etime, '21:00');
    assert.equal(restored.pool?.authorName, 'author');

    const orderC = (await request('tagged', '/orders', 'POST', { city: '上海', mode: 'edit', revision: restored.revision }).then(r => r.json())).id;
    assert.equal((await request('tagged', `/orders/${orderC}/items/${randomUUID()}`, 'PUT', {
      line: { ...restored.line, etime: '22:00' }, target: restored.target, base: restored.baseHash, roadVerified: true, reason: 'C 再次修改',
    })).status, 200);
    assert.equal((await request('tagged', `/orders/${orderC}/submit`, 'POST', consent)).status, 200);
    assert.equal((await request('reviewer', `/orders/${orderC}/review`, 'POST', { decision: 'approved' })).status, 200);
    const { markRoutePublicationPublished } = await import('../scripts/publish-route-edits');
    markRoutePublicationPublished(root, { id: orderC, city: '上海', mode: 'edit' });
    assert.equal((db.prepare('SELECT count(*) AS count FROM edit_pool WHERE city=? AND target=?').get('上海', restored.target) as { count: number }).count, 0);
    assert.equal((await request('tagged', `/orders/${orderC}`).then(r => r.json())).order.state, 'published');

    const beforeDelete = await info('author');
    const orderD = (await request('author', '/orders', 'POST', { city: '上海', mode: 'edit', revision: beforeDelete.revision }).then(r => r.json())).id;
    assert.equal((await request('author', `/orders/${orderD}/items/${randomUUID()}`, 'PUT', {
      line: beforeDelete.line, target: beforeDelete.target, action: 'delete', base: beforeDelete.baseHash, reason: '线路停运',
    })).status, 200);
    assert.equal((await request('author', `/orders/${orderD}/submit`, 'POST', consent)).status, 200);
    const deleting = await info('tagged');
    assert.equal(deleting.pool?.action, 'delete');
    assert.equal(deleting.line.name, baseLine.name);
  } finally {
    db.close();
    server.close();
    await once(server, 'close');
    await rm(root, { recursive: true, force: true });
  }
});

test('returned collected edits follow the same direction after a metadata publication moves its target', async () => {
  const root = await mkdtemp(join(tmpdir(), 'route-edit-mixed-revision-'));
  const city = join(root, 'release', 'city-data', 'v2', '上海');
  await mkdir(city, { recursive: true });
  await symlink('release', join(root, 'current'));
  const original = { ...baseLine, id: 'BLD_0123456789ABCDEF' };
  const other: BusLine = { ...baseLine, id: 'test-route-2', name: '2路(甲--乙)' };
  await writeFile(join(city, 'latest.json'), JSON.stringify({ city: '上海市', lines: [original, other] }));
  const app = express();
  app.use('/route-editor', createRouteEditApi(root, {}, async () => ({ id: ids.author, nickname: 'author' })));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const request = (path: string, method = 'GET', body?: unknown) =>
    fetch(`http://127.0.0.1:${address.port}/route-editor${path}`, {
      method, headers: { 'Content-Type': 'application/json', Origin: origin },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  try {
    const lineUrl = '/line?' + new URLSearchParams({ city: '上海', id: original.id, name: baseLine.name });
    const opened = await request(lineUrl).then(r => r.json());
    const create = async () => (await request('/orders', 'POST', {city:'上海', mode:'mixed'}).then(r => r.json())).id;
    const rejected = await create();
    const item = randomUUID();
    assert.equal((await request(`/orders/${rejected}/items/${item}`, 'PUT', {
      line: { ...opened.line, stime:'06:10' }, target:opened.target, base:opened.baseHash, roadVerified:true,
    })).status, 200);
    assert.equal((await request(`/orders/${rejected}/submit`, 'POST', consent)).status, 200);
    const db = new DatabaseSync(join(root, 'route-edits.sqlite'));
    try {
      db.prepare("UPDATE edit_orders SET state='rejected' WHERE id=?").run(rejected);
      db.prepare('DELETE FROM edit_pool WHERE order_id=?').run(rejected);
    } finally { db.close(); }
    const url = `/returned-drafts/${rejected}/${item}`;
    const before = await request(url).then(r => r.json());
    assert.equal(before.fromCollected, true);
    await writeFile(join(city, 'latest.json'), JSON.stringify({city:'上海市', lines:[other, {...original, routeNote:'新备注'}]}));
    const latest = await request(lineUrl).then(r => r.json());
    const draft = await request(url).then(r => r.json());
    assert.notEqual(before.target, latest.target);
    assert.notEqual(before.base, latest.baseHash);
    assert.equal(draft.target, latest.target);
    assert.equal(draft.base, latest.baseHash);
    assert.equal(draft.line.id, original.id);
    assert.equal(draft.line.stime, '06:10');
    const retry = await create();
    const path = `/orders/${retry}/items/${randomUUID()}`;
    const body = {source:draft.source, line:{...draft.line, routeNote:'新备注'}, roadVerified:true, target:draft.target};
    assert.equal((await request(path, 'PUT', body)).status, 409);
    assert.equal((await request(path, 'PUT', {...body, base:before.base})).status, 409);
    const wrong = await request('/line?' + new URLSearchParams({city:'上海',id:other.id,name:other.name})).then(r => r.json());
    assert.equal((await request(path, 'PUT', {...body, line:other, target:wrong.target, base:wrong.baseHash})).status, 409);
    assert.equal((await request(path, 'PUT', {...body, target:before.target, base:draft.base})).status, 200);
    assert.equal((await request(`/orders/${retry}/submit`, 'POST', consent)).status, 200);
  } finally {
    server.close();
    await once(server, 'close');
    await rm(root, { recursive: true, force: true });
  }
});

test('mixed drafts allow four return-trip variants with shared endpoints but reject duplicates', async () => {
  const root = await mkdtemp(join(tmpdir(), 'route-edit-mixed-variants-'));
  const city = join(root, 'release', 'city-data', 'v2', '上海');
  await mkdir(city, { recursive: true });
  await symlink('release', join(root, 'current'));
  const other: BusLine = { ...baseLine, id: 'test-route-2', name: '2路(甲--乙)' };
  await writeFile(join(city, 'latest.json'), JSON.stringify({ city: '上海市', lines: [baseLine, other] }));
  const app = express();
  app.use('/route-editor', createRouteEditApi(root, {}, async () => ({ id: ids.author, nickname: 'author' })));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const request = (path: string, method = 'GET', body?: unknown) =>
    fetch(`http://127.0.0.1:${address.port}/route-editor${path}`, {
      method, headers: { 'Content-Type': 'application/json', Origin: origin },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  try {
    const { id } = await request('/orders', 'POST', { city: '上海', mode: 'mixed' }).then(r => r.json());
    const batch = `/orders/${id}/items`;
    const items = [31.25, 31.251].flatMap(lat => [false, true].map(reverse => {
      const via = [...baseLine.via_stops!];
      const path: BusLine['path'] = [baseLine.path[0], [121.45, lat], baseLine.path[1]];
      if (reverse) {
        via.reverse();
        path.reverse();
      }
      const line = { ...baseLine, id: randomUUID(), name: '7路', path, via_stops: via,
        start_stop: via[0].name, end_stop: via[1].name };
      return { id: randomUUID(), line, reason: '两种走向各有往返' };
    }));
    const saved = await request(batch, 'PUT', { items });
    assert.equal(saved.status, 200, await saved.text());
    const duplicate = { ...items[0], id: randomUUID(), line: { ...items[0].line, id: randomUUID(), stime: '07:00' } };
    const conflict = await request(batch, 'PUT', { items: [duplicate] });
    assert.equal(conflict.status, 409);
    assert.match(await conflict.text(), /同一方向不能重复提交/);
    const submit = await request(`/orders/${id}/submit`, 'POST', consent);
    assert.equal(submit.status, 200, await submit.text());
    const submitted = await request(`/orders/${id}`).then(r => r.json());
    assert.equal(submitted.order.state, 'pending');
    assert.equal(submitted.total, 4);
  } finally {
    server.close();
    await once(server, 'close');
    await rm(root, { recursive: true, force: true });
  }
});

test('mixed drafts submit after an unrelated city update using their line base', async () => {
  const root = await mkdtemp(join(tmpdir(), 'route-edit-mixed-revision-'));
  const city = join(root, 'release', 'city-data', 'v2', '上海');
  await mkdir(city, { recursive: true });
  await symlink('release', join(root, 'current'));
  const other: BusLine = { ...baseLine, id: 'test-route-2', name: '2路(甲--乙)' };
  await writeFile(join(city, 'latest.json'), JSON.stringify({ city: '上海市', lines: [baseLine, other] }));
  const app = express();
  app.use('/route-editor', createRouteEditApi(root, {}, async () => ({ id: ids.author, nickname: 'author' })));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const request = (path: string, method = 'GET', body?: unknown) =>
    fetch(`http://127.0.0.1:${address.port}/route-editor${path}`, {
      method, headers: { 'Content-Type': 'application/json', Origin: origin },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  try {
    const lineUrl = '/line?' + new URLSearchParams({ city: '上海', id: baseLine.id, name: baseLine.name });
    const opened = await request(lineUrl).then(r => r.json());
    await writeFile(join(city, 'latest.json'), JSON.stringify({ city: '上海市', lines: [{ ...other, stime: '07:00' }, baseLine] }));
    const current = await request(lineUrl).then(r => r.json());
    assert.notEqual(current.revision, opened.revision);
    assert.notEqual(current.target, opened.target);
    assert.equal(current.baseHash, opened.baseHash);

    const created = await request('/orders', 'POST', { city: '上海', mode: 'mixed', revision: opened.revision });
    assert.equal(created.status, 201);
    const { id } = await created.json();
    const item = randomUUID();
    assert.equal((await request(`/orders/${id}/items/${item}`, 'PUT', {
      line: { ...opened.line, stime: '06:10' }, target: opened.target, base: opened.baseHash, roadVerified: true, reason: '调整首班',
    })).status, 200);
    const shifted = { ...other, id: 'another-route', name: '3路(甲--乙)' };
    await writeFile(join(city, 'latest.json'), JSON.stringify({ city: '上海市', lines: [shifted, other, baseLine] }));
    const movedAgain = await request(lineUrl).then(r => r.json());
    assert.notEqual(current.target, movedAgain.target);
    assert.equal((await request(`/orders/${id}/submit`, 'POST', consent)).status, 200);
    const submitted = await request(`/orders/${id}`).then(r => r.json());
    assert.equal(submitted.order.state, 'pending');
    const latest = await request(lineUrl).then(r => r.json());
    assert.equal(latest.line.stime, '06:10');
    assert.equal(latest.target, movedAgain.target);
  } finally {
    server.close();
    await once(server, 'close');
    await rm(root, { recursive: true, force: true });
  }
});

test('mixed drafts reject a line changed after the item was written', async () => {
  const root = await mkdtemp(join(tmpdir(), 'route-edit-mixed-line-change-'));
  const city = join(root, 'release', 'city-data', 'v2', '上海');
  await mkdir(city, { recursive: true });
  await symlink('release', join(root, 'current'));
  const other: BusLine = { ...baseLine, id: 'test-route-2', name: '2路(甲--乙)' };
  await writeFile(join(city, 'latest.json'), JSON.stringify({ city: '上海市', lines: [baseLine, other] }));
  const app = express();
  app.use('/route-editor', createRouteEditApi(root, {}, async () => ({ id: ids.author, nickname: 'author' })));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const request = (path: string, method = 'GET', body?: unknown) =>
    fetch(`http://127.0.0.1:${address.port}/route-editor${path}`, {
      method, headers: { 'Content-Type': 'application/json', Origin: origin },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  try {
    const lineUrl = '/line?' + new URLSearchParams({ city: '上海', id: baseLine.id, name: baseLine.name });
    const opened = await request(lineUrl).then(r => r.json());
    const { id } = await request('/orders', 'POST', { city: '上海', mode: 'mixed', revision: opened.revision }).then(r => r.json());
    assert.equal((await request(`/orders/${id}/items/${randomUUID()}`, 'PUT', {
      line: { ...opened.line, stime: '06:10' }, target: opened.target, base: opened.baseHash, reason: '调整首班',
    })).status, 200);
    await writeFile(join(city, 'latest.json'), JSON.stringify({ city: '上海市', lines: [{ ...baseLine, stime: '05:00' }, other] }));
    const submitted = await request(`/orders/${id}/submit`, 'POST', consent);
    assert.equal(submitted.status, 409);
    assert.match((await submitted.json()).error, /该线路已有新的修改/);
  } finally {
    server.close();
    await once(server, 'close');
    await rm(root, { recursive: true, force: true });
  }
});

test('new lines can share a name when their routes differ', async () => {
  const { merge } = await import('../scripts/publish-route-edits');
  const dataset = {
    schemaVersion: 1, city: '上海市', scope: 'city', coverage: 'observed', retrievalComplete: false, filtered: false,
    capturedAt: new Date().toISOString(), lines: [baseLine], stops: baseLine.via_stops,
  } as never;
  const approval = { id: 'same-name', city: '上海市', mode: 'mixed', revision: '', capturedAt: Date.now() };
  const reverse: BusLine = {
    ...baseLine, id: 'reverse-direction', name: baseLine.name,
    path: [...baseLine.path].reverse(), via_stops: [...baseLine.via_stops!].reverse(),
  };
  const merged = merge(dataset, approval, [{ kind: 'new', before: null, line: JSON.stringify(reverse) }] as never);
  assert.equal(merged.lines.length, 2);
  assert.throws(() => merge(dataset, approval, [{
    kind: 'new', before: null, line: JSON.stringify({ ...baseLine, id: 'duplicate-route' }),
  }] as never), /相同名称和走向/);
});

test('deleting an already absent direction is treated as satisfied', async () => {
  const { merge } = await import('../scripts/publish-route-edits');
  const { lineHash } = await import('../src/server/routeEditBaseline');
  const dataset = {
    schemaVersion: 1, city: '上海市', scope: 'city', coverage: 'observed', retrievalComplete: false, filtered: false,
    capturedAt: new Date().toISOString(), lines: [baseLine], stops: baseLine.via_stops,
  } as never;
  const approval = { id: 'test-order', city: '上海市', mode: 'mixed', revision: '', capturedAt: Date.now() };
  const gone = { ...baseLine, id: 'gone-route', name: '已删除线路(甲--乙)' };
  const skipped = merge(dataset, approval, [{ kind: 'deleted', before: 'missing', line: JSON.stringify(gone) }] as never);
  assert.equal(skipped.lines.length, 1);
  const removed = merge(dataset, approval, [{ kind: 'deleted', before: lineHash(baseLine), line: JSON.stringify(baseLine) }] as never);
  assert.equal(removed.lines.length, 0);
});

test('public city contributors include published submitters and reviewers once', async () => {
  const root = await mkdtemp(join(tmpdir(), 'public-contributors-'));
  const app = express();
  app.use('/route-editor', createRouteEditApi(root, {}, async () => null as never));
  const db = new DatabaseSync(join(root, 'route-edits.sqlite'));
  const addUser = db.prepare('INSERT INTO edit_users(id,nickname) VALUES(?,?)');
  addUser.run(ids.author, '提交者');
  addUser.run(ids.reviewer, '审核员');
  addUser.run(ids.tagged, '未发布用户');
  const newReviewer = randomUUID();
  addUser.run(newReviewer, '新审核员');
  const addOrder = db.prepare(`INSERT INTO edit_orders(id,author,reviewer,city,mode,revision,state,created,updated)
    VALUES(?,?,?,?,'mixed','test',?,1,?)`);
  addOrder.run(randomUUID(), ids.author, ids.reviewer, '玉林', 'published', 1);
  addOrder.run(randomUUID(), ids.reviewer, ids.reviewer, '玉林', 'published', 1);
  addOrder.run(randomUUID(), ids.tagged, ids.reviewer, '玉林', 'pending', 1);
  addOrder.run(randomUUID(), ids.tagged, ids.reviewer, '北京', 'published', 1);
  const newOrder = randomUUID();
  addOrder.run(newOrder, ids.author, newReviewer, '玉林', 'published', reviewerCreditCutoff + 1000);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as { port: number };
  const endpoint = `http://127.0.0.1:${port}/route-editor/public-contributors`;
  try {
    const list = await fetch(endpoint + '?' + new URLSearchParams({ city: '玉林市' }));
    assert.equal(list.status, 200);
    const { contributors } = await list.json();
    assert.deepEqual(new Set(contributors.map((person: { name: string }) => person.name)), new Set(['提交者', '审核员']));
    assert.equal(contributors.length, 2);
    const reviewer = contributors.find((person: { name: string }) => person.name === '审核员');
    assert.deepEqual(reviewer.roles, ['author', 'reviewer']);
    assert.ok(reviewer.id !== ids.reviewer);
    assert.equal((await fetch(endpoint + '/' + ids.reviewer)).status, 404);
    const profile = await fetch(endpoint + '/' + reviewer.id);
    assert.equal(profile.status, 200);
    assert.deepEqual((await profile.json()).cities, [
      { city: '北京', count: 1, roles: ['reviewer'] },
      { city: '玉林', count: 2, roles: ['author', 'reviewer'] },
    ]);
    assert.equal((await fetch(endpoint + '/' + inactiveId)).status, 404);

    db.prepare('INSERT INTO edit_reviewer_contributions(reviewer,version,accepted_at) VALUES(?,?,?)')
      .run(newReviewer, reviewerContributionVersion, Date.now());
    const consented = await fetch(endpoint + '?' + new URLSearchParams({ city: '玉林市' })).then(r => r.json());
    const added = consented.contributors.find((person: { name: string }) => person.name === '新审核员');
    assert.deepEqual(added.roles, ['reviewer']);
  } finally {
    db.close();
    server.close();
    await once(server, 'close');
    await rm(root, { recursive: true, force: true });
  }
});

test('reviewer attribution consent is versioned', async () => {
  const root = await mkdtemp(join(tmpdir(), 'reviewer-consent-'));
  const app = express();
  app.use('/route-editor', createRouteEditApi(root, {}, async () => ({ id: ids.reviewer, nickname: '审核员' })));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as { port: number };
  const request = (method = 'GET', body?: unknown) =>
    fetch(`http://127.0.0.1:${port}/route-editor/reviewer-contribution`, {
      method, headers: { 'Content-Type': 'application/json', Origin: origin },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  try {
    assert.equal((await request().then(r => r.json())).accepted, false);
    assert.equal((await request('POST', { accepted: true, version: 'old' })).status, 400);
    assert.equal((await request('POST', { accepted: true, version: reviewerContributionVersion })).status, 200);
    assert.equal((await request().then(r => r.json())).accepted, true);
  } finally {
    server.close();
    await once(server, 'close');
    await rm(root, { recursive: true, force: true });
  }
});

test('reviewer contribution events require explicit consent', async () => {
  const root = await mkdtemp(join(tmpdir(), 'reviewer-contribution-'));
  createRouteEditApi(root, {}, async () => null as never);
  const db = new DatabaseSync(join(root, 'route-edits.sqlite'));
  const reviewer = randomUUID();
  const order = randomUUID();
  db.prepare('INSERT INTO edit_users(id,nickname) VALUES(?,?)').run(reviewer, '审核员');
  db.prepare(`INSERT INTO edit_orders(id,author,reviewer,city,mode,revision,state,created,updated)
    VALUES(?,?,?,'玉林','mixed','test','published',1,2)`).run(order, reviewer, reviewer);
  db.prepare(`INSERT INTO edit_submission_details(order_id,author_name,manager_only,reviewer_name)
    VALUES(?,'提交者',0,'审核员')`).run(order);
  const { reviewerContributionEvents } = await import('../scripts/city-contributions');
  assert.deepEqual(reviewerContributionEvents(db, order), []);
  db.prepare('INSERT INTO edit_reviewer_contributions(reviewer,version,accepted_at) VALUES(?,?,?)')
    .run(reviewer, reviewerContributionVersion, Date.now());
  const [event] = reviewerContributionEvents(db, order);
  assert.equal(event.role, 'reviewer');
  assert.equal(event.operation, 'review');
  assert.equal(event.contributor, '审核员');
  assert.equal(event.agreementVersion, reviewerContributionVersion);
  assert.ok(!JSON.stringify(event).includes(reviewer));
  db.close();
  await rm(root, { recursive: true, force: true });
});

test('a route family lists all its directions and resolves their stops with or without the search index', async t => {
  const root = await mkdtemp(join(tmpdir(), 'route-directions-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const data = join(root, 'release', 'city-data', 'v2', '上海');
  const reverse = { ...baseLine, id: 'reverse', name: '1路(乙--甲)' };
  const variant = { ...baseLine, id: 'variant', name: '1路(区间)(甲--乙)' };
  await mkdir(data, { recursive: true });
  await symlink('release', join(root, 'current'));
  await writeFile(join(data, 'latest.json'), JSON.stringify({ city: '上海', lines: [baseLine, reverse, variant] }));
  const app = express();
  app.use('/route-editor', createRouteEditApi(root, {}, async () => null as never));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as { port: number };
  try {
    const search = (path: string, params: Record<string, string>) =>
      fetch(`http://127.0.0.1:${port}/route-editor/search/${path}?` + new URLSearchParams({ city: '上海市', ...params }));
    const checkFamily = async () => {
      const family = await search('directions', { name: '1路' });
      assert.equal(family.status, 200);
      const { directions } = await family.json();
      assert.deepEqual(directions.map((direction: { id: string }) => direction.id), [baseLine.id, reverse.id]);
      const detail = await search('line', { id: reverse.id, name: reverse.name });
      assert.equal(detail.status, 200);
      assert.deepEqual(directions.map((direction: { startStop: string; endStop: string }) => [direction.startStop, direction.endStop]),
        [['甲','乙'],['乙','甲']]);
      const { line } = await detail.json();
      assert.deepEqual(line.via_stops, baseLine.via_stops!.toReversed());
      assert.deepEqual(line.path, baseLine.path.toReversed());
    };
    await checkFamily();
    assert.equal((await syncSearchIndex(root)).updatedCities, 1);
    await checkFamily();
  } finally {
    server.close();
    await once(server, 'close');
  }
});

test('station renames select all nearby directions across cities and submit atomically', async () => {
  const root = await mkdtemp(join(tmpdir(), 'station-rename-api-'));
  const data = join(root, 'release', 'city-data', 'v2');
  const nearby = [121.4, 31.2];
  const originalStop = { id: 's1', name: '市四中', location: { lng: nearby[0], lat: nearby[1] } };
  const via = [originalStop, ...baseLine.via_stops!];
  const source = { ...baseLine, name: '2路(市四中--乙)', start_stop: '市四中', via_stops: via };
  const returnDirection = { ...source, id: 'return', name: '2路(乙--市四中)', via_stops: [...via].reverse() };
  const sameNameFarAway = { ...source, id: 'far', name: '9路(市四中--乙)',
    via_stops: [{ ...originalStop, location: { lng: 121.43, lat: 31.2 } }, baseLine.via_stops![1]] };
  const qualifier = { ...source, id: 'qualifier', name: '19路(市四中东门--乙)',
    via_stops: [{ ...originalStop, name: '市四中(东门)' }, baseLine.via_stops![1]] };
  const nearbyCity = { ...source, id: 'neighbor', city: '苏州市', name: '苏州公交2路(市四中--乙)' };
  await mkdir(join(data, '上海'), { recursive: true });
  await mkdir(join(data, '苏州'), { recursive: true });
  await symlink('release', join(root, 'current'));
  await writeFile(join(data, 'overview-map.json'), JSON.stringify({ cities: [
    { city: '上海', bounds: [121.3, 31.1, 121.5, 31.3] },
    { city: '苏州', bounds: [121.3, 31.1, 121.5, 31.3] },
  ] }));
  await writeFile(join(data, '上海', 'latest.json'), JSON.stringify({ city: '上海', lines: [source, returnDirection, sameNameFarAway, qualifier] }));
  await writeFile(join(data, '苏州', 'latest.json'), JSON.stringify({ city: '苏州', lines: [nearbyCity] }));
  const app = express();
  app.use('/route-editor', createRouteEditApi(root, {}, async () => ({ id: ids.author, nickname: '站点测试' })));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as { port: number };
  const run = (suffix: string, body: object) => fetch(`http://127.0.0.1:${port}/route-editor/station-rename${suffix}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(body),
  });
  const station = { city: '上海市', name: '市四中(公交站)', location: nearby };
  const db = new DatabaseSync(join(root, 'route-edits.sqlite'));
  try {
    const preview = await run('/preview', station);
    assert.equal(preview.status, 200);
    const report = await preview.json();
    assert.deepEqual(report.cities, [{ city: '上海', directions: 2 }, { city: '苏州', directions: 1 }]);
    const workspace = await run('/workspace', { ...station, newName: '第四中学', cities: report.cities, completedCities: [] });
    assert.equal(workspace.status, 200);
    const plan = await workspace.json();
    assert.deepEqual(plan.groups.map((group: { city: string; lines: unknown[] }) => [group.city, group.lines.length]), [['上海', 2], ['苏州', 1]]);
    assert.equal(plan.groups[0].lines[0].line.name, source.name);
    assert.match(plan.groups[0].lines[0].base, /^[a-f0-9]{64}$/);
    assert.equal((db.prepare('SELECT COUNT(*) AS count FROM edit_orders').get() as { count: number }).count, 0);
    assert.equal((await run('/workspace', { ...station, newName: '第四中学', cities: report.cities.slice(0, 1), completedCities: [] })).status, 409);
    const remainder = await run('/workspace', { ...station, newName: '第四中学', cities: report.cities.slice(1), completedCities: ['上海'] });
    assert.equal(remainder.status, 200);
    assert.deepEqual((await remainder.json()).groups.map((group: { city: string }) => group.city), ['苏州']);
    const photo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==';
    const changes = { ...station, newName: '第四中学', version: report.version, reason: '站牌已更新', photos: [photo], ...consent };
    assert.equal((await run('', { ...changes, contribution: undefined })).status, 400);
    assert.equal((await run('', { ...changes, reason: ' ' })).status, 400);
    assert.equal((await run('', { ...changes, photos: ['data:text/plain;base64,dGVzdA=='] })).status, 400);
    assert.equal((await run('', { ...changes, version: 'stale' })).status, 409);
    assert.equal((await run('', changes)).status, 409);
    const verifiedRoads: Record<string, BusLine['path']> = {};
    for (const group of plan.groups) for (const item of group.lines) verifiedRoads[group.city + ':' + item.target] = item.line.path;
    const submission = await run('', { ...changes, verifiedRoads });
    assert.equal(submission.status, 201);
    const result = await submission.json();
    assert.equal(result.directions, 3);
    assert.equal(result.orders.length, 2);
    for (const order of result.orders) {
      const url = `http://127.0.0.1:${port}/route-editor/orders/${order}`;
      const details = await fetch(url).then(response => response.json());
      assert.ok(details.items.every((item: { reason: string }) => item.reason === changes.reason));
      assert.equal(details.evidence.length, 1);
      assert.equal(details.contribution.version, contributionVersion);
      assert.equal(details.contribution.source, consent.contribution.source);
      const evidence = await fetch(url + '/evidence/' + details.evidence[0]);
      assert.equal(evidence.headers.get('content-type'), 'image/png');
      assert.deepEqual(Buffer.from(await evidence.arrayBuffer()), Buffer.from(photo.split(',')[1], 'base64'));
    }
    assert.equal((await run('', changes)).status, 409);
    const rows = db.prepare("SELECT o.state,i.fields,i.line FROM edit_items i JOIN edit_orders o ON o.id=i.order_id").all();
    assert.equal(rows.length, 3);
    for (const row of rows) {
      assert.equal(row.state, 'pending');
      assert.deepEqual(JSON.parse(String(row.fields)), ['name', 'stops']);
      const line = JSON.parse(String(row.line));
      assert.match(line.name, /第四中学/);
      assert.ok(line.via_stops.some((stop: { name: string }) => stop.name === '第四中学'));
      assert.deepEqual(line.path, baseLine.path);
    }
  } finally {
    server.close();
    await once(server, 'close');
    db.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('workspace branches copy the drawing and schedule under a new identity', () => {
  const source = {
    localId: 'source', city: '上海市', target: 'existing', revision: 'previous', base: 'base hash', action: 'delete' as const,
    line: { ...baseLine, departures: ['07:00', '18:30'], sourceQueries: ['old alias'] }, reason: 'original submission',
    photos: ['original photo'], rejectionReason: 'rejection', source: { orderId: 'old', itemId: 'old' },
    workspace: { changed: true, incomplete: true, applyToAll: true,
      graph: { nodes: [{ id: 'g1', name: '原站', isStop: true, lng: 121.4, lat: 31.2 }], edges: [], startNodeId: 'g1' } },
  };
  const base = workspaceBranchBase('1路(甲--乙)（分支1）');
  assert.equal(base, '1路');
  assert.equal(nextWorkspaceBranchNumber(base, ['1路(分支2)', '11路（分支40）'], 4), 4);
  const copy = createWorkspaceBranch(source, 'copy', `${base}（分支4）`);
  assert.deepEqual(copy.line.departures, source.line.departures);
  assert.equal(copy.line.id, 'copy');
  assert.equal(copy.line.name, '1路（分支4）');
  assert.ok(!copy.target && !copy.action && !copy.source && !copy.photos && !copy.workspace?.applyToAll);
  assert.equal(copy.workspace?.incomplete, true);
  copy.workspace!.graph!.nodes[0].name = '改名';
  copy.line.path[0][0] = 120;
  assert.equal(source.workspace.graph.nodes[0].name, '原站');
  assert.equal(source.line.path[0][0], 121.4);
});
