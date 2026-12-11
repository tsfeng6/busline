import test from 'node:test';
import assert from 'node:assert/strict';
import { isEditPath, pageForPath } from '../src/pages/pagePath';

test('page selection preserves the existing game, editor and admin URL forms', () => {
  for (const path of ['/game', '/game/', '/game/index.html']) assert.equal(pageForPath(path), 'game');
  for (const path of ['/admin', '/admin/', '/admin/index.html', '/admin/orders']) assert.equal(pageForPath(path), 'admin');
  for (const path of ['/edit', '/edit/', '/edit/index.html']) {
    assert.equal(pageForPath(path), 'map');
    assert.equal(isEditPath(path), true);
  }
  for (const path of ['/', '/game/archive', '/games', '/edit/archive', '/administer', '/city-data/v1/', '/city-upload/']) {
    assert.equal(pageForPath(path), 'map');
    assert.equal(isEditPath(path), false);
  }
});
