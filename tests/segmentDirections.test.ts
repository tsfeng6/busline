import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadSegmentDirections, segmentKey, uniqueCardDirections } from '../src/features/map/segmentDirections';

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

const mirrors = ['天津市', '廊坊市', '保定市', '沧州市'].flatMap(city =>
  ['BLD_B6D2NN0N9BNGB8AV', 'BLD_ZCK51D4SBAM6RXMS'].map(id => ({city, id, name:'【高速】庄伙头-天津'})));

test('stop and road cards retain both directions once across four city mirrors', async () => {
  const calls: string[] = [];
  const results = new Map<string, string>();
  await loadSegmentDirections(mirrors, new AbortController().signal, () => undefined,
    (key, line) => results.set(key, line.start_stop!), async url => {
      const id = new URL(String(url), 'https://busline.cc').searchParams.get('id')!;
      calls.push(id);
      return Response.json({line:{id,start_stop:id === mirrors[0].id ? '庄伙头' : '天津西客运站',end_stop:'终点'}});
    });
  assert.equal(calls.length, 2);
  const entries = mirrors.map(route => ({route, key:route.city + route.id, line:route.name,
    info:{name:route.name, start:results.get(segmentKey(route))!,end:'终点'}}));
  const shown = [...uniqueCardDirections(entries, '保定')];
  assert.deepEqual(shown.map(d => d.info.start), ['庄伙头', '天津西客运站']);
  assert.deepEqual(shown.map(d => d.route?.city), ['保定市', '保定市']);
  const more = ['local', 'local', 'BLD_0123456789ABCDEF'].map((id,i) => ({
    ...entries[i], key:String(i), route:{...entries[i].route,city:String(i),id},
  }));
  assert.equal([...uniqueCardDirections([...entries, ...more], '保定')].length, 5);
});

test('missing endpoints in a mirror fall back to the same direction from another city', async () => {
  let calls = 0;
  const starts: string[] = [];
  await loadSegmentDirections(mirrors.filter(r => r.id === mirrors[0].id), new AbortController().signal,
    () => undefined, (_, line) => starts.push(line.start_stop!), async () => {
      calls++;
      return Response.json({line:{id:mirrors[0].id,...(calls === 1 ? {} : {start_stop:'庄伙头',end_stop:'天津西客运站'})}});
    });
  assert.equal(calls, 2);
  assert.deepEqual(starts, ['庄伙头']);
});
