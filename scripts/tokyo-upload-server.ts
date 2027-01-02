import { buslineDataRoot } from './scriptRuntime';
import express from 'express';
import { contributionPath, signContributionSnapshot, verifyContributionFile, type SignedContributionManifest } from './city-contributions';
import { cityBvpkManifest } from '../src/utils/cityBvpk';
import { isCityV2BrManifest } from '../src/utils/cityDatasetV2';
import { hasPendingRoutePublications, markRoutePublicationPublished } from './publish-route-edits';
import { createRouteEditApi, type PublicationActivity, type PublicationStatus } from '../src/server/routeEditApi';
import { execFile, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { gatewaySignature, handleAccountGateway, type UploadStore } from '../src/server/accountGateway/handler';
import { prepareCitySnapshot, planCitySnapshot } from '../src/server/cityData';
import { CITY_CHUNK_BYTES } from '../src/utils/cityTransfer';
import { readCityUpload } from './read-city-upload';
import { commitTokyoSnapshot, git, optionalRead } from './tokyo-city-data';

type Upload = { id: string; city: string };
const root = resolve(buslineDataRoot());
const origin = new URL(process.env.BUSLINE_PUBLIC_ORIGIN || 'https://busline.cc').origin;
const env: NodeJS.ProcessEnv = { ...process.env, ALLOWED_ORIGINS: origin === 'https://busline.cc' ? origin + ',https://bus.cnlines.top' : origin };
const storage = join(root, 'uploads');
const queue = join(root, 'queue');
const repo = join(root, 'snapshots');
const paused = join(root, 'publication-paused');

async function atomicWrite(path: string, data: string | Buffer) {
  await mkdir(dirname(path), { recursive: true });
  const temp = `${path}.${randomUUID()}.tmp`;
  try { await writeFile(temp, data, { mode: 0o600 }); await rename(temp, path); }
  finally { await rm(temp, { force: true }); }
}

const store: UploadStore = {
  async get(key, options) {
    const data = await optionalRead(join(storage, key));
    if (!data) return null;
    return options?.type === 'arrayBuffer' ? Uint8Array.from(data).buffer : JSON.parse(data.toString());
  },
  async set(key, value) {
    await atomicWrite(join(storage, key), typeof value === 'string' ? value : Buffer.from(value));
  },
  async delete(key) { await rm(join(storage, key), { force: true }); },
  async list({ prefix }) {
    const files = await readdir(join(storage, prefix)).catch(error => {
      if (error.code === 'ENOENT') return [] as string[];
      throw error;
    });
    return { blobs: files.filter(file => !file.endsWith('.tmp')).map(file => ({ key: prefix + file })) };
  },
};

const dispatch = async (entries: Upload[]) => {
  const id = createHash('sha256').update(entries.map(entry => entry.id).sort().join(',')).digest('hex');
  await atomicWrite(join(queue, `${id}.json`), JSON.stringify(entries));
  return new Response(null, { status: 202 });
};
const internalFetch: typeof fetch = (input, init) =>
  handleAccountGateway(new Request(input, init), env, store, fetch, '', dispatch);
async function report(entry: Upload, state: string, message: string, result?: unknown) {
  const body = JSON.stringify({ ...entry, state, message, result, at: Date.now() });
  const response = await internalFetch(new URL('/jobs/callback', origin), {
    method: 'POST', headers: { 'x-city-signature': gatewaySignature(env.CALLBACK_SECRET!, body) }, body,
  });
  if (!response.ok) throw Error(`Upload status update failed (${response.status})`);
}

function publishInChild() {
  return new Promise<void>((resolve, reject) => {
    const script = fileURLToPath(new URL('./tokyo-city-data.ts', import.meta.url));
    const publisher = execFile(process.execPath, ['--max-old-space-size=1408', '--import', 'tsx', script, 'publish'],
      error => { if (error) reject(error); else resolve(); });
    publisher.stdout?.pipe(process.stdout);
    publisher.stderr?.pipe(process.stderr);
  });
}

type PreparedRouteOrder = { id: string; city: string; mode: string };

function prepareRoutePublicationsInChild() {
  return new Promise<PreparedRouteOrder[]>((resolvePromise, reject) => {
    const script = fileURLToPath(new URL('./publish-route-edits.ts', import.meta.url));
    let prepared: PreparedRouteOrder[] = [];
    const worker = spawn(process.execPath, ['--max-old-space-size=1408', '--import', 'tsx', script, 'prepare', root, repo], {
      env,
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    });
    worker.on('message', (message: any) => {
      if (message?.type === 'progress' && typeof message.phase === 'string' && Array.isArray(message.cities)) {
        setActivity(message.phase, message.cities);
      } else if (message?.type === 'prepared' && Array.isArray(message.orders)) {
        prepared = message.orders;
      }
    });
    worker.on('error', reject);
    worker.on('exit', (code, signal) => {
      if (code === 0) resolvePromise(prepared);
      else reject(Error(`Route publication worker exited (${signal ?? code})`));
    });
  });
}

async function drainRoutePublicationsInChild() {
  if (!hasPendingRoutePublications(root)) return;
  const prepared = await prepareRoutePublicationsInChild();
  if (!prepared.length) return;
  // The prepare worker has now exited and freed all memory; run tile publication alone.
  setActivity('publishing', prepared.map(order => order.city));
  await publishInChild();
  for (const order of prepared) markRoutePublicationPublished(root, order);
}

async function saveBatch(entries: Upload[]) {
  const results: { entry: Upload; result: { promoted: boolean; lineDirections: number; stops: number; snapshotId?: string } }[] = [];
  for (const entry of entries) {
    const job = await store.get(`jobs/${entry.id}.json`);
    if (!job || ['completed', 'retained', 'failed'].includes(job.state)) continue;
    if (job.expires <= Date.now()) continue;
    setActivity('preparing', [entry.city]);
    await report(entry, 'running', '正在校验线路数据。');
    try {
      const data = await readCityUpload(new URL(origin), entry.id, entry.city, env.CALLBACK_SECRET!, internalFetch);
      const prepared = prepareCitySnapshot(data);
      const read = (path: string) => optionalRead(join(repo, path));
      const getJson = async (path: string) => JSON.parse((await read(path))?.toString() ?? 'null');
      const plan = await planCitySnapshot(prepared, getJson, async path => {
        const bytes = await read(path);
        if (!bytes) throw Error('Stored snapshot part missing');
        return bytes;
      });
      if (plan.result.saved) {
        const historyPath = `${prepared.prefix}/history/${prepared.id}.json`;
        const archive = plan.files.find(file => file.path === historyPath);
        const parsedArchive = archive && JSON.parse(String(archive.content));
        const manifest = parsedArchive && (isCityV2BrManifest(parsedArchive) ? parsedArchive : cityBvpkManifest(parsedArchive));
        if (!manifest) throw Error('找不到新上传城市的快照。');
        const ledgerPointer = `${prepared.prefix}/contribution-latest.json`;
        const previous: SignedContributionManifest | null = await getJson(ledgerPointer);
        if (previous) {
          const previousFile = await read(`${prepared.prefix}/${contributionPath(previous.contributions)}`);
          if (!previousFile) throw Error('找不到上一版本的贡献清单。');
          verifyContributionFile(previous, previousFile);
        }
        const { signed, content, receiptPath } = signContributionSnapshot(root, manifest, [], previous?.contributions);
        const pointer = JSON.stringify(signed);
        for (const file of plan.files) if (file.path === historyPath || file.path === `${prepared.prefix}/latest.json`) {
          file.content = pointer;
        }
        if (content) plan.files.push({ path: `${prepared.prefix}/${signed.contributions.path}`, content });
        plan.files.push({ path: `${prepared.prefix}/${receiptPath}`, content: pointer });
        if (plan.result.promoted) plan.files.push({ path: ledgerPointer, content: pointer });
      }
      try { await commitTokyoSnapshot(repo, plan.files); }
      catch (error) {
        // Restore tracked state and remove files from this failed attempt only.
        git(repo, 'reset', '--hard', 'HEAD');
        for (const file of plan.files) {
          if ((await read(file.path)) !== null && !git(repo, 'ls-files', '--', file.path))
            await rm(join(repo, file.path), { force: true });
        }
        throw error;
      }
      const active = await getJson(`${prepared.prefix}/meta.json`);
      results.push({ entry, result: { promoted: plan.result.promoted || plan.result.unchanged
          || (!!plan.result.id && active?.snapshotId === plan.result.id),
        lineDirections: prepared.lineDirections, stops: prepared.stops, snapshotId: plan.result.id } });
    } catch (error) {
      console.error(`Upload ${entry.id} failed`, error);
      await report(entry, 'failed', '无法校验或保存本次上传，请重新提交。');
    }
  }
  if (!results.length) return;
  setActivity('publishing', results.map(({ entry }) => entry.city));
  for (const { entry } of results) await report(entry, 'running', '线路数据已校验，正在生成瓦片并发布。');
  // Rebuild once for the entire batch. Leave the durable queue in place on publication failure.
  await publishInChild();
  for (const { entry, result } of results) {
    await report(entry, result.promoted ? 'completed' : 'retained',
      result.promoted ? '线路数据已在服务器发布。' : '已处理，本次数据未替换当前版本。', result);
  }
}

let working = false;
let retryAt = 0;
let retryDelay = 60000;
let activity: PublicationActivity | undefined;

function setActivity(phase: PublicationActivity['phase'], cities: string[]) {
  activity = { phase, cities: [...new Set(cities)], startedAt: Date.now() };
}

async function readPublicationStatus(): Promise<PublicationStatus> {
  const isPaused = (await optionalRead(paused)) !== null;
  if (working && activity) return activity;
  if (isPaused) return { phase: 'paused', cities: [] };
  if (retryAt > Date.now()) return { phase: 'retrying', cities: activity?.cities ?? [], retryAt };
  return { phase: working ? 'checking' : 'idle', cities: [] };
}
async function drainQueue() {
  if (working || Date.now() < retryAt) return;
  working = true;
  try {
    if ((await optionalRead(paused)) !== null) return;
    activity = undefined;
    if (editorEnabled) await drainRoutePublicationsInChild();
    activity = undefined;
    for (const item of (await readdir(queue)).filter(file => file.endsWith('.json')).sort()) {
      const path = join(queue, item);
      const entries = JSON.parse((await optionalRead(path))!.toString()) as Upload[];
      await saveBatch(entries);
      // The hosted gateway intentionally cleans in small increments. These
      // are ordinary local files and a completed batch can release them all.
      for (const entry of entries) {
        await rm(join(storage, 'chunks', entry.id), { recursive: true, force: true });
        await store.delete(`sessions/${entry.id}.json`);
      }
      await rm(path);
    }
    retryDelay = 60000;
    activity = undefined;
  } catch (error) {
    retryAt = Date.now() + retryDelay;
    console.error(`Pending Busline publication will retry in ${retryDelay / 1000}s`, error);
    retryDelay = Math.min(15 * 60000, retryDelay * 2);
  } finally { working = false; }
}

if ((env.CALLBACK_SECRET?.length ?? 0) < 32 || (env.RATE_LIMIT_SALT?.length ?? 0) < 16 || !env.CITY_FILE_UPLOAD_KEY)
  throw Error('Set CALLBACK_SECRET, RATE_LIMIT_SALT and CITY_FILE_UPLOAD_KEY before starting');
git(repo, 'rev-parse', 'HEAD');
// The worktree belongs to this service. Recover a write interrupted before
// commit; the committed snapshots and the public data switch are untouched.
git(repo, 'reset', '--hard', 'HEAD');
git(repo, 'clean', '-fd', '--', 'city-data/v2');
await mkdir(queue, { recursive: true, mode: 0o700 });
await mkdir(storage, { recursive: true, mode: 0o700 });

async function triggerSnapshotPublish(city: string) {
  if (working) throw Object.assign(Error('服务器正在发布其他城市，请稍后再试。'), { status: 409 });
  if ((await optionalRead(paused)) !== null) throw Object.assign(Error('当前已暂停发布。'), { status: 409 });
  working = true;
  setActivity('publishing', [city]);
  void publishInChild()
    .catch(error => {
      console.error(`Snapshot restore publish failed for ${city}`, error);
      retryAt = Date.now() + retryDelay;
      retryDelay = Math.min(15 * 60000, retryDelay * 2);
    })
    .finally(() => {
      working = false;
      activity = undefined;
    });
}

const app = express();
app.set('trust proxy', 'loopback');
const editorEnabled = env.ROUTE_EDITOR_ENABLED === 'true';
const redirectUploadsToReview = editorEnabled && env.ROUTE_REVIEW_UPLOADS_REQUIRED === 'true';
if (editorEnabled) app.use('/route-editor', createRouteEditApi(root, env, undefined, undefined, readPublicationStatus, undefined, triggerSnapshotPublish));
app.use(express.raw({ type: () => true, limit: CITY_CHUNK_BYTES }));
app.use(async (req, res, next) => {
  try {
    const path = req.path;
    if (redirectUploadsToReview && (['/imports', '/imports/batch'].includes(path) || /\/(?:complete|stage)$/.test(path))) {
      res.status(409).json({ error: '请登录绘制线路图页面提交审核。' });
      return;
    }
    const routes = /^\/(?:imports(?:\/batch)?|jobs\/[a-f0-9-]{36}|uploads(?:\/[a-f0-9-]{36}(?:\/(?:stage|complete|chunks\/\d+))?)?)$/;
    // The public service only exposes the keyed file-import flow and its job status.
    if (!routes.test(path) || path === '/uploads' || (req.method === 'GET' && path.startsWith('/uploads'))) {
      res.status(404).json({ error: '接口不存在。' });
      return;
    }
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) {
      if (typeof value === 'string') headers.set(name, value);
    }
    if (req.method === 'GET' && path.startsWith('/jobs/') && !headers.has('origin'))
      headers.set('origin', origin);
    const response = await handleAccountGateway(new Request(new URL(req.url, origin), {
      method: req.method, headers, body: req.body?.length ? new Uint8Array(req.body) : undefined,
    }), env, store, fetch, req.ip, dispatch);
    res.status(response.status);
    response.headers.forEach((value, name) => res.setHeader(name, value));
    if (response.body) Readable.fromWeb(response.body as any).pipe(res);
    else res.end();
  } catch (error) { next(error); }
});
const server = app.listen(Number(env.BUSLINE_UPLOAD_PORT || 8471), '127.0.0.1', () => {
  const address = server.address();
  if (address && typeof address !== 'string') console.log(`Busline upload service listening on ${address.port}`);
  setInterval(() => void drainQueue(), 5000);
});
