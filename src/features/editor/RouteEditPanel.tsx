import { UploadRulesButton } from '../../components/UploadRules';
import { submissionGroups, submissionCode } from './routeWorkspace';
import { fullContestRouteName } from '../../utils/contestRouteName';
import { directionConflict } from '../../utils/routeDirectionGuard';
import { EditorGuide } from './EditorGuide';
import { STOP_TYPE_LABELS } from '../../utils/cityDatasetV2';
import { UploadGate } from './UploadGate';
import { draftIssue } from './workspaceIssue';
import { DrawingImport } from './DrawingImport';
import { WorkspaceRouteMenu } from './WorkspaceRouteMenu';
import { ContributionFields } from '../review/ContributionFields';
import { BatchImport } from './BatchImport';
import { ReviewStopComparison } from '../review/ReviewStopComparison';
import { ReviewerApplication } from '../review/ReviewerApplication';
import { useEditorReview } from '../review/useEditorReview';
import type { EditorDrawer, EditorTab, RouteComparison } from '../../types/editorReview';
export type { EditorTab, RouteComparison } from '../../types/editorReview';
import { signedContribution, contributionSources, emptyContribution, reviewerContributionNotice, type Contribution } from '../../utils/contributionAgreement';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { PanelLeftClose, PanelLeftOpen, ArrowDown, ArrowUp, ArrowLeft, ClipboardList, Edit3, Eye, FileUp, Loader2, LockKeyhole, PencilLine, Plus, ShieldCheck, UserRound, X } from 'lucide-react';
import { routeEditFields, routeEditRequest, routeEditStates, type EditorDraft } from '../../utils/routeEditClient';
import { OperatingHours } from '../../components/OperatingHours';
import { drawingRouteEndpoints } from '../../utils/routeDrawingGraph';
import type { StationDraft, WorkspaceStep } from './workspaceSubmission';
import { useWorkspaceDrafts, type DraftPreview } from './useWorkspaceDrafts';
export type { DraftPreview } from './useWorkspaceDrafts';

const button = 'workspace-control rounded-xl px-3 py-2 text-sm font-bold bg-m3-primary-container text-m3-on-primary-container disabled:opacity-40';
const input = 'w-full rounded-xl border border-m3-outline-variant bg-m3-surface px-3 py-2 text-sm';
const errorMessage = (error: unknown) => error instanceof Error ? error.message : '操作失败，请稍后重试。';
const primary = 'workspace-control editor-primary inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-bold';
const secondary = 'workspace-control editor-secondary inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold';

export function RouteEditPanel(props: Parameters<typeof WorkspacePanel>[0]) {
  const panel = <WorkspacePanel {...props} />;
  if (props.tab !== 'draw' || !props.signedIn || !props.accountId) return panel;
  return <UploadGate key={props.accountId} account={props.accountId} onBack={props.onBack}>{panel}</UploadGate>;
}

function WorkspacePanel({ directionReference, map, importCity, onImportLines, onExportLine, collapsed, onToggleWorkspace, signedIn, loading, onSignIn, onBack, onDraw, version, tab, onTab, onComparison,
  stopCount, stopList, showStops, onShowStops, editing, editorName, familyName, accountName, mapReady, linkedRouteName, drafts, submitting, submitNotice, onSubmitDrafts, onRemoveDraft, onEditDraft, onDeselectDraft, onLocateIssue, onEditInfo, onBranchDraft, accountId, onPreviewDrafts, activeDraftId, workspaceSteps, workspaceBlocked, readyCount, onMoveStep, onEditStation, onRemoveStation, onOpenDirection, directions }: {
  directionReference?: import('../../utils/routeDrawingGraph').DrawnNode[];
  map: import('../../types/amap').AMapMap | null;
  importCity: string; onImportLines: (rows: EditorDraft[], replaceId?: string) => void; onExportLine: (draft: EditorDraft) => Promise<void>;
  collapsed?: boolean; onToggleWorkspace?: () => void;
  signedIn: boolean; loading: boolean; onSignIn: () => void; onBack?: () => void; onDraw: (source?: EditorDraft) => void; version: number;
  tab: EditorTab; onTab: (tab: EditorTab) => void; onComparison: (pair: RouteComparison | null) => void;
  onOpenDirection: (direction: { city: string; id: string; name: string }) => void;
  drafts: EditorDraft[]; activeDraftId?: string; directions?: ReactNode;
  onLocateIssue: (draft: EditorDraft) => void;
  workspaceSteps: WorkspaceStep[]; workspaceBlocked: boolean; readyCount: number;
  onMoveStep: (id: string, offset: -1 | 1) => void;
  onEditStation: (draft: StationDraft) => void;
  onRemoveStation: (id: string) => void;
  accountId?: string; onDeselectDraft: () => void; onEditDraft: (draft: EditorDraft) => void; onEditInfo: (draft: EditorDraft) => void; onBranchDraft: (draft: EditorDraft, reverse?: boolean) => Promise<void>;
  submitting: boolean; submitNotice: string; onSubmitDrafts: (contribution: Contribution) => Promise<void>; onRemoveDraft: (id: string) => void;
  onPreviewDrafts?: (previews: DraftPreview[]) => void;
  stopCount: number; stopList: ReactNode; showStops: boolean; onShowStops: (open: boolean) => void;
  editing: boolean; editorName?: string; familyName?: string; accountName?: string; mapReady: boolean; linkedRouteName?: string | null;
}) {
  const submissions = submissionGroups(workspaceSteps);
  const stations = showStops && stopCount > 0;
  const dialog = useRef<HTMLDialogElement>(null);
  const [drawer, setDrawer] = useState<EditorDrawer>();
  const [contributionInput, setContributionInput] = useState(emptyContribution);
  const contribution = signedContribution(contributionInput);
  function confirmSubmission() {
    setContributionInput(emptyContribution);
    setDrawer('submit');
  }
  const {
    returnedPage, returnedOffset, setReturnedOffset, returnedError, openingDraft,
    creatingBranch, branchNotice, setBranchNotice, previews, setPreviews, previewBusy, dismissing, createBranch, removePreview,
    toggleLocalPreview, toggleReturnedPreview, reopenDraft, editReturned, dismissReturned, returnedDrafts,
  } = useWorkspaceDrafts({
    accountId, version, drafts, onBranchDraft, onPreviewDrafts, onEditDraft, setDrawer,
  });
  const [importOpened, setImportOpened] = useState(false);
  useEffect(() => {
    const modal = dialog.current;
    if (drawer && modal && !modal.open) modal.showModal();
    else if (!drawer && modal?.open) modal.close();
  }, [drawer]);
  const {
    user, setCity, orders, history, open, setOpen, clearItem, reviewDetailsHeading, reviewDetailsScroller, reviewQueueTrigger,
    offset, listOffset, setListOffset, hasMore, kind, setKind, field, setField, item,
    comparison, message, setMessage, note, setNote, busy, setBusy, setRefresh, publishedCities,
    reviewerCredit, creditBusy, catalogError, selectedOrders, setSelectedOrders, cities, currentCity,
    ordersLoading, acceptReviewerCredit, backToReviewQueue, resetSelection, preview, detail, review, approveSelection,
  } = useEditorReview({ signedIn, tab, drawer, version, onComparison });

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
        }}><span className="font-mono text-xs">#{submissionCode(row.item_id)}</span> · {row.fromCollected ? '基于采集数据修改' : row.kind === 'new' ? '新增' : row.kind === 'deleted' ? '删除' : '修改'} · {row.name}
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
      {item?.item_id === row.item_id && comparison && <details key={row.item_id} open className="rounded-xl bg-m3-surface-container p-2 text-xs">
        <summary className="cursor-pointer font-bold">线路信息</summary>
        {directionConflict(comparison.old, comparison.proposed) && <div role="alert" className="my-2 rounded-lg bg-amber-50 p-2 text-amber-900">
          <strong>疑似方向反转，请核对首末站和走向。</strong>
          {tab === 'review' && open.canReview !== false && open.order.state === 'pending' && row.kind === 'modified' &&
            <button className={secondary + ' mt-2'} disabled={busy} onClick={async () => {
              if (!window.confirm('将按原方向修正待审站序与轨迹。修正后仍需审核，是否继续？')) return;
              setBusy(true); setMessage('');
              try {
                await routeEditRequest('/orders/' + open.order.id + '/items/' + row.item_id + '/direction', {
                  method: 'PUT', body: { revision: comparison.revision },
                });
                await preview(open.order, row);
                setMessage('已修正方向，请复核后再批准。');
              } catch (error) { setMessage(errorMessage(error)); }
              finally { setBusy(false); }
            }}>修正方向</button>}
        </div>}
        {comparison.baselineChanged && <p className="mt-1">城市基准已更新。</p>}
        <div className="grid grid-cols-2 gap-4">
          {([['修改前', comparison.old], ['修改后', comparison.proposed]] as const).map(([caption, route]) =>
            <div key={caption} className="mt-2 min-w-0 break-words">
              <strong>{caption}</strong>
              {route ? <><p>{route.name} · {route.via_stops?.length ?? 0} 站{route.suspended ? ' · 停运线路' : ''}</p>
                {!!route.via_stops?.length && <p>{route.via_stops[0].name} → {route.via_stops.at(-1)?.name}</p>}
                <OperatingHours align="left" first={route.stime} last={route.etime}
                  description={route.scheduleDescription} departures={route.departures} serviceCalendar={route.serviceCalendar} />
                {(route.busCategory || route.stopMode) && <p>线路标签：{[route.busCategory, route.stopMode].filter(Boolean).join(' · ')}</p>}
                {route.directionNote && <p className="break-words">方向备注：{route.directionNote}</p>}
                {route.routeNote && <p>线路备注：{route.routeNote}</p>}
                </>
                : <p>{caption === '修改后' ? '将删除此线路（不存在线路）' : '无对应基准线路'}</p>}
            </div>)}
        </div>
        <ReviewStopComparison before={comparison.old} after={comparison.proposed}
            checkGeometry={row.fields.includes('geometry') || Boolean(comparison.replacement)} />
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
      <div className="flex items-center">
      <a className="workspace-control editor-navlink" href="/" aria-label="返回地图" onClick={event => {
        if (!onBack || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        onBack();
      }}>
        <ArrowLeft size={19}/><span className="hidden sm:inline">返回地图</span>
      </a>
      {tab === 'draw' && <button type="button" className="workspace-control rounded-lg p-2 text-m3-primary hover:bg-m3-primary-container"
        aria-expanded={!collapsed} aria-controls="editor-workspace-panel" onClick={onToggleWorkspace}
        aria-label={collapsed ? '展开工作区' : '收起工作区'} title={collapsed ? '展开工作区' : '收起工作区'}>
        {collapsed ? <PanelLeftOpen size={18}/> : <PanelLeftClose size={18}/>}
      </button>}
      </div>
      <nav aria-label="编辑版块" className="editor-tabs">
        <button className="workspace-control" aria-pressed={tab === 'draw'} disabled={busy}
          onClick={() => { if (tab !== 'draw') resetSelection(); onTab('draw'); }}><PencilLine size={16}/>绘制</button>
        <button className="workspace-control" aria-pressed={tab === 'review'} disabled={busy}
          onClick={() => { if (tab !== 'review') resetSelection(); onTab('review'); }}><ShieldCheck size={16}/>审核</button>
      </nav>
      <div className="flex min-w-0 items-center justify-end gap-1">
        <UploadRulesButton compact />
        <EditorGuide map={map} auto={tab === 'draw' && !loading && !editing && !drawer} />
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
    </aside> : null}
    {tab === 'draw' && message && !drawer && <p role="status" className="editor-feedback studio-message">{message}</p>}
    {tab === 'draw' && <aside id="editor-workspace-panel" style={collapsed ? { display: 'none' } : undefined} aria-label="线路工作区" className="editor-review editor-family-directions editor-review-split workspace-enter flex flex-col">
      <div className="editor-dock-heading">
        <div className="flex w-full min-w-0 items-center gap-2.5 sm:w-auto">
          <span className="editor-dock-icon">{loading ? <Loader2 size={19} className="animate-spin"/> : signedIn ? <PencilLine size={19}/> : <LockKeyhole size={18}/>}</span>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-sm font-bold sm:text-base">{editing ? editorName || '新线路' : familyName || linkedRouteName || '线路绘制'}</h1>
            <p className="truncate text-xs text-m3-secondary">{loading ? '正在检查登录…' : !signedIn ? '登录后即可绘制或提交线路。' : !mapReady ? '正在准备地图…' : ''}</p>
          </div>
        </div>
        {!signedIn && !loading && <button className={primary + ' shrink-0'} onClick={onSignIn}>登录</button>}
        {signedIn && <div className="editor-dock-actions shrink-0">
          {user?.canManage && !editing && <button className={secondary}
            onClick={() => { setImportOpened(true); setDrawer('import'); }}><FileUp size={16}/>批量导入</button>}
          <button className={secondary} onClick={() => { setOpen(undefined); clearItem(); setDrawer('orders'); }}><ClipboardList size={16}/>我的提交</button>
        </div>}
      </div>
      {stopCount > 0 && <div className="studio-pages">
        <button type="button" aria-pressed={stations} onClick={() => onShowStops(true)}>站序 {stopCount}</button>
        <button type="button" aria-pressed={!stations} onClick={() => onShowStops(false)}>工作区 {submissions.length}</button>
      </div>}
      {stations && stopList}
      <div hidden={stations} className="studio-drafts min-h-0 flex-1 flex-col">
      <div className="editor-review-heading editor-workspace-heading shrink-0">
        <h2 className="flex items-center gap-2 text-sm font-bold">线路工作区
          {submissions.length > 0 && <span className="rounded-lg bg-m3-primary-container px-2 py-0.5 text-xs tabular-nums text-m3-on-primary-container">{submissions.length}</span>}
        </h2>
        {signedIn && <div className="grid w-full grid-cols-2 gap-1.5">
          <button type="button" className="workspace-control editor-primary inline-flex items-center justify-center gap-1 rounded-xl py-2 text-xs font-bold disabled:opacity-40"
            onClick={() => onDraw()} disabled={!mapReady || submitting || openingDraft}><PencilLine size={15}/>绘制新线路</button>
          <DrawingImport city={importCity} drafts={drafts} disabled={!mapReady || submitting || !!openingDraft} onImport={onImportLines}/>
        </div>}

      </div>
      <div className="editor-draft-list min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain p-3">
        {signedIn && <>
          {!!submissions.length && <h3 className="text-xs font-bold text-m3-secondary">提交树</h3>}
          <ol className="space-y-2">
          {submissions.map((group, index) => {
            const step = group[0];
            const code = submissionCode(step.type === 'route' ? step.draft.submissionId ?? step.draft.localId : step.draft.localId);
            const id = step.draft.localId;
            const moveControls = <div className="relative z-20 flex items-center gap-1 px-1 text-m3-secondary group-data-[active=true]:text-m3-on-primary-container">
              <span className="mr-auto rounded-md bg-m3-surface-container px-1.5 py-0.5 text-xs font-semibold tabular-nums group-data-[active=true]:bg-m3-primary group-data-[active=true]:text-white">提交 #{code}</span>
              <button type="button" aria-label={`上移提交 #${code}`} disabled={submitting || index === 0}
                className="workspace-control rounded-md p-1.5 hover:bg-m3-primary-container disabled:opacity-40" onClick={() => onMoveStep(id, -1)}><ArrowUp size={14}/></button>
              <button type="button" aria-label={`下移提交 #${code}`} disabled={submitting || index === submissions.length - 1}
                className="workspace-control rounded-md p-1.5 hover:bg-m3-primary-container disabled:opacity-40" onClick={() => onMoveStep(id, 1)}><ArrowDown size={14}/></button>
            </div>;
            if (step.type === 'station') {
              const draft = step.draft;
              const remaining = draft.cities.filter(city => !draft.completedCities?.includes(city.city));
              return <li key={id} className="editor-workspace-card rounded-xl border border-m3-outline-variant p-2">
                {moveControls}
                <div className="flex items-start gap-1">
                  <div className="min-w-0 flex-1 break-words p-1 text-sm">
                    <strong>{draft.station.name}{draft.newName && draft.newName !== draft.station.name && ' → ' + draft.newName}{draft.tags && ' · ' + STOP_TYPE_LABELS[draft.tags.stopType ?? 'standard']}</strong>
                    <p className="text-xs text-m3-secondary">站点修改 · {draft.newName ? `待提交 ${remaining.reduce((sum, city) => sum + city.directions, 0)} 个方向` : '待完善'}</p>
                    {!!draft.completedCities?.length && <p className="text-xs">已提交 · {draft.completedCities.join('、')}</p>}
                  </div>
                  <button type="button" aria-label={`编辑站点修改 · ${draft.station.name}`} className="workspace-control p-1 text-m3-primary"
                    disabled={submitting} onClick={() => onEditStation(draft)}><Edit3 size={16}/></button>
                  <button type="button" aria-label={`移除站点修改 · ${draft.station.name}`} className="workspace-control p-1"
                    disabled={submitting} onClick={() => onRemoveStation(id)}><X size={16}/></button>
                </div>
              </li>;
            }
            const primary = group.find(row => row.draft.localId === activeDraftId) ?? step;
            const owner = primary.type === 'route' ? primary.draft : step.draft;
            const shared = owner.line;
            const missing = (group.flatMap(row => row.type === 'route' ? row.draft.workspace?.siblings ?? [] : []))
              .filter((s, i, list) => list.findIndex(item => item.target === s.target) === i &&
                !group.some(row => row.type === 'route' && (row.draft.target === s.target ||
                  (row.draft.workspace?.collectedOriginal ?? row.draft.line).id === s.line.id)));
            return <li key={code + id} className="editor-workspace-card rounded-xl border border-m3-outline-variant bg-m3-surface p-2">
              {moveControls}
              <div className="px-1 py-1 text-xs text-m3-secondary">
                <strong className="break-words text-sm text-m3-on-surface">{fullContestRouteName(shared.name)}</strong>
                <span className="ml-2">{group.length + missing.length} 个方向</span>
                <button type="button" className="workspace-control float-right px-1 font-semibold text-m3-primary"
                  disabled={!mapReady || submitting || openingDraft} onClick={() => onEditInfo(owner)}>线路信息</button>
                {(shared.busCategory || shared.stopMode) && <p>{[shared.busCategory, shared.stopMode].filter(Boolean).join(' · ')}</p>}
                {shared.routeNote && <p className="break-words">{shared.routeNote}</p>}
              </div>
              {group.map(direction => {
            if (direction.type !== 'route') return null;
            const draft = direction.draft;
            const active = activeDraftId === draft.localId;
            const issue = draftIssue(draft);
            const changed = draft.workspace?.changed ?? true;
            const endpoints = draft.workspace?.graph && (active || draft.workspace.incomplete)
              ? drawingRouteEndpoints(draft.workspace.graph, active ? directionReference : draft.workspace.directionReference)
              : { start: draft.line.via_stops?.[0]?.name?.trim(), end: draft.line.via_stops?.at(-1)?.name?.trim() };
            const previewId = 'd:' + draft.localId;
            const preview = previews.some(entry => entry.id === previewId);
            return <div key={draft.localId} data-active={active}
              className="mt-1 group relative rounded-xl border border-m3-outline-variant p-2 transition-colors bg-m3-surface data-[active=false]:hover:border-morandi-400 data-[active=true]:border-m3-primary data-[active=true]:bg-morandi-50 data-[active=true]:text-m3-on-primary-container">
              <button type="button" className="workspace-control absolute inset-0 z-10 cursor-pointer rounded-xl text-m3-primary"
                title={active ? '取消选中，查看线路图' : '切换编辑'}
                aria-label={`${active ? '取消选中' : '切换编辑'} · ${draft.line.name}`} aria-pressed={active} disabled={!mapReady || submitting || openingDraft}
                onClick={() => active ? onDeselectDraft() : reopenDraft(draft)} />
              <div className="flex items-start justify-between gap-1">
                <strong className="min-w-0 flex-1 break-words p-1 text-sm">{endpoints.start || '—'} → {endpoints.end || '—'}</strong>
                <button type="button" className="workspace-control relative z-20 shrink-0 rounded-lg p-1.5 hover:bg-m3-primary-container text-m3-primary group-data-[active=true]:text-m3-on-primary-container"
                  aria-label={`编辑线路信息 · ${draft.line.name}`} title="线路信息与证明材料"
                  disabled={!mapReady || submitting || openingDraft} onClick={() => { removePreview(previewId); onEditInfo(draft); }}><Edit3 size={16}/></button>
                <WorkspaceRouteMenu name={draft.line.name} disabled={submitting || openingDraft || creatingBranch}
                  onExport={() => void onExportLine(draft).catch(error => setBranchNotice(error.message || '导出失败。'))}
                  onOpen={() => setBranchNotice('')} onCreate={reverse => void createBranch(draft, reverse)}
                  onRemove={() => { removePreview(previewId); onRemoveDraft(draft.localId); }}/>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-xs">
                <div className="editor-workspace-card-hours w-full">
                  <OperatingHours align="left" first={draft.line.stime} last={draft.line.etime} description={draft.line.scheduleDescription} departures={draft.line.departures} serviceCalendar={draft.line.serviceCalendar} compact/>
                </div>
                {draft.line.directionNote && <p className="w-full break-words">方向备注：{draft.line.directionNote}</p>}
                {draft.note && <p className="w-full break-words px-1 text-xs text-m3-secondary group-data-[active=true]:text-m3-on-primary-container">
                  本地备注：{draft.note}
                </p>}
                {draft.line.path.length >= 2 && !draft.workspace?.incomplete && !active &&
                  <button type="button" className="workspace-control relative z-20 inline-flex items-center gap-1 rounded p-1 text-m3-primary"
                    aria-pressed={preview} disabled={!mapReady || submitting || openingDraft} onClick={() => toggleLocalPreview(draft)}>
                    <Eye size={13}/>{preview ? '取消预览' : '预览'}
                  </button>}
              </div>
              {active && <p className="mt-1 px-1 text-xs font-semibold text-m3-primary">当前线路 · 点击取消选中</p>}
              {draft.source && <p className="break-words px-1 text-xs text-m3-error group-data-[active=true]:text-red-700">已被驳回，请重新修改{draft.rejectionReason && ` · ${draft.rejectionReason}`}</p>}
              {draft.missingTarget ? <p className="px-1 text-xs text-m3-error group-data-[active=true]:text-red-700">原线路方向已无法匹配。</p>
                : issue ? <button type="button" disabled={!mapReady || submitting || openingDraft}
                    className="workspace-control relative z-20 px-1 py-1 text-left text-xs font-semibold text-amber-800 underline underline-offset-2"
                    onClick={() => { removePreview(previewId); onLocateIssue(draft); }}>{issue.message}</button>
                : draft.action === 'delete' ? <p className="px-1 text-xs text-m3-error group-data-[active=true]:text-red-700">申请删除</p>
                : changed && <p className="px-1 text-xs text-m3-secondary group-data-[active=true]:text-m3-on-primary-container">{draft.fromCollected && !draft.line.suspended ? '基于采集数据修改 · 待核实走向' : '待提交'}</p>}
            </div>;
              })}
              {missing.map(({ line, target }) => <button key={target} type="button"
                className="workspace-control mt-1 flex w-full items-center justify-between gap-2 rounded-lg border border-dashed border-m3-outline-variant px-2 py-2 text-left text-xs text-m3-secondary"
                disabled={!mapReady || submitting || openingDraft}
                onClick={() => onOpenDirection({ city: owner.city, name: line.name, id: line.id })}>
                <span>{line.via_stops?.[0]?.name || line.start_stop || '—'} → {line.via_stops?.at(-1)?.name || line.end_stop || '—'}</span>
                <span className="shrink-0 text-m3-primary">编辑方向</span>
              </button>)}
              {!owner.target && !owner.fromCollected && !owner.missingTarget && !owner.action && (
                <button type="button" className="workspace-control mt-2 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-m3-primary text-sm font-semibold text-m3-primary hover:bg-m3-primary-container disabled:opacity-50"
                  disabled={!mapReady || submitting || openingDraft || creatingBranch} onClick={() => onDraw(owner)}>
                  <Plus size={16}/>添加其他方向
                </button>
              )}
            </li>;
          })}</ol>
          <ul className="space-y-2">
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
            {returnedPage && !returnedPage.drafts.length && !submissions.length && <p className="editor-empty">搜索线路或绘制新线路。</p>}
            {returnedError && <p role="alert" className="editor-feedback">{returnedError}</p>}
            {(returnedOffset > 0 || returnedPage?.next != null) && <div className="flex gap-2">
              <button className={secondary} disabled={!returnedOffset || openingDraft} onClick={() => setReturnedOffset(Math.max(0, returnedOffset - 30))}>上一页退回线路</button>
              <button className={secondary} disabled={returnedPage?.next == null || openingDraft}
                onClick={() => returnedPage?.next != null && setReturnedOffset(returnedPage.next)}>下一页退回线路</button>
            </div>}
          {directions}
        </>}
      </div>
      </div>
      {signedIn && <div className="shrink-0 space-y-2 border-t border-m3-outline-variant p-3">
        {branchNotice && <p role="status" className="editor-feedback">{branchNotice}</p>}
        {submitNotice && <p role="status" className="editor-feedback">{submitNotice}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={primary + ' w-full'} disabled={submitting || openingDraft || workspaceBlocked || !readyCount}
            onClick={confirmSubmission}>{submitting ? '正在提交…' : '按顺序提交审核'}</button>
          {workspaceBlocked && <p className="text-xs text-m3-secondary">请先处理提交树中标注的问题。</p>}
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
            void onSubmitDrafts(contribution);
          }}>
            <ContributionFields signed value={contributionInput} onChange={setContributionInput} multiple={readyCount > 1} />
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
