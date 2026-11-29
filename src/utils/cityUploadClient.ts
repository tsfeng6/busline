import { MAX_CITY_BYTES, CITY_CHUNK_BYTES, CITY_UPLOAD_FORMAT, CITY_RECORD_FORMAT, cityUploadBlob, cityBlobHash } from './cityTransfer';
import { normalizeCityDataset, type CityDataset } from './cityDataset';
import type { CityUpdateJob } from './cityUpdateJobs';
export type StagedCityUpload = { id: string; token: string; expandedBytes: number };
export type CityImportCapacityWait = {
  signal: AbortSignal;
  onWaiting: (waiting: boolean) => void;
  chunkConcurrency?: number;
  prepare?: <T>(work: () => Promise<T>) => Promise<T>;
  openSession?: <T>(work: () => Promise<T>) => Promise<T>;
  onStaged?: (upload: StagedCityUpload) => void;
};

const browserFetch: typeof fetch = (url, init) => globalThis.fetch(url, init);

async function uploadRequest(base: string, transport: typeof fetch, path: string, init: RequestInit, step: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), init.method === 'PUT' ? 60000 : 90000);
  try {
    const response = await transport(base.replace(/\/$/, '') + path, { ...init, signal: controller.signal });
    const result = await response.json().catch(error => {
      if (controller.signal.aborted) throw error;
      return null;
    });
    if (!response.ok || !result) throw Object.assign(Error(result?.error || `${step}未收到有效响应，请重试。`),
      { status: response.status, code: result?.code, retryAfterSeconds: result?.retryAfterSeconds,
        retryable: !result && response.ok });
    return result;
  } catch (error) {
    if (controller.signal.aborted || (error instanceof Error && error.name === 'AbortError')) {
      throw Object.assign(Error(`${step}超时，请重试。`), { retryable: true });
    }
    if (error instanceof TypeError) throw Object.assign(Error(`${step}时连接中断，请重试。`), { retryable: true });
    throw error;
  } finally { clearTimeout(timer); }
}

async function retryUpload<T>(attempt: () => Promise<T>, count: number, { rateLimit = false, serverErrors = true } = {}) {
  for (let i = 1; ; i++) {
    try { return await attempt(); }
    catch (error) {
      const failure = error as { status?: number; retryable?: boolean };
      const status = failure?.status ?? 0;
      if (i >= count || !(failure?.retryable || (serverErrors && (status >= 500 || status === 408))
        || (rateLimit && status === 429))) throw error;
      await new Promise(resolve => setTimeout(resolve, 350 * i));
    }
  }
}

export async function publishCityImportBatch(base: string, uploads: StagedCityUpload[], transport: typeof fetch = browserFetch): Promise<CityUpdateJob[]> {
  const { jobs } = await retryUpload(() => uploadRequest(base, transport, '/imports/batch', { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ uploads: uploads.map(({ id, token }) => ({ id, token })) }) },
    '提交 GitHub 批量保存任务'), 2);
  const expected = new Set(uploads.map(upload => upload.id));
  if (!Array.isArray(jobs) || jobs.length !== expected.size
    || !jobs.every(job => typeof job.city === 'string' && job.state === 'queued' && expected.delete(job.id))) {
    throw Error('批量提交状态异常，请重试。');
  }
  return jobs;
}

export async function cancelStagedCityUpload(base: string, upload: StagedCityUpload) {
  await uploadRequest(base, browserFetch, `/uploads/${upload.id}`, {
    method: 'DELETE', headers: { 'x-city-upload-token': upload.token },
  }, '取消上传').catch(() => {});
}

function waitForCapacity(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) throw signal.reason;
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, ms);
    signal.addEventListener('abort', abort, { once: true });
  });
}

export async function uploadCitySnapshot(base:string,input:CityDataset,onProgress:(percent:number)=>void=()=>{},transport:typeof fetch=browserFetch,fileImport?:{key:string;source?:string},capacityWait?:CityImportCapacityWait){
  if(!base)throw Error('远端上传入口未配置；本地地图不受影响。');
  const target=new URL(base);
  if(target.protocol!=='https:'&&!(target.protocol==='http:'&&['localhost','127.0.0.1'].includes(target.hostname)))throw Error('远端上传地址未正确配置。');
  const compressed=typeof CompressionStream!=='undefined';
  const chunkSize=CITY_CHUNK_BYTES;
  const prepare = async () => {
    if (capacityWait?.signal.aborted) throw capacityWait.signal.reason;
    const data = normalizeCityDataset(input);
    if (data.filtered) throw Error('开启线路过滤的结果不能提交为全市共享数据。');
    const raw = await cityUploadBlob(data);
    const bytes = compressed ? await new Response(raw.stream().pipeThrough(new CompressionStream('gzip'))).blob() : raw;
    if(bytes.size>MAX_CITY_BYTES)throw Error('本次数据超过1GB（1GiB），仍可在当前地图中查看。');
    return { city: data.city, bytes, expandedBytes: raw.size, hash: await cityBlobHash(bytes) };
  };
  const { city, bytes, expandedBytes, hash } = await (capacityWait?.prepare ? capacityWait.prepare(prepare) : prepare());
  const request = (path: string, init: RequestInit, step: string) => uploadRequest(base, transport, path, init, step);
  let upload:any=null,submitted=false;
  try{
    const credentials = fileImport && typeof crypto.randomUUID === 'function' ? {
      uploadId: crypto.randomUUID(),
      uploadToken: Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join(''),
    } : undefined;
    const start = async () => {
      if (capacityWait?.signal.aborted) throw capacityWait.signal.reason;
      return request(fileImport ? '/imports' : '/uploads', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ city, bytes: bytes.size, parts: Math.ceil(bytes.size / chunkSize), sha256: hash,
          format: compressed ? CITY_UPLOAD_FORMAT : CITY_RECORD_FORMAT, ...fileImport, ...credentials }) }, '申请上传名额');
    };
    const requestSession = () => capacityWait?.openSession ? capacityWait.openSession(start) : start();
    const waitUntil = Date.now() + 30 * 60_000;
    try {
      for (;;) {
        if (capacityWait?.signal.aborted) throw capacityWait.signal.reason;
        try { upload = await retryUpload(requestSession, credentials ? 2 : 1); break; }
        catch (error) {
          const response = error as {status?:number;code?:string;message?:string;retryAfterSeconds?:number};
          const busy = response.status === 429 && (response.code === 'upload_capacity' || response.message === '上传任务繁忙，请稍后重试。');
          if (!capacityWait || !busy) throw error;
          const delay = Math.max(1, Math.min(60, Number(response.retryAfterSeconds) || 10)) * 1000;
          if (Date.now() + delay > waitUntil) {
            throw Object.assign(Error('等待上传名额超时，剩余城市仍在待提交列表。'), { code:'upload_capacity' });
          }
          capacityWait.onWaiting(true);
          await waitForCapacity(delay, capacityWait.signal);
        }
      }
    } finally { capacityWait?.onWaiting(false); }
    if(!/^[a-f0-9-]{36}$/.test(upload.id)||typeof upload.token!=='string'||upload.chunkSize!==chunkSize)throw Error('上传入口返回异常。');
    const headers={'Content-Type':'application/octet-stream','x-city-upload-token':upload.token};
    let done=0,next=0,stopped=false;
    const parts=Math.ceil(bytes.size/chunkSize);
    const transfers=await Promise.allSettled(Array.from({length:Math.min(capacityWait?.chunkConcurrency ?? 3,parts)},async()=>{
      while(next<parts&&!stopped){
        const index=next++;
        const body=bytes.slice(index*chunkSize,(index+1)*chunkSize);
        try {
          await retryUpload(() => request(`/uploads/${upload.id}/chunks/${index}`, {method:'PUT',headers,body},
            `上传线路分片（${index + 1}/${parts}）`), 3, { rateLimit: true });
        } catch (error) { stopped=true;throw error; }
        onProgress(Math.round(++done/parts*100));
      }
    }));
    const failed=transfers.find((entry):entry is PromiseRejectedResult=>entry.status==='rejected');
    if(failed)throw failed.reason;
    const staged = fileImport && capacityWait?.onStaged;
    const job=await retryUpload(() => request(`/uploads/${upload.id}/${staged ? 'stage' : 'complete'}`,
      {method:'POST',headers:{'x-city-upload-token':upload.token}}, staged ? '确认文件已传完' : '提交 GitHub 保存任务'),
      2, { serverErrors: !!staged }) as CityUpdateJob;
    if (job.id === upload.id && job.city === city && job.state === 'failed') throw Error(job.message);
    if(job.id!==upload.id||job.city!==city||!['queued','running','completed','retained'].includes(job.state))throw Error('远端任务状态异常。');
    submitted=true;
    staged?.({ id: upload.id, token: upload.token, expandedBytes });
    return job;
  }finally{
    if(upload&&!submitted)try{await request(`/uploads/${upload.id}`,{method:'DELETE',headers:{'x-city-upload-token':upload.token}},'取消上传');}catch{/* Expired sessions are also cleaned by the gateway. */}
  }
}
