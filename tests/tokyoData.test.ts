import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { lstat, mkdir, mkdtemp, readFile, readlink, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { reorganizeTokyoData, seedTokyoData } from '../scripts/tokyo-city-data';
import { normalizeCityDataset } from '../src/utils/cityDataset';
import { readNodeCityV2Br } from '../src/server/nodeCityV2';
import { isDirectionId } from '../src/utils/buslineIds';
import { publishCityImportBatch, uploadCitySnapshot, type StagedCityUpload } from '../src/utils/cityUploadClient';

function dataset(city: string, longitude: number) {
  return normalizeCityDataset({
    schemaVersion: 1, city, scope: 'city', capturedAt: new Date().toISOString(),
    coverage: 'observed', filtered: false, retrievalComplete: true,
    stops: [{ id: 'a', name: '甲站', address: '', location: { lng: longitude, lat: 23 } }],
    lines: [{ id: 'line', name: '1路', city, path: [[longitude, 23], [longitude + 0.01, 23.01]], via_stops: [] }],
  });
}

test('migrates published data and batch uploads update the independent source and province index', { timeout: 40000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'busline-tokyo-test-'));
  const source = join(dir, 'frontend');
  const root = join(dir, 'data');
  const old = join(source, 'city-data', 'v2');
  const live = join(root, 'current', 'city-data', 'v2');
  const readJson = async (path: string) => JSON.parse(await readFile(path, 'utf8'));
  let child: ReturnType<typeof spawn> | undefined;
  try {
    await mkdir(join(old, '台湾数据1'), { recursive: true });
    await writeFile(join(old, '台湾数据1', 'latest.json'), JSON.stringify(dataset('台湾数据1', 121)));
    await writeFile(join(old, 'publication.json'), JSON.stringify({ cities: 1, commit: 'old' }));
    await writeFile(join(old, 'overview-map.json'), JSON.stringify({ cities: [{ city: '台湾数据1' }] }));
    await seedTokyoData(root, source);
    const provinces = await readJson(join(live, 'provinces', 'index.json'));
    assert.equal(provinces.provinces[0].name, '台湾省');
    const taiwan = await readJson(join(live, 'provinces', decodeURIComponent(provinces.provinces[0].index)));
    assert.equal(taiwan.datasets[0].name, '台湾数据1');
    const physicalTaiwan = join(live, 'provinces', '台湾省', '台湾数据1');
    assert.ok((await lstat(physicalTaiwan)).isDirectory());
    assert.equal(await readlink(join(live, '台湾数据1')), 'provinces/台湾省/台湾数据1');
    assert.equal(decodeURIComponent(taiwan.datasets[0].latest), '台湾省/台湾数据1/latest.json');
    await reorganizeTokyoData(root);
    assert.deepEqual(await readJson(join(physicalTaiwan, 'latest.json')), await readJson(join(old, '台湾数据1', 'latest.json')));

    const origin = 'https://busline.cc';
    const key = 'fixture-upload-key';
    child = spawn(process.execPath, ['--import', 'tsx', 'scripts/tokyo-upload-server.ts'], {
      env: { ...process.env, BUSLINE_DATA_ROOT: root, BUSLINE_UPLOAD_PORT: '0', CITY_FILE_UPLOAD_KEY: key,
        CALLBACK_SECRET: 'a'.repeat(64), RATE_LIMIT_SALT: 'b'.repeat(64),
        GITHUB_WORKFLOW_REF: 'tsfeng6/busline/.github/workflows/test-city-bvpk.yml@refs/pull/20/merge' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let logs = '';
    child.stderr!.on('data', bytes => { logs += bytes.toString(); });
    const output = await Promise.race([once(child.stdout!, 'data').then(([bytes]) => String(bytes)),
      once(child, 'exit').then(() => { throw Error(logs || 'Upload server stopped'); })]);
    const port = /listening on (\d+)/.exec(output)?.[1];
    assert.ok(port, output);
    const base = `http://127.0.0.1:${port}`;
    const transport: typeof fetch = (input, init) => fetch(input, { ...init, headers: { ...init?.headers, Origin: origin } });
    const staged = await Promise.all([
      dataset('广州市', 113), dataset('海南诸县', 110),
    ].map(async city => {
      let upload: StagedCityUpload | undefined;
      await uploadCitySnapshot(base, city, undefined, transport, { key }, {
        signal: new AbortController().signal, onWaiting() {}, onStaged: value => { upload = value; },
      });
      assert.ok(upload);
      return upload;
    }));
    const jobs = await publishCityImportBatch(base, staged, transport);
    const deadline = Date.now() + 25000;
    let states;
    do {
      if (Date.now() >= deadline) throw Error(`Publication timed out: ${JSON.stringify(states)} ${logs}`);
      await delay(250);
      states = await Promise.all(jobs.map(job => fetch(`${base}/jobs/${job.id}`).then(response => response.json())));
      assert.ok(!states.some(job => job.state === 'failed'), JSON.stringify(states) + logs);
    } while (!states.every(job => job.state === 'completed'));
    assert.equal((await readJson(join(live, 'publication.json'))).cities, 3);
    assert.equal((await readJson(join(live, 'provinces', '海南省.json'))).datasets[0].name, '海南诸县');
    const guangzhou = (await readJson(join(live, 'provinces', '广东省.json'))).datasets[0];
    assert.equal(guangzhou.name, '广州市');
    assert.equal(await readlink(join(live, guangzhou.id)), 'provinces/广东省/广州');
    assert.deepEqual(await readJson(join(live, 'provinces', decodeURIComponent(guangzhou.latest))),
      await readJson(join(live, guangzhou.id, 'latest.json')));
    assert.ok((await readJson(join(live, 'planner-v1', 'index.json'))).cities);
    assert.equal((await readJson(join(old, 'publication.json'))).cities, 1);
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) {
      child.kill();
      await once(child, 'exit');
    }
    await rm(dir, { recursive: true, force: true });
  }
});

test('approved directions publish once through the Tokyo BVPK pipeline and retry safely', { timeout: 40000 }, async () => {
  const { createRouteEditApi } = await import('../src/server/routeEditApi');
  const { backfillContributionSnapshots, drainRoutePublications } = await import('../scripts/publish-route-edits');
  const { verifyContributionFile, visitContributionChain } = await import('../scripts/city-contributions');
  const { contributionVersion } = await import('../src/utils/contributionAgreement');
  const { readNodeCityBvpkPart } = await import('../scripts/city-bvpk-files');
  const { resolveCityStorage } = await import('../src/utils/cityBvpk');
  const { randomUUID } = await import('node:crypto');
  const { default: express } = await import('express');
  const dir = await mkdtemp(join(tmpdir(), 'busline-review-publish-'));
  const root = join(dir, 'data');
  const source = join(dir, 'frontend');
  const origin = 'https://busline.cc';
  const ids = { author: randomUUID(), owner: randomUUID() };
  const app = express();
  const key = 'fixture-admin-key';
  let cookie = '';
  let server: ReturnType<typeof app.listen> | undefined;
  try {
    const original = dataset('广州市', 113);
    const last = { id: 'z', name: '乙站', location: { lng: 113.01, lat: 23.01 }, address: '1路' };
    original.lines[0].via_stops = [original.stops[0], last];
    original.stops.push(last);
    const initial = join(source, 'city-data', 'v2');
    await mkdir(join(initial, '广州'), { recursive: true });
    await writeFile(join(initial, '广州', 'latest.json'), JSON.stringify(original));
    await writeFile(join(initial, 'publication.json'), JSON.stringify({ cities: 1, commit: 'initial' }));
    await writeFile(join(initial, 'overview-map.json'), JSON.stringify({ cities: [{ city: '广州市' }] }));
    await seedTokyoData(root, source);
    app.use('/route-editor', createRouteEditApi(root, {
      ROUTE_ADMIN_OWNERS: ids.owner, ROUTE_ADMIN_KEY: key, ROUTE_ADMIN_SESSION_SECRET: 'c'.repeat(64),
    }, async req => {
      const role = req.get('x-test-role') === 'owner' ? 'owner' : 'author';
      return { id: ids[role], nickname: role };
    }));
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const port = address.port;
    async function api(path: string, body?: unknown, subject = 'author', method = body === undefined ? 'GET' : 'POST') {
      const response = await fetch(`http://127.0.0.1:${port}/route-editor${path}`, {
        method, headers: { Origin: origin, 'Content-Type': 'application/json', 'x-test-role': subject, Cookie: subject === 'owner' ? cookie : '' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const result = await response.json();
      assert.ok(response.ok, JSON.stringify(result));
      return { result, response };
    }
    const session = await api('/admin/session', { key }, 'owner');
    cookie = session.response.headers.get('set-cookie')!.split(';')[0];
    const create = async (line: typeof original.lines[number], target?: string) => {
      const { result } = await api('/orders', { city: '广州', mode: 'mixed' });
      const path = '/orders/' + result.id;
      await api(path + '/items', { items: [{ id: randomUUID(), line, target, roadVerified: Boolean(target), reason: '公告' }] }, 'author', 'PUT');
      await api(path + '/submit', {
        contribution: { accepted: true, version: contributionVersion, source: 'operator', sourceNote: 'Private evidence reference' },
      });
      return result.id as string;
    };
    const { result: { target } } = await api('/line?city=广州&id=line&name=1路');
    const modified = await create({ ...original.lines[0], stime: '06:30' }, target);
    const conflict = await create({ ...original.lines[0], stime: '06:45' }, target);
    const added = await create({ ...original.lines[0], id: 'new-route', name: '11路', serviceCalendar: { mode: 'fixed', plans: [
      { day: { kind: 'range', from: 1, through: 5 }, departures: ['18:00', '7:05', '18:00'] },
      { day: { kind: 'holiday' }, departures: ['09:00'] },
    ] } });
    // The later edit supersedes the earlier pending one; only the latest pending edit needs review.
    await api('/orders/review', { ids: [conflict, added] }, 'owner');
    await assert.rejects(drainRoutePublications(root, undefined, async () => { throw Error('Publishing interrupted'); }), /Publishing interrupted/);
    const live = join(root, 'current', 'city-data', 'v2', '广州');
    assert.deepEqual(JSON.parse(await readFile(join(live, 'latest.json'), 'utf8')), JSON.parse(JSON.stringify(original)));
    await drainRoutePublications(root);
    await drainRoutePublications(root);
    const manifest = JSON.parse(await readFile(join(live, 'latest.json'), 'utf8'));
    const city = await resolveCityStorage(manifest, async name => JSON.parse(await readFile(join(live, name), 'utf8')),
      part => readNodeCityBvpkPart(part, name => readFile(join(live, name))),
      { readV2Br: m => readNodeCityV2Br(m, name => readFile(join(live, name))) });
    assert.equal(city.lines.length, 2);
    city.lines.sort((a: { name: string }, b: { name: string }) => Number(a.name === '11路') - Number(b.name === '11路'));
    const redrawnId = city.lines[0].id;
    const newRouteId = city.lines[1].id;
    assert.ok(isDirectionId(redrawnId));
    assert.ok(isDirectionId(newRouteId));
    assert.equal(city.lines[0].communityAdded, true);
    assert.ok(['06:30','06:45'].includes(city.lines[0].stime ?? ''));
    assert.equal(city.lines[1].communityAdded, true);
    const fixed = { mode: 'fixed', plans: [
      { day: { kind: 'range', from: 1, through: 5 }, departures: ['07:05', '18:00'] },
      { day: { kind: 'holiday' }, departures: ['09:00'] },
    ] };
    assert.deepEqual(city.lines[1].serviceCalendar, fixed);
    assert.equal(city.lines[1].departures, undefined);
    assert.equal(city.lines[1].stime, undefined);
    assert.equal(city.lines[1].etime, undefined);
    const { result: departureDirections } = await api('/search/directions?city=广州&name=11路');
    assert.equal(departureDirections.directions[0].fixedSchedule, true);
    const { result: departureDetails } = await api(`/search/line?city=广州&id=${encodeURIComponent(newRouteId)}&name=11路`);
    assert.equal(departureDirections.directions[0].datedSchedule, true);
    assert.deepEqual(departureDetails.line.serviceCalendar, fixed);

    assert.ok(city.lines.every((line: { creatorNickname?: string }) => !line.creatorNickname));
    const ledgerBytes = await readFile(join(live, manifest.contributions.path));
    const readEvents = async (pointer: typeof manifest) => {
      const events: ReturnType<typeof verifyContributionFile>['events'] = [];
      await visitContributionChain(pointer, async reference => {
        const bytes = await readFile(join(live, reference.path));
        events.push(...JSON.parse(bytes.toString()).events);
        return bytes;
      });
      return events;
    };
    const events = await readEvents(manifest);
    assert.deepEqual(events.map(event => [event.directionId, event.operation]).sort(), [
      [redrawnId, 'new'], [redrawnId, 'new'], [newRouteId, 'new'],
    ].sort());
    assert.equal(new Set(events.map(event => event.id)).size, 3);
    assert.ok(events.every(event => event.contributor === 'author' && event.source === 'operator'
      && event.agreementVersion === contributionVersion));
    assert.ok(!ledgerBytes.includes(ids.author) && !ledgerBytes.includes('Private evidence reference'));
    assert.throws(() => verifyContributionFile(manifest, Buffer.concat([ledgerBytes, Buffer.from(' ')])), /摘要/);
    assert.throws(() => verifyContributionFile({
      ...manifest, snapshotId: 'tampered',
    }, ledgerBytes), /签名/);
    assert.equal(await backfillContributionSnapshots(root), 0, 'an already signed snapshot stays immutable');

    const { result: { orders } } = await api('/orders');
    assert.equal(orders.filter((order: { state: string }) => order.state === 'published').length, 3);
    assert.equal(orders.filter((order: { state: string }) => order.state === 'merged').length, 0);
    assert.equal(orders.filter((order: { state: string }) => order.state === 'conflict').length, 0);
    const frequency = { mode: 'frequency', plans: [
      { day: { kind: 'weekday', day: 1 }, first: '06:30', last: '22:00' },
      { day: { kind: 'nonWorkday' }, first: '07:00', last: '21:00' },
    ] } as const;
    const sameNumber = await create({ ...original.lines[0], id: 'new-direction', name: '1路(甲--新站)',
      serviceCalendar: { mode: frequency.mode, plans: [...frequency.plans] },
    });
    const { result: details } = await api('/orders/' + sameNumber, undefined, 'owner');
    assert.equal(details.items[0].sameName, 1);
    const itemUrl = '/orders/' + sameNumber + '/items/' + details.items[0].item_id;
    const { result: comparison } = await api(itemUrl, undefined, 'owner');
    await api(itemUrl + '/replacement', {
      target: comparison.options[0].target, revision: comparison.revision,
    }, 'owner', 'PUT');
    await api('/orders/review', { ids: [sameNumber] }, 'owner');
    await drainRoutePublications(root);
    const readCity = async () => resolveCityStorage(JSON.parse(await readFile(join(live, 'latest.json'), 'utf8')),
      async name => JSON.parse(await readFile(join(live, name), 'utf8')),
      part => readNodeCityBvpkPart(part, name => readFile(join(live, name))),
      { readV2Br: m => readNodeCityV2Br(m, name => readFile(join(live, name))) });
    const overwritten = await readCity();
    const beforeFailedPublish = structuredClone(overwritten.lines);
    overwritten.lines.sort((a: { id: string }, b: { id: string }) => Number(a.id === newRouteId) - Number(b.id === newRouteId));
    assert.deepEqual(overwritten.lines.map((line: { name: string }) => line.name), ['1路', '11路']);
    assert.equal(overwritten.lines[0].id, redrawnId);
    assert.deepEqual(overwritten.lines[0].serviceCalendar, frequency);
    assert.equal(overwritten.lines[0].stime, undefined);
    const nextManifest = JSON.parse(await readFile(join(live, 'latest.json'), 'utf8'));
    const nextLedger = verifyContributionFile(nextManifest, await readFile(join(live, nextManifest.contributions.path)));
    assert.equal(nextLedger.events.length, 1, 'the next receipt stores only the new contribution');
    assert.equal(nextLedger.events[0].operation, 'modified');
    assert.equal(nextLedger.events[0].directionId, redrawnId);
    assert.equal(nextLedger.previous?.sha256, manifest.contributions.sha256);
    assert.equal((await readEvents(nextManifest)).length, 4);
    assert.equal(nextManifest.contributions.publicKey, manifest.contributions.publicKey);

    const bundle = `throw new Error('must never execute');
      window.MANIFEST={files:[{id:'whole',category:'overlay/bus'}]};
      window.DATA={whole:{name:'88路',line:{x:[113,113.01],y:[23,23.01]},
        points:{x:[113,113.01],y:[23,23.01],text:['甲','乙']}}};`;
    const replace = (subject: string) => fetch(`http://127.0.0.1:${address.port}/route-editor/admin/city-replacement?city=${encodeURIComponent('广州')}&crs=gcj02`, {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/octet-stream', 'x-test-role': subject,
        Cookie: subject === 'owner' ? cookie : '' }, body: bundle,
    });
    assert.equal((await replace('author')).status, 403);
    const replacement = await replace('owner');
    assert.equal(replacement.status, 202);
    const replacementId = (await replacement.json()).id;
    const previous = await readlink(join(root, 'current'));
    const previousData = join(root, previous, 'city-data/v2');
    const overview = JSON.parse(await readFile(join(previousData, 'overview.json'), 'utf8'));
    const unchangedTile = join('tiles/xyz-v1', overview.tiles.keys[0] + '.png');
    const previousTile = await stat(join(previousData, unchangedTile));
    const overrides = join(root, 'province-overrides.json');
    await writeFile(overrides, JSON.stringify({ 广州: '无效省份' }));
    await assert.rejects(drainRoutePublications(root), /Unknown province for 广州/);
    assert.equal(await readlink(join(root, 'current')), previous);
    assert.deepEqual((await readCity()).lines, beforeFailedPublish);
    await rm(overrides);

    const phases: string[] = [];
    await drainRoutePublications(root, undefined, undefined, (phase, cities) => phases.push(phase + ':' + cities.join(',')));
    assert.deepEqual(phases, ['preparing:广州', 'publishing:广州']);
    const refreshed = await readCity();
    assert.deepEqual(refreshed.lines.map((line: { name: string }) => line.name), ['88路']);
    assert.equal((await stat(join(root, 'current/city-data/v2', unchangedTile))).ino, previousTile.ino);
    assert.equal((await stat(join(previousData, unchangedTile))).ino, previousTile.ino);
    assert.equal((await api('/orders/' + replacementId, undefined, 'owner')).result.order.state, 'published');

  } finally {
    if (server) { server.close(); await once(server, 'close'); }
    await rm(dir, { recursive: true, force: true });
  }
});
