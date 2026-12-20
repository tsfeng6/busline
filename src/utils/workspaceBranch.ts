import { fullContestRouteName } from './contestRouteName';
import { routeFamilyIdentity } from './lineIdentity';
import type { EditorDraft } from './routeEditClient';

const branchSuffix = /[（(]分支([1-9]\d*)[）)]$/u;

export function workspaceBranchBase(name: string) {
  return fullContestRouteName(name).trim().replace(branchSuffix, '').trim()
    .slice(0, 200 - `（分支${Number.MAX_SAFE_INTEGER}）`.length).trimEnd();
}

export function nextWorkspaceBranchNumber(base: string, names: Iterable<string>, first = 1) {
  const family = routeFamilyIdentity(base);
  let highest = first - 1;
  for (const name of names) {
    const label = fullContestRouteName(name).trim();
    const match = label.match(branchSuffix);
    if (!match || routeFamilyIdentity(label.slice(0, match.index)) !== family) continue;
    const ordinal = Number(match[1]);
    if (Number.isSafeInteger(ordinal) && ordinal < Number.MAX_SAFE_INTEGER) highest = Math.max(highest, ordinal);
  }
  return highest + 1;
}

export function createWorkspaceBranch(source: EditorDraft, localId: string, name: string): EditorDraft {
  const line = structuredClone(source.line);
  return {
    localId, city: source.city,
    line: { ...line, id: localId, name, v2RouteId: undefined, sourceQueries: undefined, creatorNickname: undefined, isUserSubmitted: undefined, communityAdded: undefined },
    reason: '',
    workspace: {
      graph: source.workspace?.graph ? structuredClone(source.workspace.graph) : undefined,
      serviceCalendarDraft: source.workspace?.serviceCalendarDraft ? structuredClone(source.workspace.serviceCalendarDraft) : undefined,
      changed: true,
      incomplete: source.workspace?.incomplete ?? (line.path.length < 2 || (line.via_stops?.length ?? 0) < 2),
    },
  };
}
