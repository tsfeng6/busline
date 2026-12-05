import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canConnectNodes,
  cutBetweenNodes,
  cutSpanAtEdge,
  graphFromBusLine,
  nodeDegree,
  serializeDrawingGraph,
  type DrawingGraph,
} from '../src/utils/routeDrawingGraph';
import type { BusLine } from '../src/types';

test('graphFromBusLine, cutSpanAtEdge, reconnect, and serializeDrawingGraph work end-to-end', () => {
  const line: BusLine = {
    id: 'r1',
    name: '1路(甲--丙)',
    city: '杭州市',
    path: [
      [120.1, 30.2],
      [120.15, 30.22],
      [120.2, 30.24],
      [120.25, 30.26],
      [120.3, 30.28],
    ],
    stops: [],
    via_stops: [
      { id: 's1', name: '甲', location: { lng: 120.1, lat: 30.2 } },
      { id: 's2', name: '乙', location: { lng: 120.2, lat: 30.24 } },
      { id: 's3', name: '丙', location: { lng: 120.3, lat: 30.28 } },
    ],
  };

  const graph = graphFromBusLine(line);
  assert.equal(graph.nodes.length, 3);
  assert.equal(graph.edges.length, 2);
  assert.equal(nodeDegree(graph.edges, graph.nodes[0].id), 1);
  assert.equal(nodeDegree(graph.edges, graph.nodes[1].id), 2);
  assert.equal(nodeDegree(graph.edges, graph.nodes[2].id), 1);

  // Middle node has degree 2 -> cannot connect/branch
  assert.equal(canConnectNodes(graph, graph.nodes[1].id, graph.nodes[0].id), false);
  // Two endpoints (degree 1) can connect to close a loop
  assert.equal(canConnectNodes(graph, graph.nodes[2].id, graph.nodes[0].id), true);

  // Cut edge between 乙 and 丙
  const { graph: cutGraph, freedEndId } = cutSpanAtEdge(graph, graph.edges[1].id);
  assert.equal(cutGraph.edges.length, 1);
  assert.equal(freedEndId, graph.nodes[1].id);
  assert.equal(nodeDegree(cutGraph.edges, graph.nodes[1].id), 1);
  assert.equal(nodeDegree(cutGraph.edges, graph.nodes[2].id), 0);

  // Disconnected graph cannot serialize until reconnected
  const bad = serializeDrawingGraph(cutGraph);
  assert.ok('error' in bad);

  // Re-route from 乙 -> 新站 -> 丙
  const newNode = { id: 'new1', lng: 120.24, lat: 30.29, name: '新站', isStop: true };
  const reconnected: DrawingGraph = {
    nodes: [...cutGraph.nodes, newNode],
    edges: [
      ...cutGraph.edges,
      {
        id: 'e_new_1',
        fromId: graph.nodes[1].id,
        toId: newNode.id,
        path: [{ lng: 120.2, lat: 30.24 }, { lng: 120.24, lat: 30.29 }],
      },
      {
        id: 'e_new_2',
        fromId: newNode.id,
        toId: graph.nodes[2].id,
        path: [{ lng: 120.24, lat: 30.29 }, { lng: 120.3, lat: 30.28 }],
      },
    ],
    startNodeId: graph.nodes[2].id,
  };

  const ok = serializeDrawingGraph(reconnected);
  assert.ok(!('error' in ok));
  assert.deepEqual(ok.stops.map(s => s.name), ['甲', '乙', '新站', '丙']);

  // cutBetweenNodes removes intermediate nodes & edges between two chosen nodes
  const { graph: multiCut, cut } = cutBetweenNodes(reconnected, graph.nodes[0].id, graph.nodes[2].id);
  assert.equal(cut, true);
  assert.equal(multiCut.nodes.length, 2); // only 甲 and 丙 remain
  assert.equal(multiCut.edges.length, 0);
});
