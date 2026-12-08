import { readCityUpload } from './read-city-upload';
import { diagnoseCityData } from './diagnose-city-data';
import { createHmac } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { GithubCityStore } from '../src/server/cityData';
import { cityDataKey, usableCityDataset } from '../src/utils/cityDataset';
import { collectCityDataset } from './collect-city-data';
import { MAX_BATCH_EXPANDED_BYTES, MAX_PARALLEL_CITY_UPLOADS } from '../src/utils/cityTransfer';

export async function loadCityUpdateAmapKey(env: NodeJS.ProcessEnv, transport: typeof fetch = fetch) {
  const fallback = env.AMAP_WEB_SERVICE_KEY || '';
  if (!env.CITY_UPDATE_AMAP_CONFIG_URL) return fallback;
  const endpoint = new URL(env.CITY_UPDATE_AMAP_CONFIG_URL);
  const secret = env.CITY_UPDATE_AMAP_CONFIG_SECRET || '';
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || secret.length < 32) {
    throw Error('采集 Key 配置地址或任务密钥无效。');
  }
  const timestamp = String(Date.now());
  const signature = createHmac('sha256', secret).update('amap-service-key:' + timestamp).digest('hex');
  const response = await transport(endpoint, {
    headers: { 'X-Busline-Timestamp': timestamp, 'X-City-Signature': signature },
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  }).catch(() => { throw Error('暂时无法读取高德采集 Key。'); });
  if (response.status === 404) return fallback; // Allow the older gateway during deployment.
  if (!response.ok) throw Error('暂时无法读取高德采集 Key。');
  const result = await response.json().catch(() => null);
  if (result?.key === null) return fallback;
  if (typeof result?.key !== 'string' || !/^[a-z0-9]{32}$/i.test(result.key)) throw Error('高德采集 Key 配置无效。');
  if (env.GITHUB_ACTIONS === 'true') console.log('::add-mask::' + result.key);
  return result.key;
}

export async function runCityUpdate(env:NodeJS.ProcessEnv=process.env,transport:typeof fetch=fetch,reportPath='city-update-report.json') {
  const city=env.CITY_UPDATE_CITY||'',id=env.CITY_UPDATE_REQUEST_ID||'';
  cityDataKey(city);
  if(!/^[a-f0-9-]{36}$/.test(id))throw new Error('更新任务编号无效。');
  const endpoint=new URL(env.CITY_UPDATE_GATEWAY_URL||'https://invalid.local');
  if(endpoint.protocol!=='https:'||endpoint.hostname==='invalid.local'||endpoint.username||endpoint.password)throw new Error('未配置安全的任务回调地址。');
  const secret=env.CITY_UPDATE_CALLBACK_SECRET||'';
  if(secret.length<32)throw new Error('未配置任务回调密钥。');
  const reportTo=async(id:string,city:string,state:string,message:string,result?:unknown)=>{
    const body=JSON.stringify({id,city,state,message,result,at:Date.now()});
    const signature=createHmac('sha256',secret).update(body).digest('hex');
    const response=await transport(new URL('/jobs/callback',endpoint),{method:'POST',headers:{'Content-Type':'application/json','x-city-signature':signature},body,signal:AbortSignal.timeout(15000)});
    if(!response.ok)throw new Error('更新任务已失效或回调不可用，停止本次查询。');
  };
  const report=(state:string,message:string,result?:unknown)=>reportTo(id,city,state,message,result);
  if (env.CITY_UPDATE_BATCH) {
    if (env.CITY_UPDATE_UPLOADED !== 'true' || !env.GITHUB_TOKEN) throw Error('批量导入任务配置无效。');
    const store = new GithubCityStore({ repo: env.GITHUB_REPOSITORY || 'tsfeng6/busline',
      branch: env.CITY_DATA_GITHUB_BRANCH || 'busline-data', token: env.GITHUB_TOKEN, enabled: true }, transport);
    return runImportBatch(env.CITY_UPDATE_BATCH, endpoint, secret, transport, store, reportTo, reportPath);
  }
  let claimed=false;
  try {
    // Claim first: expired/duplicate runs stop before consuming upstream quota.
    await report('running','任务已开始，正在检查已有城市数据。');claimed=true;
    const token=env.GITHUB_TOKEN;
    if(!token)throw new Error('未配置仓库写入权限。');
    const store=new GithubCityStore({repo:env.GITHUB_REPOSITORY||'tsfeng6/busline',branch:env.CITY_DATA_GITHUB_BRANCH||'busline-data',token,enabled:true},transport);
    const old=await store.latest(city);
    if(env.CITY_UPDATE_UPLOADED!=='true'&&old&&usableCityDataset(old)){
      await report('completed','共享数据仍然有效，已跳过重复检索。',{promoted:true,lineDirections:old.lines.length,stops:old.stops.length});
      return {skipped:true};
    }
    let dataset,collection,fileImport=false,importSource='';
    if(env.CITY_UPDATE_UPLOADED==='true'){
      await report('running','正在校验您提交的线路数据，不会重复检索高德。');
      dataset=await readCityUpload(endpoint,id,city,secret,transport,(value,source)=>{fileImport=value;importSource=source;});
      collection={counts:{district:0,poi:0,line:0},failedQueries:[],interruptions:[],candidateNames:0,source:fileImport?'file-import':'browser-upload',...(fileImport&&importSource?{importSource}:{})};
    }else{
      const amapKey = await loadCityUpdateAmapKey(env, transport);
      if (!amapKey) throw new Error('未配置 Web 服务类型的高德 Key。');
      const collected=await collectCityDataset(city,amapKey,{
        fetcher:transport,seed:old||undefined,searchPages:Number(env.CITY_SEARCH_PAGE_LIMIT)||400,lineRequests:Number(env.CITY_LINE_QUERY_LIMIT)||1500,
        onProgress:message=>report('running',message),
      });
      dataset=collected.dataset;collection=collected.report;
    }
    await report('running','数据已就绪，正在压缩、校验并发布线路快照。');
    await writeFile(reportPath,JSON.stringify({city:dataset.city,retrievalComplete:dataset.retrievalComplete,...collection},null,2));
    const saved=await store.publish(dataset);
    const after=await store.latest(city);
    const published=!!after&&(saved.promoted||!!saved.unchanged);
    await report(published?'completed':'retained',published?(fileImport?'已用导入文件更新城市线网，可以查看。':after!.retrievalComplete?'城市线路已更新，可以查看。':'最新上传已发布，可以查看；本次检索不完整。'):'本次数据时间较早，当前共享版本继续生效。',{
      promoted:published,lineDirections:after?.lines.length ?? dataset.lines.length,stops:after?.stops.length ?? dataset.stops.length,snapshotId:saved.id||'',
    });
    return {skipped:false,...saved};
  } catch(error:any) {
    if(error.collectionReport)await writeFile(reportPath,JSON.stringify(error.collectionReport,null,2));
    if(claimed)try{await report('failed',String(error.message||'城市更新失败，请稍后重试。').slice(0,180));}catch{/* Expired tasks cannot be revived. */}
    throw error;
  }
}

async function runImportBatch(
  raw: string,
  endpoint: URL,
  secret: string,
  transport: typeof fetch,
  store: GithubCityStore,
  report: (id: string, city: string, state: string, message: string, result?: unknown) => Promise<void>,
  reportPath: string,
) {
  type BatchCity = { id: string; city: string };
  const entries: BatchCity[] = JSON.parse(raw);
  if (!Array.isArray(entries) || !entries.length || entries.length > MAX_PARALLEL_CITY_UPLOADS
    || entries.some(item => !item || typeof item.id !== 'string' || !/^[a-f0-9-]{36}$/.test(item.id)
      || typeof item.city !== 'string')
    || new Set(entries.map(item => item.id)).size !== entries.length
    || new Set(entries.map(item => cityDataKey(item.city))).size !== entries.length) throw Error('批量导入清单无效。');

  type Prepared = ReturnType<GithubCityStore['prepare']>;
  let bytesInUse = 0;
  const outcomes = new Map<string, { city: string; state: string; message: string; source?: string }>();
  const failed = async (entry: BatchCity, error: unknown, claimed = true) => {
    const message = (error instanceof Error ? error.message : '城市更新失败，请稍后重试。').slice(0, 180);
    outcomes.set(entry.id, { city: entry.city, state: 'failed', message });
    if (claimed) await report(entry.id, entry.city, 'failed', message).catch(() => {});
  };
  const prepared = await Promise.all(entries.map(async entry => {
    let claimed = false;
    let expanded = 0;
    let source = '';
    try {
      await report(entry.id, entry.city, 'running', '正在校验并压缩导入数据。');
      claimed = true;
      const dataset = await readCityUpload(endpoint, entry.id, entry.city, secret, transport, (fileImport, importSource) => {
        if (!fileImport) throw Error('批量保存仅接受导入文件。');
        source = importSource;
      }, count => {
        if (entries.length > 1 && bytesInUse + count > MAX_BATCH_EXPANDED_BYTES) throw Error('这批文件解压后体积过大，请单独重试此城市。');
        bytesInUse += count;
        expanded += count;
      });
      const snapshot = store.prepare(dataset);
      await snapshot.packed();
      return { entry, snapshot, source };
    } catch (error) {
      await failed(entry, error, claimed);
      return null;
    } finally {
      bytesInUse -= expanded;
    }
  }));
  const ready = prepared.filter((item): item is { entry: BatchCity; snapshot: Prepared; source: string } => item !== null);
  let saved = 0;
  if (ready.length) {
    let results: Awaited<ReturnType<GithubCityStore['publishPreparedBatch']>>;
    try { results = await store.publishPreparedBatch(ready.map(item => item.snapshot)); }
    catch (reason) { results = ready.map(() => ({ status: 'rejected', reason })); }
    await Promise.all(ready.map(async ({ entry, snapshot, source }, index) => {
      const result = results[index];
      if (result.status === 'rejected') { await failed(entry, result.reason); return; }
      saved++;
      const published = result.value.promoted || result.value.unchanged;
      const state = published ? 'completed' : 'retained';
      const message = published ? '已用导入文件更新城市线网，可以查看。' : '本次数据时间较早，当前共享版本继续生效。';
      outcomes.set(entry.id, { city: entry.city, state, message, source: source || undefined });
      const details = { promoted: published, lineDirections: snapshot.lineDirections, stops: snapshot.stops, snapshotId: result.value.id || '' };
      try { await report(entry.id, entry.city, state, message, details); }
      catch {
        await report(entry.id, entry.city, state, message, details).catch(() => {});
      }
    }));
  }
  await writeFile(reportPath, JSON.stringify(entries.map(entry => outcomes.get(entry.id)), null, 2));
  if (!saved) throw Error('本批没有城市通过校验或成功保存。');
  return { saved, failed: entries.length - saved };
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  (process.env.CITY_UPDATE_DIAGNOSTIC_ONLY==='true'
    ?loadCityUpdateAmapKey(process.env).then(key => diagnoseCityData(key, process.env.CITY_UPDATE_CITY || '北京市'))
    :runCityUpdate()).catch(error=>{console.error(String(error.message||'城市更新失败。'));process.exitCode=1;});
}
