import test from 'node:test';
import assert from 'node:assert/strict';
import { runCityUpdate } from '../scripts/update-city-data';
import { CityUpdateJobClient } from '../src/utils/cityUpdateJobs';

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

test('city update rejects non-upload jobs before making any request',async()=>{
  for (const uploaded of [undefined, 'false']) {
    let calls=0;
    await assert.rejects(runCityUpdate({CITY_UPDATE_UPLOADED:uploaded},async()=>{calls++;return Response.json({});}),/仅支持处理已上传/);
    assert.equal(calls,0);
  }
});
