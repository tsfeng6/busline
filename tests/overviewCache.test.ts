import test from 'node:test';
import assert from 'node:assert/strict';
import { OverviewCache } from '../src/features/map/tencentEngine/overviewCache';
import { TransitTileCache } from '../src/utils/transitTileCache';

test('overview pins the whole viewport, evicts old images and ignores late callbacks', () => {
  const images: FakeImage[] = [];
  class FakeImage {
    onload: (() => void) | null = null;
    complete = false;
    naturalWidth = 0;
    src = '';
    constructor() { images.push(this); }
    removeAttribute() { this.src = ''; }
    finish() { this.complete = true; this.naturalWidth = 768; this.onload?.(); }
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, 'Image');
  Object.defineProperty(globalThis, 'Image', { configurable: true, value: FakeImage });
  try {
    let paints = 0;
    const cache = new OverviewCache(() => paints++, 1);
    function draw(...keys: string[]) {
      cache.beginFrame();
      const result = keys.map(k => cache.get(k,k)?.src);
      cache.endFrame();
      return result;
    }
    draw('a','b','c','pending');
    images.slice(0,3).forEach(image => image.finish());
    const late = images[3].onload!;
    assert.deepEqual(draw('a','b','c'),['a','b','c']);
    assert.equal(images[3].src,'');
    late();
    assert.equal(paints,3);
    draw('c');
    assert.deepEqual(draw('a','b','c'),[undefined,'b','c']);
    cache.clear();
    assert.deepEqual(draw('c'),[undefined]);
  } finally {
    if (original) Object.defineProperty(globalThis, 'Image', original);
    else Reflect.deleteProperty(globalThis,'Image');
  }
});

test('full prefetch cache settles, does not repaint or block a newly visible tile', async () => {
  const loads: string[] = [];
  let paints = 0;
  const cache = new TransitTileCache(async key => {
    loads.push(key);
    if (loads.length > 5) throw Error('repeated prefetch');
    return { routes: [], stops: [], bytes: 4 };
  }, () => paints++, 8, 1);
  cache.update(['a'],['b','c'],true);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(loads,['a','b','c']);
  assert.equal(paints,1);
  assert.ok(cache.has('a') && cache.has('b'));
  cache.update(['c'],[]);
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(cache.has('c'));
  assert.equal(paints,2);
  cache.update([],[]);
  assert.equal(cache.bytes,0);
  cache.dispose();
});
