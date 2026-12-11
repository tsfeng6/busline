import { ContributionFields } from './ContributionFields';
import { contributionForSubmit, contributionSources, emptyContribution, reviewerContributionNotice, reviewerContributionVersion, type Contribution, type ContributionReceipt } from '../utils/contributionAgreement';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ClipboardList, Edit3, Ellipsis, Eye, FileUp, Loader2, LockKeyhole, PencilLine, ShieldCheck, UserRound, X } from 'lucide-react';
import { importFormats, makeCityImportDataset, type CityImportFormat, type CityImportGeometry, type ImportCrs } from '../utils/cityImportFormats';
import { detectImportCity, makeImportCityLookup } from '../utils/cityImportDetection';
import { loadPublishedCities } from '../utils/publishedTransit';
import type { PublishedCity } from '../utils/localTransit';
import { routeEditChunks, routeEditFields, routeEditRequest, routeEditStates, submitRouteEdit, type EditDelta, type EditItem, type EditOrder, type RouteEditUser, type RouteSubmissionItem, type EditorDraft, type ReturnedDraft } from '../utils/routeEditClient';
import { OperatingHours } from './OperatingHours';
import type { BusLine } from '../types';

const button = 'workspace-control rounded-xl px-3 py-2 text-sm font-bold bg-m3-primary-container text-m3-on-primary-container disabled:opacity-40';
const input = 'w-full rounded-xl border border-m3-outline-variant bg-m3-surface px-3 py-2 text-sm';
const errorMessage = (error: unknown) => error instanceof Error ? error.message : '操作失败，请稍后重试。';
export type DraftPreview = { id: string; line: BusLine; color: string };
const DRAFT_PREVIEW_COLORS = ['#F97316', '#8B5CF6', '#0EA5E9', '#22C55E', '#EF4444', '#EAB308', '#EC4899', '#14B8A6'];

type Candidate = { file: File; city: string; candidates?: string[]; mixed?: boolean; format: CityImportFormat; geometry?: CityImportGeometry; error?: string };
type ReviewData = { contribution?: ContributionReceipt; canReview?: boolean; order: EditOrder; items: EditItem[]; evidence: string[]; total: number };
type Draft = { city: string; revision: string; rows: (RouteSubmissionItem & { delta: EditDelta })[]; ambiguous: number };

function parseFile(file: File, format: CityImportFormat, crs: ImportCrs) {
  return new Promise<CityImportGeometry>((resolve, reject) => {
    const worker = new Worker(new URL('../utils/cityFileImport.worker.ts', import.meta.url), { type: 'module' });
    const timeout = window.setTimeout(() => { worker.terminate(); reject(Error('读取文件超时。')); }, 180000);
    const stop = () => { window.clearTimeout(timeout); worker.terminate(); };
    worker.onmessage = ({ data }: MessageEvent<{ geometry?: CityImportGeometry; error?: string }>) => {
      stop();
      if (data.geometry) resolve(data.geometry);
      else reject(Error(data.error || '无法读取文件。'));
    };
    worker.onerror = () => { stop(); reject(Error('无法读取文件。')); };
    worker.postMessage({ file, format, crs });
  });
}

function LinePhotos({ photos, onChange, disabled }: { photos: string[]; onChange: (photos: string[]) => void; disabled: boolean }) {
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  return <div className="mt-2 space-y-1">
    <label className="block text-xs">该线路的公告或现场照片 · {photos.length}/5
      <input type="file" multiple accept="image/jpeg,image/png,image/webp" className={input} disabled={disabled || reading}
        onChange={async event => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          if (!files.length) return;
          if (files.length > 5 || files.some(file => file.size > 1024 ** 2)) { setError('最多五张，每张不超过 1 MB。'); return; }
          setReading(true);
          setError('');
          try {
            onChange(await Promise.all(files.map(file => new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result));
              reader.onerror = () => reject(Error('无法读取图片。'));
              reader.readAsDataURL(file);
            }))));
          } catch (error) { setError(errorMessage(error)); }
          finally { setReading(false); }
        }} />
    </label>
    {photos.length > 0 && <button type="button" className={button} disabled={disabled || reading} onClick={() => onChange([])}>清除图片</button>}
    {error && <p role="alert" className="text-xs text-m3-error">{error}</p>}
  </div>;
}

type Application = { id: string; city: string; status: 'pending' | 'approved' | 'rejected' };
const applicationStatus = { pending: '待处理', approved: '已通过', rejected: '未通过' };

function ReviewerApplication({ catalog, catalogError, reviewerCities }: {
  catalog?: PublishedCity[]; catalogError: string; reviewerCities: string[];
}) {
  const [email, setEmail] = useState('');
  const [province, setProvince] = useState('');
  const [city, setCity] = useState('');
  const [reason, setReason] = useState('');
  const [applications, setApplications] = useState<Application[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const groups = new Map<string, Map<string, string>>();
  for (const { city: name, province: region } of catalog ?? []) {
    const key = name.trim().replace(/市$/, '');
    const group = region || '其他地区';
    const options = groups.get(group) ?? new Map<string, string>();
    options.set(key, name);
    groups.set(group, options);
  }
  const cityOptions = [...(groups.get(province) ?? [])].sort((a, b) => a[1].localeCompare(b[1], 'zh-CN'));
  const provinces = [...groups.keys()].filter(group => group !== '其他地区').sort((a, b) => a.localeCompare(b, 'zh-CN'));
  if (groups.has('其他地区')) provinces.push('其他地区');
  const pendingCities = new Set(applications.filter(row => row.status === 'pending').map(row => row.city));
  const unavailable = (key: string) => reviewerCities.includes(key) ? '已有审核权限' : pendingCities.has(key) ? '待处理' : '';
  const canSubmit = Boolean(city && groups.get(province)?.has(city) && !unavailable(city));
  useEffect(() => {
    const controller = new AbortController();
    routeEditRequest<{ applications: Application[] }>('/applications', undefined, controller.signal)
      .then(result => setApplications(result.applications)).catch(error => {
        if (!controller.signal.aborted) setMessage(errorMessage(error));
      });
    return () => controller.abort();
  }, []);
  return <form className="space-y-3" onSubmit={async event => {
    event.preventDefault();
    if (busy || !canSubmit) return;
    setBusy(true); setMessage('');
    try {
      const { id } = await routeEditRequest<{ id: string }>('/applications', { method: 'POST', body: { city, email, reason } });
      setApplications(rows => [{ id, city, status: 'pending' }, ...rows]);
      setCity(''); setReason(''); setMessage(`${city}的申请已提交，可继续申请其他城市。`);
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  }}>
    <label className="block text-sm font-semibold">联系邮箱<input className={input} type="email" required maxLength={254} value={email} onChange={e => setEmail(e.target.value)}/></label>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block text-sm font-semibold">省级地区
        <select className={input} required disabled={busy || !provinces.length} value={province}
          onChange={e => { setProvince(e.target.value); setCity(''); }}>
          <option value="">请选择省级地区</option>
          {provinces.map(name => <option key={name} value={name}>{name}</option>)}
        </select>
      </label>
      <label className="block text-sm font-semibold">申请城市
        <select className={input} required disabled={busy || !province} value={city} onChange={e => setCity(e.target.value)}>
          <option value="">请选择城市</option>
          {cityOptions.map(([key, name]) => {
            const status = unavailable(key);
            return <option key={key} value={key} disabled={Boolean(status)}>{name}{status ? `（${status}）` : ''}</option>;
          })}
        </select>
      </label>
    </div>
    {catalogError ? <p role="alert" className="editor-feedback">{catalogError}</p>
      : !catalog ? <p role="status" className="text-sm text-m3-secondary">正在读取城市目录…</p>
      : !provinces.length && <p className="text-sm text-m3-secondary">暂无可申请的城市。</p>}
    <label className="block text-sm font-semibold">理由与证据
      <textarea className={input} rows={4} required maxLength={2000} value={reason} onChange={e => setReason(e.target.value)}
        placeholder="请填写相关的理由与证据，以证明您属于该城市且高度关注该城市的公交动态"/>
    </label>
    <p className="text-sm text-m3-secondary">巴士线路图管理员将会侦测审核员的审核行为，若出现审核滥用行为，将被撤销审核权限。</p>
    <button className={primary} disabled={busy || !canSubmit}>{busy ? '正在提交…' : '提交申请'}</button>
    {message && <p role="status" className="editor-feedback">{message}</p>}
    {!!applications.length && <ul className="space-y-1 text-sm">{applications.map(row =>
      <li key={row.id}>{row.city} · {applicationStatus[row.status]}</li>)}</ul>}
  </form>;
}

function BatchImport({ onSent }: { onSent: () => void }) {
  const [files, setFiles] = useState<Candidate[]>([]);
  const [crs, setCrs] = useState<ImportCrs>('wgs84');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [selected, setSelected] = useState(0);
  const [commonReason, setCommonReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [page, setPage] = useState(0);
  const [contributionInput, setContributionInput] = useState(emptyContribution);
  const contribution = contributionForSubmit(contributionInput);
  const file = files[selected];

  async function choose(list: File[]) {
    setBusy(true); setMessage('正在识别文件。'); setDraft(null); setSelected(0);
    try {
      const cities = await loadPublishedCities().catch(() => []);
      const lookup = makeImportCityLookup();
      const next: Candidate[] = [];
      for (const file of list) {
        const ext = '.' + file.name.split('.').at(-1)?.toLowerCase();
        const format = (Object.keys(importFormats) as CityImportFormat[]).find(f => importFormats[f].accept.split(',').includes(ext));
        if (!format) continue;
        try {
          const geometry = await parseFile(file, format, crs);
          const result = await detectImportCity(geometry, cities, lookup, file.name);
          next.push({
            file, format, geometry,
            city: result.kind === 'matched' ? result.city : '',
            candidates: result.kind === 'matched' ? undefined : result.candidates,
            mixed: result.kind === 'mixed',
          });
        } catch (error) { next.push({ file, format, city: '', error: errorMessage(error) }); }
      }
      setFiles(next); setMessage(next.length ? '' : '请选择支持的线路文件。');
    } finally { setBusy(false); }
  }

  async function preview() {
    if (!file?.geometry || !file.city.trim()) return;
    setContributionInput(emptyContribution);
    setBusy(true); setMessage('正在和当前线路比对。'); setDraft(null); setPage(0);
    try {
      const city = file.city.trim(), { lines } = makeCityImportDataset(file.geometry, city);
      let revision = '', ambiguous = 0;
      const rows: Draft['rows'] = [];
      let offset = 0;
      for (const batch of routeEditChunks(lines)) {
        offset += batch.length;
        const result = await routeEditRequest<{ revision: string; changes: EditDelta[] }>('/preview', { method: 'POST', body: { city, lines: batch } });
        if (revision && revision !== result.revision) throw Error('城市线路刚更新，请重新比对。');
        revision = result.revision;
        result.changes.forEach((delta, i) => {
          if (delta.kind === 'new' || delta.kind === 'modified') rows.push({ line: batch[i], delta, reason: '' });
          if (delta.kind === 'ambiguous') ambiguous++;
        });
        setMessage(`已比对 ${offset} / ${lines.length} 个方向。`);
      }
      rows.sort((a, b) => Number(a.delta.kind === 'modified') - Number(b.delta.kind === 'modified'));
      setDraft({ city, revision, rows, ambiguous }); setMessage(rows.length ? '' : '没有可提交的变更。');
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function submit() {
    if (!contribution || !draft || !draft.rows.length || draft.rows.some(row => !row.reason.trim())) return;
    setBusy(true); setMessage('正在提交审核…');
    try {
      await submitRouteEdit(draft.city, 'batch', draft.rows, contribution, draft.revision);
      setDraft(null); setFiles(previous => previous.filter((_, index) => index !== selected)); setSelected(0);
      setMessage('已提交，等待对应城市的审核员处理。'); onSent();
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  }

  return <section className="space-y-3">
    <label className="text-sm">源文件坐标系
      <select className={input} value={crs} disabled={busy} onChange={event => {
        setCrs(event.target.value as ImportCrs); setFiles([]); setDraft(null);
      }}>
        <option value="wgs84">WGS84（GPS）</option><option value="gcj02">GCJ-02（高德）</option><option value="bd09">BD-09（百度）</option>
      </select>
    </label>
    <input className={input + " editor-file-input"} aria-label="选择线路文件" type="file" multiple disabled={busy}
      accept={Object.values(importFormats).map(format => format.accept).join(',')} onChange={event => {
        const list = Array.from(event.target.files ?? []); event.target.value = ''; if (list.length) void choose(list);
      }} />
    {files.length > 0 && <select aria-label="待检查文件" className={input} value={selected} disabled={busy}
      onChange={event => { setSelected(Number(event.target.value)); setDraft(null); setMessage(''); }}>
      {files.map((value, i) => <option value={i} key={i}>{value.file.name}</option>)}
    </select>}
    {file && <div className="space-y-1.5">
      <div className="flex gap-2">
        <input className={input} aria-label="城市" placeholder="确认这个文件的城市" value={file.city} disabled={busy}
          onChange={event => { setFiles(values => values.map((value, i) => i === selected ? { ...value, city: event.target.value } : value)); setDraft(null); }} />
        <button className={button + ' shrink-0 whitespace-nowrap'} disabled={busy || !file.geometry || !file.city.trim()} onClick={() => void preview()}>比对</button>
      </div>
      {!file.city.trim() && !!file.candidates?.length && <div className="flex flex-wrap items-center gap-1.5 text-xs text-m3-on-surface-variant">
        <span>{file.mixed ? '检测到多个城市，请确认：' : '疑似城市：'}</span>
        {file.candidates.map(candidate => <button key={candidate} type="button" disabled={busy}
          className="rounded-lg border border-m3-outline-variant bg-m3-surface-container px-2 py-0.5 font-medium text-m3-on-surface hover:bg-m3-surface-container-high"
          onClick={() => { setFiles(values => values.map((value, i) => i === selected ? { ...value, city: candidate } : value)); setDraft(null); }}>
          {candidate}
        </button>)}
      </div>}
    </div>}
    {file?.error && <p role="alert" className="text-sm text-m3-error">{file.error}</p>}
    {message && <p role="status" className="text-sm">{message}</p>}
    {draft && <>
      <p className="text-sm">新增 {draft.rows.filter(row => row.delta.kind === 'new').length} · 修改 {draft.rows.filter(row => row.delta.kind === 'modified').length}</p>
      {!!draft.ambiguous && <p className="text-sm">另有 {draft.ambiguous} 个方向无法匹配，请通过线路详情单独修改。</p>}
      {!!draft.rows.length && <>
        <div className="flex gap-2">
          <input className={input} aria-label="通用变更理由" placeholder="公告链接、生效日期或变更说明" value={commonReason}
            maxLength={2000} disabled={busy} onChange={event => setCommonReason(event.target.value)} />
          <button className={button} disabled={busy || !commonReason.trim()} onClick={() => setDraft({
            ...draft, rows: draft.rows.map(row => row.reason ? row : { ...row, reason: commonReason }),
          })}>填入空白项</button>
        </div>
        {draft.rows.slice(page * 15, page * 15 + 15).map(({ delta, reason, photos, line }, i) => <div className="rounded-xl bg-m3-surface-container p-2 text-sm" key={page * 15 + i}>
          <label className="block">{delta.kind === 'new' ? '新增' : '修改'} · {delta.name} {delta.fields.map(f => routeEditFields[f]).join('、')}
            <input className={input} value={reason} placeholder="该线路的变更理由" maxLength={2000} disabled={busy} onChange={event =>
              setDraft(current => current && { ...current, rows: current.rows.map((row, index) => index === page * 15 + i ? { ...row, reason: event.target.value } : row) })} />
          </label>
          <LinePhotos photos={photos ?? []} disabled={busy} onChange={images => setDraft(current => current && {
            ...current, rows: current.rows.map(row => row.line === line ? { ...row, photos: images } : row),
          })}/>
        </div>)}
        <ContributionFields value={contributionInput} onChange={setContributionInput} disabled={busy} multiple />
        <div className="flex gap-2">
          <button className={button} disabled={!page || busy} onClick={() => setPage(page - 1)}>上一页</button>
          <button className={button} disabled={(page + 1) * 15 >= draft.rows.length || busy} onClick={() => setPage(page + 1)}>下一页</button>
          <button className={button} disabled={busy || !contribution || draft.rows.some(row => !row.reason.trim())} onClick={() => void submit()}>提交审核</button>
        </div>
      </>}
    </>}
  </section>;
}

export type RouteComparison = { old: BusLine | null; proposed: BusLine | null; kind?: EditDelta['kind']; baselineChanged: boolean; options?: { target: string; name: string }[]; replacement?: string | null; revision?: string };
export type EditorTab = 'draw' | 'review';

const primary = 'workspace-control editor-primary inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-bold';
const secondary = 'workspace-control editor-secondary inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold';

export function RouteEditPanel({ signedIn, loading, onSignIn, onBack, onDraw, version, tab, onTab, onComparison,
  tools, editing, editorName, familyName, accountName, mapReady, linkedRouteName, drafts, submitting, submitNotice, onSubmitDrafts, onRemoveDraft, onEditDraft, onEditInfo, onBranchDraft, accountId, onPreviewDrafts, activeDraftId, readyDraftIds, directions }: {
  signedIn: boolean; loading: boolean; onSignIn: () => void; onBack?: () => void; onDraw: () => void; version: number;
  tab: EditorTab; onTab: (tab: EditorTab) => void; onComparison: (pair: RouteComparison | null) => void;
  drafts: EditorDraft[]; activeDraftId?: string; readyDraftIds: string[]; directions?: ReactNode;
  accountId?: string; onEditDraft: (draft: EditorDraft) => void; onEditInfo: (draft: EditorDraft) => void; onBranchDraft: (draft: EditorDraft) => Promise<void>;
  submitting: boolean; submitNotice: string; onSubmitDrafts: (all: boolean, contribution: Contribution) => Promise<void>; onRemoveDraft: (id: string) => void;
  onPreviewDrafts?: (previews: DraftPreview[]) => void;
  tools: ReactNode; editing: boolean; editorName?: string; familyName?: string; accountName?: string; mapReady: boolean; linkedRouteName?: string | null;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [drawer, setDrawer] = useState<'import' | 'orders' | 'application' | 'submit'>();
  const [submitAll, setSubmitAll] = useState(false);
  const [contributionInput, setContributionInput] = useState(emptyContribution);
  const contribution = contributionForSubmit(contributionInput);
  function confirmSubmission(all: boolean) {
    setSubmitAll(all);
    setContributionInput(emptyContribution);
    setDrawer('submit');
  }
  const [returnedPage, setReturnedPage] = useState<{ drafts: ReturnedDraft[]; next: number | null }>();
  const [returnedOffset, setReturnedOffset] = useState(0);
  const [returnedError, setReturnedError] = useState('');
  const [openingDraft, setOpeningDraft] = useState(false);
  const [branchMenu, setBranchMenu] = useState<string>();
  const [creatingBranch, setCreatingBranch] = useState(false);
  const [branchNotice, setBranchNotice] = useState('');

  async function createBranch(draft: EditorDraft) {
    if (creatingBranch) return;
    setCreatingBranch(true);
    setBranchNotice('');
    try {
      await onBranchDraft(draft);
      setBranchMenu(undefined);
      setBranchNotice('已在工作区添加分支。');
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
  const [importOpened, setImportOpened] = useState(false);
  const [ordersLoading, setOrdersLoading] = useState(false);
  useEffect(() => {
    const modal = dialog.current;
    if (drawer && modal && !modal.open) modal.showModal();
    else if (!drawer && modal?.open) modal.close();
  }, [drawer]);
  const [user, setUser] = useState<RouteEditUser>();
  const [city, setCity] = useState('');
  const [orders, setOrders] = useState<EditOrder[]>([]);
  const [history, setHistory] = useState<EditOrder[]>([]);
  const [open, setOpen] = useState<ReviewData>();
  const reviewDetailsHeading = useRef<HTMLHeadingElement>(null);
  const reviewDetailsScroller = useRef<HTMLDivElement>(null);
  const reviewQueueTrigger = useRef<HTMLButtonElement>(null);
  const [offset, setOffset] = useState(0);
  const [listOffset, setListOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [kind, setKind] = useState('');
  const [field, setField] = useState('');
  const [item, setItem] = useState<EditItem>();
  const [comparison, setComparison] = useState<RouteComparison>();
  const [message, setMessage] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [publishedCities, setPublishedCities] = useState<PublishedCity[]>();
  const [reviewerCredit, setReviewerCredit] = useState<{ accepted: boolean }>();
  const [creditBusy, setCreditBusy] = useState(false);
  const [catalogError, setCatalogError] = useState('');
  const [selectedOrders, setSelectedOrders] = useState<string[]>([]);
  const cities = user?.canManage
    ? [...new Set([...(publishedCities ?? []).map(entry => entry.city.trim().replace(/市$/, '')), ...user.reviewerCities])]
    : user?.reviewerCities ?? [];
  const currentCity = user?.canManage && !city ? '' : cities.includes(city) ? city : cities[0];
  useEffect(() => {
    if (!signedIn || tab !== 'review') return;
    let active = true;
    setCatalogError('');
    loadPublishedCities().then(rows => {
      if (active) setPublishedCities(rows);
    }).catch(error => { if (active) setCatalogError(errorMessage(error)); });
    return () => { active = false; };
  }, [signedIn, tab]);
  useEffect(() => {
    if (!signedIn) { setUser(undefined); setReviewerCredit(undefined); return; }
    const controller = new AbortController();
    routeEditRequest<RouteEditUser>('/me', undefined, controller.signal).then(account => {
      setUser(account);
    })
      .catch(error => { if (!controller.signal.aborted) setMessage(errorMessage(error)); });
    routeEditRequest<{ accepted: boolean }>('/reviewer-contribution', undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) setReviewerCredit(result); })
      .catch(() => { /* reviewer credit is optional */ });
    return () => controller.abort();
  }, [signedIn, refresh]);
  async function acceptReviewerCredit() {
    if (creditBusy) return;
    setCreditBusy(true);
    try {
      await routeEditRequest('/reviewer-contribution', {
        method: 'POST', body: { accepted: true, version: reviewerContributionVersion },
      });
      setReviewerCredit({ accepted: true });
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setCreditBusy(false); }
  }
  useEffect(() => {
    if (!signedIn || (tab === 'review' && !currentCity && !user?.canManage)) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ review: '1', offset: String(listOffset) });
    if (currentCity) params.set('city', currentCity);
    const query = tab === 'review' ? '?' + params : '';
    setOrdersLoading(true);
    routeEditRequest<{ orders: EditOrder[]; hasMore?: boolean }>('/orders' + query, undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) { setOrders(result.orders); setHasMore(Boolean(result.hasMore)); } })
      .catch(error => { if (!controller.signal.aborted) setMessage(errorMessage(error)); })
      .finally(() => { if (!controller.signal.aborted) setOrdersLoading(false); });
    if (tab === 'review' && currentCity) {
      routeEditRequest<{ records: EditOrder[] }>('/history?' + new URLSearchParams({ city: currentCity }), undefined, controller.signal)
        .then(result => setHistory(result.records)).catch(error => { if (!controller.signal.aborted) setMessage(errorMessage(error)); });
    }
    return () => controller.abort();
  }, [signedIn, currentCity, listOffset, tab, version, refresh, drawer, user?.canManage]);
  useEffect(() => {
    if (!signedIn || (drawer !== 'orders' && tab !== 'review')) return;
    const timer = window.setInterval(() => setRefresh(value => value + 1), 12000);
    return () => window.clearInterval(timer);
  }, [signedIn, drawer, tab]);
  const reviewOrderId = tab === 'review' ? open?.order.id : undefined;
  useEffect(() => {
    if (reviewOrderId) reviewDetailsHeading.current?.focus({ preventScroll: true });
  }, [reviewOrderId]);

  function backToReviewQueue() {
    setOpen(undefined); setMessage(''); clearItem();
    requestAnimationFrame(() => reviewQueueTrigger.current?.focus({ preventScroll: true }));
  }
  function clearItem() {
    setItem(undefined); setComparison(undefined); onComparison(null);
  }
  function resetSelection() {
    setOpen(undefined); setOrders([]); setHistory([]); setListOffset(0); setHasMore(false);
    setMessage(''); setNote(''); setKind(''); setField(''); setSelectedOrders([]); clearItem();
  }
  async function preview(order: EditOrder, selected: EditItem) {
    const value = await routeEditRequest<RouteComparison>(`/orders/${order.id}/items/${selected.item_id}`);
    setItem(selected); setComparison(value); onComparison(value);
  }
  async function detail(id: string, page = 0, kindFilter = '', fieldFilter = '') {
    setBusy(true); setMessage(''); clearItem();
    const query = new URLSearchParams({ offset: String(page), kind: kindFilter, field: fieldFilter });
    try {
      const data = await routeEditRequest<ReviewData>(`/orders/${id}?${query}`);
      setOpen(data); setOffset(page);
      if (tab === 'review') reviewDetailsScroller.current?.scrollTo(0, 0);
      if (tab === 'review' && data.items[0]) await preview(data.order, data.items[0]);
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  }
  async function review(decision: 'approved' | 'rejected') {
    if (!open) return;
    setBusy(true); setMessage('');
    try {
      await routeEditRequest(`/orders/${open.order.id}/review`, { method: 'POST', body: { decision, reason: note } });
      setSelectedOrders(ids => ids.filter(id => id !== open.order.id));
      setOpen(undefined); setNote(''); clearItem(); setRefresh(value => value + 1);
      setMessage(decision === 'approved' ? '已记录审核结果，等待发布。' : '已驳回。');
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  }
  async function approveSelection() {
    setBusy(true); setMessage('');
    try {
      await routeEditRequest('/orders/review', { method: 'POST', body: { ids: selectedOrders } });
      setSelectedOrders([]); setOpen(undefined); clearItem(); setRefresh(value => value + 1);
      setMessage('已批准所选提交，等待发布。');
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  }

  const orderButtons = orders.map(order => <div key={order.id} className="flex items-center gap-2">
    {tab === 'review' && order.state === 'pending' && <input type="checkbox" aria-label={`选择审核项 ${order.id.slice(0, 8)}`}
      checked={selectedOrders.includes(order.id)} disabled={busy} onChange={event =>
        setSelectedOrders(ids => event.target.checked ? [...ids, order.id] : ids.filter(id => id !== order.id))}/>}
    <button key={order.id} className="workspace-control editor-order"
    aria-pressed={open?.order.id === order.id} disabled={busy} onClick={event => {
      if (tab === 'review') reviewQueueTrigger.current = event.currentTarget;
      setKind(''); setField(''); setNote(''); void detail(order.id);
    }}>
    <span><strong className="block">{order.city}</strong><span className="text-xs text-m3-secondary">{order.count} 个方向</span></span>
    <span className="text-xs font-semibold text-m3-secondary">{routeEditStates[order.state]}</span>
  </button></div>);
  const details = open && <div className={tab === 'review' ? 'space-y-2' : 'workspace-enter space-y-2 border-t border-m3-outline-variant pt-3'}>
    {tab === 'draw' && <div className="flex items-center justify-between gap-2">
      <strong>{open.order.city} · {routeEditStates[open.order.state]}</strong>
      <button className={button} disabled={busy} onClick={() => { setOpen(undefined); clearItem(); }}>关闭</button>
    </div>}
    {open.order.authorName && <p className="text-sm">提交者 · {open.order.authorName}</p>}
    {open.order.reviewerName && <p className="text-sm">审核员 · {open.order.reviewerName}</p>}
    {open.contribution && <div className="space-y-1 break-words text-sm">
      <p>资料来源 · {contributionSources[open.contribution.source]}</p>
      {open.contribution.sourceNote && <p className="whitespace-pre-wrap text-m3-secondary">{open.contribution.sourceNote}</p>}
      <p className="text-xs text-m3-secondary">已同意贡献者协议 · {open.contribution.version} ·
        {new Date(open.contribution.acceptedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}</p>
    </div>}
    {open.order.decision && <p className="break-words whitespace-pre-wrap text-sm">{open.order.state === 'rejected' ? '驳回理由' : '审核意见'} · {open.order.decision}</p>}
    {open.order.publicationError && <p className="editor-feedback" role="status">{open.order.publicationError}</p>}
    {!!open.evidence.filter(name => !name.includes('_')).length && <div className="flex flex-wrap gap-2">{open.evidence.filter(name => !name.includes('_')).map((name, index) =>
      <a key={name} target="_blank" rel="noreferrer" href={`/route-editor/orders/${open.order.id}/evidence/${encodeURIComponent(name)}`}>
        <img loading="lazy" className="h-12 max-w-20 rounded-lg object-contain" alt={`审核图片 ${index + 1}`}
          src={`/route-editor/orders/${open.order.id}/evidence/${encodeURIComponent(name)}`} /></a>)}</div>}
    <div className="flex gap-1">
      <select aria-label="变更分类" className={input} value={kind} disabled={busy}
        onChange={event => { setKind(event.target.value); void detail(open.order.id, 0, event.target.value, field); }}>
        <option value="">全部分类</option><option value="new">新增</option><option value="modified">修改</option><option value="deleted">删除</option>
      </select>
      <select aria-label="变更类型" className={input} value={field} disabled={busy}
        onChange={event => { setField(event.target.value); void detail(open.order.id, 0, kind, event.target.value); }}>
        <option value="">全部变化</option>
        {Object.entries(routeEditFields).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </div>
    {open.items.map(row => <div key={row.item_id} className="space-y-1">
      <button className={button + ' w-full text-left'} disabled={busy || tab !== 'review'} aria-pressed={item?.item_id === row.item_id}
        onClick={async () => {
          setBusy(true); setMessage('');
          try { await preview(open.order, row); } catch (error) { setMessage(errorMessage(error)); } finally { setBusy(false); }
        }}>{row.kind === 'new' ? '新增' : row.kind === 'deleted' ? '删除' : '修改'} · {row.name}
        {row.kind === 'deleted' && <span className="ml-1.5 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700">不存在线路</span>}
        {!!row.sameName && <span className="block text-xs font-normal">已有同名线路，请核对方向</span>}
        {!!row.fields.length && <span className="block text-xs font-normal">{row.fields.map(f => routeEditFields[f]).join('、')}</span>}
      </button>
      {(item?.item_id === row.item_id || tab === 'draw') && <div className="flex flex-wrap gap-2">
        {open.evidence.filter(name => name.startsWith(row.item_id + '_')).map((name, index) => <a key={name} target="_blank"
          rel="noreferrer" href={`/route-editor/orders/${open.order.id}/evidence/${encodeURIComponent(name)}`}>
          <img loading="lazy" className="h-12 max-w-20 rounded-lg object-contain" alt={`${row.name} · 图片 ${index + 1}`}
            src={`/route-editor/orders/${open.order.id}/evidence/${encodeURIComponent(name)}`}/></a>)}
      </div>}
      {(item?.item_id === row.item_id || tab === 'draw') && row.reason &&
        <p className="break-words whitespace-pre-wrap px-2 text-xs">理由：{row.reason}</p>}
      {item?.item_id === row.item_id && comparison && !!comparison.options?.length && <label className="block px-2 text-xs">
        发布方式
        <select className={input + ' block w-full'} disabled={busy} value={comparison.replacement ?? ''} onChange={async event => {
          const target = event.target.value || null;
          setBusy(true); setMessage('');
          try {
            await routeEditRequest(`/orders/${open.order.id}/items/${row.item_id}/replacement`, {
              method: 'PUT', body: { target, revision: comparison.revision },
            });
            await preview(open.order, row);
          } catch (error) { setMessage(errorMessage(error)); }
          finally { setBusy(false); }
        }}>
          <option value="">保留旧线路，新增此方向</option>
          {comparison.options.map(option => <option key={option.target} value={option.target}>覆盖 {option.name}</option>)}
        </select>
      </label>}
      {item?.item_id === row.item_id && comparison && <details className="rounded-xl bg-m3-surface-container p-2 text-xs">
        <summary className="cursor-pointer font-bold">线路信息</summary>
        {comparison.baselineChanged && <p className="mt-1">城市基准已更新。</p>}
        {[['修改前', comparison.old], ['修改后', comparison.proposed]].map(([caption, line]) => {
          const route = line as BusLine | null;
          return <div key={String(caption)} className="mt-2"><strong>{String(caption)}</strong>
            {route ? <><p>{route.name} · {route.via_stops?.length ?? 0} 站{route.suspended ? ' · 停运线路' : ''}</p>
              <OperatingHours align="left" first={route.stime} last={route.etime}
                description={route.scheduleDescription} departures={route.departures} serviceCalendar={route.serviceCalendar} />
              <p>{route.via_stops?.map(stop => stop.name).join(' → ')}</p></>
              : <p>{caption === '修改后' ? '将删除此线路（不存在线路）' : '无对应基准线路'}</p>}
          </div>;
        })}
      </details>}
    </div>)}
    {open.total > 100 && <div className="flex gap-2">
      <button className={button} disabled={busy || offset === 0} onClick={() => void detail(open.order.id, offset - 100, kind, field)}>上一页</button>
      <button className={button} disabled={busy || offset + 100 >= open.total} onClick={() => void detail(open.order.id, offset + 100, kind, field)}>下一页</button>
    </div>}
    {tab === 'review' && open.canReview !== false && open.order.state === 'pending' && <>
      <textarea className={input} value={note} placeholder="驳回必填理由" aria-label="审核意见" maxLength={2000} onChange={event => setNote(event.target.value)} />
      <div className="flex flex-wrap gap-2"><button className={primary} disabled={busy} onClick={() => void review('approved')}>批准</button>
        <button className={secondary} disabled={busy || !note.trim()} onClick={() => void review('rejected')}>驳回</button></div>
    </>}
  </div>;
  return <>
    <header className="editor-topbar">
      <a className="workspace-control editor-navlink" href="/" aria-label="返回地图" onClick={event => {
        if (!onBack || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        onBack();
      }}>
        <ArrowLeft size={19}/><span className="hidden sm:inline">返回地图</span>
      </a>
      <nav aria-label="编辑版块" className="editor-tabs">
        <button className="workspace-control" aria-pressed={tab === 'draw'} disabled={busy}
          onClick={() => { if (tab !== 'draw') resetSelection(); onTab('draw'); }}><PencilLine size={16}/>绘制</button>
        <button className="workspace-control" aria-pressed={tab === 'review'} disabled={busy}
          onClick={() => { if (tab !== 'review') resetSelection(); onTab('review'); }}><ShieldCheck size={16}/>审核</button>
      </nav>
      <div className="flex min-w-0 items-center justify-end gap-1">
        <button className="workspace-control editor-navlink" onClick={onSignIn} aria-label={signedIn ? '打开个人主页' : '登录'}>
          <UserRound size={18}/><span className="hidden max-w-24 truncate sm:inline">{accountName || '登录'}</span>
        </button>
      </div>
    </header>
    {tab === 'review' && (currentCity || user?.canManage) ? <aside className="editor-review editor-review-split workspace-enter flex flex-col" aria-label={open ? '审核详情' : '审核队列'}>
      <div hidden={Boolean(open)} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="editor-review-heading">
          <label className="text-xs font-bold text-m3-secondary" htmlFor="route-review-city">审核城市</label>
          <select id="route-review-city" className={input} value={currentCity} disabled={busy} onChange={event => { resetSelection(); setCity(event.target.value); }}>
            {user?.canManage && <option value="">全部城市</option>}
            {cities.map(value => <option key={value}>{value}</option>)}</select>
        </div>
        <div className="space-y-2 p-3 sm:p-4">
          {user?.canManage && catalogError && <p role="alert" className="editor-feedback">{catalogError}</p>}
          {message && <p className="editor-feedback" role="status">{message}</p>}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-bold"><ClipboardList size={16}/>审核队列</h2>
            {user && !user.canManage && <button type="button" className={secondary} onClick={() => setDrawer('application')}>申请其他城市</button>}
            {!!selectedOrders.length && <button type="button" className={primary} disabled={busy} onClick={() => void approveSelection()}>批准所选 · {selectedOrders.length}</button>}
          </div>
          {user && (user.canManage || user.reviewerCities.length > 0) && reviewerCredit && (
            reviewerCredit.accepted
              ? <p className="text-xs text-m3-secondary">已同意公开审核署名</p>
              : <div className="space-y-1.5 rounded-xl border border-m3-outline-variant/60 bg-m3-surface-container px-3 py-2 text-xs">
                <p className="leading-5 text-m3-secondary">{reviewerContributionNotice}</p>
                <button type="button" className={secondary} disabled={creditBusy} onClick={() => void acceptReviewerCredit()}>
                  {creditBusy ? '正在保存…' : '同意公开审核署名'}
                </button>
              </div>
          )}
          {orderButtons.length ? orderButtons : <p className="editor-empty">{ordersLoading ? '正在读取…' : '暂无待审核线路。'}</p>}
          {(listOffset > 0 || hasMore) && <div className="flex gap-2">
            <button className={button} disabled={busy || !listOffset} onClick={() => { setOpen(undefined); clearItem(); setSelectedOrders([]); setListOffset(listOffset - 50); }}>上一批</button>
            <button className={button} disabled={busy || !hasMore} onClick={() => { setOpen(undefined); clearItem(); setSelectedOrders([]); setListOffset(listOffset + 50); }}>下一批</button>
          </div>}
          {!!history.length && <details className="border-t border-m3-outline-variant pt-3"><summary className="cursor-pointer text-sm font-bold">最近变更</summary>
            {history.map(record => <button key={record.id} className={button + ' mt-1 w-full text-left'} disabled={busy} onClick={event => {
              reviewQueueTrigger.current = event.currentTarget;
              setKind(''); setField(''); setNote(''); void detail(record.id);
            }}>
              {new Date(record.updated).toLocaleString('zh-CN')} · {record.count} 个方向{record.reviewerName ? ' · ' + record.reviewerName : ''}</button>)}</details>}
        </div>
      </div>
      {open && <>
        <div className="editor-review-heading shrink-0">
          <button type="button" className={secondary + ' justify-self-start'} disabled={busy} onClick={backToReviewQueue}>
            <ArrowLeft size={15}/>返回审核队列
          </button>
          <h2 ref={reviewDetailsHeading} tabIndex={-1} className="break-words text-sm font-bold">
            {open.order.city} · {routeEditStates[open.order.state]}
          </h2>
        </div>
        <div key={open.order.id} ref={reviewDetailsScroller} className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain p-3 sm:p-4">
          {message && <p className="editor-feedback" role="status">{message}</p>}
          {details}
        </div>
      </>}
    </aside> : tab === 'review' ? <aside className="editor-review workspace-enter flex flex-col items-center justify-center p-6 text-center" aria-label="审核队列">
      <div className="mx-auto flex max-w-[240px] flex-col items-center gap-3">
        <span className="grid h-12 w-12 place-items-center rounded-2xl bg-m3-primary-container text-m3-primary">
          {!signedIn ? <LockKeyhole size={22} /> : <ShieldCheck size={22} />}
        </span>
        <h2 className="text-base font-extrabold text-m3-on-surface">审核队列</h2>
        {!signedIn ? <>
          <p className="text-xs leading-5 text-m3-secondary">登录后可查看授权城市的待审线路并进行对比审核。</p>
          <button className={primary + ' mt-1'} onClick={onSignIn}>登录账号</button>
        </> : user && !user.canManage ? <>
          <p className="text-xs leading-5 text-m3-secondary">您暂无城市审核权限，可提交资料申请成为所在城市的审核员。</p>
          <button className={primary + ' mt-1'} onClick={() => setDrawer('application')}>申请成为审核员</button>
        </> : <p className="text-xs leading-5 text-m3-secondary">{message || '正在读取审核权限和城市…'}</p>}
      </div>
    </aside> : <section className="editor-dock" aria-label="绘制工具">
      <div className="editor-dock-heading">
        <div className="flex w-full min-w-0 items-center gap-2.5 sm:w-auto sm:shrink-0">
          <span className="editor-dock-icon">{loading ? <Loader2 size={19} className="animate-spin"/> : signedIn ? <PencilLine size={19}/> : <LockKeyhole size={18}/>}</span>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-sm font-bold sm:text-base">{editing ? editorName || '新线路' : familyName || linkedRouteName || '线路绘制'}</h1>
            <p className="truncate text-xs text-m3-secondary">{loading ? '正在检查登录…' : !signedIn ? '登录后即可绘制或提交线路。' : !mapReady ? '正在准备地图…' : editing ? '点地图添加节点，拖动查看周边。' : familyName ? '选择方向后即可编辑。' : ''}</p>
          </div>
        </div>
        {!signedIn && !loading && <button className={primary + ' shrink-0'} onClick={onSignIn}>登录</button>}
        {signedIn && <div className="editor-dock-actions">
          {user?.canManage && !editing && <button className={secondary}
            onClick={() => { setImportOpened(true); setDrawer('import'); }}><FileUp size={16}/>批量导入</button>}
          <button className={secondary} onClick={() => { setOpen(undefined); clearItem(); setDrawer('orders'); }}><ClipboardList size={16}/>我的提交</button>
        </div>}
      </div>
      {tools}
      {message && !drawer && <p role="status" className="editor-feedback">{message}</p>}
    </section>}
    {tab === 'draw' && <aside aria-label="线路工作区" className="editor-review editor-family-directions editor-review-split workspace-enter flex flex-col">
      <div className="editor-review-heading editor-workspace-heading shrink-0">
        <h2 className="text-sm font-extrabold">线路工作区</h2>
        {signedIn && <button type="button" className={primary + ' justify-self-start'}
          onClick={onDraw} disabled={!mapReady || submitting || openingDraft}><PencilLine size={15}/>绘制新线路</button>}
        <p className="editor-mobile-drawing-hint w-full text-xs font-medium text-m3-secondary">建议使用电脑进行绘制操作</p>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain p-3">
        {signedIn && <>
          <ul className="space-y-2">
          {drafts.map(draft => {
            const active = activeDraftId === draft.localId;
            const changed = draft.workspace?.changed ?? true;
            const previewId = 'd:' + draft.localId;
            const preview = previews.some(entry => entry.id === previewId);
            const menuOpen = branchMenu === draft.localId;
            const menuId = 'workspace-branch-' + draft.localId;
            return <li key={draft.localId} data-active={active}
              className="editor-workspace-card group relative rounded-xl border border-m3-outline-variant p-2 transition-colors data-[active=false]:hover:bg-m3-primary/8 data-[active=true]:border-m3-primary data-[active=true]:bg-m3-primary data-[active=true]:text-m3-on-primary"
              onKeyDown={event => { if (event.key === 'Escape' && menuOpen && !creatingBranch) setBranchMenu(undefined); }}>
              <button type="button" className="workspace-control absolute inset-0 z-10 cursor-pointer rounded-xl text-m3-primary"
                aria-label={`切换编辑 · ${draft.line.name}`} aria-pressed={active} disabled={!mapReady || submitting || openingDraft}
                onClick={() => { setBranchMenu(undefined); reopenDraft(draft); }} />
              <div className="flex items-start justify-between gap-1">
                <strong className="min-w-0 flex-1 break-words p-1 text-sm">{draft.line.name}</strong>
                <button type="button" className="workspace-control relative z-20 shrink-0 rounded p-1 text-m3-primary group-data-[active=true]:text-m3-on-primary"
                  aria-label={`编辑线路信息 · ${draft.line.name}`} title="线路信息与证明材料"
                  disabled={!mapReady || submitting || openingDraft} onClick={() => { removePreview(previewId); onEditInfo(draft); }}><Edit3 size={16}/></button>
                <button type="button" className="workspace-control relative z-20 shrink-0 rounded p-1 text-m3-secondary group-data-[active=true]:text-m3-on-primary"
                  aria-label={`线路更多操作 · ${draft.line.name}`} title="更多操作" aria-expanded={menuOpen} aria-controls={menuId}
                  disabled={submitting || openingDraft || creatingBranch}
                  onClick={() => { setBranchNotice(''); setBranchMenu(menuOpen ? undefined : draft.localId); }}><Ellipsis size={16}/></button>
                <button type="button" className="workspace-control relative z-20 shrink-0 rounded p-1 text-m3-secondary group-data-[active=true]:text-m3-on-primary"
                  aria-label={`移除 ${draft.line.name}`} disabled={submitting || openingDraft}
                  onClick={() => { removePreview(previewId); onRemoveDraft(draft.localId); }}><X size={16}/></button>
              </div>
              {menuOpen && <div id={menuId} className="my-1 flex justify-end">
                <button type="button" className={secondary + ' relative z-20'} disabled={submitting || openingDraft || creatingBranch}
                  onClick={() => void createBranch(draft)}>{creatingBranch ? '正在创建…' : '基于此线路新建'}</button>
              </div>}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-xs">
                <div className="editor-workspace-card-hours w-full">
                  <OperatingHours align="left" first={draft.line.stime} last={draft.line.etime} description={draft.line.scheduleDescription} departures={draft.line.departures} serviceCalendar={draft.line.serviceCalendar} compact/>
                </div>
                {draft.line.path.length >= 2 && !draft.workspace?.incomplete && !active &&
                  <button type="button" className="workspace-control relative z-20 inline-flex items-center gap-1 rounded p-1 text-m3-primary"
                    aria-pressed={preview} disabled={!mapReady || submitting || openingDraft} onClick={() => toggleLocalPreview(draft)}>
                    <Eye size={13}/>{preview ? '取消预览' : '预览'}
                  </button>}
              </div>
              {active && <p className="px-1 text-xs font-semibold">当前线路</p>}
              {draft.source && <p className="break-words px-1 text-xs text-m3-error group-data-[active=true]:text-rose-100">已被驳回，请重新修改{draft.rejectionReason && ` · ${draft.rejectionReason}`}</p>}
              {draft.missingTarget ? <p className="px-1 text-xs text-m3-error group-data-[active=true]:text-rose-100">原线路方向已无法匹配。</p>
                : draft.workspace?.incomplete ? <p className="px-1 text-xs text-m3-secondary group-data-[active=true]:text-m3-on-primary">待完善</p>
                : draft.action === 'delete' ? <p className="px-1 text-xs text-m3-error group-data-[active=true]:text-rose-100">申请删除</p>
                : changed && <p className="px-1 text-xs text-m3-secondary group-data-[active=true]:text-m3-on-primary">待提交</p>}
            </li>;
          })}
            {returnedDrafts.map(row => {
              const previewId = `r:${row.orderId}:${row.itemId}`;
              const preview = previews.find(item => item.id === previewId);
              const previewLoading = previewBusy === previewId;
              return <li key={row.orderId + ':' + row.itemId} className="flex flex-wrap items-start justify-between gap-2 py-2">
                <div className="min-w-0">
                  <strong className="break-words">{row.name}</strong>
                  <p className="text-xs">{row.city}</p>
                  <p className="break-words whitespace-pre-wrap text-sm text-m3-error">已被驳回，请重新修改{row.rejectionReason && ` · ${row.rejectionReason}`}</p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <button className={secondary} disabled={submitting || openingDraft || previewLoading || !mapReady}
                    aria-pressed={Boolean(preview)} title="在地图上预览" onClick={() => void toggleReturnedPreview(row)}>
                    <span className="h-2.5 w-2.5 rounded-full border" style={{ backgroundColor: preview?.color ?? 'transparent', borderColor: preview?.color ?? 'currentColor' }} />
                    <Eye size={15}/>{previewLoading ? '读取…' : preview ? '取消' : '预览'}
                  </button>
                  <button className={secondary} disabled={submitting || openingDraft || dismissing === row.orderId + ':' + row.itemId || !mapReady}
                    onClick={() => void editReturned(row)}>继续修改</button>
                  <button className={secondary} aria-label={`移除 ${row.name}`} title="从待提交中移除"
                    disabled={submitting || openingDraft || dismissing === row.orderId + ':' + row.itemId}
                    onClick={() => void dismissReturned(row)}><X size={16}/></button>
                </div>
              </li>;
            })}</ul>
            {!!previews.length && <div className="flex items-center justify-between gap-2 rounded-xl border border-m3-outline-variant/40 bg-m3-surface-container px-3 py-2 text-xs">
              <span className="font-semibold text-slate-600">已预览 {previews.length} 条线路</span>
              <button type="button" className="font-bold text-m3-primary" onClick={() => setPreviews([])}>清除预览</button>
            </div>}
            {!returnedPage && !returnedError && <p role="status" className="editor-feedback">正在读取退回线路…</p>}
            {returnedPage && !returnedPage.drafts.length && !drafts.length && <p className="editor-empty">搜索线路或绘制新线路。</p>}
            {returnedError && <p role="alert" className="editor-feedback">{returnedError}</p>}
            {(returnedOffset > 0 || returnedPage?.next != null) && <div className="flex gap-2">
              <button className={secondary} disabled={!returnedOffset || openingDraft} onClick={() => setReturnedOffset(Math.max(0, returnedOffset - 30))}>上一页退回线路</button>
              <button className={secondary} disabled={returnedPage?.next == null || openingDraft}
                onClick={() => returnedPage?.next != null && setReturnedOffset(returnedPage.next)}>下一页退回线路</button>
            </div>}
          {directions}
        </>}
      </div>
      {signedIn && <div className="shrink-0 space-y-2 border-t border-m3-outline-variant p-3">
        {branchNotice && <p role="status" className="editor-feedback">{branchNotice}</p>}
        {submitNotice && <p role="status" className="editor-feedback">{submitNotice}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={primary} disabled={submitting || openingDraft ||
            !(activeDraftId ? readyDraftIds.includes(activeDraftId) : readyDraftIds.length === 1)}
            onClick={() => confirmSubmission(false)}>{submitting ? '正在提交…' : '提交审核'}</button>
          {readyDraftIds.length > 1 && <button type="button" className={secondary}
            disabled={submitting || openingDraft} onClick={() => confirmSubmission(true)}>批量提交</button>}
        </div>
      </div>}
    </aside>}
    <dialog ref={dialog} className="workspace-dialog editor-dialog" aria-labelledby="editor-dialog-title"
      onCancel={event => { event.preventDefault(); if (!busy && !openingDraft) setDrawer(undefined); }}
      onClick={event => { if (event.currentTarget === event.target && !busy && !openingDraft) setDrawer(undefined); }}>
      <div className="editor-dialog-inner">
        <header className="editor-dialog-heading">
          <h2 id="editor-dialog-title" className="text-lg font-bold">{drawer === 'orders' ? '我的提交' : drawer === 'application' ? '申请成为审核员' : drawer === 'submit' ? '提交审核' : '批量导入'}</h2>
          <button type="button" aria-label="关闭" title="关闭" className={secondary + ' workspace-icon'} disabled={busy || openingDraft} onClick={() => setDrawer(undefined)}><X size={17}/></button>
        </header>
        <div className="p-4 sm:p-5">
          {drawer === 'submit' && signedIn && <form className="space-y-4" onSubmit={event => {
            event.preventDefault();
            if (!contribution || submitting) return;
            setPreviews([]);
            setDrawer(undefined);
            void onSubmitDrafts(submitAll, contribution);
          }}>
            <ContributionFields value={contributionInput} onChange={setContributionInput} multiple={submitAll} />
            <div className="flex justify-end gap-2">
              <button type="button" className={secondary} onClick={() => setDrawer(undefined)}>取消</button>
              <button type="submit" className={primary} disabled={!contribution || submitting}>确认提交</button>
            </div>
          </form>}
          {drawer === 'application' && signedIn && user && !user.canManage &&
            <ReviewerApplication catalog={publishedCities} catalogError={catalogError} reviewerCities={user.reviewerCities}/>}
          {signedIn && user?.canManage && importOpened && <div hidden={drawer !== 'import'}><BatchImport onSent={() => setRefresh(value => value + 1)} /></div>}
          {drawer === 'orders' && <div className="space-y-2">
            {message && <p role="status" className="editor-feedback">{message}</p>}
            {orderButtons.length ? orderButtons : <p className="editor-empty">{ordersLoading ? '正在读取…' : '暂无提交记录。'}</p>}{details}
          </div>}
        </div>
      </div>
    </dialog>
  </>;
}
