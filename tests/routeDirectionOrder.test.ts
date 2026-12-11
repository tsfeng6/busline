import assert from 'node:assert/strict';
import test from 'node:test';
import type { BusLine } from '../src/types';
import { orientPublishedRoute } from '../src/utils/routeDirectionOrder';
import { graphFromBusLine, serializeDrawingGraph } from '../src/utils/routeDrawingGraph';

const via_stops = [
  { name: '大里新城', location: { lng: 110.1, lat: 22.6 } },
  { name: '中途站', location: { lng: 110.2, lat: 22.63 } },
  { name: '金港二环南路口', location: { lng: 110.3, lat: 22.7 } },
];
const path: BusLine['path'] = [[110.1, 22.6], [110.15, 22.62], [110.2, 22.63], [110.3, 22.7]];

function reverseDirection(): BusLine {
  return {
    id: 'inbound', name: '8路（金港二环南路口--大里新城）（工作日06:50--20:00）',
    via_stops, path, stops: [], start_stop: '大里新城', end_stop: '金港二环南路口',
    stime: '06:50', etime: '20:00',
  };
}

test('repairing reversed published stops preserves the selected direction and its schedule when reopened for editing', () => {
  const original = reverseDirection();
  const oriented = orientPublishedRoute(original);
  assert.deepEqual(oriented.via_stops, via_stops.toReversed());
  assert.deepEqual(oriented.path, path.toReversed());
  assert.equal(oriented.start_stop, '金港二环南路口');
  assert.equal(oriented.end_stop, '大里新城');
  assert.deepEqual([oriented.id, oriented.name, oriented.stime, oriented.etime], [original.id, original.name, '06:50', '20:00']);
  assert.equal(orientPublishedRoute(oriented), oriented, 'opening twice does not reverse it again');

  const graph = graphFromBusLine(oriented);
  const saved = serializeDrawingGraph(graph, graph.nodes);
  assert.ok('stops' in saved);
  assert.deepEqual(saved.stops.map(stop => stop.name), ['金港二环南路口', '中途站', '大里新城']);
  assert.deepEqual(saved.polyline.map(point => [point.lng, point.lat]), path.toReversed());
  assert.equal(original.via_stops?.[0].name, '大里新城');
  assert.equal(original.path[0][0], 110.1);
});

test('repairing stop order keeps geometry that already points in the declared direction', () => {
  const line = { ...reverseDirection(), path: path.toReversed() };
  const oriented = orientPublishedRoute(line);
  assert.equal(oriented.path, line.path);
  assert.deepEqual(oriented.via_stops, via_stops.toReversed());
});

test('ambiguous endpoint metadata does not reverse the route', () => {
  for (const name of [
    '8路（工作日06:50--20:00）',
    '8路（金港二环南路口--大里新城（北门））',
    '8路（大里新城--大里新城）',
  ]) {
    const line = { ...reverseDirection(), name };
    assert.equal(orientPublishedRoute(line), line, name);
  }
});
