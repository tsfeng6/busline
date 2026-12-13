import type { EditorDraft, WorkspaceIssue } from '../../utils/routeEditClient';
import { nodeDegree, type DrawingGraph } from '../../utils/routeDrawingGraph';

export function workspaceIssue(platforms: number, reversePending: boolean, drawingError: string,
  scheduleIncomplete: boolean, city: string, name: string): WorkspaceIssue | undefined {
  if (platforms) return { target: 'platform', message: `待核实 ${platforms} 个反向站台` };
  if (reversePending) return { target: 'direction', message: '待确认走向和运营时间' };
  if (drawingError) return { target: 'drawing', message: drawingError };
  if (scheduleIncomplete) return { target: 'info', message: '请补全运营时间' };
  if (!city.trim() || city.trim() === '全国') return { target: 'info', message: '请选择线路所在城市' };
  if (!name.trim()) return { target: 'info', message: '请填写线路名称' };
}

export function draftIssue(draft: EditorDraft): WorkspaceIssue | undefined {
  const state = draft.workspace;
  if (!state?.incomplete) return;
  if (state.issue) return state.issue;
  // Older local drafts only stored a boolean. Recheck on opening the editor.
  const platforms = state.graph?.nodes.filter(node => node.isStop && node.reverseChoices).length ?? 0;
  return workspaceIssue(platforms, !!state.reversePending, '', !!state.serviceCalendarDraft, draft.city, draft.line.name)
    ?? { target: 'drawing', message: '打开线路查看校验结果' };
}

export function issuePoint(graph: DrawingGraph, target: WorkspaceIssue['target']) {
  const { nodes, edges } = graph;
  if (target === 'platform') return nodes.findIndex(node => node.isStop && node.reverseChoices);
  if (target !== 'drawing') return -1;
  const unnamed = nodes.findIndex(node => node.isStop && !node.name.trim());
  if (unnamed >= 0) return unnamed;
  const abnormal = nodes.findIndex(node => {
    const degree = nodeDegree(edges, node.id);
    return degree === 0 || degree > 2;
  });
  if (abnormal >= 0) return abnormal;
  return nodes.findIndex(node => !node.isStop && nodeDegree(edges, node.id) === 1);
}
