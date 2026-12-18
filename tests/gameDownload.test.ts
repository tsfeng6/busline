import test from 'node:test';
import assert from 'node:assert/strict';
import { downloadGameFile } from '../src/utils/gameDownload';

test('resumes verified-length parts after interruption and rejects wrong ranges', async () => {
  const entries = new Map<string,Response>();
  const old = Object.getOwnPropertyDescriptor(globalThis, 'caches');
  Object.defineProperty(globalThis, 'caches', {configurable:true,value:{open:async()=>({
    match:(k:string)=>entries.get(k)?.clone(), put:(k:string,r:Response)=>entries.set(k,r), keys:()=>[...entries.keys()]
  })}});
  try {
    const n = 1048576;
    let first = 0, online = false;
    const read: typeof fetch = async (url, init) => {
      if (new Headers(init?.headers).get('Range') === 'bytes=0-1048575') {
        first++;
        return new Response(new Uint8Array(n),{status:206,headers:{'Content-Range':'bytes 0-1048575/1048577'}});
      }
      if (!online) throw Error('offline');
      return new Response(new Uint8Array([9]),{status:206,headers:{'Content-Range':
        String(url).startsWith('https://mirror.test/')?'bytes 1048576-1048576/1048577':'bytes 0-0/1048577'}});
    };
    await assert.rejects(downloadGameFile('/city',n+1,read,1000));
    online=true;
    assert.equal((await downloadGameFile('/city',n+1,read,1000,'https://mirror.test'))[n],9);
    assert.equal(first,1);
    online=false;
    assert.equal((await downloadGameFile('/city',n+1,read,1000))[n],9);
  } finally {
    if(old) Object.defineProperty(globalThis,'caches',old);
    else Reflect.deleteProperty(globalThis,'caches');
  }
});
test('accept full response when server ignores range',async()=>{
  assert.equal((await downloadGameFile('/city',2,async()=>new Response('ok'),1000)).length,2);
});
