import { stopTags, type StopTags } from './stopTags';
import type { BusLine } from '../types';
import { fullContestRouteName } from './contestRouteName';
import { routeFamilyIdentity } from './lineIdentity';
import { distanceMeters } from './localTransit';
import type { DrawingGraph, LatLngPoint } from './routeDrawingGraph';
import { graphFromBusLine } from './routeDrawingGraph';
import type { EditorDraft } from './routeEditClient';
import { stopNameKey } from './stopIdentity';
import { createWorkspaceBranch } from './workspaceBranch';

type Stop = StopTags & { name: string; location: LatLngPoint };
export type PlatformChoice = Stop & { meters: number; direction: string };
const meters = (a: LatLngPoint, b: LatLngPoint) => distanceMeters([a.lng, a.lat], [b.lng, b.lat]);

export function choosePlatform(graph: DrawingGraph, id: string, choice?: Stop): DrawingGraph {
  const nodes = graph.nodes.map(node => {
    if (node.id !== id) return node;
    const replacement = choice ? { ...choice.location, name: choice.name, stationLocation: undefined } : {};
    return { ...node, ...replacement, reverseChoices: undefined };
  });
  const edges = !choice ? graph.edges : graph.edges.map(edge => {
    if (edge.fromId !== id && edge.toId !== id) return edge;
    const path = edge.path.slice();
    path[edge.fromId === id ? 0 : path.length - 1] = { ...choice.location };
    return { ...edge, path };
  });
  return { ...graph, nodes, edges };
}

export function reverseDirection(source: EditorDraft, id: string, published: BusLine[], local: BusLine[]) {
  const stops: Stop[] = [...(source.line.via_stops ?? [])].reverse();
  if (source.action || source.workspace?.incomplete || stops.length < 2 || source.line.path.length < 2)
    throw Error('请先完善原线路。');
  const first = stops[0].name, last = stops.at(-1)!.name;
  const family = routeFamilyIdentity(source.line.name);
  const name = fullContestRouteName(source.line.name) + '(' + first + '--' + last + ')';
  const sameStop = (a: Stop | undefined, b: Stop) => a && stopNameKey(a.name) === stopNameKey(b.name)
    && meters(a.location, b.location) <= 250;
  for (const line of [...local, ...published]) {
    if (routeFamilyIdentity(line.name) !== family) continue;
    const via = line.via_stops;
    if (line.name === name || (sameStop(via?.[0], stops[0]) && sameStop(via?.at(-1), stops.at(-1)!)
      && (stopNameKey(first) !== stopNameKey(last) || sameStop(via?.[1], stops[1]))))
      throw Error('已有该方向，请直接编辑。');
  }
  const draft = createWorkspaceBranch(source, id, name);
  const line = draft.line;
  delete line.directionNote;
  line.path.reverse();
  line.stops = [...(line.stops ?? [])].reverse();
  line.via_stops = stops.map(({ name, location, ...tags }) => ({ name, ...stopTags(tags), location: { ...location } }));
  line.start_stop = first;
  line.end_stop = last;
  let graph = graphFromBusLine(line);
  const byName = new Map<string, { stop: Stop; via: Stop[]; i: number; line: string }[]>();
  for (const stop of stops) byName.set(stopNameKey(stop.name), []);
  // A differently named platform is only a suggestion when both neighbours agree.
  const nextByPrevious = new Map<string, number[]>();
  for (let j = 1; j < stops.length - 1; j++) {
    const key = stopNameKey(stops[j - 1].name);
    nextByPrevious.set(key, [...(nextByPrevious.get(key) ?? []), j]);
  }
  for (const route of published) {
    if (route.suspended) continue;
    const via: Stop[] = route.via_stops ?? [];
    const label = fullContestRouteName(route.name);
    via.forEach((stop, i) => {
      const key = stopNameKey(stop.name);
      byName.get(key)?.push({ stop, via, i, line: label });
      if (!i || i === via.length - 1) return;
      for (const j of nextByPrevious.get(stopNameKey(via[i-1].name)) ?? []) {
        const target = stopNameKey(stops[j].name);
        if (target !== key && sameStop(via[i-1], stops[j-1]) && sameStop(via[i+1], stops[j+1])
            && meters(stop.location, stops[j].location) <= 80)
          byName.get(target)?.push({ stop, via, i, line: label });
      }
    });
  }
  const nodes = graph.nodes.filter(node => node.isStop);
  stops.forEach((stop, index) => {
    const choices = new Map<string, PlatformChoice>();
    for (const { stop: other, via, i, line } of byName.get(stopNameKey(stop.name)) ?? []) {
      const distance = meters(stop.location, other.location);
      if (distance < 3 || distance > 200) continue;
      const key = other.location.lng + ',' + other.location.lat;
      const matches = index > 0 && index < stops.length - 1 && sameStop(via[i-1], stops[index-1])
        && sameStop(via[i+1], stops[index+1]);
      if (stopNameKey(other.name) !== stopNameKey(stop.name) && !matches) continue;
      if (choices.has(key) && !matches) continue;
      choices.set(key, { name: other.name, location: { ...other.location }, meters: Math.round(distance),
        direction: matches ? line + ' → ' + via[i+1].name : '' });
    }
    const options = [...choices.values()].sort((a,b) => a.meters - b.meters);
    const node = nodes[index];
    if (options.length === 1 && stopNameKey(options[0].name) === stopNameKey(stop.name) && options[0].direction && options[0].meters <= 60) {
      graph = choosePlatform(graph, node.id, options[0]);
      const matched = graph.nodes.find(n => n.id === node.id)!;
      matched.matchedPlatform = true;
      line.via_stops![index].location = { ...options[0].location };
    } else node.reverseChoices = options;
  });
  draft.workspace = { ...draft.workspace, graph, changed: true, incomplete: true, reversePending: true };
  return draft;
}
