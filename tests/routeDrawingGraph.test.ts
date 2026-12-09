import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearStopAtNode,
  orderDrawingStopIndices,
  removeNodeAndIncidentEdges,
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
