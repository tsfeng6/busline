import test from 'node:test';
import assert from 'node:assert/strict';
import { hasWebGL, mapStartupMessage } from '../src/features/map/mapStartupError';

test('probe retries WebGL 1 if WebGL 2 is blocked, and releases the test context', () => {
  let released = false;
  assert.equal(hasWebGL(() => ({
    getContext(type: string) {
      if (type === 'webgl2') throw Error('blocked');
      return { getExtension: () => ({ loseContext() { released = true; } }) };
    },
  } as unknown as HTMLCanvasElement)), true);
  assert.equal(released, true);
  assert.equal(hasWebGL(() => ({ getContext: () => null } as unknown as HTMLCanvasElement)), false);
});

test('map startup distinguishes unavailable WebGL, configuration, network and SDK failures', () => {
  const message = (stage: Parameters<typeof mapStartupMessage>[0], timeout = false, online = true) =>
    mapStartupMessage(stage, Error('private'), timeout, online, () => false);
  assert.match(message('map'), /WebGL.*硬件加速.*本机/);
  assert.match(message('config', true), /配置超时/);
  assert.match(message('config'), /未能获取地图配置/);
  assert.match(message('sdk'), /map\.qq\.com/);
  assert.match(message('sdk', false, false), /断开/);
  assert.doesNotMatch(message('layers'), /WebGL|private/);
  assert.doesNotMatch(mapStartupMessage('map', Error('private'), false, true, () => true), /WebGL|private/);
});
