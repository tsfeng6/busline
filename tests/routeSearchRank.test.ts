import test from 'node:test';
import assert from 'node:assert/strict';
import { rankRouteHits, routeNumber } from '../src/utils/routeSearchRank';

test('exact route, bare number directions, longer prefixes and substrings', () => {
  const line = (name: string, id = name) => ({ name, id, type: 'busline', city: '广州' });
  const hits = [line('夜广42路'), line('广424路'), line('广42路')];
  const extra = [line('42路','a'), line('42路','b'), line('42路','a'), line('342路')];
  assert.equal(routeNumber('广 ４２路'), '42');
  assert.deepEqual(rankRouteHits('广42', hits, extra).map(x => x.id), ['广42路','a','b','广424路','夜广42路']);
  assert.equal(rankRouteHits('广424', hits, extra)[0].name, '广424路');
});
