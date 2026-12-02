import test from 'node:test';
import assert from 'node:assert/strict';
import type { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { onRequest } from '../functions/city-data/v1/[[path]]';
import { publishCityR2 } from '../scripts/publish-city-r2';

const release = 'a'.repeat(40) + '-1';
const previous = 'b'.repeat(40) + '-2';
const digest = 'c'.repeat(64);
const legacy = '北京/bvpk/' + digest + '.bvpk';
function setup() {
  const values = new Map([
    ['active.json', JSON.stringify({ release, previous })],
    [`releases/${release}/city-data/v1/overview-map.json`, '{"version":1}'],
    [`releases/${release}/city-data/v1/planner-v1/北京/${'0'.repeat(20)}/stops/1/2.gz`, 'compressed-pack'],
    [`releases/${previous}/city-data/v1/${legacy}`, 'exact-geometry'],
  ]);
  const requested: string[] = [];
  const get = async (key: string) => {
    requested.push(key);
    const value = values.get(key);
    if (!value) return null;
    const response = new Response(value);
    return { body: response.body ?? undefined, httpEtag: '"version"', size: new TextEncoder().encode(value).byteLength,
      writeHttpMetadata(headers: Headers) {
        if (key.endsWith('.json')) headers.set('Content-Type', 'application/json');
        if (key.endsWith('.gz')) headers.set('Content-Encoding', 'gzip');
      } };
  };
  const run = (path: string, init?: RequestInit) => onRequest({
    request: new Request('https://preview.example/city-data/v1/' + path, init),
    env: { CITY_DATA: { get, head: get } }, waitUntil() {},
  });
  return { run, requested };
}

test('Pages reads active-release indexes and preserves conditional requests', async () => {
  const f = setup();
  const response = await f.run('overview-map.json');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { version: 1 });
  assert.equal(response.headers.get('Cache-Control'), 'no-cache');
  const head = await f.run('overview-map.json', { method: 'HEAD' });
  assert.equal(head.headers.get('Content-Length'), '13');
  assert.equal(await head.text(), '');
  const unchanged = await f.run('overview-map.json', { headers: { 'If-None-Match': 'W/"version"' } });
  assert.equal(unchanged.status, 304);
});

test('Pages reads Chinese city paths and recovers immutable files from the previous R2 release', async () => {
  const f = setup();
  const path = legacy.split('/').map(encodeURIComponent).join('/');
  const response = await f.run(path);
  assert.equal(await response.text(), 'exact-geometry');
  assert.match(response.headers.get('Cache-Control') ?? '', /immutable/);
  assert.ok(f.requested.includes(`releases/${previous}/city-data/v1/${legacy}`));
  assert.equal((await f.run('missing.json')).status, 404);
  assert.ok(!f.requested.includes(`releases/${previous}/city-data/v1/missing.json`));
  assert.equal((await f.run('foo%2Fbar.json')).status, 404);
  assert.equal((await f.run(path, { method: 'PUT' })).status, 405);
  const compressed = await f.run(`planner-v1/${encodeURIComponent('北京')}/${'0'.repeat(20)}/stops/1/2.gz`);
  assert.equal(compressed.headers.get('Content-Type'), 'application/gzip');
  assert.equal(compressed.headers.get('Content-Encoding'), null);
  assert.equal(await compressed.text(), 'compressed-pack');
});

test('R2 activation happens only after the complete release has uploaded', t => {
  const root = mkdtempSync(join(tmpdir(), 'busline-r2-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const output = join(root, 'city-data/v1');
  mkdirSync(join(output, 'planner-v1'), { recursive: true });
  for (const path of ['overview-map.json', 'transit-map.json', 'planner-v1/index.json']) writeFileSync(join(output, path), '{}');
  writeFileSync(join(output, 'publication.json'), JSON.stringify({ commit: 'a'.repeat(40), cities: 1 }));
  const env = { CITY_R2_BUCKET: 'example-bucket', CLOUDFLARE_ACCOUNT_ID: 'b'.repeat(32), AWS_ACCESS_KEY_ID: 'fixture-id',
    AWS_SECRET_ACCESS_KEY: 'fixture-key', CITY_STATIC_OUTPUT_DIR: root, CITY_R2_RELEASE_LABEL: '1' };
  const order: string[] = [];
  let failSync = true;
  let complete = false;
  let active = previous;
  const marker = `s3://example-bucket/releases/${release}/_complete.json`;
  const aws = ((_executable: string, args: string[]) => {
    const command = args[5];
    if (command === 'sync') {
      order.push(command);
      assert.ok(args.includes(`s3://example-bucket/releases/${release}/city-data/v1/`));
      assert.ok(!args.includes('--delete'));
      if (failSync) throw new Error('upload interrupted');
    } else if (args[6] === 's3://example-bucket/active.json') {
      order.push('read');
      return JSON.stringify({ release: active });
    } else if (args[6] === marker) {
      order.push('check-marker');
      if (!complete) throw Object.assign(new Error('missing marker'), { stderr: '(404)' });
      return JSON.stringify({ release });
    } else if (args[7] === marker) {
      order.push('mark-complete');
      assert.deepEqual(JSON.parse(readFileSync(args[6], 'utf8')), { release });
      complete = true;
    } else {
      order.push('activate');
      assert.deepEqual(JSON.parse(readFileSync(args[6], 'utf8')), { release, previous });
      active = release;
    }
    return '';
  }) as typeof execFileSync;
  assert.throws(() => publishCityR2(env, aws), /upload interrupted/);
  assert.deepEqual(order, ['read', 'check-marker', 'sync']);
  failSync = false;
  assert.deepEqual(publishCityR2(env, aws), { release, previous });
  assert.deepEqual(order.splice(0), ['read', 'check-marker', 'sync', 'read', 'check-marker', 'sync', 'mark-complete', 'activate']);
  assert.deepEqual(publishCityR2(env, aws), { release, alreadyActive: true });
  assert.deepEqual(order.splice(0), ['read']);
  active = previous;
  assert.deepEqual(publishCityR2(env, aws), { release, previous });
  assert.deepEqual(order, ['read', 'check-marker', 'activate']);
});
