import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { isBeijingPilotRoute } from '../../utils/beijingRealtime';
import { cityDataKey } from '../../utils/cityDataset';
import {
  CITY_CHUNK_BYTES,
  CITY_RECORD_FORMAT,
  CITY_UPLOAD_FORMAT,
  MAX_CITY_BYTES,
  MAX_PARALLEL_CITY_UPLOADS,
} from '../../utils/cityTransfer';
import { COCOMAP_API_PATHS, isCocomapKey } from '../../utils/cocomap';
import { readBeijingPilot } from './beijingRealtime';
import {
  bodyBytes,
  equal,
  fail,
  gatewaySignature,
  hash,
  jsonBody,
  serial,
  uuid,
  type Env,
  type JsonResponder,
  type UploadStore,
} from './httpHelpers';

type Session = {
  id: string;
  city: string;
  bytes: number;
  parts: number;
  sha256: string;
  format: string;
  fileImport?: boolean;
  source?: string;
  createdAt?: number;
  tokenHash: string;
  expires: number;
};

const terminal = new Set(['completed', 'retained', 'failed']);
const maxOutstandingUploads = MAX_PARALLEL_CITY_UPLOADS * 2;

const allowedCocomapParams = new Set([
  'keywords',
  'city',
  'citylimit',
  'offset',
  'page',
  'extensions',
  'location',
  'types',
  'radius',
  'polygon',
  'subdistrict',
  'origin',
  'destination',
]);

export interface ProxyAndImportContext {
  request: Request;
  path: string;
  origin: string;
  allowed: string[];
  env: Env;
  store: UploadStore;
  transport: typeof fetch;
  clientIp: string;
  json: JsonResponder;
  localDispatch?: (entries: { id: string; city: string }[]) => Promise<Response>;
}

export async function handleProxyRoutes(ctx: ProxyAndImportContext): Promise<Response | null> {
  const { request, path, origin, allowed, env, store, transport, clientIp, json } = ctx;

  if (path === '/transit/realtime/beijing') {
    if (request.method !== 'GET') return json({ state: 'unavailable' }, 405);
    const route = new URL(request.url).searchParams.get('routeId') ?? '';
    if (!isBeijingPilotRoute(route)) return json({ state: 'unavailable' }, 404);
    return json(
      await readBeijingPilot(route, env.BEIJING_REALTIME_FEED_URL, env.BEIJING_REALTIME_FEED_TOKEN ?? '', transport),
    );
  }

  if (path === '/amap/cocomap') {
    if (request.method !== 'POST') return json({ info: 'COCOMAP_INVALID_REQUEST' }, 405);
    if (!allowed.includes(origin)) return json({ info: 'COCOMAP_FORBIDDEN' }, 403);
    const key = (request.headers.get('Authorization') ?? '').match(/^Bearer (.+)$/i)?.[1] ?? '';
    if (!isCocomapKey(key)) return json({ info: 'COCOMAP_INVALID_KEY' }, 401);
    const input = await jsonBody(request, 4096);
    const endpoint = COCOMAP_API_PATHS.find(candidate => candidate === input?.path);
    if (!endpoint || !input.params || typeof input.params !== 'object' || Array.isArray(input.params)) {
      return json({ info: 'COCOMAP_INVALID_REQUEST' }, 400);
    }
    if (
      env.DISABLE_ONLINE_TRANSIT_SEARCH === 'true'
      && endpoint !== '/v3/geocode/regeo'
      && endpoint !== '/v3/direction/walking'
    ) {
      return json({ info: 'COCOMAP_FORBIDDEN' }, 403);
    }
    const upstream = new URL(endpoint, 'https://map.culture09.xyz');
    for (const [name, value] of Object.entries(input.params)) {
      if (!allowedCocomapParams.has(name) || typeof value !== 'string' || value.length > 1024) {
        return json({ info: 'COCOMAP_INVALID_REQUEST' }, 400);
      }
      upstream.searchParams.set(name, value);
    }
    try {
      const response = await transport(upstream, {
        redirect: 'error',
        signal: AbortSignal.timeout(7000),
        headers: { Authorization: 'Bearer ' + key.trim(), 'X-Cocomap-Provider': 'amap' },
      });
      if (response.status === 401 || response.status === 403) return json({ info: 'COCOMAP_INVALID_KEY' }, 401);
      if (response.status === 402) return json({ info: 'COCOMAP_OVER_LIMIT' }, 429);
      if (response.status === 429) return json({ info: 'COCOMAP_QPS' }, 429);
      const result = await response.json();
      if (response.ok && result?.ok === true && typeof result.data === 'object' && result.data !== null) {
        return json(result.data);
      }
    } catch {
      // Avoid reporting transport errors that could contain request details.
    }
    return json({ info: 'COCOMAP_UNAVAILABLE' }, 502);
  }

  if (path === '/admin/verify') {
    if (request.method !== 'POST') throw fail(405, '管理员验证只接受 POST 请求。');
    if (!env.ADMIN_PASSWORD || !env.ADMIN_SESSION_SECRET) throw fail(503, '管理员服务尚未配置。');
    const get = (key: string) => store.get(key, { type: 'json', consistency: 'strong' });
    const put = (key: string, value: unknown) => store.set(key, JSON.stringify(value));
    const ip = clientIp || request.headers.get('X-Forwarded-For') || 'unknown';
    const attemptKey = `admin-login/${gatewaySignature(env.ADMIN_SESSION_SECRET, ip).slice(0, 40)}.json`;
    const previous = await get(attemptKey);
    const now = Date.now();
    const windowMs = 15 * 60_000;
    const attempt = previous && previous.resetAt > now ? previous : { count: 0, resetAt: now + windowMs };
    if (attempt.count >= 5) throw fail(429, '尝试次数过多，请 15 分钟后再试。');
    const input = await jsonBody(request, 512);
    const password = typeof input.password === 'string' ? input.password : '';
    if (!equal(password, env.ADMIN_PASSWORD)) {
      await put(attemptKey, { ...attempt, count: attempt.count + 1 });
      throw fail(401, '管理员密钥不正确。');
    }
    await store.delete(attemptKey);
    const payload = Buffer.from(JSON.stringify({ issuedAt: now })).toString('base64url');
    const sessionToken = `${payload}.${createHmac('sha256', env.ADMIN_SESSION_SECRET || '').update(payload).digest('base64url')}`;
    return json({ success: true, sessionToken, expiresIn: 6 * 60 * 60_000 });
  }

  return null;
}

export async function handleUploadAndImportRoutes(ctx: ProxyAndImportContext): Promise<Response> {
  const { request, path, origin, allowed, env, store, transport, clientIp, json, localDispatch } = ctx;
  const destination = localDispatch ? '服务器' : 'GitHub';
  const get = async (key: string) => store.get(key, { type: 'json', consistency: 'strong' });
  const put = (key: string, value: unknown) => store.set(key, JSON.stringify(value));
  const sessionKey = (id: string) => `sessions/${id}.json`;
  const jobKey = (id: string) => `jobs/${id}.json`;

  // Bounded cleanup makes progress across requests without loading large objects into memory.
  const cleanup = async (id: string) => {
    const chunks = await store.list({ prefix: `chunks/${id}/`, consistency: 'strong' });
    for (let i = 0; i < Math.min(chunks.blobs.length, 64); i += 8) {
      await Promise.all(chunks.blobs.slice(i, i + 8).map(item => store.delete(item.key)));
    }
    if (chunks.blobs.length <= 64) await store.delete(sessionKey(id));
  };

  const gc = async () => {
    const entries = await store.list({ prefix: 'sessions/', consistency: 'strong' });
    let receiving = 0;
    let pendingSave = 0;
    let reserved = 0;
    let swept = 0;
    for (let offset = 0; offset < entries.blobs.length; offset += 8) {
      const sessions = await Promise.all(entries.blobs.slice(offset, offset + 8).map(async item => {
        const session: Session | null = await get(item.key);
        if (!session) return null;
        if (session.expires <= Date.now()) return { session, expired: true, pending: false };
        const job = await get(jobKey(session.id));
        return { session, expired: terminal.has(job?.state), pending: job?.submitted || job?.staged };
      }));
      for (const entry of sessions) {
        if (!entry) continue;
        if (entry.expired) {
          if (swept++ < 2) await cleanup(entry.session.id);
          continue;
        }
        if (entry.pending) pendingSave++;
        else receiving++;
        reserved += entry.session.bytes;
      }
    }
    return { receiving, pendingSave, reserved };
  };

  if (
    (!localDispatch && !env.GITHUB_DISPATCH_TOKEN)
    || (env.CALLBACK_SECRET?.length || 0) < 32
    || (env.RATE_LIMIT_SALT?.length || 0) < 16
  ) {
    throw fail(503, '上传入口尚未配置完成。');
  }
  const repo = env.GITHUB_REPO || 'tsfeng6/busline';
  const ref = env.GITHUB_WORKFLOW_REF || 'main';
  if (!localDispatch && (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !/^[-\w/]+$/.test(ref))) {
    throw fail(503, '仓库配置无效。');
  }

  if (path === '/jobs/callback' && request.method === 'POST') {
    const raw = new TextDecoder().decode(await bodyBytes(request, 8192));
    if (!equal(gatewaySignature(env.CALLBACK_SECRET!, raw), request.headers.get('x-city-signature') || '')) {
      throw fail(401, '回调认证失败。');
    }
    let input: any;
    try {
      input = JSON.parse(raw);
    } catch {
      throw fail(400, '请求格式无效。');
    }
    if (
      !uuid.test(input.id || '')
      || !Number.isFinite(input.at)
      || Math.abs(Date.now() - input.at) > 300000
      || !['running', 'completed', 'retained', 'failed'].includes(input.state)
    ) {
      throw fail(400, '回调参数无效。');
    }
    return await serial(input.id, async () => {
      const job = await get(jobKey(input.id));
      if (!job || cityDataKey(job.city) !== cityDataKey(input.city) || job.expires <= Date.now()) {
        throw fail(409, '任务已失效。');
      }
      if (terminal.has(job.state)) {
        return json({ accepted: job.state === input.state }, job.state === input.state ? 200 : 409);
      }
      const result = input.result
        ? {
          promoted: input.result.promoted === true,
          lineDirections: Number(input.result.lineDirections) || 0,
          stops: Number(input.result.stops) || 0,
          snapshotId: String(input.result.snapshotId || '').slice(0, 100),
        }
        : undefined;
      await put(jobKey(input.id), {
        ...job,
        state: input.state,
        message: String(input.message || '正在保存。').slice(0, 200),
        result,
        updatedAt: Date.now(),
      });
      if (terminal.has(input.state)) {
        try {
          await cleanup(input.id);
        } catch {
          /* A later sweep retries cleanup; never fail a saved result. */
        }
      }
      return json({ accepted: true });
    });
  }

  const match = /^\/uploads\/([^/]+)(?:\/(complete|stage|chunks\/(\d+)))?$/.exec(path);
  // Actions authenticate downloads with a short-lived HMAC, independently of browser Origin.
  if (match && request.method === 'GET') {
    const [, id, , index] = match;
    const at = Number(request.headers.get('x-city-timestamp'));
    if (
      !uuid.test(id)
      || !Number.isFinite(at)
      || Math.abs(Date.now() - at) > 300000
      || !equal(
        gatewaySignature(env.CALLBACK_SECRET!, `${id}:${index === undefined ? 'manifest' : index}:${at}`),
        request.headers.get('x-city-signature') || '',
      )
    ) {
      throw fail(401, '下载认证失败。');
    }
    const session: Session | null = await get(sessionKey(id));
    const job = await get(jobKey(id));
    if (!session || session.expires <= Date.now() || !job || !['queued', 'running'].includes(job.state) || !job.submitted) {
      throw fail(409, '上传未完成或已过期。');
    }
    if (index === undefined) {
      return json({
        id,
        city: session.city,
        bytes: session.bytes,
        parts: session.parts,
        sha256: session.sha256,
        format: session.format,
        fileImport: session.fileImport === true,
        source: session.source,
        createdAt: session.createdAt,
      });
    }
    const number = Number(index);
    if (!Number.isInteger(number) || number < 0 || number >= session.parts) throw fail(400, '片段编号无效。');
    const part = await store.get(`chunks/${id}/${number}`, { type: 'arrayBuffer', consistency: 'strong' });
    if (!part) throw fail(404, '片段不存在。');
    return new Response(part, {
      headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' },
    });
  }

  if (!allowed.includes(origin)) throw fail(403, '此来源不允许访问上传入口。');

  if (request.method === 'POST' && path === '/imports/batch') {
    const input = await jsonBody(request, 8192);
    const uploads: { id: string; token: string }[] = input?.uploads;
    if (
      !Array.isArray(uploads)
      || !uploads.length
      || uploads.length > MAX_PARALLEL_CITY_UPLOADS
      || uploads.some(item => !item || !uuid.test(item.id || '') || typeof item.token !== 'string' || !/^[a-f0-9]{64}$/.test(item.token))
      || new Set(uploads.map(item => item.id)).size !== uploads.length
    ) {
      throw fail(400, '批量提交信息无效。');
    }
    const ordered = [...uploads].sort((a, b) => a.id.localeCompare(b.id));
    return await serial('import-batch', async () => {
      const jobs = await Promise.all(ordered.map(async ({ id, token }) => {
        const session: Session | null = await get(sessionKey(id));
        const job = await get(jobKey(id));
        // Keep the token hash with the job so a completed response can be recovered after session cleanup.
        if (!job || !equal(hash(token), job.batchTokenHash || session?.tokenHash || '')) {
          throw fail(401, '上传认证失败。');
        }
        const dispatched = job.submitted && job.batch && (job.state !== 'queued' || await get(`import-batches/${job.batch}.json`));
        if (!dispatched && (!session?.fileImport || session.expires <= Date.now() || !job.staged || terminal.has(job.state))) {
          throw fail(409, '此批次含有失效或已提交的上传，请重新选择。');
        }
        return { id, token, city: job.city as string, dispatched: !!dispatched };
      }));
      if (new Set(jobs.map(job => cityDataKey(job.city))).size !== jobs.length) {
        throw fail(400, '同一批次不能重复提交同一个城市。');
      }
      const pending = jobs.filter(job => !job.dispatched);
      if (pending.length) {
        const entries = pending.map(job => ({ id: job.id, city: job.city }));
        const batch = hash(entries.map(item => item.id).join(','));
        const marker = `import-batches/${batch}.json`;
        const releaseClaims = () => Promise.all(pending.map(({ id }) => serial(id, async () => {
          const job = await get(jobKey(id));
          if (job?.batch !== batch || job.state !== 'queued') return;
          await put(jobKey(id), {
            ...job,
            submitted: false,
            batch: undefined,
            message: '等待重新提交此批次。',
            updatedAt: Date.now(),
          });
        })));
        const claims = await Promise.allSettled(pending.map(({ id, token }) =>
          serial(id, async () => {
            const job = await get(jobKey(id));
            if (!job?.staged || terminal.has(job.state)) throw fail(409, '上传已失效。');
            if (job.batch === batch && job.submitted) return;
            if (job.state !== 'queued') throw fail(409, '上传已提交。');
            await put(jobKey(id), {
              ...job,
              batch,
              batchTokenHash: hash(token),
              submitted: true,
              message: `上传完成，等待批量校验并保存到 ${destination}。`,
              updatedAt: Date.now(),
            });
          }),
        ));
        const failedClaim = claims.find(claim => claim.status === 'rejected');
        if (failedClaim?.status === 'rejected') {
          await releaseClaims();
          throw failedClaim.reason;
        }
        const [first] = entries;
        const response = await (
          localDispatch
            ? localDispatch(entries)
            : transport(`https://api.github.com/repos/${repo}/actions/workflows/update-city-data.yml/dispatches`, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${env.GITHUB_DISPATCH_TOKEN}`,
                Accept: 'application/vnd.github+json',
                'User-Agent': 'Busline-Tokyo-Gateway',
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                ref,
                inputs: { city: first.city, request_id: first.id, uploaded: true, batch: JSON.stringify(entries) },
              }),
              signal: AbortSignal.timeout(15000),
            })
        ).catch(() => null);
        if (response && !response.ok && response.status < 500) await releaseClaims();
        if (!response?.ok) throw fail(502, `未能确认 ${destination} 批量任务，请重试此批次。`);
        await put(marker, { at: Date.now() });
      }
      return json({
        jobs: jobs.map(job => ({
          id: job.id,
          city: job.city,
          state: 'queued',
          message: `已提交，等待批量校验并保存到 ${destination}。`,
        })),
      }, 202);
    });
  }

  if (request.method === 'GET' && /^\/jobs\/[^/]+$/.test(path)) {
    const id = path.split('/')[2];
    if (!uuid.test(id)) throw fail(400, '任务编号无效。');
    const job = await get(jobKey(id));
    if (!job) throw fail(404, '任务不存在。');
    if (!terminal.has(job.state) && job.expires <= Date.now()) {
      job.state = 'failed';
      job.message = '保存任务已超时，请重新提交。';
      await put(jobKey(id), job);
    }
    return json({
      id: job.id,
      city: job.city,
      state: job.state,
      message: job.message,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
      result: job.result,
    });
  }

  if ((path === '/uploads' || path === '/imports') && request.method === 'POST') {
    const fileImport = path === '/imports';
    const input = await jsonBody(request, fileImport ? 4096 : 1024);
    let cityKey: string;
    try {
      cityKey = cityDataKey(input.city);
    } catch {
      throw fail(400, '城市名称无效。');
    }
    const source = fileImport && typeof input.source === 'string' ? input.source.trim() : '';
    if (fileImport && source.length > 200) throw fail(400, '数据来源不能超过 200 个字符。');
    const size = input.bytes;
    const parts = input.parts;
    if (
      !Number.isInteger(size)
      || size < 2
      || size > MAX_CITY_BYTES
      || parts !== Math.ceil(size / CITY_CHUNK_BYTES)
      || !/^[a-f0-9]{64}$/.test(input.sha256 || '')
      || ![CITY_UPLOAD_FORMAT, CITY_RECORD_FORMAT, 'json'].includes(input.format || 'json')
    ) {
      throw fail(400, '上传信息无效或超过1GB（1GiB）。');
    }
    return await serial('create', async () => {
      if (fileImport) {
        if (!env.CITY_FILE_UPLOAD_KEY) throw fail(503, '文件上传密钥尚未配置。');
        const attemptKey = `import-rate/${gatewaySignature(env.RATE_LIMIT_SALT!, clientIp || origin).slice(0, 40)}.json`;
        const now = Date.now();
        const previous = await get(attemptKey);
        const attempts = previous && now - previous.at < 600_000 ? previous : { at: now, count: 0 };
        if (attempts.count >= 6) throw fail(429, '密钥尝试次数过多，请稍后再试。');
        if (typeof input.key !== 'string' || !equal(hash(input.key), hash(env.CITY_FILE_UPLOAD_KEY))) {
          await put(attemptKey, { at: attempts.at, count: attempts.count + 1 });
          throw fail(401, '文件上传密钥不正确。');
        }
        if (attempts.count) await store.delete(attemptKey);
      }
      const requestedId = fileImport ? input.uploadId : undefined;
      const requestedToken = fileImport ? input.uploadToken : undefined;
      if (
        (requestedId !== undefined || requestedToken !== undefined)
        && (typeof requestedId !== 'string' || !uuid.test(requestedId)
          || typeof requestedToken !== 'string' || !/^[a-f0-9]{64}$/.test(requestedToken))
      ) {
        throw fail(400, '上传凭据格式无效。');
      }
      const format = input.format || 'json';
      const createJob = (session: Session) => put(jobKey(session.id), {
        id: session.id,
        city: session.city,
        state: 'queued',
        message: fileImport ? '正在接收导入线路。' : '正在接收本地检索结果。',
        createdAt: session.createdAt,
        updatedAt: session.createdAt,
        expires: session.expires,
        submitted: false,
      });
      if (requestedId) {
        const existing: Session | null = await get(sessionKey(requestedId));
        if (existing) {
          if (!equal(hash(requestedToken), existing.tokenHash)) throw fail(401, '上传认证失败。');
          if (
            existing.expires <= Date.now()
            || !existing.fileImport
            || existing.city !== input.city
            || existing.sha256 !== input.sha256
            || existing.bytes !== size
            || existing.format !== format
            || (existing.source ?? '') !== source
          ) {
            throw fail(409, '原上传任务已失效或数据已变化。');
          }
          if (!await get(jobKey(existing.id))) await createJob(existing);
          return json({ id: existing.id, token: requestedToken, chunkSize: CITY_CHUNK_BYTES });
        }
        if (await get(jobKey(requestedId))) throw fail(409, '原上传任务已结束，请重新提交。');
      }
      const { receiving, pendingSave, reserved } = await gc();
      if (
        receiving >= MAX_PARALLEL_CITY_UPLOADS
        || receiving + pendingSave >= maxOutstandingUploads
        || reserved + size > MAX_CITY_BYTES * 1.5
      ) {
        return json({ error: '上传任务繁忙，请稍后重试。', code: 'upload_capacity', retryAfterSeconds: 10 }, 429);
      }
      let rateKey: string | undefined;
      if (clientIp) {
        const identity = fileImport ? JSON.stringify([clientIp, cityKey]) : clientIp;
        rateKey = `rate/${gatewaySignature(env.RATE_LIMIT_SALT!, identity).slice(0, 40)}.json`;
        const last = await get(rateKey);
        if (last && Date.now() - last.at < 60000) {
          throw fail(429, fileImport ? '同一城市提交过于频繁，请稍后重试。' : '提交过于频繁，请稍后重试。');
        }
      }
      const id = requestedId || randomUUID();
      const token = requestedToken || randomBytes(32).toString('hex');
      const now = Date.now();
      const expires = now + 2 * 3600000;
      const session: Session = {
        id,
        city: input.city,
        bytes: size,
        parts,
        sha256: input.sha256,
        format,
        fileImport,
        source: source || undefined,
        createdAt: now,
        tokenHash: hash(token),
        expires,
      };
      await put(sessionKey(id), session);
      if (rateKey) await put(rateKey, { at: now });
      await createJob(session);
      return json({ id, token, chunkSize: CITY_CHUNK_BYTES });
    });
  }

  if (!match || !uuid.test(match[1])) throw fail(404, '没有这个上传接口。');
  const [, id, action, index] = match;
  const session: Session | null = await get(sessionKey(id));
  if (!session || session.expires <= Date.now()) throw fail(409, '上传任务已过期。');
  if (!equal(hash(request.headers.get('x-city-upload-token') || ''), session.tokenHash)) {
    throw fail(401, '上传认证失败。');
  }

  if (request.method === 'PUT' && index !== undefined) {
    const job = await get(jobKey(id));
    if (job.submitted || job.staged || terminal.has(job.state)) throw fail(409, '结果已提交保存。');
    const number = Number(index);
    if (!Number.isInteger(number) || number < 0 || number >= session.parts) throw fail(400, '片段编号无效。');
    const bytes = await bodyBytes(request, CITY_CHUNK_BYTES);
    const expectedLength = number === session.parts - 1
      ? session.bytes - number * CITY_CHUNK_BYTES
      : CITY_CHUNK_BYTES;
    if (bytes.length !== expectedLength) throw fail(400, '片段长度不符。');
    await store.set(`chunks/${id}/${number}`, bytes.buffer);
    return json({ received: number });
  }

  return await serial(id, async () => {
    const job = await get(jobKey(id));
    if (request.method === 'DELETE') {
      if (job.submitted) throw fail(409, '结果正在保存，请等待完成。');
      await put(jobKey(id), { ...job, state: 'failed', message: '上传已取消。', updatedAt: Date.now() });
      await cleanup(id);
      return json({ cancelled: true });
    }
    if (request.method !== 'POST' || (action !== 'complete' && action !== 'stage')) {
      throw fail(404, '没有这个上传接口。');
    }
    if (job.submitted) return json({ id, city: job.city, state: job.state, message: job.message }, 202);
    if (terminal.has(job.state)) throw fail(409, '上传已失效。');
    if (action === 'stage' && !session.fileImport) throw fail(400, '仅文件导入可批量提交。');
    if (action === 'stage' && job.staged) {
      return json({ id, city: job.city, state: job.state, message: job.message }, 202);
    }
    const uploaded = new Set((await store.list({ prefix: `chunks/${id}/`, consistency: 'strong' })).blobs.map(item => item.key));
    for (let n = 0; n < session.parts; n++) {
      if (!uploaded.has(`chunks/${id}/${n}`)) throw fail(409, '上传尚未完整，请重试。');
    }
    if (action === 'stage') {
      const message = '上传完成，等待同批城市。';
      await put(jobKey(id), { ...job, staged: true, batchTokenHash: session.tokenHash, message, updatedAt: Date.now() });
      return json({ id, city: job.city, state: 'queued', message }, 202);
    }
    await put(jobKey(id), {
      ...job,
      submitted: true,
      message: `上传完成，等待校验并保存到 ${destination}。`,
      updatedAt: Date.now(),
    });
    let response: Response;
    try {
      response = localDispatch
        ? await localDispatch([{ id, city: session.city }])
        : await transport(`https://api.github.com/repos/${repo}/actions/workflows/update-city-data.yml/dispatches`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${env.GITHUB_DISPATCH_TOKEN}`,
            Accept: 'application/vnd.github+json',
            'User-Agent': 'Busline-Tokyo-Gateway',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ ref, inputs: { city: session.city, request_id: id, uploaded: true } }),
          signal: AbortSignal.timeout(15000),
        });
    } catch {
      response = new Response(null, { status: 502 });
    }
    if (!response.ok) {
      await put(jobKey(id), {
        ...job,
        submitted: true,
        state: 'failed',
        message: '无法确认远端保存任务是否启动，请稍后检查任务。',
        updatedAt: Date.now(),
      });
      throw fail(502, '无法启动远端保存；本地地图不受影响。');
    }
    return json({
      id,
      city: job.city,
      state: 'queued',
      message: `已提交，等待校验并保存到 ${destination}。`,
    }, 202);
  });
}
