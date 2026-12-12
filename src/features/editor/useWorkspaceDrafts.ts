import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { BusLine } from '../../types';
import type { EditorDrawer } from '../../types/editorReview';
import { routeEditRequest, type EditorDraft, type ReturnedDraft } from '../../utils/routeEditClient';

export type DraftPreview = { id: string; line: BusLine; color: string };
const DRAFT_PREVIEW_COLORS = ['#F97316', '#8B5CF6', '#0EA5E9', '#22C55E', '#EF4444', '#EAB308', '#EC4899', '#14B8A6'];

const errorMessage = (error: unknown) => error instanceof Error ? error.message : '操作失败，请稍后重试。';

type WorkspaceDraftOptions = {
  accountId?: string;
  version: number;
  drafts: EditorDraft[];
  onBranchDraft: (draft: EditorDraft, reverse?: boolean) => Promise<void>;
  onPreviewDrafts?: (previews: DraftPreview[]) => void;
  onEditDraft: (draft: EditorDraft) => void;
  setDrawer: Dispatch<SetStateAction<EditorDrawer | undefined>>;
};

export function useWorkspaceDrafts({
  accountId, version, drafts, onBranchDraft, onPreviewDrafts, onEditDraft, setDrawer,
}: WorkspaceDraftOptions) {
  const [returnedPage, setReturnedPage] = useState<{ drafts: ReturnedDraft[]; next: number | null }>();
  const [returnedOffset, setReturnedOffset] = useState(0);
  const [returnedError, setReturnedError] = useState('');
  const [openingDraft, setOpeningDraft] = useState(false);
  const [branchMenu, setBranchMenu] = useState<string>();
  const [creatingBranch, setCreatingBranch] = useState(false);
  const [branchNotice, setBranchNotice] = useState('');

  async function createBranch(draft: EditorDraft, reverse = false) {
    if (creatingBranch) return;
    setCreatingBranch(true);
    setBranchNotice('');
    try {
      await onBranchDraft(draft, reverse);
      setBranchMenu(undefined);
      setBranchNotice(reverse ? '' : '已添加新分支。');
    } catch (error) { setBranchNotice(errorMessage(error)); }
    finally { setCreatingBranch(false); }
  }
  const [returnedRefresh, setReturnedRefresh] = useState(0);
  const [dismissing, setDismissing] = useState('');
  const [previews, setPreviews] = useState<DraftPreview[]>([]);
  const [previewBusy, setPreviewBusy] = useState('');
  const loadDraft = useRef<AbortController | null>(null);
  useEffect(() => {
    setReturnedPage(undefined);
    setReturnedOffset(0);
    setReturnedError('');
    setOpeningDraft(false);
    setPreviews([]);
    return () => loadDraft.current?.abort();
  }, [accountId]);
  useEffect(() => { onPreviewDrafts?.(previews); }, [previews, onPreviewDrafts]);
  useEffect(() => () => { onPreviewDrafts?.([]); }, [onPreviewDrafts]);
  useEffect(() => {
    if (!accountId) return;
    const controller = new AbortController();
    routeEditRequest<{ drafts: ReturnedDraft[]; next: number | null }>(
      '/returned-drafts?offset=' + returnedOffset, undefined, controller.signal,
    ).then(result => {
      if (controller.signal.aborted) return;
      if (!result.drafts.length && returnedOffset > 0) setReturnedOffset(Math.max(0, returnedOffset - 30));
      else setReturnedPage(result);
      setReturnedError('');
    }).catch(error => { if (!controller.signal.aborted) setReturnedError(errorMessage(error)); });
    return () => controller.abort();
  }, [accountId, returnedOffset, version, returnedRefresh]);

  const removePreview = (id: string) => setPreviews(current => current.filter(preview => preview.id !== id));
  const nextPreviewColor = (current: DraftPreview[]) => {
    const used = new Set(current.map(preview => preview.color));
    return DRAFT_PREVIEW_COLORS.find(color => !used.has(color)) || DRAFT_PREVIEW_COLORS[current.length % DRAFT_PREVIEW_COLORS.length];
  };
  const toggleLocalPreview = (draft: EditorDraft) => {
    const id = 'd:' + draft.localId;
    setPreviews(current => {
      if (current.some(preview => preview.id === id)) return current.filter(preview => preview.id !== id);
      return [...current, { id, line: draft.line, color: nextPreviewColor(current) }];
    });
  };
  const toggleReturnedPreview = async (row: ReturnedDraft) => {
    const id = `r:${row.orderId}:${row.itemId}`;
    if (previews.some(preview => preview.id === id)) { removePreview(id); return; }
    setPreviewBusy(id);
    setReturnedError('');
    try {
      const draft = await routeEditRequest<Omit<EditorDraft, 'localId'>>(`/returned-drafts/${row.orderId}/${row.itemId}`);
      setPreviews(current => current.some(preview => preview.id === id)
        ? current
        : [...current, { id, line: draft.line, color: nextPreviewColor(current) }]);
    } catch (error) {
      setReturnedError(errorMessage(error));
    } finally {
      setPreviewBusy('');
    }
  };
  const reopenDraft = (draft: EditorDraft) => { removePreview('d:' + draft.localId); setDrawer(undefined); onEditDraft(draft); };
  const editReturned = async (row: ReturnedDraft) => {
    const controller = new AbortController();
    loadDraft.current?.abort();
    loadDraft.current = controller;
    setOpeningDraft(true);
    setReturnedError('');
    try {
      const draft = await routeEditRequest<Omit<EditorDraft, 'localId'>>(
        `/returned-drafts/${row.orderId}/${row.itemId}`, undefined, controller.signal,
      );
      if (!controller.signal.aborted) {
        removePreview(`r:${row.orderId}:${row.itemId}`);
        reopenDraft({ ...draft, localId: row.orderId + ':' + row.itemId });
      }
    } catch (error) {
      if (!controller.signal.aborted) setReturnedError(errorMessage(error));
    } finally {
      if (!controller.signal.aborted) setOpeningDraft(false);
    }
  };
  const dismissReturned = async (row: ReturnedDraft) => {
    const key = row.orderId + ':' + row.itemId;
    setDismissing(key);
    setReturnedError('');
    try {
      await routeEditRequest(`/returned-drafts/${row.orderId}/${row.itemId}/dismiss`, { method: 'POST' });
      removePreview(`r:${row.orderId}:${row.itemId}`);
      setReturnedPage(current => current ? {
        ...current,
        drafts: current.drafts.filter(item => item.orderId !== row.orderId || item.itemId !== row.itemId),
      } : current);
    } catch (error) {
      setReturnedError(errorMessage(error));
    } finally {
      setDismissing('');
    }
  };
  const returnedDrafts = returnedPage?.drafts.filter(row =>
    !drafts.some(draft => draft.source?.orderId === row.orderId && draft.source.itemId === row.itemId)) ?? [];
  return {
    returnedPage, returnedOffset, setReturnedOffset, returnedError, openingDraft, branchMenu, setBranchMenu,
    creatingBranch, branchNotice, setBranchNotice, previews, setPreviews, previewBusy, dismissing, createBranch, removePreview,
    toggleLocalPreview, toggleReturnedPreview, reopenDraft, editReturned, dismissReturned, returnedDrafts,
  };
}
