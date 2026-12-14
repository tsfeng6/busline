import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchVersionedIndexJson } from '../src/utils/indexCache';

test('fetchVersionedIndexJson deduplicates concurrent reads and falls back cleanly when Cache API is absent', async t => {
  let fetches = 0;
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    fetches++;
    assert.equal(url, '/city-data/v1/transit-map.json');
    await new Promise(resolve => setTimeout(resolve, 10));
    return new Response(JSON.stringify({ schemaVersion: 1, groups: {} }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  const [a, b] = await Promise.all([
    fetchVersionedIndexJson<{ schemaVersion: number }>('/', 'transit-map.json'),
    fetchVersionedIndexJson<{ schemaVersion: number }>('/', 'transit-map.json'),
  ]);
  assert.equal(fetches, 1);
  assert.equal(a.schemaVersion, 1);
  assert.equal(b.schemaVersion, 1);
});
