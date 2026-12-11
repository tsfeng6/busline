import test from 'node:test';
import assert from 'node:assert/strict';
import { getLatLng, projectMapPointToSegment, squaredMapDistance } from '../src/utils/mapGeometry';

test('map coordinates keep the tuple, saved-stop and AMap coordinate forms', () => {
  assert.deepEqual(getLatLng([116, 39]), [116, 39]);
  assert.deepEqual(getLatLng({ lng: '116.1', lat: 39.2 }), [116.1, 39.2]);
  const providerPoint = {
    lng: 117,
    lat: 40,
    getLng() { return this.lng; },
    getLat() { return this.lat; },
  };
  assert.deepEqual(getLatLng(providerPoint), [117, 40]);
  assert.deepEqual(getLatLng(undefined), [0, 0]);
});

test('route projection uses the segment interior and clamps to its endpoints', () => {
  assert.deepEqual(projectMapPointToSegment([2, 3], [0, 0], [4, 0]), [2, 0]);
  assert.deepEqual(projectMapPointToSegment([-2, 3], [0, 0], [4, 0]), [0, 0]);
  assert.deepEqual(projectMapPointToSegment([7, 3], [0, 0], [4, 0]), [4, 0]);
  assert.deepEqual(projectMapPointToSegment([7, 3], [4, 0], [4, 0]), [4, 0]);
  assert.equal(squaredMapDistance([2, 3], [2, 0]), 9);
});
