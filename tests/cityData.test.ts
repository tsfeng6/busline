import assert from 'node:assert/strict';
import test from 'node:test';
import { previewableCityDataset, normalizeCityDataset, cityDataKey, cityDatasetExpiresAt, usableCityDataset } from '../src/utils/cityDataset';
import { GithubCityStore, handleCityDataRequest, mapLimit } from '../src/server/cityData';
import { handleAccountGateway, type UploadStore } from '../src/server/accountGateway/handler';
import { publishCityImportBatch, uploadCitySnapshot, type StagedCityUpload } from '../src/utils/cityUploadClient';
import { runCityUpdate } from '../scripts/update-city-data';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function fixture(count = 10, complete = true) {
  return { schemaVersion: 1, city: '北京市', scope: 'city', coverage: 'observed',
    capturedAt: new Date().toISOString(), retrievalComplete: complete, filtered: false,
    apiKey: 'must-not-survive', password: 'must-not-survive',
    stops: Array.from({ length: count }, (_, i) => ({ id: `s${i}`, name: `站点${i}`, address: `${i}路`, location: { lng: 116 + i * .001, lat: 39 } })),
    lines: Array.from({ length: count }, (_, i) => ({ id: `l${i}`, name: `${i}路(甲--乙)`, city: '北京市',
      path: [[116 + i * .001, 39], [116.1 + i * .001, 39.1]], via_stops: [], sourceQueries: [`${i}路`], apiKey: 'must-not-survive' })),
  };
}
function githubMock() {
  let counter = 0, head = 'initial', branchExists = false, conflict = false, failBlob = false;
  const blobs = new Map<string, string>();
  const trees = new Map<string, Map<string, string>>([['initial-tree', new Map()]]);
  const commits = new Map<string, any>([['initial', { tree: { sha: 'initial-tree' } }]]);
  const writes: any[] = [];
  const response = (body: any, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const transport: typeof fetch = async (input, options) => {
    const url = new URL(String(input));
    const pathname = decodeURIComponent(url.pathname.replace('/repos/tsfeng6/busline', ''));
    const method = options?.method || 'GET';
    const body = options?.body ? JSON.parse(String(options.body)) : undefined;
    if (method !== 'GET') writes.push({ pathname, body });
    if (pathname === '') return response({ default_branch: 'main' });
    if (pathname === '/git/ref/heads/main') return response({ object: { sha: 'initial' } });
    if (pathname === '/git/ref/heads/busline-data') return branchExists ? response({ object: { sha: head } }) : response({}, 404);
    if (pathname === '/git/refs') { branchExists = true; return response({}); }
    if (pathname.startsWith('/git/commits/') && method === 'GET') return response(commits.get(pathname.split('/').at(-1)!));
    if (pathname.startsWith('/contents/')) {
      const ref = url.searchParams.get('ref')!;
      const commit = commits.get(ref === 'busline-data' ? head : ref);
      const text = trees.get(commit?.tree.sha)?.get(pathname.slice('/contents/'.length));
      return text ? new Response(pathname.endsWith('.bvpk') || pathname.endsWith('.br') ? Buffer.from(text, 'base64') : text, { status: 200 }) : response({}, 404);
    }
    if (pathname === '/git/blobs') {
      if (failBlob && body.encoding === 'base64') { failBlob = false; return response({}, 503); }
      const sha = `blob-${++counter}`;
      blobs.set(sha, body.content);
      return response({ sha });
    }
    if (pathname === '/git/trees') {
      const sha = `tree-${++counter}`, tree = new Map(trees.get(body.base_tree));
      for (const entry of body.tree) { if (entry.sha === null) tree.delete(entry.path); else tree.set(entry.path, blobs.get(entry.sha)!); }
      trees.set(sha, tree); return response({ sha });
    }
    if (pathname === '/git/commits') {
      const sha = `commit-${++counter}`;
      commits.set(sha, { tree: { sha: body.tree }, parents: body.parents }); return response({ sha });
    }
    if (pathname === '/git/refs/heads/busline-data') {
      assert.equal(body.force, false);
      if (conflict) {
        conflict = false;
        commits.set('concurrent', commits.get(head)); head = 'concurrent';
        return response({}, 422);
      }
      assert.equal(commits.get(body.sha).parents[0], head);
      head = body.sha; return response({});
    }
    throw new Error(`Unexpected ${method} ${pathname}`);
  };
  const store = new GithubCityStore({ repo: 'tsfeng6/busline', branch: 'busline-data', token: 'fake-test-token', enabled: true }, transport);
  return { store, writes, transport, conflict: () => { conflict = true; }, failNextPackage: () => { failBlob = true; }, files: () => trees.get(commits.get(head).tree.sha)! };
}

test('mapLimit preserves order and bounds concurrency', async () => {
  let active = 0, peak = 0;
  const results = await mapLimit([1, 2, 3, 4, 5, 6, 7, 8], 3, async (n) => {
    active++; peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 5));
    active--;
    return n * 10;
  });
  assert.deepEqual(results, [10, 20, 30, 40, 50, 60, 70, 80]);
  assert.ok(peak <= 3);
  assert.deepEqual(await mapLimit([], 2, async () => 1), []);
});

test('snapshot validation strips credentials and preserves transport metadata', () => {
  const data = normalizeCityDataset(fixture());
  assert.ok(!JSON.stringify(data).includes('must-not-survive'));
  assert.deepEqual(data.lines[0].sourceQueries, ['0路']);
  assert.equal(cityDataKey('北京市'), cityDataKey('北京'));
  assert.throws(() => cityDataKey('../secret'));
  assert.throws(() => normalizeCityDataset({ ...fixture(), lines: [] }));
  assert.throws(() => normalizeCityDataset({ ...fixture(), lines: [{ ...fixture().lines[0], city: '上海市' }] }));
});

test('publishes latest/history atomically, reads history and deduplicates unchanged content', async () => {
  const mock = githubMock();
  const initial = fixture();
  const saved = await mock.store.publish(initial);
  assert.equal(saved.promoted, true);
  const files = mock.files();
  assert.ok(files.has('city-data/v2/北京/latest.json'));
  assert.ok(files.has(`city-data/v2/北京/history/${saved.id}.json`));
  assert.equal((await mock.store.latest('北京市'))?.lines.length, 10);
  assert.equal((await mock.store.history('北京')).length, 1);
  assert.equal((await mock.store.historical('北京', saved.id!))?.lines.length, 10);
  const before = mock.writes.length;
  assert.equal((await mock.store.publish(initial)).unchanged, true);
  assert.equal(mock.writes.length, before);
  assert.ok(mock.writes.filter(write => write.pathname === '/git/trees').every(write => write.body.tree.length === 5));
});

test('newest valid upload becomes default even when partial or smaller; delayed old uploads stay historical', async () => {
  const mock = githubMock(), now = Date.now();
  await mock.store.publish({...fixture(20),capturedAt:new Date(now-3000).toISOString()});
  assert.equal((await mock.store.publish({...fixture(20,false),capturedAt:new Date(now-2000).toISOString()})).promoted,true);
  assert.equal((await mock.store.latest('北京'))?.retrievalComplete,false);
  assert.equal((await mock.store.publish({...fixture(5),capturedAt:new Date(now-1000).toISOString()})).promoted,true);
  assert.equal((await mock.store.publish({...fixture(12),capturedAt:new Date(now-2500).toISOString()})).promoted,false);
  assert.equal((await mock.store.latest('北京市'))?.lines.length,5);
  assert.equal((await mock.store.history('北京市')).length,4);
  await assert.rejects(()=>mock.store.publish({...fixture(),filtered:true}),/过滤/);
});

test('the recent index stays bounded while all archived snapshots remain readable',async()=>{
  const mock=githubMock(),now=Date.now();const ids:string[]=[];
  for(let i=0;i<8;i++){
    const saved=await mock.store.publish({...fixture(i+1),capturedAt:new Date(now-10000+i*1000).toISOString()});
    ids.push(saved.id!);
  }
  const history=await mock.store.history('北京');
  assert.deepEqual(history.map(item=>item.id),ids.slice(-5).reverse());
  assert.equal((await mock.store.latest('北京'))?.lines.length,8);
  for (const id of ids) assert.ok(await mock.store.historical('北京', id));
  assert.equal([...mock.files().keys()].filter(path => path.includes('/history/')).length, 8);
  assert.ok(mock.writes.filter(write => write.pathname === '/git/trees').every(write => write.body.tree.every((entry: any) => entry.sha !== null)));
});

test('retries optimistic ref conflicts and retains one consistent snapshot', async () => {
  const mock = githubMock(); mock.conflict();
  assert.equal((await mock.store.publish(fixture())).promoted, true);
  assert.equal((await mock.store.history('北京市')).length, 1);
  assert.equal(mock.writes.filter(write => write.pathname === '/git/refs/heads/busline-data').length, 2);
});

const importBatchCities = ['北京市', '上海市', '武汉市', '赤峰市', '广州市', '南京市', '杭州市', '成都市', '西安市', '长沙市', '福州市', '南宁市',
  '重庆市', '天津市', '石家庄市', '郑州市', '兰州市', '昆明市', '贵阳市', '南昌市', '合肥市', '沈阳市', '长春市', '哈尔滨市'];
for (const count of [3, 24]) test(`batch of ${count} uploads validates all cities in parallel and commits only valid cities together`, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'busline-import-batch-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const github = githubMock();
  const values = new Map<string, string | ArrayBuffer>();
  const store: UploadStore = {
    async get(key, options) {
      const value = values.get(key);
      return value === undefined ? null : options?.type === 'json' ? JSON.parse(String(value)) : value;
    },
    async set(key, value) { values.set(key, value); },
    async delete(key) { values.delete(key); },
    async list({ prefix }) { return { blobs: [...values.keys()].filter(key => key.startsWith(prefix)).map(key => ({ key })) }; },
  };
  const env = { GITHUB_DISPATCH_TOKEN: 'test-token', CALLBACK_SECRET: 'test-callback-secret-at-least-32-characters',
    RATE_LIMIT_SALT: 'test-salt-at-least-16-characters', CITY_FILE_UPLOAD_KEY: 'test-upload-key' };
  const dispatches: Array<{ city: string; request_id: string; batch: string }> = [];
  const dispatch: typeof fetch = async (_url, init) => {
    dispatches.push(JSON.parse(String(init?.body)).inputs);
    return new Response(null, { status: 204 });
  };
  const browser: typeof fetch = (url, init) => handleAccountGateway(new Request(String(url), {
    ...init, headers: { ...Object.fromEntries(new Headers(init?.headers)), Origin: 'https://busline.cc' },
  }), env, store, dispatch);
  const base = 'https://upload.example';
  const cities = importBatchCities.slice(0, count);
  const receipts = new Map<string, StagedCityUpload>();
  await Promise.all(cities.map(city => {
    const data = fixture();
    return uploadCitySnapshot(base, { ...data, city, lines: data.lines.map(line => ({ ...line, city })) } as any,
      undefined, browser, { key: env.CITY_FILE_UPLOAD_KEY }, { signal: new AbortController().signal,
        onWaiting() {}, onStaged: upload => receipts.set(city, upload) });
  }));
  assert.equal(dispatches.length, 0);
  const selected = [...receipts.values()];
  await assert.rejects(publishCityImportBatch(base, [{ ...selected[0], token: 'a'.repeat(64) }], browser), { status: 401 });
  const jobs = await publishCityImportBatch(base, selected, browser);
  await publishCityImportBatch(base, [...selected].reverse(), browser);
  assert.equal(dispatches.length, 1);

  const bad = receipts.get('武汉市')!;
  const badPart = `chunks/${bad.id}/0`;
  const bytes = values.get(badPart) as ArrayBuffer;
  values.set(badPart, new Uint8Array(bytes.byteLength).buffer);
  let reading = 0, peak = 0;
  const workflow: typeof fetch = async (url, init) => {
    const target = new URL(String(url));
    if (target.origin !== base) return github.transport(url, init);
    const manifest = init?.method !== 'POST' && /^\/uploads\/[^/]+$/.test(target.pathname);
    if (manifest) {
      peak = Math.max(peak, ++reading);
      await new Promise(resolve => setTimeout(resolve, 5));
      reading--;
    }
    return handleAccountGateway(new Request(String(url), init), env, store, dispatch);
  };
  const batch = dispatches[0];
  assert.deepEqual(await runCityUpdate({ ...env, CITY_UPDATE_CITY: batch.city, CITY_UPDATE_REQUEST_ID: batch.request_id,
    CITY_UPDATE_BATCH: batch.batch, CITY_UPDATE_UPLOADED: 'true', CITY_UPDATE_CALLBACK_SECRET: env.CALLBACK_SECRET,
    CITY_UPDATE_GATEWAY_URL: base, GITHUB_TOKEN: 'test-token' }, workflow, join(directory, 'report.json')), { saved: count - 1, failed: 1 });
  assert.equal(peak, count);
  assert.equal(github.writes.filter(write => write.pathname === '/git/commits').length, 1);
  assert.ok(await github.store.latest('北京'));
  assert.ok(await github.store.latest('上海'));
  assert.equal(await github.store.latest('武汉'), null);
  for (const job of jobs) {
    const final = await (await browser(`${base}/jobs/${job.id}`)).json();
    assert.equal(final.state, job.city === '武汉市' ? 'failed' : 'completed');
  }
  await publishCityImportBatch(base, selected, browser);
  assert.equal(dispatches.length, 1);
});

test('unconfigured routes fail closed without contacting GitHub', async () => {
  const old = process.env.CITY_DATA_ENABLED;
  process.env.CITY_DATA_ENABLED = 'false';
  try { assert.equal((await handleCityDataRequest('POST', '/api/city-data/北京', fixture(), 'buslineadmin')).status, 503); }
  finally { if (old === undefined) delete process.env.CITY_DATA_ENABLED; else process.env.CITY_DATA_ENABLED = old; }
});

test('HTTP handler rejects default/wrong credentials and mismatched cities', async () => {
  const names = ['CITY_DATA_ENABLED', 'CITY_DATA_GITHUB_TOKEN', 'CITY_DATA_GITHUB_REPO', 'CITY_DATA_GITHUB_BRANCH', 'ADMIN_PASSWORD'];
  const saved = Object.fromEntries(names.map(name => [name, process.env[name]]));
  try {
    process.env.CITY_DATA_ENABLED = 'true';
    process.env.CITY_DATA_GITHUB_TOKEN = 'fake-test-token';
    process.env.CITY_DATA_GITHUB_REPO = 'tsfeng6/busline';
    process.env.CITY_DATA_GITHUB_BRANCH = 'busline-data';
    process.env.ADMIN_PASSWORD = 'buslineadmin';
    assert.equal((await handleCityDataRequest('POST', '/api/city-data/北京市', fixture(), 'buslineadmin')).status, 401);
    process.env.ADMIN_PASSWORD = 'test-admin-password-12345';
    assert.equal((await handleCityDataRequest('POST', '/api/city-data/北京市', fixture(), 'wrong')).status, 401);
    assert.equal((await handleCityDataRequest('POST', '/api/city-data/上海市', fixture(), process.env.ADMIN_PASSWORD)).status, 400);
  } finally {
    for (const name of names) { if (saved[name] === undefined) delete process.env[name]; else process.env[name] = saved[name]; }
  }
});

test('renewing an expired unchanged city updates verification time instead of causing endless live refreshes', async () => {
  const mock = githubMock();
  await mock.store.publish(fixture());
  const previous = JSON.parse(mock.files().get('city-data/v2/北京/latest.json')!);
  if (previous.header) previous.header.capturedAt = new Date(Date.now() - 90 * 86400000).toISOString();
  else previous.capturedAt = new Date(Date.now() - 90 * 86400000).toISOString();
  mock.files().set('city-data/v2/北京/latest.json', JSON.stringify(previous));
  const next = { ...fixture(), capturedAt: new Date(Date.now() + 1000).toISOString() };
  assert.equal((await mock.store.publish(next)).promoted, true);
  assert.equal((await mock.store.latest('北京'))?.capturedAt, next.capturedAt);
});

test('two calendar months handles month ends and rejects future/incomplete data', () => {
  assert.equal(new Date(cityDatasetExpiresAt({capturedAt:'2024-12-31T10:00:00.000Z'})).toISOString(),'2025-02-28T10:00:00.000Z');
  assert.equal(new Date(cityDatasetExpiresAt({capturedAt:'2023-12-31T10:00:00.000Z'})).toISOString(),'2024-02-29T10:00:00.000Z');
  assert.equal(new Date(cityDatasetExpiresAt({capturedAt:'2024-12-30T16:30:00.000Z'})).toISOString(),'2025-02-27T16:30:00.000Z');
  const data=normalizeCityDataset({...fixture(),capturedAt:'2026-08-15T10:00:00.000Z'});
  assert.equal(usableCityDataset(data,Date.parse('2026-10-14T10:00:00Z')),true);
  assert.equal(usableCityDataset(data,Date.parse('2026-10-15T10:00:00Z')),false);
  assert.equal(usableCityDataset({...data,retrievalComplete:false},Date.parse('2026-10-14T10:00:00Z')),false);
});

test('ordinary visitors can obtain a city-scoped lease and publish without administrator credentials', async () => {
  const names=['CITY_DATA_ENABLED','CITY_DATA_GITHUB_TOKEN','CITY_DATA_GITHUB_REPO','CITY_DATA_GITHUB_BRANCH','ADMIN_PASSWORD'];
  const saved=Object.fromEntries(names.map(name=>[name,process.env[name]]));
  const previousFetch=globalThis.fetch;
  const mock=githubMock();
  try {
    globalThis.fetch=mock.transport;
    Object.assign(process.env,{CITY_DATA_ENABLED:'true',CITY_DATA_GITHUB_TOKEN:'fake-test-token',CITY_DATA_GITHUB_REPO:'tsfeng6/busline',CITY_DATA_GITHUB_BRANCH:'busline-data'});
    delete process.env.ADMIN_PASSWORD;
    const lease=await handleCityDataRequest('POST','/api/city-data/北京市/refresh',{});
    assert.equal(lease.status,200);
    assert.equal(lease.body.token.length,64);
    assert.equal((await handleCityDataRequest('POST','/api/city-data/北京市/refresh',{})).status,409);
    assert.equal((await handleCityDataRequest('POST','/api/city-data/上海市',fixture(),' ',lease.body.token)).status,401);
    assert.equal((await handleCityDataRequest('POST','/api/city-data/北京市',fixture(),'','x'.repeat(64))).status,401);
    const result=await handleCityDataRequest('POST','/api/city-data/北京市',fixture(),'',lease.body.token);
    assert.equal(result.status,200); assert.equal(result.body.promoted,true);
    assert.equal((await handleCityDataRequest('POST','/api/city-data/北京市',fixture(),'',lease.body.token)).status,401);
    assert.equal((await handleCityDataRequest('POST','/api/city-data/北京市/refresh',{})).status,409);
    const other=await handleCityDataRequest('POST','/api/city-data/上海市/refresh',{});
    assert.equal(other.status,200);
    assert.equal((await handleCityDataRequest('DELETE','/api/city-data/上海市/refresh',undefined,'',other.body.token)).status,200);
  } finally {
    globalThis.fetch=previousFetch;
    for (const name of names) { if(saved[name]===undefined) delete process.env[name]; else process.env[name]=saved[name]; }
  }
});


test('partial snapshots can be previewed without being marked complete, but expired and filtered ones cannot', () => {
  const data:any={capturedAt:new Date().toISOString(),retrievalComplete:false,filtered:false,lines:[{}],stops:[{}]};
  assert.equal(previewableCityDataset(data),true);
  assert.equal(usableCityDataset(data),false);
  assert.equal(previewableCityDataset({...data,filtered:true}),false);
  assert.equal(previewableCityDataset({...data,capturedAt:'2020-01-01T00:00:00Z'}),false);
});

test('large city snapshots use lossless compressed files shared by latest and history', async () => {
  const { cityStorageFiles } = await import('../scripts/city-storage-files');
  const { resolveCityParts, isCityParts } = await import('../src/utils/cityStorage');
  const data = normalizeCityDataset(fixture(40));
  data.lines[0].path[0] = [116.123456789123, 39.987654321098];
  const id = '2026-11-16T00-00-00-000Z-abcdef123456', prefix = 'city-data/v2/北京';
  const files = new Map([...cityStorageFiles(data, prefix, id, true, 2048)].map(file => [file.path, JSON.parse(file.content)]));
  const manifest = files.get(`${prefix}/latest.json`);
  assert.ok(isCityParts(manifest));
  assert.deepEqual(manifest, files.get(`${prefix}/history/${id}.json`));
  assert.ok(manifest.parts.length > 1);
  assert.ok(manifest.parts.every((part:string) => files.get(`${prefix}/${part}`).encoding === 'gzip-base64'));
  const restored = normalizeCityDataset(await resolveCityParts(manifest, async part => files.get(`${prefix}/${part}`)));
  assert.deepEqual(restored, data);
  assert.equal(restored.lines[0].path[0][0], 116.123456789123);
  await assert.rejects(resolveCityParts({...manifest,parts:['../secret']},async()=>({})),/路径/);
});

test('GitHub publication and subsequent reads round-trip a real snapshot larger than 8MiB', async () => {
  const input=fixture(6);
  for(let r=0;r<input.lines.length;r++)input.lines[r].path=Array.from({length:50000},(_,i)=>[116+Math.sin(i+r)*.01,39+Math.cos(i+r)*.01]);
  const data=normalizeCityDataset(input),mock=githubMock();
  assert.ok(Buffer.byteLength(JSON.stringify(data))>8*1024*1024);
  const result=await mock.store.publish(data);
  assert.equal(result.promoted,true);
  const manifest=JSON.parse(mock.files().get('city-data/v2/北京/latest.json')!);
  assert.equal(manifest.storage,'city-v2-br');
  assert.equal(manifest.schemaVersion,2);
  const loadedLatest = await mock.store.latest('北京');
  const loadedHistory = await mock.store.historical('北京',result.id!);
  assert.equal(loadedLatest?.lines.length, data.lines.length);
  assert.deepEqual(loadedHistory, loadedLatest);
  assert.equal((await mock.store.publish(data)).unchanged,true);
});

test('history audit leaves an older active snapshot, newer archives and all files unchanged',async()=>{
  const {mkdtemp,mkdir,writeFile,readFile,readdir,rm}=await import('node:fs/promises');
  const {join}=await import('node:path');const {tmpdir}=await import('node:os');
  const {cityStorageFiles}=await import('../scripts/city-storage-files');
  const {retainCityHistory}=await import('../scripts/retain-city-history');
  const root=await mkdtemp(join(tmpdir(),'busline-retain-')),prefix='city-data/v2/北京';
  try{
    const records:any[]=[];
    for(let i=0;i<8;i++){
      const data=normalizeCityDataset({...fixture(9-i),capturedAt:new Date(Date.now()-10000+i*1000).toISOString()});
      const id=`${data.capturedAt.replace(/[:.]/g,'-')}-${String(i).padStart(12,'0')}`;
      for(const file of cityStorageFiles(data,prefix,id,i===0,500)){
        await mkdir(join(root,file.path,'..'),{recursive:true});await writeFile(join(root,file.path),file.content);
      }
      records.unshift({id,capturedAt:data.capturedAt,promoted:i===0});
    }
    await writeFile(join(root,prefix,'history.json'),JSON.stringify(records.reverse()));
    await writeFile(join(root,prefix,'meta.json'),JSON.stringify({snapshotId:records[0].id}));
    const before = new Map<string, Buffer>();
    for (const file of await readdir(join(root, prefix), { recursive: true, withFileTypes: true })) {
      if (file.isFile()) {
        const path = join(file.parentPath, file.name);
        before.set(path, await readFile(path));
      }
    }
    assert.deepEqual(await retainCityHistory(root), { cities: 1, snapshots: 8 });
    for (const [path, bytes] of before) assert.deepEqual(await readFile(path), bytes);
  }finally{await rm(root,{recursive:true,force:true});}
});

test('an unavailable active package stops a publish and leaves current and archives alone', async () => {
  const mock = githubMock(), input = fixture();
  await mock.store.publish(input);
  const files = mock.files();
  const pack = [...files.keys()].find(path => path.endsWith('.json.br') || path.includes('/bvpk/'))!;
  files.set(pack, Buffer.from('invalid V2-BR').toString('base64'));
  const before = [...files];
  const writes = mock.writes.length;
  await assert.rejects(mock.store.publish({ ...input, capturedAt: new Date(Date.now() + 1000).toISOString() }), /校验/);
  assert.equal(mock.writes.length, writes);
  assert.deepEqual([...mock.files()], before);
});

test('failed package write keeps the prior release and can be retried atomically', async () => {
  const mock = githubMock();
  const now = Date.now();
  const previous = { ...fixture(), capturedAt: new Date(now - 1000).toISOString() };
  const update = { ...fixture(2), capturedAt: new Date(now).toISOString() };
  const first = await mock.store.publish(previous);
  const before = [...mock.files()];
  mock.failNextPackage();
  await assert.rejects(mock.store.publish(update), (error: any) => error.status === 503);
  assert.deepEqual([...mock.files()], before);
  assert.equal((await mock.store.latest('北京'))?.lines.length, previous.lines.length);
  assert.equal((await mock.store.publish(update)).promoted, true);
  assert.equal((await mock.store.latest('北京'))?.lines.length, update.lines.length);
  assert.equal((await mock.store.historical('北京', first.id!))?.lines.length, previous.lines.length);
});
