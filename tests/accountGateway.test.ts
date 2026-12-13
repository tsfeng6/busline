import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {handleAccountGateway,gatewaySignature,type UploadStore} from '../src/server/accountGateway/handler';
import {publishCityImportBatch, uploadCitySnapshot, type StagedCityUpload} from '../src/utils/cityUploadClient';
import {readCityUpload} from '../scripts/read-city-upload';
import {cityBlobHash,CITY_CHUNK_BYTES} from '../src/utils/cityTransfer';
import { readCityImport, readCityImportGeometry } from '../src/utils/cityFileImport';
import { detectImportCity } from '../src/utils/cityImportDetection';
import { makeCityImportDataset, type CityImportGeometry } from '../src/utils/cityImportFormats';
import type { Point, PublishedCity } from '../src/utils/localTransit';
import { distanceMeters } from '../src/utils/localTransit';
import { zipSync, strToU8 } from 'fflate';
import {createCocomapSearchServices} from '../src/utils/cocomap';
const env={GITHUB_DISPATCH_TOKEN:'fake-test-token',CALLBACK_SECRET:'test-only-callback-secret-1234567890',RATE_LIMIT_SALT:'test-only-rate-salt-12345',ADMIN_PASSWORD:'buslineadmin',ADMIN_SESSION_SECRET:'test-only-admin-session-secret'};
function fixture(options: Record<string, string> = {}){
 const data=new Map<string,string|ArrayBuffer>(),requests:string[]=[];
 const store:UploadStore={
  async get(key,options){const v=data.get(key);if(v===undefined)return null;if(options?.type==='json')return JSON.parse(String(v));return v;},
  async set(key,value){data.set(key,value);},async delete(key){data.delete(key);},
  async list(options){return {blobs:[...data.keys()].filter(k=>k.startsWith(options?.prefix||'')).map(key=>({key}))};}
 };
 const upstream:typeof fetch=async(input,init)=>{requests.push(String(input));assert.ok(String(input).startsWith('https://api.github.com/repos/tsfeng6/busline/actions/'));const body=JSON.parse(String(init?.body));assert.equal(body.inputs.uploaded,true);return new Response(null,{status:204});};
 const transport:typeof fetch=async(input,init)=>handleAccountGateway(new Request(String(input),init),{...env,...options},store,upstream);
 const browser:typeof fetch=(input,init)=>transport(input,{...init,headers:{...Object.fromEntries(new Headers(init?.headers)),Origin:'https://busline.cc'}});
 return {data,store,transport,browser,requests};
}
const sample=()=>({schemaVersion:1,city:'北京市',scope:'city',coverage:'observed',capturedAt:new Date().toISOString(),retrievalComplete:false,filtered:false,
 stops:[{id:'s',name:'站',address:'6路',location:{lng:116.123456789123,lat:39.987654321098}}],
 lines:[{id:'l',name:'6路',city:'北京市',path:[[116.123456789123,39.987654321098],[116.2,39.2]],via_stops:[]}]}) as any;

test('Beijing pilot separates directions, removes stale positions and shares one feed request', async () => {
 const {store} = fixture();
 const pilotEnv = { BEIJING_REALTIME_FEED_URL: 'https://operator.example/positions', BEIJING_REALTIME_FEED_TOKEN: 'test-feed-token' };
 const now = Date.now();
 const position = { routeId: '110100015388', id: 'operator-vehicle-1', lng: 116.16, lat: 39.75, observedAt: now - 5000 };
 let calls = 0;
 const upstream: typeof fetch = async (input, init) => {
   calls++;
   assert.equal(String(input), pilotEnv.BEIJING_REALTIME_FEED_URL);
   assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer test-feed-token');
   assert.equal(init?.redirect, 'error');
   return Response.json({ source: '测试公交运营方', positions: [
     { ...position, lng: 116.11, observedAt: now - 10000 },
     { ...position, plate: 'raw-plate', deviceId: 'private-device-id' },
     { ...position, routeId: '110100016246', lng: 116.23 },
     { ...position, id: 'stale', observedAt: now - 91_000 },
     { ...position, id: 'future', observedAt: now + 30_000 },
     { ...position, id: 'invalid', lng: 0 },
   ] });
 };
 const request = (routeId: string, config = pilotEnv) =>
   handleAccountGateway(new Request('https://gateway.example/transit/realtime/beijing?routeId=' + routeId), config, store, upstream);
 assert.equal((await request('unknown')).status, 404);
 const disabled = await request('110100015388', { BEIJING_REALTIME_FEED_URL: '', BEIJING_REALTIME_FEED_TOKEN: '' });
 assert.deepEqual(await disabled.json(), { state: 'unconfigured' });
 assert.equal(calls, 0);
 const [first, opposite, empty] = await Promise.all(['110100015388', '110100016246', '900000220963'].map(async route => (await request(route)).json()));
 assert.equal(calls, 1);
 assert.equal(first.source, '测试公交运营方');
 assert.equal(first.vehicles.length, 1);
 assert.deepEqual(first.vehicles[0], { id: first.vehicles[0].id, lng: 116.16, lat: 39.75, observedAt: now - 5000 });
 assert.match(first.vehicles[0].id, /^[a-f0-9]{20}$/);
 assert.equal(opposite.vehicles[0].lng, 116.23);
 assert.notEqual(opposite.vehicles[0].id, first.vehicles[0].id);
 assert.deepEqual(empty.vehicles, []);
});

test('Cocomap credentials reach only the provider and its REST results work with search callers', async () => {
 const {store,data} = fixture();
 const key = 'sk_coco_example';
 const queries: URL[] = [];
 const upstream: typeof fetch = async (input, init) => {
   const url = new URL(String(input));
   queries.push(url);
   assert.equal(url.origin, 'https://map.culture09.xyz');
   assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer ' + key);
   assert.equal(new Headers(init?.headers).get('X-Cocomap-Provider'), 'amap');
   assert.equal(new Headers(init?.headers).has('Cookie'), false);
   assert.equal(url.searchParams.has('key'), false);
   assert.equal(init?.redirect, 'error');
   if (url.pathname === '/v3/bus/linename') return Response.json({ ok: true, data: { status: '1', count: '2',
     buslines: [{ name: '6路(甲--乙)', id: '6', polyline: '116.1,39.8;116.2,39.9',
       busstops: [{ name: '甲', location: '116.1,39.8' }], stime: '0530' }] } });
   if (url.pathname === '/v3/place/polygon') return Response.json({ ok: true, data: { status: '1', count: '1',
     pois: [{ name: '甲', location: '116.1,39.8', address: [] }] } });
   if (url.pathname === '/v3/config/district') return Response.json({ ok: true, data: { status: '1',
     districts: [{ name: '北京市', districts: [{ name: '房山区', adcode: '110111' }] }] } });
   return Response.json({ ok: false, error: 'QUOTA_EXHAUSTED' }, { status: 402 });
 };
 const gateway: typeof fetch = (url, init) => handleAccountGateway(new Request(url, {
   ...init, headers: { ...Object.fromEntries(new Headers(init?.headers)), Origin: 'https://busline.cc' },
 }), {}, store, upstream);
 const services = createCocomapSearchServices('https://gateway.example', key, gateway);
 const invoke = (call: (callback: (status: string, result: any) => void) => void) =>
   new Promise<any>(resolve => call((status, result) => resolve({ status, ...result })));

 const search = new services.LineSearch({ city: '北京', pageSize: 25 });
 search.setPageIndex(2);
 const bus = await invoke(callback => search.search('6路', callback));
 assert.equal(bus.status, 'complete');
 assert.deepEqual(bus.lineInfo[0].path, [[116.1,39.8],[116.2,39.9]]);
 assert.deepEqual(bus.lineInfo[0].via_stops[0].location, { lng: 116.1, lat: 39.8 });
 assert.equal(bus.lineInfo[0].stime, '0530');
 assert.equal(bus.count, 2);
 assert.equal(queries[0].searchParams.get('page'), '2');
 const places = await invoke(callback => new services.PlaceSearch({type: '公交车站'}).searchInBounds('', [[116,39],[117,40]], callback));
 assert.equal(places.poiList.pois[0].address, '');
 assert.equal(queries[1].searchParams.get('polygon'), '116,40|117,39');
 assert.equal(queries[1].searchParams.get('types'), '150700');
 const districts = await invoke(callback => new services.DistrictSearch().search('北京', callback));
 assert.equal(districts.districtList[0].districtList[0].adcode, '110111');
 assert.deepEqual(await invoke(callback => new services.AutoComplete().search('北京', callback)),
   { status: 'error', info: 'COCOMAP_OVER_LIMIT' });
 const invalid = await gateway('https://gateway.example/amap/cocomap', {
   method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
   body: JSON.stringify({ path: '/not-allowed', params: {} }),
 });
 assert.equal(invalid.status, 400);
 assert.equal(queries.length, 4);
 assert.equal(data.size, 0);
});

test('session restore rejects anonymous and empty profiles, and resolves IDs for old profile RPCs', async () => {
 const {store} = fixture();
 const accountEnv = {...env, SUPABASE_URL:'https://project.supabase.co', SUPABASE_ANON_KEY:'test-key'};
 const id = '00000000-0000-0000-0000-000000000001';
 const paths: string[] = [];
 let profile: unknown = [];
 const upstream: typeof fetch = async input => {
   const path = new URL(String(input)).pathname;
   paths.push(path);
   return Response.json(path === '/auth/v1/user' ? {id} : profile);
 };
 const restore = (cookie?: string) => handleAccountGateway(new Request('https://gateway.example/game-auth/me', {
   headers: cookie ? {Cookie: 'busline_game_session=' + cookie} : {},
 }), accountEnv, store, upstream);
 assert.equal((await restore()).status, 401);
 assert.deepEqual(paths, []);
 assert.equal((await restore('test-session')).status, 401);
 profile = [{id, display_name:'测试用户'}];
 paths.length = 0;
 assert.deepEqual(await (await restore('test-session')).json(), {account:{id, displayName:'测试用户'}});
 assert.deepEqual(paths, ['/rest/v1/rpc/current_game_profile']);
 profile = [{display_name:'旧版用户'}];
 assert.deepEqual(await (await restore('test-session')).json(), {account:{id, displayName:'旧版用户'}});
 assert.equal(paths.at(-1), '/auth/v1/user');
 const logout = await handleAccountGateway(new Request('https://gateway.example/game-auth/logout',{method:'POST'}), accountEnv, store, upstream);
 assert.match(logout.headers.get('Set-Cookie') || '', /busline_game_session=;.*Max-Age=0/);
 assert.equal((await restore()).status, 401);
});
test('password login and callback return the verified profile with the session cookie', async () => {
 const {store} = fixture();
 const accountEnv = {...env, SUPABASE_URL:'https://project.supabase.co', SUPABASE_ANON_KEY:'test-key'};
 const id = '00000000-0000-0000-0000-000000000001';
 const paths: string[] = [];
 let profile: unknown[] = [{display_name:'测试用户'}];
 const upstream: typeof fetch = async (input, init) => {
   const path = new URL(String(input)).pathname;
   paths.push(path);
   if (path === '/auth/v1/token') return Response.json({access_token:'test-token', user:{id}});
   assert.equal(path, '/rest/v1/rpc/current_game_profile');
   assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer test-token');
   return Response.json(profile);
 };
 const signIn = (path: string, init: RequestInit) => handleAccountGateway(
   new Request('https://gateway.example/game-auth/' + path, {...init, method:'POST'}), accountEnv, store, upstream,
 );
 const password = () => signIn('password-login', {body:JSON.stringify({accountName:'test_user', password:'test-password'})});
 const callback = () => signIn('session', {headers:{Authorization:'Bearer test-token'}});
 const result = await password();
 assert.deepEqual(await result.json(), {signedIn:true, account:{id, displayName:'测试用户'}});
 assert.match(result.headers.get('Set-Cookie') || '', /busline_game_session=test-token;.*Secure; HttpOnly/);
 assert.deepEqual(paths.splice(0), ['/auth/v1/token', '/rest/v1/rpc/current_game_profile']);
 profile = [{id, display_name:'测试用户'}];
 const exchanged = await callback();
 assert.deepEqual(await exchanged.json(), {signedIn:true, account:{id, displayName:'测试用户'}});
 assert.ok(exchanged.headers.has('Set-Cookie'));
 assert.deepEqual(paths.splice(0), ['/rest/v1/rpc/current_game_profile']);
 profile = [];
 const denied = await callback();
 assert.equal(denied.status, 401);
 assert.equal(denied.headers.has('Set-Cookie'), false);
});

test('Tokyo gateway browser upload -> HMAC Actions download preserves exact coordinates without querying AMap',async()=>{
 const f=fixture();const original=sample();const job=await uploadCitySnapshot('https://upload.example',original,()=>{},f.browser);
 assert.equal(f.requests.length,1);
 const restored=await readCityUpload(new URL('https://upload.example'),job.id!,original.city,env.CALLBACK_SECRET,f.transport);
 assert.equal(restored.lines[0].path[0][0],original.lines[0].path[0][0]);assert.equal(restored.stops[0].location.lat,original.stops[0].location.lat);
 assert.equal((await f.browser('https://upload.example/jobs/'+job.id)).status,200);
 const raw=JSON.stringify({id:job.id,city:'北京市',state:'completed',message:'已保存',at:Date.now(),result:{promoted:true}});
 const callback=await f.transport('https://upload.example/jobs/callback',{method:'POST',headers:{'x-city-signature':gatewaySignature(env.CALLBACK_SECRET,raw)},body:raw});
 assert.equal(callback.status,200);assert.equal([...f.data.keys()].some(k=>k.startsWith('chunks/')),false);
 const status=await (await f.browser('https://upload.example/jobs/'+job.id)).json();assert.equal(status.state,'completed');assert.ok(!JSON.stringify(status).includes('tokenHash'));
 assert.equal((await f.transport('https://upload.example/jobs/callback',{method:'POST',headers:{'x-city-signature':gatewaySignature(env.CALLBACK_SECRET,raw)},body:raw})).status,200);
});
test('file imports require a separate gateway key and preserve their provenance through Actions download', async () => {
 const original = { ...sample(), capturedAt: '2021-01-01T00:00:00.000Z', retrievalComplete: true };
 const key = 'fixture-import-key', source = '公交开放数据测试样本';
 const f = fixture({ CITY_FILE_UPLOAD_KEY: key });
 await assert.rejects(uploadCitySnapshot('https://upload.example', original, undefined, f.browser,
   { key: 'incorrect', source }), /密钥不正确/);
 assert.equal(f.requests.length, 0);
 assert.equal([...f.data.keys()].some(name => name.startsWith('sessions/')), false);
 const job = await uploadCitySnapshot('https://upload.example', original, undefined, f.browser, { key, source });
 let provenance: [boolean, string] | undefined;
 const restored = await readCityUpload(new URL('https://upload.example'), job.id!, original.city, env.CALLBACK_SECRET,
   f.transport, (...info) => { provenance = info; });
 assert.deepEqual(provenance, [true, source]);
 assert.equal(restored.lines.length, 1);
 assert.equal(restored.retrievalComplete, false);
 assert.ok(Date.parse(restored.capturedAt) > Date.parse(original.capturedAt));
});

test('file imports from the same IP can queue different cities without replacing earlier jobs', async () => {
 const key = 'fixture-import-key', source = '测试数据';
 const {store} = fixture();
 const queued: string[] = [];
 const config = {...env, CITY_FILE_UPLOAD_KEY:key};
 const browser: typeof fetch = (input, init) => handleAccountGateway(new Request(String(input), {
   ...init, headers:{...Object.fromEntries(new Headers(init?.headers)), Origin:'https://busline.cc'},
 }), config, store, async (_input, options) => {
   queued.push(JSON.parse(String(options?.body)).inputs.city);
   return new Response(null, {status:204});
 }, '192.0.2.10');

 const upload = (city: string, importSource?: string) => {
   const data = sample();
   return uploadCitySnapshot('https://upload.example', {...data, city, lines:data.lines.map((line: Record<string, unknown>) => ({...line, city}))},
     undefined, browser, {key, source: importSource});
 };
 const cities = ['北京市', '上海市', '赤峰市', '武汉市', '广州市', '南京市', '杭州市', '成都市', '西安市', '长沙市', '福州市', '南宁市'];
 const jobs = await Promise.all(cities.map((city, index) => upload(city, index === 0 ? source : undefined)));
 assert.deepEqual([...queued].sort(), [...cities].sort());
 assert.equal(new Set(jobs.map(job => job.id)).size, cities.length);
 for (const job of jobs) {
   const saved = await (await browser(`https://upload.example/jobs/${job.id}`)).json();
   assert.equal(saved.city, job.city);
   assert.equal(saved.state, 'queued');
 }
 await assert.rejects(upload('北京'), /同一城市提交过于频繁/);
});

test('finished transfers free receiving slots while the total save backlog remains bounded', async () => {
 const key = 'fixture-import-key';
 const f = fixture({ CITY_FILE_UPLOAD_KEY: key });
 const upload = () => uploadCitySnapshot('https://upload.example', sample(), undefined, f.browser, { key });
 for (let batch = 0; batch < 2; batch++) {
   const jobs = await Promise.all(Array.from({ length: 24 }, upload));
   assert.ok(jobs.every(job => job.state === 'queued'));
 }
 assert.equal(f.requests.length, 48);
 await assert.rejects(upload(), { status: 429, code: 'upload_capacity' });
});

test('file import waits for a full gateway to free a slot, then uploads once', async () => {
 const key = 'fixture-import-key';
 const f = fixture({ CITY_FILE_UPLOAD_KEY: key });
 const create = () => f.browser('https://upload.example/imports', {
   method:'POST', headers:{'Content-Type':'application/json'},
   body:JSON.stringify({city:'北京市',bytes:4,parts:1,sha256:'a'.repeat(64),key}),
 });
 const active = [];
 for (let i = 0; i < 24; i++) {
   const response = await create();
   assert.equal(response.status, 200);
   active.push(await response.json());
 }
 const full = await create();
 assert.equal(full.status,429);
 assert.equal((await full.json()).code,'upload_capacity');

 let attempts = 0;
 const transport: typeof fetch = async (input, init) => {
   const response = await f.browser(input, init);
   if (new URL(String(input)).pathname !== '/imports') return response;
   attempts++;
   if (response.status !== 429) return response;
   return Response.json({...await response.json(),retryAfterSeconds:1},{status:429});
 };
 const first = active[0];
 const states: boolean[] = [];
 let release: Promise<Response> | undefined;
 const saved = await uploadCitySnapshot('https://upload.example',sample(),undefined,transport,{key},{
   signal:new AbortController().signal,
   onWaiting(waiting) {
     states.push(waiting);
     if (waiting && !release) release = f.browser(`https://upload.example/uploads/${first.id}`,{
       method:'DELETE', headers:{'x-city-upload-token':first.token},
     });
   },
 });
 assert.equal((await release)?.status,200);
 assert.equal(saved.state,'queued');
 assert.equal(attempts,2);
 assert.deepEqual(states,[true,false]);
 assert.equal(f.requests.length,1);
});

test('lost responses retry the same import session, chunk, staging and batch dispatch', async () => {
 const key = 'fixture-import-key';
 const f = fixture({ CITY_FILE_UPLOAD_KEY: key });
 const lost = new Set<string>();
 const attemptedIds: string[] = [];
 const transport: typeof fetch = async (url, init) => {
   const path = new URL(String(url)).pathname;
   if (path === '/imports') attemptedIds.push(JSON.parse(String(init?.body)).uploadId);
   const response = await f.browser(url, init);
   if (response.ok && !lost.has(path)) {
     lost.add(path);
     throw new DOMException('signal is aborted without reason', 'AbortError');
   }
   return response;
 };
 let receipt: StagedCityUpload | undefined;
 const job = await uploadCitySnapshot('https://upload.example', sample(), undefined, transport, { key }, {
   signal: new AbortController().signal, onWaiting() {}, onStaged(upload) { receipt = upload; },
 });
 assert.ok(receipt);
 assert.deepEqual(attemptedIds, [job.id, job.id]);
 assert.equal((await f.store.list({prefix:'sessions/'})).blobs.length, 1);
 assert.equal(f.requests.length, 0);
 const jobs = await publishCityImportBatch('https://upload.example', [receipt], transport);
 assert.deepEqual(jobs.map(item => item.id), [job.id]);
 assert.equal(f.requests.length, 1);
 assert.equal(lost.size, 4);
});

test('repeated upload timeouts report the affected stage without exposing a browser abort string', async () => {
 let attempts = 0;
 const transport: typeof fetch = async () => {
   attempts++;
   throw new DOMException('signal is aborted without reason', 'AbortError');
 };
 await assert.rejects(uploadCitySnapshot('https://upload.example', sample(), undefined, transport, { key:'test' }),
   { message: '申请上传名额超时，请重试。' });
 assert.equal(attempts, 2);
});

test('bundle import reads literal bus data, skips other layers, and never evaluates uploaded JavaScript', async () => {
 const file = new Blob([`throw new Error('this must never run');
  window.MANIFEST = {files:[{id:'r',category:'overlay/bus'},{id:'rail',category:'base/rail'}]};
  window.DATA = {r:{name:'1路',line:{x:[116,116.1,null],y:[39,39.1,null]},
    points:{x:[116,116.1],y:[39,39.1],text:['甲','乙']}},rail:{name:'铁路'}};
 `]);
 const data = await readCityImport(file, 'bundle', '北京市', 'gcj02');
 assert.deepEqual(data.lines.map(line => line.name), ['1路(甲--乙)']);
 assert.deepEqual(data.lines[0].path, [[116,39],[116.1,39.1]]);
 assert.deepEqual(data.lines[0].via_stops?.map(stop => stop.name), ['甲','乙']);
 const converted = await readCityImport(file, 'bundle', '北京市', 'wgs84');
 const [lng, lat] = converted.lines[0].path[0];
 assert.ok(distanceMeters([lng, lat], data.lines[0].path[0]) > 100);
 assert.deepEqual(converted.lines[0].via_stops?.[0].location, { lng, lat });
 assert.deepEqual(converted.stops[0].location, { lng, lat });
});

test('Bundle files over 64 MiB import their bus routes without reading base layers as routes', async () => {
 const file = new Blob([
  'window.MANIFEST={files:[{id:"road",category:"base/highway"},{id:"bus",category:"overlay/bus"}]};',
  'window.DATA={"road":{name:"忽略",line:{x:[0,',
  '/*', ' '.repeat(64 * 1024 * 1024), '*/1],y:[0,1]}},',
  '"bus":{name:"1路",line:{x:[114.1,114.2],y:[30.5,30.6]},points:{x:[114.1,114.2],y:[30.5,30.6],text:["甲","乙"]}}};',
 ]);
 assert.ok(file.size > 64 * 1024 * 1024);
 const geometry = await readCityImportGeometry(file, 'bundle', 'gcj02');
 assert.deepEqual(geometry.lines.map(line => line.id), ['bus']);
 assert.deepEqual(geometry.lines[0].path, [[114.1, 30.5], [114.2, 30.6]]);
 await assert.rejects(readCityImportGeometry(file, 'csv', 'gcj02'), /64 MB/);
});

test('file preview suggests the dominant city and flags conflicting city clusters', async () => {
 const route = (id: string, name: string, point: Point) => ({id,name,path:[point, point],stops:[]});
 const geometry = (lines: CityImportGeometry['lines'], agencyNames: string[] = []): CityImportGeometry =>
   ({lines, agencyNames, stops:[{id:'s',name:'中心站',address:'1路',location:{lng:115.05,lat:35.8}}]});
 const city = (name: string, center: Point, bounds: PublishedCity['bounds']): PublishedCity =>
   ({city:name,province:'河南省',center,bounds,countySeats:[],lineDirections:1,capturedAt:'2026-11-29'});
 const puyang = city('濮阳市', [115.05,35.8], [114.9,35.6,115.3,36]);
 const zhengzhou = city('郑州市', [113.7,34.7], [113.5,34.4,114,35]);
 const local = geometry([
   route('1','1路',[115.01,35.77]), route('2','2路',[115.05,35.8]), route('3','3路',[115.09,35.85]),
   route('4','4路',[115.10,35.74]), route('5','濮阳机场巴士',[115.09,35.76]),
 ], ['濮阳市公交公司']);
 const suggested = await detectImportCity(local, [puyang, zhengzhou], async () => assert.fail('matching catalog and agency need no lookups'));
 assert.deepEqual(suggested, {kind:'matched',city:'濮阳市'});
 const mixed = geometry([local.lines[0], local.lines[1], route('6','6路',[113.7,34.7]), route('7','7路',[113.75,34.75])]);
 const split = await detectImportCity(mixed, [], async ([lng]) => lng > 115 ? '濮阳市' : '郑州市');
 assert.equal(split.kind, 'mixed');
 if (split.kind === 'mixed') assert.deepEqual(new Set(split.candidates), new Set(['濮阳市','郑州市']));
 assert.deepEqual(await detectImportCity(local, []), {kind:'unknown',candidates:['濮阳市']});
 const yangquan = city('阳泉市', [113.58, 37.86], [113.34, 37.68, 114.69, 38.28]);
 const shijiazhuang = city('石家庄市', [114.51, 38.04], [113.50, 37.45, 115.48, 38.75]);
 const overlappingLocal = geometry([
   route('1','1路',[113.56,37.85]), route('2','2路',[113.58,37.86]), route('3','3路',[113.60,37.87]),
 ]);
 assert.deepEqual(await detectImportCity(overlappingLocal, [yangquan, shijiazhuang]), {kind:'matched',city:'阳泉市'});
 assert.deepEqual(await detectImportCity(overlappingLocal, [yangquan, shijiazhuang], undefined, '阳泉公交.geojson'), {kind:'matched',city:'阳泉市'});
 assert.equal(makeCityImportDataset(local,'濮阳市').lines[0].city, '濮阳市');
});

test('GTFS uses the recorded shape and orders the trips and stations without fabricating a path', async () => {
 const bytes = zipSync({
   'agency.txt': strToU8('agency_name\n北京市公交集团'),
   'routes.txt': strToU8('route_id,route_short_name,route_type\nr,1,3'),
   'trips.txt': strToU8('route_id,trip_id,direction_id,shape_id\nr,t,0,g\nr,t2,0,g'),
   'stops.txt': strToU8('stop_id,stop_name,stop_lon,stop_lat\na,甲,116,39\nb,乙,116.1,39.1'),
   'stop_times.txt': strToU8('trip_id,stop_id,stop_sequence\nt,b,2\nt,a,1\nt2,b,2\nt2,a,1'),
   'shapes.txt': strToU8('shape_id,shape_pt_lon,shape_pt_lat,shape_pt_sequence\ng,116.1,39.1,3\ng,116,39,1\ng,116.1,39,2'),
 });
 const geometry = await readCityImportGeometry(new Blob([new Uint8Array(bytes)]), 'gtfs', 'gcj02');
 assert.deepEqual(geometry.agencyNames, ['北京市公交集团']);
 const data = makeCityImportDataset(geometry, '北京市');
 assert.equal(data.lines.length, 1);
 assert.deepEqual(data.lines[0].path, [[116,39],[116.1,39],[116.1,39.1]]);
 assert.equal(data.lines[0].start_stop, '甲');
});

test('Tokyo gateway rejects unauthorized origins, forged signatures, oversized manifests and wrong tokens',async()=>{
 const f=fixture();assert.equal((await f.transport('https://upload.example/uploads',{method:'POST',body:'{}'})).status,403);
 assert.equal((await f.browser('https://upload.example/jobs/callback',{method:'POST',body:'{}'})).status,401);
 assert.equal((await f.browser('https://upload.example/uploads',{method:'POST',body:JSON.stringify({city:'北京',bytes:2**31,parts:1,sha256:'a'.repeat(64)})})).status,400);
 assert.equal((await f.browser('https://upload.example/uploads',{method:'POST',body:JSON.stringify({city:'../x'})})).status,400);
 const job=await uploadCitySnapshot('https://upload.example',sample(),()=>{},f.browser);
 assert.equal((await f.browser(`https://upload.example/uploads/${job.id}/chunks/0`,{method:'PUT',headers:{'x-city-upload-token':'wrong'},body:'bad'})).status,401);
 assert.equal((await f.transport(`https://upload.example/uploads/${job.id}`)).status,401);
});
test('Tokyo gateway verifies the admin key at the gateway and throttles incorrect attempts',async()=>{
 const f=fixture(),request=(password:string)=>new Request('https://gateway.example/admin/verify',{method:'POST',headers:{Origin:'https://busline.cc','Content-Type':'application/json'},body:JSON.stringify({password})});
 assert.equal((await handleAccountGateway(request('incorrect'),env,f.store,fetch,'192.0.2.9')).status,401);
 const accepted=await handleAccountGateway(request('buslineadmin'),env,f.store,fetch,'192.0.2.9');assert.equal(accepted.status,200);const body=await accepted.json();assert.ok(body.sessionToken);assert.equal(body.expiresIn,21600000);
 for(let i=0;i<5;i++)assert.equal((await handleAccountGateway(request('incorrect'),env,f.store,fetch,'192.0.2.10')).status,401);
 assert.equal((await handleAccountGateway(request('buslineadmin'),env,f.store,fetch,'192.0.2.10')).status,429);
});
test('Tokyo gateway validates part lengths, missing parts, retries completion once and blocks expired HMAC',async()=>{
 const f=fixture(),blob=new Blob(['test']);
 const meta={city:'北京',bytes:4,parts:1,sha256:await cityBlobHash(blob),format:'city-records-v1'};
 const created=await(await f.browser('https://upload.example/uploads',{method:'POST',body:JSON.stringify(meta)})).json();
 const base=`https://upload.example/uploads/${created.id}`,headers={'x-city-upload-token':created.token};
 assert.equal(created.chunkSize,CITY_CHUNK_BYTES);
 assert.equal((await f.browser(base+'/complete',{method:'POST',headers})).status,409);
 assert.equal((await f.browser(base+'/chunks/0',{method:'PUT',headers,body:'wrong length'})).status,400);
 assert.equal((await f.browser(base+'/chunks/0',{method:'PUT',headers,body:blob})).status,200);
 assert.equal((await f.browser(base+'/complete',{method:'POST',headers})).status,202);
 assert.equal((await f.browser(base+'/complete',{method:'POST',headers})).status,202);assert.equal(f.requests.length,1);
 const at=Date.now()-600000;assert.equal((await f.transport(base,{headers:{'x-city-timestamp':String(at),'x-city-signature':gatewaySignature(env.CALLBACK_SECRET,`${created.id}:manifest:${at}`)}})).status,401);
});
test('Tokyo gateway failed dispatch keeps local map intact, reports failure and does not leak secrets',async()=>{
 const f=fixture();const broken:typeof fetch=(input,init)=>handleAccountGateway(new Request(String(input),{...init,headers:{...Object.fromEntries(new Headers(init?.headers)),Origin:'https://busline.cc'}}),env,f.store,async()=>new Response(null,{status:403}));
 await assert.rejects(uploadCitySnapshot('https://upload.example',sample(),()=>{},broken),/本地地图不受影响/);
 const job=JSON.parse(String([...f.data.entries()].find(([k])=>k.startsWith('jobs/'))![1]));assert.equal(job.state,'failed');
 const response=await broken('https://upload.example/jobs/'+job.id);assert.ok(!(await response.text()).includes(env.GITHUB_DISPATCH_TOKEN));
});

test('Tokyo gateway expiry, cancellation, browser preflight and best-effort per-IP throttling',async()=>{
 const f=fixture(),blob=new Blob(['test']);
 const request=()=>new Request('https://upload.example/uploads',{method:'POST',headers:{Origin:'https://busline.cc'},body:JSON.stringify({city:'北京',bytes:4,parts:1,sha256:'a'.repeat(64)})});
 const first=await handleAccountGateway(request(),env,f.store,fetch,'192.0.2.1');const session=await first.json();assert.equal(first.status,200);
 assert.equal((await handleAccountGateway(request(),env,f.store,fetch,'192.0.2.1')).status,429);
 assert.equal((await f.browser(`https://upload.example/uploads/${session.id}`,{method:'DELETE',headers:{'x-city-upload-token':session.token}})).status,200);
 assert.ok(!f.data.has(`sessions/${session.id}.json`));
 const preflight=await f.browser('https://upload.example/uploads',{method:'OPTIONS'});assert.equal(preflight.status,204);assert.equal(preflight.headers.get('Access-Control-Allow-Origin'),'https://busline.cc');
 const next=await (await f.browser('https://upload.example/uploads',{method:'POST',body:JSON.stringify({city:'北京',bytes:4,parts:1,sha256:await cityBlobHash(blob)})})).json();
 const key=`sessions/${next.id}.json`,stored=JSON.parse(String(f.data.get(key)));stored.expires=0;f.data.set(key,JSON.stringify(stored));
 assert.equal((await f.browser(`https://upload.example/uploads/${next.id}/chunks/0`,{method:'PUT',headers:{'x-city-upload-token':next.token},body:blob})).status,409);
});

test('Tokyo gateway Actions reader rejects payload hash tampering before publication',async()=>{
 const f=fixture();const job=await uploadCitySnapshot('https://upload.example',sample(),()=>{},f.browser);
 const key=`chunks/${job.id}/0`,part=new Uint8Array(f.data.get(key) as ArrayBuffer);part[0]^=1;f.data.set(key,part.buffer);
 await assert.rejects(readCityUpload(new URL('https://upload.example'),job.id!,'北京市',env.CALLBACK_SECRET,f.transport));
});

test('Node function request adapters without a Web stream body can submit valid manifests',async()=>{
 const f=fixture();
 const raw=JSON.stringify({city:'北京',bytes:2,parts:1,sha256:'a'.repeat(64)});
 const request={url:'https://upload.example/uploads',method:'POST',headers:new Headers({Origin:'https://busline.cc','Content-Length':String(Buffer.byteLength(raw))}),body:undefined,arrayBuffer:async()=>new TextEncoder().encode(raw).buffer} as unknown as Request;
 const response=await handleAccountGateway(request,env,f.store);
 assert.equal(response.status,200);assert.ok((await response.json()).token);
});

test('WeChat callback verifies its signature and sends first-time users a registration link',async()=>{
 const data=new Map<string,string|ArrayBuffer>(),store:UploadStore={async get(){return null;},async set(){},async delete(){},async list(){return {blobs:[]};}};
 const wechatEnv={...env,SUPABASE_URL:'https://project.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'server-only-test-key',WECHAT_CALLBACK_TOKEN:'wechat-callback-test-token',PUBLIC_APP_URL:'https://busline.cc',PUBLIC_GATEWAY_URL:'https://gateway.busline.cc'};
 const transport:typeof fetch=async(input,init)=>{
   const path=new URL(String(input)).pathname;
   if(path.endsWith('/claim_wechat_inbound'))return new Response('true',{headers:{'Content-Type':'application/json'}});
   if(path==='/rest/v1/wechat_bindings')return new Response('[]',{headers:{'Content-Type':'application/json'}});
   if(path==='/rest/v1/rpc/create_wechat_link_token'||path==='/rest/v1/wechat_link_tokens')return new Response('{}',{headers:{'Content-Type':'application/json'}});
   if(path==='/auth/v1/admin/users')return new Response('{"id":"00000000-0000-0000-0000-000000000001"}',{headers:{'Content-Type':'application/json'}});
   if(path==='/rest/v1/wechat_bindings'||path==='/rest/v1/game_profiles')return new Response('{}',{headers:{'Content-Type':'application/json'}});
   throw Error('unexpected upstream '+path);
 };
 const timestamp=String(Math.floor(Date.now()/1000)),nonce='nonce-1',signature=createHash('sha1').update([wechatEnv.WECHAT_CALLBACK_TOKEN!,timestamp,nonce].sort().join('')).digest('hex');
 const raw='<xml><ToUserName><![CDATA[busline]]></ToUserName><FromUserName><![CDATA[openid-123]]></FromUserName><CreateTime>1</CreateTime><MsgType><![CDATA[text]]></MsgType><Content><![CDATA[注册账号]]></Content><MsgId>42</MsgId></xml>';
 const response=await handleAccountGateway(new Request(`https://gateway.example/wechat/callback?timestamp=${timestamp}&nonce=${nonce}&signature=${signature}`,{method:'POST',body:raw}),wechatEnv,store,transport);
 assert.equal(response.status,200);const body=await response.text();assert.match(body,/完成注册/);assert.match(body,/wechat=register&token=/);assert.doesNotMatch(body,/&amp;token=/);
 assert.equal((await handleAccountGateway(new Request('https://gateway.example/wechat/callback?timestamp='+timestamp+'&nonce='+nonce+'&signature=bad',{method:'POST',body:raw}),wechatEnv,store,transport)).status,401);
});

test('WeChat replies with the configured file upload key after verifying and claiming the message', async () => {
 const {store} = fixture();
 const key = 'fixture-upload-key';
 const wechatEnv = {...env, CITY_FILE_UPLOAD_KEY:key, SUPABASE_URL:'https://project.supabase.co',
   SUPABASE_SERVICE_ROLE_KEY:'server-only-test-key', WECHAT_CALLBACK_TOKEN:'wechat-callback-test-token',
   PUBLIC_APP_URL:'https://busline.cc', PUBLIC_GATEWAY_URL:'https://gateway.busline.cc'};
 const timestamp = String(Math.floor(Date.now()/1000));
 const nonce = 'upload-key-test';
 const signature = createHash('sha1').update([wechatEnv.WECHAT_CALLBACK_TOKEN,timestamp,nonce].sort().join('')).digest('hex');
 const body = '<xml><ToUserName>busline</ToUserName><FromUserName>reader</FromUserName><MsgType>text</MsgType><Content><![CDATA[上传密钥]]></Content><MsgId>48</MsgId></xml>';
 const send = (configuredKey: string, signed = signature, claimed = true) => handleAccountGateway(
   new Request(`https://gateway.example/wechat/callback?timestamp=${timestamp}&nonce=${nonce}&signature=${signed}`, {method:'POST',body}),
   {...wechatEnv, CITY_FILE_UPLOAD_KEY:configuredKey}, store, async input => {
     assert.equal(new URL(String(input)).pathname, '/rest/v1/rpc/claim_wechat_inbound');
     return Response.json(claimed);
   });
 const response = await send(key);
 assert.equal(response.status, 200);
 assert.equal(response.headers.get('Cache-Control'), 'no-store');
 assert.match(await response.text(), /文件上传密钥：fixture-upload-key/);
 assert.match(await (await send('')).text(), /暂未配置/);
 assert.equal((await send(key, 'bad')).status, 401);
 assert.equal(await (await send(key, signature, false)).text(), 'success');
});

test('ranked gateway exposes only the drawing until the server grades the answer', async () => {
 const {store} = fixture();
 const id = '00000000-0000-0000-0000-000000000001', run = '00000000-0000-0000-0000-000000000002';
 const questionId = '00000000-0000-0000-0000-000000000003';
 const accountEnv = {...env, SUPABASE_URL:'https://project.supabase.co', SUPABASE_ANON_KEY:'anon-test-key',
  SUPABASE_SECRET_KEY:'sb_secret_test', PUBLIC_APP_URL:'https://busline.cc'};
 const state: Record<string, any> = { game:'city', difficulty:'hard', scope:'全国', number:0, previousAnswer:'', hints:0, remainingMs:180000 };
 let cityReads = 0, stateReads = 0;
 const upstream: typeof fetch = async (input, init) => {
   const url = new URL(String(input));
   if (url.pathname === '/rest/v1/rpc/current_game_profile') return Response.json([{id, display_name:'测试用户'}]);
   if (url.hostname === 'busline.cc') {
     cityReads++;
     assert.equal(new Headers(init?.headers).has('Authorization'), false);
     if (url.pathname.endsWith('.png')) return new Response(Uint8Array.from([137,80,78,71,13,10,26,10]));
     return Response.json(url.pathname.endsWith('overview.json') ?
       { cities:[{city:'北京市', bounds:[115,38,117,41], thumbnail:'thumbnails/北京.png'}] } : sample());
   }
   assert.equal(url.pathname, '/rest/v1/rpc/ranked_game_action');
   assert.equal(new Headers(init?.headers).get('apikey'), 'sb_secret_test');
   const { p_user, p_action, p_input } = JSON.parse(String(init?.body));
   assert.equal(p_user, id);
   if (p_action === 'start') {
     assert.equal(p_input.rules.multiplier, 5);
     assert.deepEqual(p_input.rules.tags, ['fill']);
     state.rules = p_input.rules;
     return Response.json({id:run, game:p_input.game, scope:p_input.scope, difficulty:p_input.difficulty});
   }
   if (p_action === 'read') { stateReads++; return Response.json(state); }
   if (p_action === 'issue') {
     Object.assign(state, { id:questionId, number:p_input.number, question:p_input.question, drawing:p_input.drawing });
     return Response.json(state);
   }
   if (p_action === 'answer') {
     assert.equal(p_input.correct, true);
     assert.equal(p_input.score, undefined);
     assert.equal(p_input.id, questionId);
     return Response.json({ question:state.question, number:1, answer:p_input.answer, correct:true, timedOut:false, score:5, finished:false });
   }
   throw Error('unexpected action');
 };
 const post = (path: string, body: unknown) => handleAccountGateway(new Request('https://gateway.example' + path, {
   method:'POST', headers:{Cookie:'busline_game_session=test-session'}, body:JSON.stringify(body),
 }), accountEnv, store, upstream);
 assert.equal((await post('/ranked-game-runs', { game:'line', scope:'广州市' })).status, 400);
 assert.equal((await post('/ranked-game-runs', { game:'station', scope:'上海市', tags:['fill','nearby'] })).status, 400);
 assert.equal((await post('/ranked-game-runs', { game:'city', tags:['fill'], multiplier:999 })).status, 201);
 const prefix = '/ranked-game-runs/' + run;
 const packed = await post(prefix + '/pack', {number:1});
 assert.equal(packed.status, 200);
 assert.equal(packed.headers.get('cache-control'), 'no-store');
 const textOfPack = await packed.text();
 assert.doesNotMatch(textOfPack, /correctAnswer|targetCity|北京市/);
 const { ticket } = JSON.parse(textOfPack);
 const readsAfterPrepare = cityReads;
 assert.ok(readsAfterPrepare > 0);
 assert.equal((await post(prefix + '/question', {number:1, ticket:(ticket[0] === 'A' ? 'B' : 'A') + ticket.slice(1)})).status, 400);
 const response = await post(prefix + '/question', {number:1, ticket});
 assert.equal(cityReads, readsAfterPrepare);

 assert.equal(response.status, 200);
 assert.equal(response.headers.get('cache-control'), 'no-store');
 const text = await response.text();
 assert.doesNotMatch(text, /correctAnswer|targetCity|fallbackCenter|116\.123456789123|北京市/);
 assert.match(JSON.parse(text).drawing.raster, /^iVBORw0KGgo/);
 const next = await post(prefix + '/pack', {number:2});
 assert.equal(next.status, 200);
 assert.equal(state.number, 1);
 assert.equal(state.id, questionId);
 const settled = await post('/ranked-game-runs/' + run + '/answer', {id:questionId, answer:'北京市', score:999});
 assert.equal((await settled.json()).score, 5);
 Object.assign(state, { number: 10, question: null, previousAnswer: '北京市' });
 const latePack = await post(prefix + '/pack', {number:11});
 assert.equal(latePack.status, 200);
 const late = await latePack.json();
 assert.equal((await post(prefix + '/question', {number:11, ticket})).status, 400);
 assert.equal((await post(prefix + '/question', {number:11, ticket:late.ticket})).status, 200);
 // The new client receives only timer metadata and independently builds its local question.
 const { createSimulationQuestion, rankedQuestionRandom } = await import('../src/utils/simulationQuestion');
 const { normalizeQuizCatalog } = await import('../src/utils/cityOverview');
 const catalog = normalizeQuizCatalog([{city:'北京市', bounds:[115,38,117,41], thumbnail:'thumbnails/北京.png'}]);
 const { contestRules } = await import('../src/utils/contestRules');
 const local = await createSimulationQuestion('city', '', '', contestRules('city', ['fill']), '', catalog,
    async () => { throw Error('不应加载全量城市数据'); }, new AbortController().signal, rankedQuestionRandom(run, 1), async () => 'test-image');
 Object.assign(state, { number:0, question:null, previousAnswer:'' });
 const started = await post('/ranked-game-runs', { game:'city', tags:['fill'], browserQuestions:true });
 assert.equal((await started.json()).run.browserQuestions, true);
 const localPacked = await post(prefix + '/pack', {number:1});
 assert.equal(localPacked.status, 200);
 const verifier = (await localPacked.json()).ticket;
 assert.equal((await post(prefix + '/question', {number:1, ticket:verifier, sourceRevision:'stale'})).status, 409);
 const timed = await post(prefix + '/question', {number:1, ticket:verifier, sourceRevision:local.sourceRevision});
 assert.equal(timed.status, 200);
 const metadata = await timed.text();
 assert.doesNotMatch(metadata, /correctAnswer|targetCity|北京市|test-image/);
 assert.equal(state.question.correctAnswer, verifier);
 assert.equal(state.question.encrypted, true);
 assert.equal((await post(prefix + '/pack', {number:2})).status, 200);
 const { answerTicket } = JSON.parse(metadata);
 assert.match(answerTicket, /^[A-Za-z0-9_-]+$/);
 const { openAnswer } = await import('../src/server/accountGateway/questionTicket');
 assert.throws(() => openAnswer(answerTicket, accountEnv.SUPABASE_SECRET_KEY, run, id, run));
 assert.throws(() => openAnswer(answerTicket, accountEnv.SUPABASE_SECRET_KEY, run, run, questionId));
 const readsBeforeAnswer = stateReads;
 const verified = await post(prefix + '/answer', { id:questionId, answer:local.correctAnswer, score:999, answerTicket });
 assert.equal(stateReads, readsBeforeAnswer);
 const verifiedBody = await verified.json();
 assert.equal(verifiedBody.correct, true);
 assert.equal(verifiedBody.question.correctAnswer, local.correctAnswer);
 Object.assign(state, { number:1, question:null, previousAnswer:verifier });
 assert.equal((await post(prefix + '/pack', {number:2})).status, 200);
 assert.equal((await post('/game-runs/' + run + '/finish', {score:999})).status, 410);
});

test('S1 county standings use the Hebei contest scope', async () => {
 const {store} = fixture();
 const accountEnv = {...env, SUPABASE_URL:'https://project.supabase.co', SUPABASE_ANON_KEY:'test-key'};
 const calls: unknown[] = [];
 const upstream: typeof fetch = async (_input, init) => {
   calls.push(JSON.parse(String(init?.body)));
   return Response.json([]);
 };
 const board = (scope: string) => handleAccountGateway(new Request(
   'https://gateway.example/contest-leaderboards?' + new URLSearchParams({game:'county', scope}),
 ), accountEnv, store, upstream);
 assert.equal((await board('河南省')).status, 400);
 assert.deepEqual(await (await board('河北省')).json(), {entries:[]});
 assert.deepEqual(calls, [{p_game:'county', p_scope:'河北省'}]);
});

test('local contest results save the best score for the authenticated player', async () => {
 const {store} = fixture();
 const id = '00000000-0000-0000-0000-000000000001';
 const accountEnv = {...env, SUPABASE_URL:'https://project.supabase.co', SUPABASE_ANON_KEY:'test-key', SUPABASE_SECRET_KEY:'sb_secret_test'};
 let suspended = false;
 const best = new Map<string, number>();
 const upstream: typeof fetch = async (input, init) => {
   const url = new URL(String(input));
   if (url.pathname.endsWith('/current_game_profile')) return Response.json([{id, display_name:'测试用户'}]);
   assert.equal(new Headers(init?.headers).get('apikey'), 'sb_secret_test');
   if (url.pathname.endsWith('/game_contest_suspensions')) {
     assert.equal(url.searchParams.get('user_id'), 'eq.' + id);
     return Response.json(suspended ? [{user_id:id}] : []);
   }
   assert.equal(url.pathname, '/rest/v1/game_contest_entries');
   const entry = JSON.parse(String(init?.body));
   if (init?.method === 'POST') {
     assert.equal(entry.user_id, id);
     assert.equal(entry.scope, '北京市');
     if (best.has(entry.game)) return Response.json([]);
     best.set(entry.game, entry.score);
     return Response.json([{score:entry.score}]);
   }
   assert.equal(init?.method, 'PATCH');
   assert.equal(url.searchParams.get('user_id'), 'eq.' + id);
   assert.equal(url.searchParams.get('score'), 'lt.' + entry.score);
   const game = url.searchParams.get('game')!.slice(3);
   if (entry.score > best.get(game)!) best.set(game, entry.score);
   return new Response(null, {status:204});
 };
 const submit = (correctCount: number, cookie = 'busline_game_session=session', game = 'line', tags = ['all-city']) =>
   handleAccountGateway(new Request('https://gateway.example/contest-results', {
     method:'POST', headers:{Cookie:cookie},
     body:JSON.stringify({game,scope:'北京市',tags,correctCount,score:999999}),
   }), accountEnv, store, upstream);
 assert.equal((await submit(4, '')).status, 401);
 assert.equal((await submit(-1)).status, 400);
 assert.deepEqual(await (await submit(4)).json(), {saved:true});
 assert.equal(best.get('line'), 5);
 assert.equal((await submit(2)).status, 200);
 assert.equal(best.get('line'), 5);
 assert.equal((await submit(5)).status, 200);
 assert.equal(best.get('line'), 6.25);
 assert.equal((await submit(4, undefined, 'station', [])).status, 200);
 assert.equal((await submit(3, undefined, 'accessibility', ['medium-stops', 'time-300'])).status, 200);
 assert.equal(best.get('station'), 2);
 assert.equal(best.get('accessibility'), 6);
 suspended = true;
 assert.equal((await submit(8)).status, 403);
 assert.equal(best.get('line'), 6.25);
});

test('contest labels are exclusive and only valid for their mode', async () => {
  const { contestRules } = await import('../src/utils/contestRules');
  assert.equal(contestRules('line', []).multiplier, 0.5);
  assert.equal(contestRules('station', []).multiplier, 0.5);
  assert.equal(contestRules('line', ['special']).multiplier, 1);
  assert.equal(contestRules('line', ['niche']).multiplier, 1.5);
  assert.equal(contestRules('line', ['unusual']).multiplier, 2);
  assert.equal(contestRules('line', ['unlimited']).multiplier, 2.25);
  assert.equal(contestRules('line', []).showBasemap, true);
  assert.equal(contestRules('line', ['network-only']).showBasemap, false);
  assert.equal(contestRules('line', ['network-only']).multiplier, 1);
  assert.equal(contestRules('station', ['network-only']).multiplier, 1);
  assert.equal(contestRules('line', ['no-base']).showBasemap, false);
  assert.equal(contestRules('line', ['no-base']).multiplier, 2);
  for (const mode of ['line', 'station', 'accessibility'] as const) {
    assert.equal(contestRules(mode, ['all-city']).multiplier, 1.25);
  }
  assert.equal(contestRules('accessibility', ['all-city', 'medium-stops', 'time-300']).multiplier, 5);
  assert.throws(() => contestRules('station', ['no-base']), /无效/);
  assert.throws(() => contestRules('station', ['no-stops']), /无效/);
  assert.throws(() => contestRules('accessibility', ['network-only']), /无效/);
  assert.equal(contestRules('accessibility', []).timeLimit, 600);
  for (const mode of ['station', 'accessibility'] as const) {
    assert.equal(contestRules(mode, []).minStationRoutes, 10);
    assert.equal(contestRules(mode, ['medium-stops', 'all-city']).minStationRoutes, 5);
    assert.equal(contestRules(mode, ['medium-stops', 'all-city']).multiplier, 2.5);
    assert.equal(contestRules(mode, ['medium-stops', 'all-city']).includeSuburbs, true);
    assert.equal(contestRules(mode, ['all-stops']).minStationRoutes, 1);
    assert.equal(contestRules(mode, ['all-stops']).multiplier, 1.5);
    assert.throws(() => contestRules(mode, ['medium-stops', 'all-stops']), /每组/);
  }
  assert.equal(contestRules('station', ['hints-3', 'time-10']).hintLimit, 3);
  assert.equal(contestRules('station', ['hints-3', 'time-10']).timeLimit, 10);
  assert.equal(contestRules('county', ['fill']).multiplier, 5);
  assert.throws(() => contestRules('line', ['time-5', 'time-10']), /每组/);
  assert.throws(() => contestRules('line', ['network-only', 'no-base']), /每组/);
  assert.throws(() => contestRules('line', ['unusual', 'unlimited']), /每组/);
  assert.throws(() => contestRules('station', ['cycle']), /无效/);
  assert.throws(() => contestRules('city', ['no-base']), /无效/);
});

test('station modes share the 700-meter distractor rule and use separate contest boards', async () => {
  const { contestRules, contests } = await import('../src/utils/contestRules');
  const { createLocalContestQuestion } = await import('../src/utils/contestQuestions');
  const { getContestTotalTime } = await import('../src/utils/gameTimer');
  const locations = [
    ['中心站', 116.1], ['过近站', 116.101], ['候选甲', 116.11],
    ['候选乙', 116.112], ['候选丙', 116.114], ['较远站', 116.116],
  ] as const;
  const lines = locations.map(([name, lng], index) => ({
    ...sample().lines[0], id: String(index), name: `${index + 1}路`,
    path: [[116.1, 39.8], [lng + .001, 39.8]] as [number, number][],
    via_stops: [{ name: '中心站', location: { lng: 116.1, lat: 39.8 } },
      { name, location: { lng, lat: 39.8 } }],
  }));
  const districts: [number, number][][][] = [[[[116,39.7],[116.5,39.7],[116.5,39.9],[116,39.9],[116,39.7]]]];
  const data = { ...sample(), lines };
  const random = () => .999;
  assert.throws(() => createLocalContestQuestion('station', data, contestRules('station', []), districts, '', random), /暂无足够/);
  const station = createLocalContestQuestion('station', data, contestRules('station', ['medium-stops', 'nearby']), districts, '', random);
  assert.equal(station.correctAnswer, '中心站');
  assert.deepEqual(station.options, ['中心站', '候选甲', '候选乙', '候选丙']);
  assert.equal(station.lineInfos, undefined);
  assert.throws(() => createLocalContestQuestion('accessibility', data, contestRules('accessibility', []), districts, '', random), /暂无足够/);
  const accessibility = createLocalContestQuestion('accessibility', data,
    contestRules('accessibility', ['medium-stops', 'nearby']), districts, '', random);
  assert.deepEqual(accessibility.options, station.options);
  assert.equal(accessibility.lineInfos?.length, 6);
  assert.equal(accessibility.showBasemap, false);
  const { drawContestQuestion } = await import('../src/utils/contestDrawing');
  const firstLine = lines[0];
  const drawing = drawContestQuestion({
    ...accessibility,
    lineInfos: [...lines, { ...firstLine, name: '1路(终点--中心站)', path: [...firstLine.path].reverse() }],
  }, 'accessibility');
  assert.equal(drawing.coloredRoutes?.length, 7);
  assert.equal(new Set(drawing.coloredRoutes?.map(route => route.color)).size, 6);
  assert.equal(drawing.coloredRoutes?.[0].color, drawing.coloredRoutes?.at(-1)?.color);
  assert.equal(getContestTotalTime('accessibility', false), 3600);
  assert.equal(getContestTotalTime('accessibility', true), 3600);
  assert.equal(getContestTotalTime('station', true), 1200);
  assert.deepEqual(contests.filter(contest => contest.game === 'station' || contest.game === 'accessibility')
    .map(({ game, scope }) => [game, scope]), [
    ['station', '北京市'], ['station', '上海市'],
    ['accessibility', '北京市'], ['accessibility', '上海市'],
  ]);
});

test('contest question scope, nearby choices and diagram layers follow server rules', async () => {
  const { contestRules } = await import('../src/utils/contestRules');
  const { createLocalContestQuestion } = await import('../src/utils/contestQuestions');
  const { drawContestQuestion } = await import('../src/utils/contestDrawing');
  const line = (name: string, points: [number, number][]) => ({
    ...sample().lines[0], id: name, name, path: points,
    via_stops: points.map(([lng, lat], index) => ({ id: name + index,
      name: index === 0 ? '中心站' : name + '终点', location: { lng, lat } })),
  });
  const data = { ...sample(), lines: [
    line('1路', [[116.1,39.8],[116.2,39.8]]), line('2路', [[116.1,39.8],[116.3,39.8]]),
    line('3路', [[116.1,39.8],[116.9,39.8]]), line('专10路', [[116.1,39.8],[116.2,39.81]]),
  ] };
  const districts: [number, number][][][] = [[[[116,39.7],[116.5,39.7],[116.5,39.9],[116,39.9],[116,39.7]]]];
  const random = () => .999;
  const question = createLocalContestQuestion('line', data, contestRules('line', ['nearby']), districts, '', random);
  assert.equal(question.correctAnswer, '1路');
  assert.deepEqual(question.options, ['1路','2路']);
  assert.ok(drawContestQuestion(question, 'line').arrows?.length);
  assert.ok(drawContestQuestion(question, 'line').basemap);

  const lengthPool = { ...data, lines: [
    line('4路', [[116.1,39.8],[116.15,39.8]]),
    line('5路', [[116.1,39.8],[116.16,39.8],[116.1,39.8]]),
    line('6路', [[116.8,39.8],[116.85,39.8]]),
    ...data.lines,
  ] };
  const guessByLength = (tags: string[]) =>
    createLocalContestQuestion('line', lengthPool, contestRules('line', tags), districts, '', random);
  assert.equal(guessByLength([]).correctAnswer, '5路');
  assert.deepEqual(guessByLength([]).options, ['5路', '1路', '2路']);
  assert.deepEqual(guessByLength(['all-city']).options, ['5路', '1路', '2路', '3路']);
  assert.equal(guessByLength(['special']).correctAnswer, '4路');
  const shortSuburb = { ...data, lines: [lengthPool.lines[2]] };
  assert.throws(() => createLocalContestQuestion('line', shortSuburb,
    contestRules('line', ['all-city', 'fill']), districts, '', random), /暂无足够/);
  assert.equal(createLocalContestQuestion('line', shortSuburb,
    contestRules('line', ['all-city', 'special', 'fill']), districts, '', random).correctAnswer, '6路');

  const unusual = { ...line('观光环线', [[116.7,39.8],[116.9,39.9]]), via_stops: [] };
  const unrestrictedData = { ...data, lines: [unusual, ...data.lines] };
  const unrestricted = createLocalContestQuestion('line', unrestrictedData, contestRules('line', ['unusual', 'all-city', 'nearby']), districts, '', random);
  assert.equal(unrestricted.correctAnswer, '观光环线');
  assert.ok(drawContestQuestion(unrestricted, 'line').arrows?.length);

  const core = [[116.1,39.8],[116.2,39.8]] as [number, number][];
  const outskirts = [[116.8,39.8],[116.9,39.8]] as [number, number][];
  const rail = ['地铁1号线', '市郊铁路S2线', '机场联络线', '磁悬浮', 'G123'].map(name => line(name, core));
  const mixed = { ...data, lines: [
    ...rail, line('观光环线', core), line('假日5路', core), line('快速直达专线187路', core), line('X107路', outskirts), line('兴33路', core),
  ] };
  const guess = (tag: string) => createLocalContestQuestion('line', mixed, contestRules('line', [tag,'fill']), districts, '', random);
  assert.equal(guess('special').correctAnswer, '兴33路');
  assert.equal(guess('all-city').correctAnswer, 'X107路');
  for (const tag of ['special', 'niche', 'unusual', 'unlimited']) {
    const onlySuburb = { ...mixed, lines: [line('X107路', outskirts)] };
    assert.throws(() => createLocalContestQuestion('line', onlySuburb, contestRules('line', [tag, 'fill']), districts, '', random), /暂无足够/);
    assert.equal(createLocalContestQuestion('line', onlySuburb, contestRules('line', [tag, 'all-city', 'fill']), districts, '', random).correctAnswer, 'X107路');
  }
  assert.equal(guess('niche').correctAnswer, '假日5路');
  assert.equal(guess('unusual').correctAnswer, '观光环线');
  assert.equal(guess('unusual').contextPaths?.length, mixed.lines.length);

  const variants = [
    '631快', '密25（河西）(密云鼓楼南站--河西三站)', '840区间', '840路区间车(甲--乙)', '41A', '31路支线',
    '574路(工作日高峰期间)(南营东站--地铁张郭庄站)', '574路(工作日6:00--9:00)(南营东站--地铁张郭庄站)',
  ];
  const loopData = { ...data, lines: [
    ...variants.map(name => line(name, core)),
    line('环一线外环', core),
    line('1路(甲(东门)--乙)', core),
  ] };
  for (const range of [[], ['special'], ['all-city'], ['niche'], ['unusual']]) {
    const result = createLocalContestQuestion('line', loopData, contestRules('line', range), districts, '', random);
    assert.equal(result.correctAnswer, '环一线外环');
    assert.deepEqual(result.options, ['环一线外环', '1路']);
    assert.equal(result.contextPaths?.length, loopData.lines.length);
  }
  const loopStation = createLocalContestQuestion('station', loopData, contestRules('station', ['all-stops', 'fill']), districts, '', random);
  assert.equal(loopStation.lineInfos, undefined);

  const { isGameAnswerCorrect } = await import('../src/utils/gameAnswers');
  const { contestRouteEndpoints } = await import('../src/utils/contestRouteName');
  assert.deepEqual(contestRouteEndpoints(variants[6]), { start: '南营东站', end: '地铁张郭庄站' });
  assert.deepEqual(contestRouteEndpoints(variants[1]), { start: '密云鼓楼南站', end: '河西三站' });
  const openPool = { ...data, lines: [line('密25（河西）(甲(东门)--乙)', outskirts), rail[0], line('840区间', core)] };
  const open = createLocalContestQuestion('line', openPool, contestRules('line', ['unlimited', 'all-city']), districts, '', random);
  assert.equal(open.correctAnswer, '密25（河西）');
  assert.deepEqual(open.options, ['密25（河西）', '地铁1号线', '840区间']);
  assert.equal(isGameAnswerCorrect('密25(河西)', open.correctAnswer, true, 'line', true), true);
  assert.equal(isGameAnswerCorrect('密25', open.correctAnswer, true, 'line', true), false);

  const station = createLocalContestQuestion('station', data, contestRules('station', ['all-stops']), districts, '', random);
  const drawing = drawContestQuestion(station, 'station');
  assert.equal(station.correctAnswer, '中心站');
  assert.equal(drawing.frames, undefined);
  assert.ok(drawing.target);
  assert.deepEqual(drawing.terminals, []);
  assert.equal(drawing.path, '');
  assert.deepEqual(drawing.stops, []);
  assert.equal(station.showBasemap, true);
  assert.ok(drawing.basemap);
  const networkOnly = createLocalContestQuestion('station', data, contestRules('station', ['network-only', 'all-stops']), districts, '', random);
  assert.equal(networkOnly.showBasemap, false);
  assert.ok(drawContestQuestion(networkOnly, 'station').basemap);
  const [lng, lat] = networkOnly.targetPoint!.lngLat;
  const widerNetwork = drawContestQuestion({
    ...networkOnly,
    contextPaths: [
      [[lng - .001, lat + .025], [lng + .001, lat + .025]],
      [[lng - .001, lat + .035], [lng + .001, lat + .035]],
    ],
  }, 'station');
  assert.deepEqual(widerNetwork.target, [500, 500]);
  assert.equal(widerNetwork.basemap?.match(/M/g)?.length, 1);

  const { basemap } = drawContestQuestion({
    ...question, networkPaths: [[[0, 0], [1, 0]]],
    contextPaths: [
      ...Array.from({length: 12001}, (_, i) => {
        const x = (i % 200) / 930, y = Math.floor(i / 200) / 930;
        return [[x, y], [x + 1 / 930, y]] as [number, number][];
      }),
      [[-1, 0.2], [2, 0.2]],
    ],
  }, 'line');
  assert.ok(basemap?.includes('M0 314L1000 314'));
  assert.equal((basemap?.match(/M/g) ?? []).length, 12002);
});
