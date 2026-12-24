import { isClosedDrawing, serializeDrawingGraph } from '../../utils/routeDrawingGraph';
import type { BusLine } from '../../types';
import { fullContestRouteName } from '../../utils/contestRouteName';
import { routeFamilyIdentity } from '../../utils/lineIdentity';
import type { EditorDraft } from '../../utils/routeEditClient';
import type { WorkspaceStep } from './workspaceSubmission';

export type RouteInfo = Pick<BusLine, 'name' | 'busCategory' | 'stopMode' | 'routeNote' | 'v2RouteId'>;
export function routeInfo({ name, busCategory, stopMode, routeNote, v2RouteId }: RouteInfo): RouteInfo {
  return { name, busCategory, stopMode, routeNote, v2RouteId };
}
export function blankDirection(source: EditorDraft, localId: string): EditorDraft {
  return {
    localId, submissionId: source.submissionId ?? source.localId, city: source.city, reason: '',
    line: {
      ...routeInfo(source.line), name: fullContestRouteName(source.line.name),
      id: localId, city: source.city, path: [], stops: [], via_stops: [],
    },
    workspace: { changed: true, incomplete: true },
  };
}

const cityKey = (city: string) => city.trim().replace(/市$/, '');
const origin = (d: EditorDraft) => d.workspace?.routeBase ?? d.workspace?.collectedOriginal ?? d.line;
function key(d: EditorDraft) {
  const base = origin(d);
  return cityKey(d.city) + ':' + (base.v2RouteId || routeFamilyIdentity(base.name) || d.localId);
}
function applyInfo(line: BusLine, info: RouteInfo): BusLine {
  const name = fullContestRouteName(line.name) === fullContestRouteName(info.name)
    ? line.name : fullContestRouteName(info.name);
  return { ...line, name, routeNote: info.routeNote, busCategory: info.busCategory, stopMode: info.stopMode };
}
function differs(a: RouteInfo, b: RouteInfo) {
  return fullContestRouteName(a.name) !== fullContestRouteName(b.name) || (a.routeNote || '') !== (b.routeNote || '')
    || a.busCategory !== b.busCategory || a.stopMode !== b.stopMode;
}

export function submissionCode(id: string) {
  return id.split(':').at(-1)!.slice(0, 8).toUpperCase();
}

// The first local draft owns the stable submission number, independent of tree order.
export function syncRoutes(rows: EditorDraft[], live?: EditorDraft) {
  const groups = new Map<string, EditorDraft[]>();
  const linked = new Map<string, string>();
  for (const row of rows) {
    if (row.submissionId) linked.set(cityKey(row.city) + ':' + row.submissionId, key(row));
  }
  for (const row of rows) {
    const draft = row.localId === live?.localId ? live : row;
    const id = linked.get(cityKey(draft.city) + ':' + (draft.submissionId ?? draft.localId)) ?? key(draft);
    const group = groups.get(id);
    if (group) group.push(draft);
    else groups.set(id, [draft]);
  }
  const result = new Map<string, EditorDraft>();
  for (const group of groups.values()) {
    const submissionId = group.find(d => d.submissionId)?.submissionId ?? group[0].localId;
    const source = group.find(d => d.localId === live?.localId && !d.action)
      ?? group.find(d => !d.action && differs(origin(d), d.line)) ?? group.find(d => !d.action);
    for (const d of group) {
      const next = group.length === 1 ? { ...d } : { ...d, submissionId };
      if (source && source !== d && !d.action && differs(d.line, source.line)) {
        next.line = applyInfo(d.line, source.line);
        next.workspace = { ...d.workspace, changed: true, incomplete: d.workspace?.incomplete ?? false };
      }
      result.set(d.localId, next);
    }
  }
  return rows.map(d => result.get(d.localId)!);
}

// Generate untouched siblings only for this submission. Never persist duplicate geometry in the workspace.
export function expandRoutes(rows: EditorDraft[]) {
  const result = [...rows];
  for (const draft of rows) {
    if (draft.action || !differs(origin(draft), draft.line)) continue;
    for (const sibling of draft.workspace?.siblings ?? []) {
      const city = sibling.city || sibling.line.city || draft.city;
      const candidate = { reason: "", city, line: sibling.line, localId: sibling.target };
      if (key(candidate) !== key(draft) || !differs(sibling.line, draft.line)) continue;
      const existing = result.find(d => cityKey(d.city) === cityKey(city) &&
        (d.target === sibling.target || (sibling.line.id && (d.workspace?.collectedOriginal ?? d.line).id === sibling.line.id)));
      if (existing) {
        if (!existing.action && differs(existing.line, draft.line)) {
          throw Error('「' + draft.line.name + '」各方向线路信息不一致，请核对后提交。');
        }
        continue;
      }
      if (sibling.pool?.action === 'delete') throw Error('「' + sibling.line.name + '」有方向正在申请删除，请先处理。');
      result.push({
        city, line: applyInfo(sibling.line, draft.line), target: sibling.target, base: sibling.baseHash,
        localId: crypto.randomUUID(), submissionId: draft.submissionId ?? draft.localId, reason: draft.reason,
        workspace: { routeBase: routeInfo(sibling.line), changed: true, incomplete: false },
      });
    }
  }
  return result;
}

export function submissionGroups(steps: WorkspaceStep[]) {
  const groups = new Map<string, WorkspaceStep[]>();
  for (const step of steps) {
    const id = step.type === 'route' ? step.draft.submissionId ?? step.draft.localId : step.draft.localId;
    const group = groups.get(id);
    if (group) group.push(step);
    else groups.set(id, [step]);
  }
  return [...groups.values()];
}

// Older workspaces saved the closing edge but omitted its final visit.
// Only repair an exact match, never replace an unrelated saved stop list.
export function restoreLoopArrival(draft: EditorDraft): EditorDraft {
  const graph = draft.workspace?.graph;
  const via = draft.line.via_stops;
  if (draft.action || !graph || !via?.length || !isClosedDrawing(graph.nodes, graph.edges)) return draft;
  const result = serializeDrawingGraph(graph, draft.workspace?.directionReference);
  if ('error' in result || result.stops.length !== via.length + 1) return draft;
  if (!via.every(({name, location}, index) => {
    const stop = result.stops[index];
    return name === stop.name && location.lng === stop.location.lng && location.lat === stop.location.lat;
  })) return draft;
  return { ...draft, line: { ...draft.line, end_stop: via[0].name, via_stops: [...via, { ...via[0] }] } };
}
