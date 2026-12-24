import { reversedStops } from './routeDirectionGuard';
import { orderedStopProjection } from './orderedStopProjection';
import type { BusLine } from '../types';
import { normalizeStopType, normalizeTimedNote, type StopType } from './cityDatasetV2';
import { stopNameKey } from './stopIdentity';

export type LatLngPoint = { lng: number; lat: number };

export type DrawnNode = {
  id: string;
  lng: number;
  lat: number;
  name: string;
  isStop: boolean;
  stopType?: StopType;
  timedNote?: string;
  stationLocation?: LatLngPoint;
  wasMovedStop?: true;
  roadSuggested?: boolean;
  matchedPlatform?: true;
  reviewIncomingRoad?: true;
  reverseChoices?: import("./reverseDirection").PlatformChoice[];
};

export type DrawnEdge = {
  id: string;
  fromId: string;
  toId: string;
  path: LatLngPoint[];
};

export type DrawingGraph = {
  nodes: DrawnNode[];
  edges: DrawnEdge[];
  startNodeId: string | null;
};

export const EMPTY_DRAWING_GRAPH: DrawingGraph = {
  nodes: [],
  edges: [],
  startNodeId: null,
};

export function nodeDegree(edges: DrawnEdge[], nodeId: string): number {
  let count = 0;
  for (const edge of edges) {
    if (edge.fromId === nodeId || edge.toId === nodeId) count++;
  }
  return count;
}

export function hasEdgeBetween(edges: DrawnEdge[], aId: string, bId: string): boolean {
  return edges.some(
    e => (e.fromId === aId && e.toId === bId) || (e.fromId === bId && e.toId === aId),
  );
}

export function canConnectNodes(graph: DrawingGraph, aId: string | null, bId: string): boolean {
  if (!aId || aId === bId) return false;
  if (nodeDegree(graph.edges, aId) >= 2) return false;
  if (nodeDegree(graph.edges, bId) >= 2) return false;
  if (hasEdgeBetween(graph.edges, aId, bId)) return false;
  return true;
}

/** Build a DrawingGraph from an existing BusLine (loading stops as nodes and path slices as edges). */
export function graphFromBusLine(line: BusLine): DrawingGraph {
  const path = line.path ?? [];
  const stops = line.via_stops ?? [];
  if (!path.length) return EMPTY_DRAWING_GRAPH;

  const nodes: DrawnNode[] = [];
  const edges: DrawnEdge[] = [];

  const firstStop = stops[0];
  const startsAtFirstStop = Boolean(
    firstStop &&
      Math.abs(path[0][0] - firstStop.location.lng) < 1e-4 &&
      Math.abs(path[0][1] - firstStop.location.lat) < 1e-4,
  );

  if (!startsAtFirstStop) {
    nodes.push({ id: 'start', lng: path[0][0], lat: path[0][1], isStop: false, name: '' });
  }

  let prevSeg = 0;
  const matches = orderedStopProjection(stops, path);
  let prevPt: LatLngPoint = { lng: path[0][0], lat: path[0][1] };

  const pushUnique = (list: LatLngPoint[], pt: LatLngPoint) => {
    const prev = list[list.length - 1];
    if (!prev || prev.lng !== pt.lng || prev.lat !== pt.lat) list.push(pt);
  };

  for (const [i, stop] of stops.entries()) {
    const { lng, lat } = stop.location;
    const { segment: bestSeg, ...bestPt } = matches[i];

    const id = `${String(stop.id || 'stop')}:${i}`;
    const stopType = normalizeStopType(stop.stopType);
    const timedNote = normalizeTimedNote(stop.timedNote);
    const node: DrawnNode = {
      id, lng, lat, name: stop.name, isStop: true,
      ...(stopType && stopType !== 'standard' ? { stopType } : {}),
      ...(timedNote ? { timedNote } : {}),
    };
    const prevNode = nodes[nodes.length - 1];
    nodes.push(node);
    if (prevNode) {
      const slice: LatLngPoint[] = [];
      pushUnique(slice, prevPt);
      for (let k = prevSeg + 1; k <= bestSeg; k++) {
        pushUnique(slice, { lng: path[k][0], lat: path[k][1] });
      }
      pushUnique(slice, bestPt);
      edges.push({
        id: `edge_${prevNode.id}_${id}`,
        fromId: prevNode.id,
        toId: id,
        path: slice.length >= 2 ? slice : [{ lng: prevNode.lng, lat: prevNode.lat }, { lng, lat }],
      });
    }
    prevSeg = bestSeg;
    prevPt = bestPt;
  }

  const lastPath = path[path.length - 1];
  const lastNode = nodes[nodes.length - 1];
  const endsAtLastStop = Boolean(
    lastNode &&
      Math.abs(lastPath[0] - lastNode.lng) < 1e-4 &&
      Math.abs(lastPath[1] - lastNode.lat) < 1e-4,
  );
  if (!endsAtLastStop && lastNode) {
    const endNode: DrawnNode = { id: 'end', lng: lastPath[0], lat: lastPath[1], name: '', isStop: false };
    nodes.push(endNode);
    const slice: LatLngPoint[] = [];
    pushUnique(slice, prevPt);
    for (let k = prevSeg + 1; k < path.length; k++) {
      pushUnique(slice, { lng: path[k][0], lat: path[k][1] });
    }
    edges.push({
      id: `edge_${lastNode.id}_end`,
      fromId: lastNode.id,
      toId: endNode.id,
      path: slice.length >= 2 ? slice : [{ lng: lastNode.lng, lat: lastNode.lat }, { lng: endNode.lng, lat: endNode.lat }],
    });
  }

  return {
    nodes,
    edges,
    startNodeId: nodes.length > 0 ? nodes[nodes.length - 1].id : null,
  };
}

/**
 * Cuts the segment containing `edgeId` between its two bounding stops (or endpoints).
 * Any intermediate non-stop degree-2 waypoints strictly inside that span are also removed
 * so the two stops are cleanly disconnected and ready to be re-routed.
 */
export function cutSpanAtEdge(graph: DrawingGraph, edgeId: string): { graph: DrawingGraph; freedEndId: string | null } {
  const targetEdge = graph.edges.find(e => e.id === edgeId);
  if (!targetEdge) return { graph, freedEndId: graph.startNodeId };

  const nodeById = new Map(graph.nodes.map(n => [n.id, n]));
  const edgesToRemove = new Set<string>([targetEdge.id]);
  const nodesToRemove = new Set<string>();

  const walkSide = (startId: string, cameFromEdgeId: string): string => {
    let currId = startId;
    let prevEdgeId = cameFromEdgeId;
    while (true) {
      const node = nodeById.get(currId);
      if (!node || node.isStop) return currId;
      const incident = graph.edges.filter(e => e.fromId === currId || e.toId === currId);
      if (incident.length !== 2) return currId;
      const nextEdge = incident.find(e => e.id !== prevEdgeId);
      if (!nextEdge || edgesToRemove.has(nextEdge.id)) return currId;
      nodesToRemove.add(currId);
      edgesToRemove.add(nextEdge.id);
      currId = nextEdge.fromId === currId ? nextEdge.toId : nextEdge.fromId;
      prevEdgeId = nextEdge.id;
    }
  };

  const endA = walkSide(targetEdge.fromId, targetEdge.id);
  walkSide(targetEdge.toId, targetEdge.id);

  const nextEdges = graph.edges.filter(e => !edgesToRemove.has(e.id));
  const nextNodes = graph.nodes.filter(n => !nodesToRemove.has(n.id));
  const freedEndId = nextNodes.some(n => n.id === endA) ? endA : (nextNodes[0]?.id ?? null);

  return {
    graph: {
      nodes: nextNodes,
      edges: nextEdges,
      startNodeId: freedEndId,
    },
    freedEndId,
  };
}

/**
 * Cuts all edges and strictly intermediate nodes along the shortest path between `aId` and `bId`.
 * Both `aId` and `bId` themselves remain in the graph as endpoints ready to be reconnected.
 */
export function cutBetweenNodes(
  graph: DrawingGraph,
  aId: string,
  bId: string,
): { graph: DrawingGraph; cut: boolean } {
  if (!aId || !bId || aId === bId) return { graph, cut: false };

  const adj = new Map<string, { edge: DrawnEdge; nextId: string }[]>();
  for (const n of graph.nodes) adj.set(n.id, []);
  for (const e of graph.edges) {
    adj.get(e.fromId)?.push({ edge: e, nextId: e.toId });
    adj.get(e.toId)?.push({ edge: e, nextId: e.fromId });
  }

  // BFS for shortest path (fewest edges) from aId to bId
  const prev = new Map<string, { fromId: string; edgeId: string }>();
  const visited = new Set<string>([aId]);
  const queue: string[] = [aId];
  let found = false;

  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (curr === bId) {
      found = true;
      break;
    }
    for (const { edge, nextId } of adj.get(curr) ?? []) {
      if (visited.has(nextId)) continue;
      visited.add(nextId);
      prev.set(nextId, { fromId: curr, edgeId: edge.id });
      queue.push(nextId);
    }
  }

  if (!found) return { graph, cut: false };

  const edgesToRemove = new Set<string>();
  const nodesToRemove = new Set<string>();
  let cursor = bId;
  while (cursor !== aId) {
    const step = prev.get(cursor);
    if (!step) break;
    edgesToRemove.add(step.edgeId);
    if (cursor !== bId) nodesToRemove.add(cursor);
    cursor = step.fromId;
  }

  const nextEdges = graph.edges.filter(e => !edgesToRemove.has(e.id));
  const nextNodes = graph.nodes.filter(n => !nodesToRemove.has(n.id));

  return {
    graph: {
      nodes: nextNodes,
      edges: nextEdges,
      startNodeId: aId,
    },
    cut: true,
  };
}

function runsAgainstReference(nodes: readonly DrawnNode[], reference: readonly DrawnNode[], loop = false) {
  const ranks = new Map(reference.map((node, index) => [node.id, index]));
  const positions = nodes.flatMap(node => ranks.get(node.id) ?? []);
  if (!loop && reference.length && positions.length < 2) {
    const original = reference.filter(node => node.isStop);
    const current = nodes.filter(node => node.isStop);
    if (reversedStops(original, current)) return true;
    if (reversedStops(original, current.slice().reverse())) return false;
  }
  return positions.slice(1).reduce((score, position, index) => {
    const step = position - positions[index];
    if (!loop) return score + Math.sign(step);
    return score + (Math.abs(step) > reference.length / 2 ? -Math.sign(step) : Math.sign(step));
  }, 0) < 0;
}

/**
 * Serializes a DrawingGraph into a single ordered polyline and ordered stop list.
 * Rejects disconnected graphs or branched graphs (degree > 2).
 */
export function serializeDrawingGraph(
  graph: DrawingGraph,
  reference: readonly DrawnNode[] = [],
  trimTerminalTails = false,
): { polyline: LatLngPoint[]; stops: { name: string; location: LatLngPoint }[] } | { error: string } {
  const { nodes, edges } = graph;
  if (nodes.length < 2 || edges.length === 0) {
    return { error: '请至少绘制两个相连的节点后再提交。' };
  }

  const adj = new Map<string, DrawnEdge[]>();
  for (const n of nodes) adj.set(n.id, []);
  for (const e of edges) {
    adj.get(e.fromId)?.push(e);
    adj.get(e.toId)?.push(e);
  }

  // Filter out completely isolated non-stop nodes? No, check connected nodes:
  const activeNodes = nodes.filter(n => (adj.get(n.id)?.length ?? 0) > 0);
  if (activeNodes.length < 2) {
    return { error: '请至少绘制两个相连的节点后再提交。' };
  }

  for (const n of activeNodes) {
    if ((adj.get(n.id)?.length ?? 0) > 2) {
      return { error: '线路不能包含分叉支线，请先切断多余线段。' };
    }
  }

  // Pick traversal start: prefer the earliest degree-1 endpoint in `nodes` order
  const endpoints = activeNodes.filter(n => (adj.get(n.id)?.length ?? 0) === 1);
  if (endpoints.length !== 0 && endpoints.length !== 2) {
    return { error: '线路存在未连接的断点，请先将断点重新连接后再提交。' };
  }

  const closed = endpoints.length === 0;
  const stopIds = new Set(activeNodes.filter(node => node.isStop).map(node => node.id));
  const loopStart = closed && reference.find(node => stopIds.has(node.id));
  const startNode = endpoints[0] ?? (loopStart ? activeNodes.find(node => node.id === loopStart.id) : undefined)
    ?? activeNodes.find(n => n.isStop) ?? activeNodes[0];
  const nodeById = new Map(nodes.map(n => [n.id, n]));
  const visitedEdges = new Set<string>();
  const visitedNodes = new Set<string>([startNode.id]);
  const orderedNodes: DrawnNode[] = [startNode];
  const indexByNode = new Map([[startNode.id, 0]]);
  const polyline: LatLngPoint[] = [{ lng: startNode.lng, lat: startNode.lat }];

  let curr = startNode;
  while (true) {
    const nextEdge = (adj.get(curr.id) ?? []).find(e => !visitedEdges.has(e.id));
    if (!nextEdge) break;
    visitedEdges.add(nextEdge.id);
    const forward = nextEdge.fromId === curr.id;
    const nextId = forward ? nextEdge.toId : nextEdge.fromId;
    const segPoints = forward ? nextEdge.path : [...nextEdge.path].reverse();
    for (const p of segPoints) {
      const last = polyline[polyline.length - 1];
      if (!last || last.lng !== p.lng || last.lat !== p.lat) {
        polyline.push({ lng: p.lng, lat: p.lat });
      }
    }
    const nextNode = nodeById.get(nextId);
    if (!nextNode) break;
    const last = polyline[polyline.length - 1];
    if (!last || last.lng !== nextNode.lng || last.lat !== nextNode.lat) {
      polyline.push({ lng: nextNode.lng, lat: nextNode.lat });
    }
    if (!visitedNodes.has(nextNode.id)) {
      visitedNodes.add(nextNode.id);
      orderedNodes.push(nextNode);
      indexByNode.set(nextNode.id, polyline.length - 1);
      curr = nextNode;
    } else {
      // Closed loop returned to startNode
      break;
    }
  }

  if (visitedEdges.size !== edges.length || visitedNodes.size !== nodes.length) {
    return { error: '线路不完整，存在未连接的断点或孤立节点，请先连接完整后再提交。' };
  }

  // Retain the direction given by the original nodes, even when a terminal has moved.
  const againstReference = runsAgainstReference(orderedNodes, reference, closed);
  if (againstReference) {
    orderedNodes.reverse();
    if (closed) orderedNodes.unshift(orderedNodes.pop()!);
  }
  const stopNodes = orderedNodes.filter(node => node.isStop);
  // The closing edge revisits the departure node. Count the arrival as a
  // separate visit without duplicating an editable node or a segment.
  if (closed && stopNodes.length >= 2) stopNodes.push(stopNodes[0]);
  let validPath = polyline;
  if (trimTerminalTails && endpoints.length === 2 && stopNodes.length >= 2) {
    const first = indexByNode.get(stopNodes[0].id)!;
    const last = indexByNode.get(stopNodes.at(-1)!.id)!;
    validPath = polyline.slice(Math.min(first, last), Math.max(first, last) + 1);
  }
  if (againstReference) validPath.reverse();
  const stops = stopNodes.map(node => ({
    name: node.name,
    location: node.stationLocation ?? { lng: node.lng, lat: node.lat },
    ...(node.stopType && node.stopType !== 'standard' ? { stopType: node.stopType } : {}),
    ...(node.timedNote ? { timedNote: node.timedNote } : {}),
  }));
  return { polyline: validPath, stops };
}

/** Line segments outside the first and last stops of an open direction. */
export function drawingTerminalTailEdges(nodes: readonly DrawnNode[], edges: readonly DrawnEdge[]) {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const adjacent = new Map<string, DrawnEdge[]>();
  for (const edge of edges) for (const id of [edge.fromId, edge.toId]) {
    const incident = adjacent.get(id) ?? [];
    incident.push(edge);
    adjacent.set(id, incident);
  }
  const invalid = new Set<string>();
  for (const node of nodes) {
    const incident = adjacent.get(node.id);
    if (node.isStop || incident?.length !== 1) continue;
    const tail: string[] = [];
    let current = node.id;
    let edge: DrawnEdge | undefined = incident[0];
    while (edge) {
      tail.push(edge.id);
      current = edge.fromId === current ? edge.toId : edge.fromId;
      if (byId.get(current)?.isStop) {
        for (const id of tail) invalid.add(id);
        break;
      }
      const next = adjacent.get(current);
      edge = next?.length === 2 ? next.find(candidate => candidate.id !== edge?.id) : undefined;
    }
  }
  return invalid;
}

/** Clear stop metadata on a single node while preserving the node and its incident edges. */
export function clearStopAtNode(graph: DrawingGraph, nodeId: string): DrawingGraph {
  const idx = graph.nodes.findIndex(n => n.id === nodeId);
  if (idx === -1 || !graph.nodes[idx].isStop) return graph;
  const nodes = graph.nodes.map((n, i) => (i === idx ? { ...n, isStop: false, name: '', stopType: undefined, timedNote: undefined, stationLocation: undefined } : n));
  return { ...graph, nodes };
}

/** Delete a node and remove all edges incident to it (disconnecting its former neighbors). */
export function removeNodeAndIncidentEdges(
  graph: DrawingGraph,
  nodeId: string,
): { graph: DrawingGraph; nextSelectedId: string | null } {
  if (!graph.nodes.some(n => n.id === nodeId)) {
    return { graph, nextSelectedId: graph.startNodeId };
  }
  const neighborIds: string[] = [];
  const nextEdges: DrawnEdge[] = [];
  for (const edge of graph.edges) {
    if (edge.fromId === nodeId) {
      neighborIds.push(edge.toId);
    } else if (edge.toId === nodeId) {
      neighborIds.push(edge.fromId);
    } else {
      nextEdges.push(edge);
    }
  }
  const nextNodes = graph.nodes.filter(n => n.id !== nodeId);
  const validIds = new Set(nextNodes.map(n => n.id));
  const nextSelectedId =
    neighborIds.find(id => validIds.has(id)) ??
    (graph.startNodeId && validIds.has(graph.startNodeId) ? graph.startNodeId : null) ??
    (nextNodes.length > 0 ? nextNodes[nextNodes.length - 1].id : null);

  return {
    graph: { nodes: nextNodes, edges: nextEdges, startNodeId: nextSelectedId },
    nextSelectedId,
  };
}

export function swapDrawingStopNames(nodes: DrawnNode[], firstId: string, secondId: string): DrawnNode[] {
  const first = nodes.find(node => node.id === firstId && node.isStop);
  const second = nodes.find(node => node.id === secondId && node.isStop);
  if (!first || !second || first.name === second.name) return nodes;
  return nodes.map(node => node === first ? { ...node, name: second.name }
    : node === second ? { ...node, name: first.name } : node);
}

export function isClosedDrawing(nodes: DrawnNode[], edges: DrawnEdge[]) {
  if (nodes.length < 3 || edges.length !== nodes.length) return false;
  const adjacent = new Map(nodes.map(node => [node.id, [] as string[]]));
  for (const edge of edges) {
    adjacent.get(edge.fromId)?.push(edge.toId);
    adjacent.get(edge.toId)?.push(edge.fromId);
  }
  const reached = new Set([nodes[0].id]);
  for (const id of reached) {
    const neighbors = adjacent.get(id);
    if (neighbors?.length !== 2) return false;
    for (const neighbor of neighbors) reached.add(neighbor);
  }
  return reached.size === nodes.length;
}

export function drawingRouteEndpoints(
  graph: Pick<DrawingGraph, 'nodes' | 'edges'>, reference: readonly DrawnNode[] = [],
) {
  const ordered = orderDrawingStopIndices(graph.nodes, graph.edges, reference)
    .map(index => graph.nodes[index])
    .filter((node): node is DrawnNode => Boolean(node));
  const stops = ordered.filter(node => node.isStop && node.name?.trim());
  const firstStop = stops[0] ?? ordered[0];
  const lastStop = isClosedDrawing(graph.nodes, graph.edges) ? firstStop : stops.at(-1) ?? ordered.at(-1);
  return {
    start: stops[0]?.name.trim(),
    end: lastStop?.name.trim() || undefined,
    startLocation: firstStop ? { lng: firstStop.lng, lat: firstStop.lat } : undefined,
    endLocation: lastStop ? { lng: lastStop.lng, lat: lastStop.lat } : undefined,
  };
}

export function orderDrawingStopIndices(nodes: DrawnNode[], edges: DrawnEdge[], reference: readonly DrawnNode[] = []): number[] {
  if (!nodes.length) return [];
  const indexById = new Map<string, number>();
  const adj = new Map<string, DrawnEdge[]>();
  nodes.forEach((n, idx) => {
    indexById.set(n.id, idx);
    adj.set(n.id, []);
  });
  for (const edge of edges) {
    adj.get(edge.fromId)?.push(edge);
    adj.get(edge.toId)?.push(edge);
  }

  const visited = new Set<string>();
  const orderedIndices: number[] = [];

  const walkFrom = (startId: string) => {
    const indices: number[] = [];
    let currId: string | null = startId;
    while (currId && !visited.has(currId)) {
      visited.add(currId);
      const idx = indexById.get(currId);
      if (idx !== undefined) indices.push(idx);
      const currentId: string = currId;
      const nextEdge: DrawnEdge | undefined = (adj.get(currentId) ?? []).find(e => {
        const other = e.fromId === currentId ? e.toId : e.fromId;
        return !visited.has(other);
      });
      if (!nextEdge) break;
      currId = nextEdge.fromId === currentId ? nextEdge.toId : nextEdge.fromId;
    }
    return indices;
  };

  // Keep disconnected pieces in their original order, including isolated terminal stops.
  for (const node of nodes) {
    if (visited.has(node.id)) continue;
    const component = new Set([node.id]);
    let firstEnd: string | undefined;
    for (const id of component) {
      const incident = adj.get(id) ?? [];
      if (incident.length === 1 && (!firstEnd || indexById.get(id)! < indexById.get(firstEnd)!)) firstEnd = id;
      for (const edge of incident) {
        const nextId = edge.fromId === id ? edge.toId : edge.fromId;
        if (indexById.has(nextId)) component.add(nextId);
      }
    }
    const isStop = (id: string) => component.has(id) && nodes[indexById.get(id)!].isStop;
    const loopStart = !firstEnd && (reference.find(original => isStop(original.id)) ??
      nodes.find(candidate => isStop(candidate.id)));
    const indices = walkFrom(firstEnd ?? (loopStart ? loopStart.id : node.id));
    if (runsAgainstReference(indices.map(index => nodes[index]), reference, Boolean(loopStart))) {
      indices.reverse();
      if (loopStart) indices.unshift(indices.pop()!);
    }
    orderedIndices.push(...indices.filter(index => nodes[index].isStop));
  }
  return orderedIndices;
}

export type DrawingEdgePosition = { edgeId: string; segmentIndex: number; ratio: number };
export type DrawingPixel = { x: number; y: number };

export function pickDrawingEdge(
  edges: DrawnEdge[], pointer: DrawingPixel, project: (point: LatLngPoint) => DrawingPixel, tolerance = 8,
): DrawingEdgePosition | undefined {
  let bestDistance = tolerance;
  let hit: DrawingEdgePosition | undefined;
  for (const edge of edges) {
    if (edge.path.length < 2) continue;
    let from = project(edge.path[0]);
    for (let index = 0; index < edge.path.length - 1; index++) {
      const to = project(edge.path[index + 1]);
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const lengthSquared = dx * dx + dy * dy;
      if (lengthSquared) {
        const ratio = Math.max(0, Math.min(1, ((pointer.x - from.x) * dx + (pointer.y - from.y) * dy) / lengthSquared));
        const distance = Math.hypot(pointer.x - from.x - ratio * dx, pointer.y - from.y - ratio * dy);
        if (distance < bestDistance) {
          bestDistance = distance;
          hit = { edgeId: edge.id, segmentIndex: index, ratio };
        }
      }
      from = to;
    }
  }
  return hit;
}

function pointOnDrawingEdge(edge: DrawnEdge, position: DrawingEdgePosition) {
  const start = edge.path[position.segmentIndex];
  const end = edge.path[position.segmentIndex + 1];
  if (!start || !end) return;
  const { ratio } = position;
  return ratio <= 0 ? start : ratio >= 1 ? end : {
    lng: start.lng + ratio * (end.lng - start.lng),
    lat: start.lat + ratio * (end.lat - start.lat),
  };
}

export function insertStopOnDrawingEdge(
  graph: DrawingGraph,
  position: DrawingEdgePosition,
  stop: { id: string; name: string; stopType?: StopType; timedNote?: string },
): DrawingGraph {
  const edge = graph.edges.find(candidate => candidate.id === position.edgeId);
  const point = edge && pointOnDrawingEdge(edge, position);
  if (!edge || !point) return graph;

  const { ratio } = position;
  const endpoint = graph.nodes.find(node =>
    (node.id === edge.fromId || node.id === edge.toId) && node.lng === point.lng && node.lat === point.lat);
  if (endpoint) {
    return endpoint.isStop ? graph : {
      ...graph,
      nodes: graph.nodes.map(node => node.id === endpoint.id ? {
        ...node,
        name: stop.name,
        isStop: true,
        stopType: stop.stopType,
        timedNote: stop.timedNote,
        wasMovedStop: undefined,
      } : node),
    };
  }

  const firstPath = edge.path.slice(0, position.segmentIndex + 1);
  const secondPath = edge.path.slice(position.segmentIndex + 1);
  if (ratio > 0) firstPath.push(point);
  if (ratio < 1) secondPath.unshift(point);
  const nodeIndex = Math.max(
    graph.nodes.findIndex(node => node.id === edge.fromId),
    graph.nodes.findIndex(node => node.id === edge.toId),
  );
  const nodes = [...graph.nodes];
  nodes.splice(nodeIndex, 0, { ...point, ...stop, isStop: true });
  const edges = graph.edges.flatMap(candidate => candidate.id === edge.id ? [
    { id: stop.id + ':before', fromId: edge.fromId, toId: stop.id, path: firstPath },
    { id: stop.id + ':after', fromId: stop.id, toId: edge.toId, path: secondPath },
  ] : [candidate]);
  return { ...graph, nodes, edges };
}


export type StopMoveDestination = {
  point: LatLngPoint;
  position?: DrawingEdgePosition;
  mergeNodeId?: string;
  stationLocation?: LatLngPoint;
};

export function findStopMoveDestination(
  graph: DrawingGraph, sourceId: string, pointer: DrawingPixel,
  project: (point: LatLngPoint) => DrawingPixel, knownStops: readonly { name: string; location: LatLngPoint }[],
): StopMoveDestination | undefined {
  const source = graph.nodes.find(node => node.id === sourceId && node.isStop);
  if (!source) return;
  const name = stopNameKey(source.name);
  const distance = (point: DrawingPixel) => Math.hypot(point.x - pointer.x, point.y - pointer.y);
  let bestDistance = 17;
  let target: StopMoveDestination | undefined;
  for (const node of graph.nodes) {
    if (node.id === sourceId || !node.isStop || stopNameKey(node.name) !== name || !nodeDegree(graph.edges, node.id)) continue;
    const pixelDistance = distance(project(node));
    if (pixelDistance >= bestDistance) continue;
    bestDistance = pixelDistance;
    target = { point: node, mergeNodeId: node.id };
  }
  if (target) return target;
  const original = source.stationLocation ?? source;
  for (const stop of knownStops) {
    if (stopNameKey(stop.name) !== name || (stop.location.lng === original.lng && stop.location.lat === original.lat)) continue;
    const pixel = project(stop.location);
    const pixelDistance = distance(pixel);
    if (pixelDistance >= bestDistance) continue;
    const position = pickDrawingEdge(graph.edges, pixel, project, 14);
    const edge = position && graph.edges.find(candidate => candidate.id === position.edgeId);
    const point = edge && position && pointOnDrawingEdge(edge, position);
    if (!point) continue;
    bestDistance = pixelDistance;
    target = { point, position, stationLocation: stop.location };
  }
  if (target) return target;
  const position = pickDrawingEdge(graph.edges, pointer, project, 24);
  const edge = position && graph.edges.find(candidate => candidate.id === position.edgeId);
  const point = edge && position && pointOnDrawingEdge(edge, position);
  return point ? { point, position } : undefined;
}

/** Move station metadata along the drawn trace without discarding the original geometry. */
export function moveStopOnDrawingEdge(graph: DrawingGraph, sourceId: string, destination: StopMoveDestination, newId: string) {
  const source = graph.nodes.find(node => node.id === sourceId && node.isStop);
  if (!source) return;
  const cleared = clearStopAtNode(graph, sourceId);
  const retired: DrawingGraph = { ...cleared, nodes: cleared.nodes.map(node =>
    node.id === sourceId ? { ...node, wasMovedStop: true } : node) };
  if (destination.mergeNodeId) {
    const existing = graph.nodes.find(node => node.id === destination.mergeNodeId && node.isStop);
    if (!existing || existing.id === sourceId || stopNameKey(existing.name) !== stopNameKey(source.name)) return;
    return { graph: retired, selectedId: existing.id };
  }
  if (!destination.position || (destination.point.lng === source.lng && destination.point.lat === source.lat &&
    !destination.stationLocation)) return;
  const inserted = insertStopOnDrawingEdge(retired, destination.position, {
    id: newId,
    name: source.name,
    stopType: source.stopType,
    timedNote: source.timedNote,
  });
  if (inserted === retired) return;
  const selected = inserted.nodes.find(node => node.isStop && (node.id === newId ||
    cleared.nodes.some(previous => previous.id === node.id && !previous.isStop)));
  if (!selected) return;
  const next = { ...inserted, nodes: inserted.nodes.map(node => node.id === selected.id
    ? { ...node, stationLocation: destination.stationLocation } : node) };
  return { graph: next, selectedId: selected.id };
}
