import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearStopAtNode,
  drawingRouteEndpoints,
  drawingTerminalTailEdges,
  findStopMoveDestination,
  moveStopOnDrawingEdge,
  insertStopOnDrawingEdge,
  orderDrawingStopIndices,
  pickDrawingEdge,
  removeNodeAndIncidentEdges,
  serializeDrawingGraph,
  swapDrawingStopNames,
  type DrawingGraph,
} from '../src/utils/routeDrawingGraph';

function sampleGraph(): DrawingGraph {
  return {
    nodes: [
      { id: 'n1', lng: 116.1, lat: 39.9, name: '站点1', isStop: true },
      { id: 'n2', lng: 116.2, lat: 39.9, name: '站点2', isStop: true },
      { id: 'n3', lng: 116.3, lat: 39.9, name: '站点3', isStop: true },
    ],
    edges: [
      { id: 'e1', fromId: 'n1', toId: 'n2', path: [{ lng: 116.1, lat: 39.9 }, { lng: 116.2, lat: 39.9 }] },
      { id: 'e2', fromId: 'n2', toId: 'n3', path: [{ lng: 116.2, lat: 39.9 }, { lng: 116.3, lat: 39.9 }] },
    ],
    startNodeId: 'n2',
  };
}

test('drawingRouteEndpoints returns the first and last named stop in route order', () => {
  assert.deepEqual(drawingRouteEndpoints(sampleGraph()), {
    start: '站点1',
    end: '站点3',
    startLocation: { lng: 116.1, lat: 39.9 },
    endLocation: { lng: 116.3, lat: 39.9 },
  });
});

test('clearStopAtNode clears stop metadata while keeping node and both incident edges intact', () => {
  const g = sampleGraph();
  const next = clearStopAtNode(g, 'n2');
  assert.equal(next.nodes.length, 3);
  assert.equal(next.edges.length, 2);
  assert.equal(next.nodes[1].isStop, false);
  assert.equal(next.nodes[1].name, '');
  assert.deepEqual(orderDrawingStopIndices(next.nodes, next.edges), [0, 2]);
});

test('removeNodeAndIncidentEdges removes node and both edges to its neighbors without reconnecting them', () => {
  const g = sampleGraph();
  const { graph: next, nextSelectedId } = removeNodeAndIncidentEdges(g, 'n2');
  assert.deepEqual(next.nodes.map(n => n.id), ['n1', 'n3']);
  assert.equal(next.edges.length, 0);
  assert.equal(nextSelectedId, 'n1');
  assert.deepEqual(orderDrawingStopIndices(next.nodes, next.edges), [0, 1]);
});

test('orderDrawingStopIndices walks route graph order even if nodes were appended out of order', () => {
  const nodes = [
    { id: 'b', lng: 116.2, lat: 39.9, name: '中间站', isStop: true },
    { id: 'c', lng: 116.3, lat: 39.9, name: '终点站', isStop: true },
    { id: 'a', lng: 116.1, lat: 39.9, name: '起点站', isStop: true },
  ];
  const edges = [
    { id: 'e1', fromId: 'a', toId: 'b', path: [] },
    { id: 'e2', fromId: 'b', toId: 'c', path: [] },
  ];
  // Degree-1 endpoints are 'c' (index 1) and 'a' (index 2); walks from earliest endpoint 'c' -> 'b' -> 'a'
  assert.deepEqual(orderDrawingStopIndices(nodes, edges), [1, 0, 2]);
});

test('deleting either penultimate node keeps isolated terminal stops in their original positions', () => {
  const points = [0, 1, 2, 3, 4].map(index => ({
    id: String(index), name: String(index), lng: index, lat: 0, isStop: true,
  }));
  const graph: DrawingGraph = {
    nodes: points,
    edges: points.slice(1).map((node, index) => ({
      id: 'edge' + index, fromId: points[index].id, toId: node.id, path: [points[index], node],
    })),
    startNodeId: points[4].id,
  };
  for (const deleted of ['1', '3']) {
    const { graph: updated } = removeNodeAndIncidentEdges(graph, deleted);
    assert.deepEqual(orderDrawingStopIndices(updated.nodes, updated.edges).map(index => updated.nodes[index].id),
      points.filter(node => node.id !== deleted).map(node => node.id));
  }
});

test('a stop added to a curved and reversed edge follows the route order and retains the geometry', () => {
  const graph = sampleGraph();
  const reversed = [
    { lng: 116.2, lat: 39.9 }, { lng: 116.15, lat: 39.92 }, { lng: 116.1, lat: 39.9 },
  ];
  graph.edges[0] = { id: 'e1', fromId: 'n2', toId: 'n1', path: reversed };
  const hit = pickDrawingEdge(graph.edges, { x: 116.175, y: 39.91 }, point => ({ x: point.lng, y: point.lat }), 0.005);
  assert.ok(hit);
  assert.equal(hit.edgeId, 'e1');
  assert.equal(hit.segmentIndex, 0);
  const updated = insertStopOnDrawingEdge(graph, hit, { id: 'inserted', name: '新站' });
  assert.deepEqual(orderDrawingStopIndices(updated.nodes, updated.edges).map(index => updated.nodes[index].name),
    ['站点1', '新站', '站点2', '站点3']);
  const serialized = serializeDrawingGraph(updated);
  assert.ok('polyline' in serialized);
  assert.deepEqual(serialized.stops.map(stop => stop.name), ['站点1', '新站', '站点2', '站点3']);
  assert.deepEqual(serialized.polyline.filter(point => reversed.some(old => old.lng === point.lng && old.lat === point.lat)), reversed.toReversed());
  const alreadyAtStop = insertStopOnDrawingEdge(graph, { edgeId: 'e1', segmentIndex: 0, ratio: 0 }, { id: 'duplicate', name: '重复' });
  assert.equal(alreadyAtStop, graph);
});

test('swapping stop names keeps the nodes and route geometry in place', () => {
  const graph = sampleGraph();
  const nodes = swapDrawingStopNames(graph.nodes, 'n1', 'n3');
  const before = serializeDrawingGraph(graph);
  const after = serializeDrawingGraph({ ...graph, nodes });
  assert.ok('polyline' in before && 'polyline' in after);
  assert.deepEqual(after.polyline, before.polyline);
  assert.deepEqual(after.stops.map(stop => stop.name), ['站点3', '站点2', '站点1']);
  assert.deepEqual(after.stops.map(stop => stop.location), before.stops.map(stop => stop.location));
  assert.equal(swapDrawingStopNames(nodes, 'n1', 'missing'), nodes);
});

test('rebuilding the first terminal keeps existing direction in the editor and submission', () => {
  const original = sampleGraph();
  const replacement = { ...original.nodes[0], id: 'rebuilt', name: '新始发站' };
  const graph = {
    ...original,
    nodes: [...original.nodes.slice(1), replacement],
    edges: [original.edges[1], { ...original.edges[0], fromId: 'n2', toId: 'rebuilt', path: [...original.edges[0].path].reverse() }],
  };
  const expected = ['新始发站', '站点2', '站点3'];
  assert.deepEqual(orderDrawingStopIndices(graph.nodes, graph.edges, original.nodes).map(index => graph.nodes[index].name), expected);
  const actual = serializeDrawingGraph(graph, original.nodes);
  assert.ok('stops' in actual);
  assert.deepEqual(actual.stops.map(stop => stop.name), expected);
  assert.deepEqual(actual.polyline.map(point => point.lng), [116.1, 116.2, 116.3]);
});

test('moving a stop along a drawn line keeps the original trace and station order', () => {
  const graph = sampleGraph();
  const position = { edgeId: 'e2', segmentIndex: 0, ratio: 0.5 };
  const moved = moveStopOnDrawingEdge(graph, 'n2', { position, point: { lng: 116.25, lat: 39.9 } }, 'moved');
  assert.ok(moved);
  const serialized = serializeDrawingGraph(moved.graph, graph.nodes);
  assert.ok('stops' in serialized);
  assert.deepEqual(serialized.stops.map(stop => stop.name), ['站点1', '站点2', '站点3']);
  assert.equal(serialized.stops[1].location.lng, 116.25);
  assert.deepEqual(serialized.polyline.map(point => point.lng), [116.1, 116.2, 116.25, 116.3]);
  assert.equal(graph.nodes[1].isStop, true);
});

test('dropping on a same-name stop already on the line merges the station without deleting its trace', () => {
  const graph = sampleGraph();
  graph.nodes[2].name = graph.nodes[1].name;
  const moved = moveStopOnDrawingEdge(graph, 'n2', { point: graph.nodes[2], mergeNodeId: 'n3' }, 'unused');
  assert.ok(moved);
  assert.equal(moved.selectedId, 'n3');
  assert.equal(moved.graph.edges, graph.edges);
  const serialized = serializeDrawingGraph(moved.graph, graph.nodes);
  assert.ok('stops' in serialized);
  assert.deepEqual(serialized.stops.map(stop => stop.name), ['站点1', '站点2']);
  assert.equal(moveStopOnDrawingEdge(graph, 'n2', { point: graph.nodes[0], mergeNodeId: 'n1' }, 'unused'), undefined);
});

test('a near-route same-name station shares its actual location without pulling the route off the trace', () => {
  const graph = sampleGraph();
  const station = { name: '站点2', location: { lng: 116.26, lat: 39.902 } };
  const project = ({ lng, lat }: { lng: number; lat: number }) => ({
    x: (lng - 116) * 1000, y: (lat - 39.9) * 1000,
  });
  const destination = findStopMoveDestination(graph, 'n2', { x: 264, y: 4 }, project, [
    { name: '其他站', location: { lng: 116.264, lat: 39.904 } },
    station,
  ]);
  assert.ok(destination);
  assert.equal(destination.stationLocation, station.location);
  const moved = moveStopOnDrawingEdge(graph, 'n2', destination, 'moved');
  assert.ok(moved);
  const serialized = serializeDrawingGraph(moved.graph, graph.nodes);
  assert.ok('stops' in serialized);
  assert.deepEqual(serialized.stops[1].location, station.location);
  assert.ok(serialized.polyline.every(point => point.lat === 39.9));
  assert.equal(findStopMoveDestination(graph, 'n2', { x: 264, y: 200 }, project, [station]), undefined);
});

test('moving either terminal invalidates the exterior edge and removes the old station from publication', () => {
  for (const [source, edgeId, lng, expected] of [
    ['n1', 'e1', 116.15, [116.15, 116.2, 116.3]],
    ['n3', 'e2', 116.25, [116.1, 116.2, 116.25]],
  ] as const) {
    const graph = sampleGraph();
    const moved = moveStopOnDrawingEdge(graph, source, {
      position: { edgeId, segmentIndex: 0, ratio: 0.5 }, point: { lng, lat: 39.9 },
    }, 'moved');
    assert.ok(moved);
    const old = moved.graph.nodes.find(node => node.id === source);
    assert.equal(old?.isStop, false);
    assert.equal(old?.wasMovedStop, true);
    assert.equal(old?.name, '');
    const redEdges = drawingTerminalTailEdges(moved.graph.nodes, moved.graph.edges);
    assert.deepEqual(moved.graph.edges.filter(edge => redEdges.has(edge.id)).map(edge => [edge.fromId, edge.toId].includes(source)), [true]);
    const serialized = serializeDrawingGraph(moved.graph, graph.nodes, true);
    assert.ok('stops' in serialized);
    assert.deepEqual(serialized.stops.map(stop => stop.name), ['站点1', '站点2', '站点3']);
    assert.deepEqual(serialized.polyline.map(point => point.lng), expected);
  }
});

test('a reversed closed loop keeps its original starting station, direction and full trace', () => {
  const original = sampleGraph();
  const [first, second, third] = original.nodes;
  const close = { id: 'close', fromId: third.id, toId: first.id, path: [third, { lng: 116.2, lat: 39.91 }, first] };
  const forward = { ...original, edges: [...original.edges, close] };
  const reversed = { ...forward, nodes: [third, second, first], edges: [close, ...original.edges.toReversed()] };
  const expected = serializeDrawingGraph(forward, original.nodes);
  assert.ok('polyline' in expected);
  assert.equal(expected.polyline.length, 5);
  assert.deepEqual(orderDrawingStopIndices(reversed.nodes, reversed.edges, original.nodes).map(index => reversed.nodes[index].id),
    [first.id, second.id, third.id]);
  assert.deepEqual(serializeDrawingGraph(reversed, original.nodes, true), expected);
});

test('snapping the first stop to a connected same-name stop marks and trims the whole exterior tail', () => {
  const graph = sampleGraph();
  const [start, middle, end] = graph.nodes;
  const tail = { id: 'waypoint', lng: 116.15, lat: 39.9, name: '', isStop: false };
  graph.nodes.splice(1, 0, tail);
  graph.nodes.push({ ...middle, id: 'isolated', lng: 116.201 });
  start.name = '东门公交站';
  middle.name = '东门-2';
  graph.nodes.at(-1)!.name = '东门';
  graph.edges.splice(0, 1, { id: 'outer', fromId: start.id, toId: tail.id, path: [start, tail] },
    { id: 'inner', fromId: tail.id, toId: middle.id, path: [tail, middle] });

  const project = ({ lng, lat }: { lng: number; lat: number }) => ({ x: (lng - 116) * 1000, y: (lat - 39.9) * 1000 });
  const known = [{ name: '东门', location: { lng: 116.201, lat: 39.9 } }];
  const destination = findStopMoveDestination(graph, start.id, project(known[0].location), project, known);
  assert.equal(destination?.mergeNodeId, middle.id, 'connected stops win over isolated nodes and external duplicates');
  assert.ok(destination);

  // The isolated editing point is only a hit-test fixture; disconnected nodes block submission.
  const connected = { ...graph, nodes: graph.nodes.filter(node => node.id !== 'isolated') };
  const moved = moveStopOnDrawingEdge(connected, start.id, destination, 'unused');
  assert.ok(moved);
  assert.equal(moved.selectedId, middle.id);
  assert.equal(moved.graph.edges, connected.edges);
  assert.deepEqual(drawingTerminalTailEdges(moved.graph.nodes, moved.graph.edges), new Set(['outer', 'inner']));
  assert.equal(moved.graph.nodes.find(node => node.id === start.id)?.wasMovedStop, true);

  const saved = serializeDrawingGraph(moved.graph, connected.nodes, true);
  assert.ok('polyline' in saved);
  assert.deepEqual(saved.stops.map(stop => stop.name), [middle.name, end.name]);
  assert.deepEqual(saved.polyline.map(point => point.lng), [middle.lng, end.lng]);
  assert.equal(start.isStop, true, 'the undo snapshot retains the original stop');
});

test('a qualified stop name does not merge, and an off-route match is ignored', () => {
  const graph = sampleGraph();
  const [start, middle] = graph.nodes;
  start.name = '广场（东）';
  middle.name = '广场';
  const project = ({ lng, lat }: { lng: number; lat: number }) => ({ x: (lng - 116) * 1000, y: (lat - 39.9) * 1000 });
  const pointer = { x: 195, y: 0 };
  const destination = findStopMoveDestination(graph, start.id, pointer, project, [
    { name: '广场(东)', location: { lng: 116.195, lat: 39.915 } },
  ]);
  assert.ok(destination?.position);
  assert.equal(destination.mergeNodeId, undefined);
  assert.equal(destination.stationLocation, undefined);
});

test('closed drawing returns to the same stop even with an initial waypoint', () => {
  const graph = sampleGraph();
  const [a,b,c] = graph.nodes;
  graph.edges.push({ id: 'close', fromId: c.id, toId: a.id, path: [c,a] });
  for (const waypoint of [false,true]) {
    a.isStop = !waypoint;
    const first = waypoint ? b : a;
    const result = serializeDrawingGraph(graph, graph.nodes, true);
    assert.ok('stops' in result);
    assert.deepEqual(result.stops.map(stop => stop.name), (waypoint ? [b,c,b] : [a,b,c,a]).map(node => node.name));
    assert.equal(result.polyline[0].lng, first.lng);
    assert.deepEqual(result.polyline.at(-1), result.polyline[0]);
    assert.equal(drawingRouteEndpoints(graph, graph.nodes).end, first.name);
    assert.equal(graph.nodes.length, 3);
  }
  b.isStop = false;
  const single = serializeDrawingGraph(graph);
  assert.ok('stops' in single && single.stops.length === 1);
});
