import assert from 'node:assert/strict';
import test from 'node:test';
import { legacySubmissionIds, readLegacySubmission, readLegacySubmissionId, readLegacySubmissionRename } from '../src/server/legacySubmissions';

test('legacy submission normalization preserves defaults and keeps evidence separate', () => {
  const body = { id: 'route.1', name: '1路', creatorNickname: '站务员', city: '北京', timestamp: 1, dataSourceText: '运营公告' };
  assert.equal(readLegacySubmission({ ...body, city: '' }), null);
  const result = readLegacySubmission(body);
  assert.deepEqual(result?.data, {
    id: 'route1', name: '1路', creatorNickname: '站务员', city: '北京',
    district: '', path: [], via_stops: [], status: 'pending', timestamp: 1,
  });
  assert.deepEqual(result?.evidence, { dataSourceText: '运营公告', dataSourceImage: null });
});

test('legacy status lookup, approval and rename use the same submission identity', () => {
  assert.deepEqual(legacySubmissionIds('route.1,route-2'), ['route1', 'route-2']);
  assert.equal(readLegacySubmissionId({ id: 'route.1' }), 'route1');
  assert.equal(readLegacySubmissionId({}), null);
  assert.equal(readLegacySubmissionRename({ id: 'route.1' }), null);
  assert.deepEqual(readLegacySubmissionRename({ id: 'route.1', name: '2路' }), { id: 'route1', name: '2路' });
});
