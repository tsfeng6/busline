import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exploreProjection, toMercatorX, toMercatorY } from '../src/utils/exploreProjection';

test('explore stays anchored after zoom, pan and sidebar resize despite distant projection errors', () => {
  for (const [zoom, width, height, lat] of [[13, 884, 770, 38.055], [15, 884, 770, 38.055], [17, 364, 320, 38.054]]) {
    const center = { lng: 114.462, lat };
    const scale = 2 ** (zoom - 8);
    const span = 0.003 * 128 / scale;
    const sw = { lng: center.lng - span, lat: lat - span };
    const ne = { lng: center.lng + span, lat: lat + span };
    const map = {
      getCenter: () => center,
      getBounds: () => ({ getSouthWest: () => sw, getNorthEast: () => ne }),
      lngLatToContainer: ([lng, y]: [number, number]) => {
        assert.ok(y >= sw.lat && y <= ne.lat && lng >= sw.lng && lng <= ne.lng);
        return {
          x: width / 2 + scale * (toMercatorX(lng) - toMercatorX(center.lng)),
          y: height / 2 + scale * (toMercatorY(y) - toMercatorY(lat)),
        };
      },
    };
    const projection = exploreProjection(map);
    assert.ok(projection);
    assert.equal(projection.cx, width / 2);
    assert.equal(projection.cy, height / 2);
    assert.equal(projection.mx, toMercatorX(center.lng));
    assert.equal(projection.my, toMercatorY(lat));
    assert.equal(projection.scaleX, scale);
    assert.equal(projection.scaleY, scale);
    assert.equal(exploreProjection({ ...map, getBounds: () => ({ getSouthWest: () => sw, getNorthEast: () => sw }) }), null);
  }
});
