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

import { includeSharedDirections } from '../src/utils/routeSearchRank';
test('a busy local search keeps contributed cross-city directions before substring matches', () => {
  const local = {type: 'busline' as const, name: '42路', city: '广州市', id: 'gz', endStop: '白沙(中海金沙湾)总站'};
  const shared = { ...local, city: '佛山市', id: 'fs', startStop: '白沙（中海金沙湾）总站', endStop: '其他总站' };
  const partial = Array.from({length: 14}, (_, i) => ({ ...local, id: String(i), name: i + '42路' }));
  const hits = includeSharedDirections([local,...partial], [
    local, shared, shared, {...shared,id:'other',startStop:'另一站'}, {...shared,id:'long',name:'424路'},
  ], '广州', '42');
  assert.deepEqual(hits.slice(0,3).map(h => h.name), ['42路','42路','042路']);
  assert.equal(hits[1],shared);
  assert.equal(hits.length,16);
});

test('a mirrored direction appears once in the local city', () => {
  const hit = {type: 'busline' as const, name:'42路', city:'广州', id:'BLD_9D8PC4T27EQ7CHE8', endStop:'白沙总站'};
  assert.deepEqual(includeSharedDirections([hit], [{...hit,city:'佛山'}], '广州','42'), [hit]);
});
