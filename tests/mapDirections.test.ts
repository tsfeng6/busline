import assert from 'node:assert/strict';
import test from 'node:test';
import { cachedDirections, loadMapDirections, preloadMapDirections } from '../src/utils/mapDirections';

test('selection and card share a request, preserving every variant and isolating cities', async t => {
  const rows = ['a', 'b', 'c'].map(id => ({ city: '北京市', name: 'F28路', id }));
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ directions: rows }));
  preloadMapDirections('全国', 'F28路');
  preloadMapDirections('北京市', 'F28路(A--B)');
  assert.deepEqual(await loadMapDirections('北京', 'F28路'), rows);
  assert.deepEqual(cachedDirections('北京市', 'F28路'), rows);
  assert.equal(cachedDirections('广州', 'F28路'), undefined);
  assert.equal(cachedDirections('北京', 'F28路区间'), undefined);
  await loadMapDirections('北京', 'F28路');
  assert.equal(fetch.mock.callCount(), 1);
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 61_000);
  await loadMapDirections('北京', 'F28路');
  assert.equal(fetch.mock.callCount(), 2);
});

test('failed and empty loads do not poison direction retries', async t => {
  let attempt = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    if (++attempt === 1) throw Error('offline');
    return Response.json({ directions: attempt === 2 ? [] : [{ id: 'next' }] });
  });
  await assert.rejects(loadMapDirections('广州', '246路'), /offline/);
  assert.deepEqual(await loadMapDirections('广州', '246路'), []);
  assert.deepEqual(await loadMapDirections('广州', '246路'), [{ id: 'next' }]);
});
