import test from 'node:test';
import assert from 'node:assert/strict';
import { collectCityDataset, parseRestLine } from '../scripts/collect-city-data';
import { CityUpdateJobClient } from '../src/utils/cityUpdateJobs';

const poi={id:'p',name:'测试站',address:'6路',location:'116,39'};
const route=(id:string,name:string)=>({id,name,polyline:'116,39;116.01,39.01',start_stop:'辛庄子',end_stop:'京西公交',start_time:'0820',end_time:'1700',busstops:[{id:'s',name:'测试站',location:'116,39'}]});
function apiMock(lineFailure=false,repeatPoi=false){
  const counts={poi:0,line:0};
  const fetcher:typeof fetch=async(input)=>{
    const url=new URL(String(input));
    if(url.pathname.includes('district'))return Response.json({status:'1',districts:[{name:'张家口市',level:'city',adcode:'130700'}]});
    if(url.pathname.includes('/place/')){counts.poi++;return Response.json({status:'1',count:repeatPoi?'100':'1',pois:[poi]});}
    counts.line++;
    if(lineFailure)return Response.json({status:'0',infocode:'10003'});
    return Response.json({status:'1',count:'3',buslines:[route('a','6路(甲--乙)'),route('b','下花园6路(辛庄子--京西公交)'),route('c','下花园6路(京西公交--辛庄子)')]});
  };
  return{fetcher,counts};
}
test('Actions collection keeps all returned county lines and schedules instead of prefix-filtering 6路',async()=>{
  const api=apiMock();const result=await collectCityDataset('张家口','fake-key',{fetcher:api.fetcher,wait:async()=>{}});
  assert.equal(result.dataset.lines.length,3);assert.equal(result.dataset.retrievalComplete,true);
  assert.ok(result.dataset.lines.some(line=>line.name.startsWith('下花园6')));
  assert.ok(result.dataset.lines.every(line=>line.sourceQueries?.includes('6路')));
  assert.equal(result.dataset.lines[0].stime,'08:20');assert.equal(result.dataset.lines[0].etime,'17:00');
  assert.deepEqual(api.counts,{poi:1,line:1});
});
test('collection stops repeated POI pages and quota failure never becomes a successful empty snapshot',async()=>{
  const repeated=apiMock(false,true);
  const result=await collectCityDataset('张家口市','fake-key',{fetcher:repeated.fetcher,wait:async()=>{},searchPages:10});
  assert.equal(result.dataset.retrievalComplete,false);assert.equal(repeated.counts.poi,2);
  const limited=apiMock(true);
  await assert.rejects(()=>collectCityDataset('张家口市','fake-key',{fetcher:limited.fetcher,wait:async()=>{}}),/10003/);
  assert.equal(limited.counts.line,1);
  assert.equal(parseRestLine({...route('a','6路'),polyline:'bad'},'张家口市','6路'),null);
});

test('website job client submits only city names and tracks queued/running/completed states',async()=>{
  const id=crypto.randomUUID(),calls:any[]=[];let step=0;
  const client=new CityUpdateJobClient('https://gateway.example',async(input,init)=>{
    calls.push({url:String(input),body:init?.body});
    return Response.json({id,city:'北京市',state:init?.method==='POST'?'queued':step++===0?'running':'completed',message:'状态'});
  });
  const job=await client.start('北京');
  assert.deepEqual(JSON.parse(String(calls[0].body)),{city:'北京'});
  const states:string[]=[];
  const result=await client.watch(job,item=>states.push(item.state),new AbortController().signal,1,1000);
  assert.equal(result.state,'completed');assert.deepEqual(states,['queued','running','completed']);
});


test('default browser transport preserves the global fetch receiver required by Safari', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async function (this: unknown) {
    assert.equal(this, globalThis);
    return Response.json({ city: '北京', state: 'ready', message: 'ready' });
  } as typeof fetch;
  try {
    const client = new CityUpdateJobClient('https://gateway.example');
    assert.equal((await client.start('北京')).state, 'ready');
  } finally { globalThis.fetch = original; }
});

test('partial collection records the provider interruption without leaking credentials', async () => {
  let lines=0;
  const fetcher:typeof fetch=async input=>{
    const url=new URL(String(input));
    if(url.pathname.includes('district'))return Response.json({status:'1',districts:[{name:'张家口市',level:'city',adcode:'130700'}]});
    if(url.pathname.includes('/place/'))return Response.json({status:'1',count:'1',pois:[{...poi,address:'6路;7路'}]});
    if(++lines===1)return Response.json({status:'1',count:'1',buslines:[route('a','6路(甲--乙)')]});
    return Response.json({status:'0',infocode:'10003',info:'sensitive-provider-message'});
  };
  const result=await collectCityDataset('张家口市','private-key',{fetcher,wait:async()=>{}});
  assert.equal(result.dataset.retrievalComplete,false);
  assert.equal(result.report.interruptions.length,1);
  assert.match(result.report.interruptions[0].message,/10003/);
  assert.ok(!JSON.stringify(result.report).includes('private-key'));
  assert.ok(!JSON.stringify(result.report).includes('sensitive-provider-message'));
});


test('saturated city POI searches split spatially, exceed 200 stations, and exclude neighboring city POIs', async () => {
  const polygons=new Map<string,number>();let broadCalls=0;
  const fetcher:typeof fetch=async input=>{
    const url=new URL(String(input));
    if(url.pathname.includes('district'))return Response.json({status:'1',districts:[{name:'张家口市',level:'city',adcode:'130700',polyline:'116,39;116.1,39;116.1,39.1;116,39.1;116,39'}]});
    if(url.pathname==='/v3/place/text'){
      broadCalls++;
      return Response.json({status:'1',count:'9999',pois:Array.from({length:25},(_,i)=>({...poi,id:'p'+i,name:'站'+i,adcode:'130701'}))});
    }
    if(url.pathname==='/v3/place/polygon'){
      const polygon=url.searchParams.get('polygon')!;
      if(polygon==='116.000000,39.100000|116.100000,39.000000')return Response.json({status:'1',count:'9999',pois:[poi]});
      if(!polygons.has(polygon))polygons.set(polygon,polygons.size);
      const group=polygons.get(polygon)!,page=Number(url.searchParams.get('page'));
      const records=Array.from({length:61},(_,i)=>({...poi,id:'p'+(group*60+i),name:'站'+(group*60+i),adcode:i===60?'110101':'130701'}));
      return Response.json({status:'1',count:'61',pois:records.slice((page-1)*25,page*25)});
    }
    return Response.json({status:'1',count:'1',buslines:[route('a','6路(甲--乙)')]});
  };
  const result=await collectCityDataset('张家口市','private-key',{fetcher,wait:async()=>{}});
  assert.equal(broadCalls,1);assert.equal(polygons.size,4);
  assert.equal(result.dataset.retrievalComplete,true);
  assert.ok(result.dataset.stops.length>=240);
  assert.equal(result.report.discoveryComplete,true);
  assert.equal(result.report.counts.poi,14);
});

test('partial refresh reuses recent source-query paths and does not let a quota error erase them', async () => {
  const first=apiMock();
  const seed=(await collectCityDataset('张家口市','key',{fetcher:first.fetcher,wait:async()=>{}})).dataset;
  seed.retrievalComplete=false;
  let calls=0;
  const fetcher:typeof fetch=async input=>{
    const url=new URL(String(input));
    if(url.pathname.includes('district'))return Response.json({status:'1',districts:[{name:'张家口市',level:'city',adcode:'130700'}]});
    if(url.pathname.includes('/place/'))return Response.json({status:'1',count:'1',pois:[{...poi,address:'6路;7路'}]});
    calls++;assert.equal(url.searchParams.get('keywords'),'7路');
    return Response.json({status:'0',infocode:'10044'});
  };
  const result=await collectCityDataset('张家口市','key',{fetcher,seed,wait:async()=>{}});
  assert.equal(calls,1);assert.equal(result.dataset.lines.length,3);
  assert.equal(result.dataset.retrievalComplete,false);
  assert.match(result.report.interruptions[0].message,/10044/);
});
