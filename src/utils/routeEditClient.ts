import { taggedSubmission } from './stopTags';
export type WorkspaceIssue = {
  message: string;
  target: 'platform' | 'direction' | 'info' | 'drawing';
};

import type { ServiceCalendarDraft } from './routeServiceCalendar';
import type { Contribution } from './contributionAgreement';
import type { BusLine } from '../types';
import type { BusCategory, StopMode } from './routeTags';
import type { DrawingGraph } from './routeDrawingGraph';

export type RouteDirection = {
  id: string; name: string; city: string; startStop?: string; endStop?: string;
  stime?: string; etime?: string; suspended?: boolean; fixedSchedule?: boolean; datedSchedule?: boolean;
  busCategory?: BusCategory; stopMode?: StopMode;
};

export type RouteDataSource = { type: 'map_base' } | { type: 'contributor'; name: string; updatedAt?: number; avatarUrl?: string };

export type RouteEditUser = { id: string; nickname: string; reviewerCities: string[]; canManage: boolean; adminUnlocked: boolean };
export type EditOrder = { id: string; city: string; mode: string; state: string; count?: number; updated: number; decision?: string; reviewerName?: string; authorName?: string; publicationError?: string };
export type EditDelta = { name: string; kind: 'new' | 'modified' | 'deleted' | 'unchanged' | 'ambiguous'; fields: string[] };
export type EditItem = EditDelta & { fromCollected?: boolean; item_id: string; reason: string; sameName?: number };
export type RoutePoolInfo = {
  orderId: string;
  itemId: string;
  authorName?: string;
  updated?: number;
  action?: string;
};

export type EditableLine = {
  fromCollected?: boolean;
  line: BusLine;
  target: string;
  revision: string;
  baseHash?: string;
  pool?: RoutePoolInfo;
  siblings?: { line: BusLine; target: string; city?: string; revision?: string; baseHash?: string; pool?: RoutePoolInfo }[];
};

type RouteRename = { item: string; from: string; to: string };

export async function routeEditRequest<T>(path: string, init?: { method: string; body?: unknown }, signal?: AbortSignal): Promise<T> {
  const response = await fetch('/route-editor' + path, {
    method: init?.method ?? 'GET', credentials: 'same-origin', cache: 'no-store', signal,
    headers: init?.body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    const message = typeof result?.error === 'string' ? result.error : '线路编辑服务暂时不可用。';
    // Older deployed API versions still return the previous label in errors.
    throw Object.assign(Error(message.replace(/(每张|一张|同一)?工单/g, (_term: string, prefix?: string) =>
      prefix === '每张' ? '每次提交' : prefix ? '一次提交' : '提交记录')), { status: response.status, routeRename: result?.routeRename });
  }
  return result;
}

export function* routeEditChunks<T>(items: T[]) {
  let batch: T[] = [], bytes = 0;
  const encoder = new TextEncoder();
  for (const item of items) {
    const size = encoder.encode(JSON.stringify(item)).length + 1;
    if (batch.length && (batch.length >= 24 || bytes + size > 7 * 1024 ** 2)) {
      yield batch; batch = []; bytes = 0;
    }
    batch.push(item);
    bytes += size;
  }
  if (batch.length) yield batch;
}

type ReturnedSource = { orderId: string; itemId: string };
export type RouteSubmissionItem = { submissionId?: string; preparedRoad?: boolean; line: BusLine; target?: string; action?: 'delete'; base?: string; reason: string; photos?: string[]; source?: ReturnedSource };
export type EditorDraft = RouteSubmissionItem & {
  fromCollected?: boolean;
  localId: string; city: string; revision?: string; rejectionReason?: string; missingTarget?: boolean; note?: string;
  workspace?: {
    routeBase?: Pick<BusLine, 'name' | 'busCategory' | 'stopMode' | 'routeNote' | 'v2RouteId'>;
    directionReference?: DrawingGraph['nodes'];
    collectedOriginal?: BusLine;
    manuallyEdited?: boolean;
    importedName?: { base: string; temporary: string };
    reversePending?: boolean;
    issue?: WorkspaceIssue;
    graph?: DrawingGraph; serviceCalendarDraft?: ServiceCalendarDraft; changed: boolean; incomplete: boolean;
    siblings?: EditableLine['siblings']; originalSuspended?: boolean; applyToAll?: boolean;
  };
};
export type ReturnedDraft = ReturnedSource & {
  city: string; name: string; rejectionReason: string; kind: 'new' | 'modified' | 'deleted';
};

export async function submitRouteEdit(city: string, mode: 'draw' | 'edit' | 'batch' | 'mixed',
  items: RouteSubmissionItem[], contribution: Contribution, revision?: string, signal?: AbortSignal, sharedPhotos: string[] = []) {
  items = items.map(item => item.action === 'delete' ? item : { ...item, line: taggedSubmission(item.line) });
  const { id } = await routeEditRequest<{ id: string }>('/orders', { method: 'POST', body: { city, mode, revision } }, signal);
  try {
    const confirmed = new Set<string>();
    const entries = items.map(({ photos, submissionId, ...item }) => ({
      item: { ...item, id: submissionId && /^[a-f0-9]{8}-/i.test(submissionId.split(':').at(-1)!)
        ? submissionId.split(':').at(-1)!.slice(0,8) + crypto.randomUUID().slice(8) : crypto.randomUUID(), confirmedRenameFrom: undefined as string | undefined }, photos,
    }));
    for (const batch of routeEditChunks(entries.map(entry => entry.item))) {
      for (;;) {
        try {
          const result = await routeEditRequest<{ items: { item: string; redraw?: boolean }[] }>(
            `/orders/${id}/items`, { method: 'PUT', body: { items: batch } }, signal);
          for (const row of result.items) {
            if (!row.redraw) continue;
            const entry = batch.find(candidate => candidate.id === row.item);
            if (!entry) throw Error('无法匹配待核实线路。');
            const { verifyRedraw } = await import('../features/editor/verifyRedraw');
            // Never overwrite the user's manually edited path on submit; show their final drawn route for confirmation.
            const line = await verifyRedraw(entry.line, signal, 'review');
            await routeEditRequest(`/orders/${id}/items/${entry.id}`, {
              method: 'PUT', body: { ...entry, line, roadVerified: true },
            }, signal);
          }
          break;
        } catch (error) {
          const rename = (error as { routeRename?: RouteRename })?.routeRename;
          const item = rename && batch.find(entry => entry.id === rename.item);
          if (!rename || !item || item.confirmedRenameFrom !== undefined) throw error;
          const change = JSON.stringify([item.id.slice(0,8),rename.from,rename.to]);
          if (!confirmed.has(change)
            && !window.confirm(`此操作会修改「${rename.from}」，并将其改名为「${rename.to}」。\n\n如果要保留原线路，请取消后选择「基于此线路新建」。继续修改原线路？`)) throw error;
          confirmed.add(change);
          item.confirmedRenameFrom = rename.from;
        }
      }
    }
    for (const { item, photos } of entries) {
      for (const image of photos ?? []) {
        await routeEditRequest(`/orders/${id}/evidence`, { method: 'POST', body: { item: item.id, image } }, signal);
      }
    }
    for (const image of sharedPhotos) {
      await routeEditRequest(`/orders/${id}/evidence`, { method: 'POST', body: { image } }, signal);
    }
    return await routeEditRequest<{ id: string; state: string }>(`/orders/${id}/submit`, { method: 'POST', body: { contribution } }, signal);
  } catch (error) {
    await routeEditRequest(`/orders/${id}`, { method: 'DELETE' }).catch(() => {});
    throw error;
  }
}

export const routeEditFields: Record<string, string> = {
  name: '名称', geometry: '走向', stops: '站点', schedule: '运营时间', status: '运营状态', routeNote: '线路备注', directionNote: '方向备注', routeTags: '线路标签',
};
export const routeEditStates: Record<string, string> = {
  pending: '待审核', approved: '已通过，待发布', rejected: '已驳回', published: '已发布', conflict: '发布冲突',
  merged: '已合并，等待发布',
};
