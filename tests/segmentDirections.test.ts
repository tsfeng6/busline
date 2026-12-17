import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadSegmentDirections, segmentKey } from '../src/features/map/segmentDirections';

const routes = ['out', 'back'].map(id => ({ city: '保定市', name: '蠡县5路', id }));
test('same-name road directions keep their own endpoints, and repeated tile hits fetch once', async () => {
  const results = new Map<string, string>();
  const calls: string[] = [];
  await loadSegmentDirections([...routes, routes[0]], new AbortController().signal, () => undefined,
    (key, line) => results.set(key, line.start_stop!), async url => {
      const id = new URL(String(url), 'https://busline.cc').searchParams.get('id');
      calls.push(id!);
      return Response.json({ line: { id, start_stop: id === 'out' ? '永胜建材城' : '东口（东莲子口）' } });
    });
  assert.deepEqual(calls.sort(), ['back', 'out']);
  assert.deepEqual(routes.map(r => results.get(segmentKey(r))), ['永胜建材城', '东口（东莲子口）']);
});

test('road card rejects wrong-direction fallback and stale responses', async () => {
  const controller = new AbortController();
  const ids: string[] = [];
  await loadSegmentDirections(routes, controller.signal, () => undefined, (_, line) => ids.push(line.id),
    async () => Response.json({ line: routes[0] }));
  assert.deepEqual(ids, ['out']);
  await loadSegmentDirections(routes, controller.signal, () => undefined, (_, line) => ids.push(line.id),
    async () => { controller.abort(); return Response.json({ line: routes[0] }); });
  assert.deepEqual(ids, ['out']);
});
