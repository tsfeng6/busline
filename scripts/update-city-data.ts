import { cityUpdateStoreConfig, secureJobEndpoint } from './cityUpdateConfig';
import { errorMessage, isScriptEntry, runScript } from './scriptRuntime';
import { readCityUpload } from './read-city-upload';
import { createHmac } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { GithubCityStore } from '../src/server/cityData';
import { cityDataKey } from '../src/utils/cityDataset';
import { MAX_BATCH_EXPANDED_BYTES, MAX_PARALLEL_CITY_UPLOADS } from '../src/utils/cityTransfer';

export async function runCityUpdate(env:NodeJS.ProcessEnv=process.env,transport:typeof fetch=fetch,reportPath='city-update-report.json') {
  const city=env.CITY_UPDATE_CITY||'',id=env.CITY_UPDATE_REQUEST_ID||'';
  if (env.CITY_UPDATE_UPLOADED !== 'true') throw Error('仅支持处理已上传的城市数据。');
  cityDataKey(city);
  if(!/^[a-f0-9-]{36}$/.test(id))throw new Error('更新任务编号无效。');
  const secret = env.CITY_UPDATE_CALLBACK_SECRET || '';
  const endpointError = '未配置安全的任务回调地址。';
  const endpoint = secureJobEndpoint(env.CITY_UPDATE_GATEWAY_URL, endpointError);
  if (endpoint.hostname === 'invalid.local') throw Error(endpointError);
  if (secret.length < 32) throw Error('未配置任务回调密钥。');
  const reportTo=async(id:string,city:string,state:string,message:string,result?:unknown)=>{
    const body=JSON.stringify({id,city,state,message,result,at:Date.now()});
    const signature=createHmac('sha256',secret).update(body).digest('hex');
    const response=await transport(new URL('/jobs/callback',endpoint),{method:'POST',headers:{'Content-Type':'application/json','x-city-signature':signature},body,signal:AbortSignal.timeout(15000)});
    if(!response.ok)throw new Error('更新任务已失效或回调不可用，停止本次更新。');
  };
  const report=(state:string,message:string,result?:unknown)=>reportTo(id,city,state,message,result);
  if (env.CITY_UPDATE_BATCH) {
    if (!env.GITHUB_TOKEN) throw Error('批量导入任务配置无效。');
    const store = new GithubCityStore(cityUpdateStoreConfig(env, env.GITHUB_TOKEN), transport);
    return runImportBatch(env.CITY_UPDATE_BATCH, endpoint, secret, transport, store, reportTo, reportPath);
  }
  let claimed=false;
  try {
    // Claim first: expired/duplicate runs stop before consuming upstream quota.
    await report('running','任务已开始，正在检查已有城市数据。');claimed=true;
    const token=env.GITHUB_TOKEN;
    if(!token)throw new Error('未配置仓库写入权限。');
    const store=new GithubCityStore(cityUpdateStoreConfig(env, token), transport);
    let fileImport=false,importSource='';
    await report('running','正在校验您提交的线路数据。');
    const dataset=await readCityUpload(endpoint,id,city,secret,transport,(value,source)=>{fileImport=value;importSource=source;});
    const collection={counts:{district:0,poi:0,line:0},failedQueries:[],interruptions:[],candidateNames:0,source:fileImport?'file-import':'browser-upload',...(importSource?{importSource}:{})};
    await report('running','数据已就绪，正在压缩、校验并发布线路快照。');
    await writeFile(reportPath,JSON.stringify({city:dataset.city,retrievalComplete:dataset.retrievalComplete,...collection},null,2));
    const saved=await store.publish(dataset);
    const after=await store.latest(city);
    const published=!!after&&(saved.promoted||!!saved.unchanged);
    await report(published?'completed':'retained',published?(fileImport?'已用导入文件更新城市线网，可以查看。':after!.retrievalComplete?'城市线路已更新，可以查看。':'最新上传已发布，可以查看；本次检索不完整。'):'本次数据时间较早，当前共享版本继续生效。',{
      promoted:published,lineDirections:after?.lines.length ?? dataset.lines.length,stops:after?.stops.length ?? dataset.stops.length,snapshotId:saved.id||'',
    });
    return {skipped:false,...saved};
  } catch (error) {
    if (claimed) {
      try { await report('failed', errorMessage(error, '城市更新失败，请稍后重试。').slice(0, 180)); }
      catch { /* Expired tasks cannot be revived. */ }
    }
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
    const message = errorMessage(error, '城市更新失败，请稍后重试。').slice(0, 180);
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

if (isScriptEntry(import.meta.url)) {
  await runScript(async () => { await runCityUpdate(); }, error => errorMessage(error, '城市更新失败。'));
}
