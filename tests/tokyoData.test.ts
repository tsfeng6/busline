import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { lstat, mkdir, mkdtemp, readFile, readlink, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { reorganizeTokyoData, seedTokyoData } from '../scripts/tokyo-city-data';
import { normalizeCityDataset } from '../src/utils/cityDataset';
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
  const old = join(source, 'city-data', 'v1');
  const live = join(root, 'current', 'city-data', 'v1');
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
