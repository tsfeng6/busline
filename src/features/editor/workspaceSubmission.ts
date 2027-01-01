import { reversedStops } from '../../utils/routeDirectionGuard';
import { stopTagKey, type StopTags } from '../../utils/stopTags';
import type { BusLine } from '../../types';
import type { EditorDraft, RouteSubmissionItem } from '../../utils/routeEditClient';
import { renameStationOnLine, stationStopMatches, type StationToRename } from '../../utils/stationRename';
import { distanceMeters } from '../../utils/localTransit';
import { stopNameKey } from '../../utils/stopIdentity';

export type StationDraft = {
  localId: string;
  station: StationToRename;
  newName: string;
  tags?: StopTags;
  reason: string;
  photos: string[];
  cities: { city: string; directions: number }[];
  completedCities?: string[];
};

export type WorkspaceStep = { type: 'route'; draft: EditorDraft } | { type: 'station'; draft: StationDraft };
export type StationWorkspacePlan = {
  groups: { city: string; lines: { line: BusLine; target: string; base: string }[] }[];
};

export type CitySubmission = {
  items: RouteSubmissionItem[];
  photos: string[];
  stepIds: Set<string>;
  stationBaselines: Map<string, BusLine>;
};
type Rename = { tags?: StopTags; station: StationToRename; name: string; aliases: string[]; city: string; reason: string };

const cityKey = (city: string) => city.trim().replace(/市$/, '');
const unique = (values: string[]) => [...new Set(values)];

export function orderedWorkspaceSteps(routes: EditorDraft[], stations: StationDraft[], order: string[]): WorkspaceStep[] {
  const steps = new Map<string, WorkspaceStep>();
  routes.forEach(draft => steps.set(draft.localId, { type: 'route', draft }));
  stations.forEach(draft => steps.set(draft.localId, { type: 'station', draft }));
  return unique([...order, ...steps.keys()]).flatMap(id => {
    const step = steps.get(id);
    return step ? [step] : [];
  });
}

function renameLine(line: BusLine, rename: Rename, original?: BusLine) {
  const keys = [rename.station.name, ...rename.aliases].map(stopNameKey);
  const oldStops = original?.via_stops?.filter(stop =>
    stationStopMatches(stop, stopNameKey(rename.station.name), rename.station.location)) ?? [];
  const indices = (line.via_stops ?? []).flatMap((stop, index) => {
    if (stop.name === rename.name && (!rename.tags || stopTagKey(stop) === stopTagKey(rename.tags))) return [];
    const named = keys.some(key => stationStopMatches(stop, key, rename.station.location));
    const samePosition = oldStops.some(old => distanceMeters(
      [old.location.lng, old.location.lat], [stop.location.lng, stop.location.lat],
    ) <= 2);
    return named || samePosition ? [index] : [];
  });
  if (!indices.length) return line;
  const updated = renameStationOnLine(line, indices, rename.name, rename.tags,
    Boolean(rename.tags && rename.name === rename.station.name.replace(/[（(]公交(?:车)?站[）)]$/, '').trim()));
  if (updated.name.length > 200) throw Error(`「${line.name}」更名后超过 200 字，请缩短站名。`);
  return updated;
}

export function buildWorkspaceSubmission(steps: WorkspaceStep[], stationPlans: Map<string, StationWorkspacePlan>) {
  const cities = new Map<string, CitySubmission>();
  const history: Rename[] = [];
  const getCity = (name: string) => {
    const city = cityKey(name);
    let group = cities.get(city);
    if (!group) {
      group = { items: [], photos: [], stepIds: new Set(), stationBaselines: new Map() };
      cities.set(city, group);
    }
    return group;
  };

  for (const step of steps) {
    if (step.type === 'route') {
      const workspace = step.draft.workspace;
      if (workspace?.reversePending || workspace?.graph?.nodes.some(node => node.isStop && node.reverseChoices))
        throw Error('请先核实反向交路。');
      const { city, line, target, action, base, reason, photos, source, localId } = step.draft;
      if (target && !action && workspace?.directionReference &&
        reversedStops(workspace.directionReference.filter(node => node.isStop), line.via_stops ?? [])) {
        throw Error('「' + line.name + '」站序与原方向相反，请核对首末站。');
      }
      const group = getCity(city);
      // The API uses the source ID to lock the exact direction until approval.
      const original = workspace?.collectedOriginal;
      const metadataOnly = original && workspace.routeBase && !workspace.manuallyEdited && !action &&
        ['name', 'routeNote', 'directionNote', 'busCategory', 'stopMode'].some(k => line[k as keyof BusLine] !== original[k as keyof BusLine])
        && (['stime','etime','departures','serviceCalendar','scheduleDescription','suspended'] as const)
          .every(k => JSON.stringify(line[k] || null) === JSON.stringify(original[k] || null));
      const coreFieldsSame = Boolean(original) && (
        ['name', 'busCategory', 'stopMode', 'stime', 'etime', 'scheduleDescription', 'serviceCalendar', 'departures', 'suspended'] as const
      ).every(key => JSON.stringify(line[key] || null) === JSON.stringify(original![key] || null));
      if (original && !metadataOnly && action !== 'delete' && !workspace.manuallyEdited && coreFieldsSame) {
        throw Error(`「${line.name}」与原网络采集数据没有实质区别（仅添加备注不予提交），请修改线路走向、站点、运营时间或状态后再提交。`);
      }
      if (original && !metadataOnly && action !== 'delete' && coreFieldsSame) {
        const sameStops = (line.via_stops ?? []).length === (original.via_stops ?? []).length
          && (line.via_stops ?? []).every((stop, i) => {
            const orig = original.via_stops?.[i];
            return orig
              && stopTagKey(stop) === stopTagKey(orig)
              && stopNameKey(stop.name) === stopNameKey(orig.name)
              && Math.round(stop.location.lng * 1e5) === Math.round(orig.location.lng * 1e5)
              && Math.round(stop.location.lat * 1e5) === Math.round(orig.location.lat * 1e5);
          });
        const samePath = line.path.length === original.path.length
          && line.path.every((pt, i) =>
            Math.round(pt[0] * 1e5) === Math.round(original.path[i][0] * 1e5)
            && Math.round(pt[1] * 1e5) === Math.round(original.path[i][1] * 1e5));
        if (sameStops && samePath) {
          throw Error(`「${line.name}」与原网络采集数据没有实质区别（仅添加备注不予提交），请修改线路走向、站点、运营时间或状态后再提交。`);
        }
      }
      const statusOnly = original && !workspace.manuallyEdited && (action === 'delete' || (line.suspended &&
        (['name', 'routeNote', 'directionNote', 'busCategory', 'stopMode', 'stime', 'etime', 'scheduleDescription', 'serviceCalendar', 'departures'] as const)
          .every(key => JSON.stringify(line[key] || null) === JSON.stringify(original[key] || null))));
      const preparedRoad = Boolean(original && !statusOnly && !metadataOnly);
      let next = metadataOnly && original ? { ...original, name: line.name, routeNote: line.routeNote, busCategory: line.busCategory, stopMode: line.stopMode }
        : statusOnly ? { ...original, suspended: line.suspended }
        : original ? { ...line, id: original.id } : line;
      if (metadataOnly) {
        if (line.directionNote) next.directionNote = line.directionNote;
        else delete next.directionNote;
      }
      const reasons = [reason];
      if (action !== 'delete') {
        if (line.via_stops?.some(stop => !stop.name?.trim())) throw Error('请补齐未命名站点。');
        for (const rename of history) {
          if (rename.city !== cityKey(city)) continue;
          const renamed = renameLine(next, rename);
          if (renamed !== next) reasons.push(rename.reason);
          next = renamed;
        }
      }
      const previous = target ? group.items.findIndex(item => item.target === target
        || Boolean(base && item.base === base && item.line.id && item.line.id === next.id)) : -1;
      if (previous >= 0) {
        const item = group.items[previous];
        if (item.base !== base) throw Error(`「${line.name}」的两步修改使用了不同版本，请重新打开该方向。`);
        if (item.target && !group.stationBaselines.delete(item.target))
          throw Error(`「${line.name}」有两份线路草稿，请合成一份后再提交。`);
        group.items[previous] = { submissionId: step.draft.submissionId ?? localId, line: next, target, action, base, ...(preparedRoad && { preparedRoad }), reason: unique([...reasons, item.reason].filter(Boolean)).join('\n'),
          photos: unique([...(item.photos ?? []), ...(photos ?? [])]), source };
      } else group.items.push({ submissionId: step.draft.submissionId ?? localId, line: next, target, action, base, ...(preparedRoad && { preparedRoad }), reason: unique(reasons.filter(Boolean)).join('\n'), photos, source });
      group.stepIds.add(localId);
      continue;
    }

    const draft = step.draft;
    const plan = stationPlans.get(draft.localId);
    if (!plan) throw Error(`请重新核对「${draft.station.name}」的途经线路。`);
    for (const { city, lines } of plan.groups) {
      const group = getCity(city);
      const related = history.filter(rename => rename.city === cityKey(city)
        && stationStopMatches({ name: rename.station.name, location: rename.station.location },
          stopNameKey(draft.station.name), draft.station.location));
      const rename: Rename = { tags: draft.tags, station: draft.station, name: draft.newName, aliases: related.map(change => change.name), city: cityKey(city), reason: draft.reason };
      history.push(rename);
      const sourceByTarget = new Map<string, BusLine>();
      for (const entry of lines) {
        const item = group.items.find(item => item.target === entry.target
          || Boolean(item.target && item.base === entry.base && item.line.id && item.line.id === entry.line.id));
        sourceByTarget.set(item?.target ?? entry.target, entry.line);
        if (item) continue;
        group.items.push({ submissionId: draft.localId, line: entry.line, target: entry.target, base: entry.base, reason: '' });
        group.stationBaselines.set(entry.target, entry.line);
      }
      group.items = group.items.map(item => {
        if (item.action === 'delete') return item;
        const line = renameLine(item.line, rename, item.target ? sourceByTarget.get(item.target) : undefined);
        return line === item.line ? item : { ...item, line, reason: unique([item.reason, draft.reason].filter(Boolean)).join('\n') };
      });
      group.photos = unique([...group.photos, ...draft.photos]);
      group.stepIds.add(draft.localId);
    }
  }

  for (const [city, group] of cities) {
    group.items = group.items.filter(item => {
      const before = item.target && group.stationBaselines.get(item.target);
      return !before || before.name !== item.line.name
        || before.via_stops?.some((stop, index) => stop.name !== item.line.via_stops?.[index]?.name
          || stopTagKey(stop) !== stopTagKey(item.line.via_stops?.[index] ?? {}));
    });
    if (group.photos.length > 5) throw Error(`${city}的站点修改最多共用 5 张证明图片。`);
    if (group.items.some(item => item.reason.length > 2000 || (item.photos?.length ?? 0) > 5))
      throw Error(`${city}有方向合并后的理由或图片超过上限。`);
  }
  return cities;
}

export function additionalDirections(workspace: EditorDraft[], selected: EditorDraft[]) {
  const additions: EditorDraft[] = [];
  for (const draft of selected) {
    if (!draft.workspace?.applyToAll) continue;
    const suspended = Boolean(draft.line.suspended);
    if (!draft.action && suspended === Boolean(draft.workspace.originalSuspended)) continue;
    for (const sibling of draft.workspace.siblings ?? []) {
      const city = sibling.city || sibling.line.city || draft.city;
      if (workspace.concat(additions).some(entry => entry.target === sibling.target
        && cityKey(entry.city) === cityKey(city))) continue;
      if (!draft.action && Boolean(sibling.line.suspended) === suspended) continue;
      additions.push({
        localId: crypto.randomUUID(), submissionId: draft.submissionId ?? draft.localId, city, target: sibling.target, revision: sibling.revision ?? draft.revision,
        base: sibling.baseHash, line: { ...sibling.line, city, suspended: suspended || undefined },
        action: draft.action, reason: draft.reason, photos: draft.photos,
      });
    }
  }
  return additions;
}
