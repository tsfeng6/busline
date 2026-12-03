import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowUpRight, ClipboardList, FileUp, Loader2, LockKeyhole, PencilLine, ShieldCheck, UserRound, X } from 'lucide-react';
import { importFormats, makeCityImportDataset, type CityImportFormat, type CityImportGeometry, type ImportCrs } from '../utils/cityImportFormats';
import { detectImportCity } from '../utils/cityImportDetection';
import { loadPublishedCities } from '../utils/publishedTransit';
import { routeEditChunks, routeEditFields, routeEditRequest, routeEditStates, submitRouteEdit, type EditDelta, type EditItem, type EditOrder, type RouteEditUser } from '../utils/routeEditClient';
import type { BusLine } from '../types';

const button = 'workspace-control rounded-xl px-3 py-2 text-sm font-bold bg-m3-primary-container text-m3-on-primary-container disabled:opacity-40';
const input = 'w-full rounded-xl border border-m3-outline-variant bg-m3-surface px-3 py-2 text-sm';
const errorMessage = (error: unknown) => error instanceof Error ? error.message : '操作失败，请稍后重试。';

type Candidate = { file: File; city: string; format: CityImportFormat; geometry?: CityImportGeometry; error?: string };
type ReviewData = { order: EditOrder; items: EditItem[]; evidence: string[]; total: number };
type Draft = { city: string; revision: string; rows: { line: BusLine; delta: EditDelta; reason: string }[]; ambiguous: number };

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

function BatchImport({ onSent }: { onSent: () => void }) {
  const [files, setFiles] = useState<Candidate[]>([]);
  const [crs, setCrs] = useState<ImportCrs>('wgs84');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [selected, setSelected] = useState(0);
  const [commonReason, setCommonReason] = useState('');
  const [evidence, setEvidence] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [page, setPage] = useState(0);
  const file = files[selected];

  async function choose(list: File[]) {
    setBusy(true); setMessage('正在识别文件。'); setDraft(null); setSelected(0);
    try {
      const cities = await loadPublishedCities().catch(() => []);
      const next: Candidate[] = [];
      for (const file of list) {
        const ext = '.' + file.name.split('.').at(-1)?.toLowerCase();
        const format = (Object.keys(importFormats) as CityImportFormat[]).find(f => importFormats[f].accept.split(',').includes(ext));
        if (!format) continue;
        try {
          const geometry = await parseFile(file, format, crs);
          const result = await detectImportCity(geometry, cities);
          next.push({ file, format, geometry, city: result.kind === 'matched' ? result.city : '' });
        } catch (error) { next.push({ file, format, city: '', error: errorMessage(error) }); }
      }
      setFiles(next); setMessage(next.length ? '' : '请选择支持的线路文件。');
    } finally { setBusy(false); }
  }

  async function preview() {
    if (!file?.geometry || !file.city.trim()) return;
    setBusy(true); setMessage('正在和当前线路比对。'); setDraft(null); setEvidence([]); setPage(0);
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
    if (!draft || !draft.rows.length || draft.rows.some(row => !row.reason.trim())) return;
    setBusy(true); setMessage('正在提交工单。');
    try {
      await submitRouteEdit(draft.city, 'batch', draft.rows, draft.revision, evidence);
      setDraft(null); setEvidence([]); setFiles(previous => previous.filter((_, index) => index !== selected)); setSelected(0);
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
    {file && <div className="flex gap-2">
      <input className={input} aria-label="城市" placeholder="确认这个文件的城市" value={file.city} disabled={busy}
        onChange={event => { setFiles(values => values.map((value, i) => i === selected ? { ...value, city: event.target.value } : value)); setDraft(null); }} />
      <button className={button} disabled={busy || !file.geometry || !file.city.trim()} onClick={() => void preview()}>比对</button>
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
        {draft.rows.slice(page * 15, page * 15 + 15).map(({ delta, reason }, i) => <label className="block rounded-xl bg-m3-surface-container p-2 text-sm" key={page * 15 + i}>
          {delta.kind === 'new' ? '新增' : '修改'} · {delta.name} {delta.fields.map(f => routeEditFields[f]).join('、')}
          <input className={input} value={reason} placeholder="该线路的变更理由" maxLength={2000} disabled={busy} onChange={event =>
            setDraft({ ...draft, rows: draft.rows.map((row, index) => index === page * 15 + i ? { ...row, reason: event.target.value } : row) })} />
        </label>)}
        <label className="block text-xs">补充公告或现场照片（可选，最多 5 张，每张 1 MB）
          <input type="file" multiple accept="image/jpeg,image/png,image/webp" className={input} disabled={busy}
            onChange={async event => {
              const chosen = Array.from(event.target.files ?? []);
              if (chosen.length > 5 || chosen.some(photo => photo.size > 1024 ** 2)) {
                setEvidence([]); event.target.value = ''; setMessage('最多 5 张图片，每张不超过 1 MB。'); return;
              }
              setBusy(true);
              try {
                setEvidence(await Promise.all(chosen.map(photo => new Promise<string>((resolve, reject) => {
                  const reader = new FileReader();
                  reader.onload = () => resolve(String(reader.result));
                  reader.onerror = () => reject(Error('图片读取失败。'));
                  reader.readAsDataURL(photo);
                }))));
                setMessage('');
              } catch (error) { setEvidence([]); setMessage(errorMessage(error)); }
              finally { setBusy(false); }
            }} />
        </label>
        <div className="flex gap-2">
          <button className={button} disabled={!page || busy} onClick={() => setPage(page - 1)}>上一页</button>
          <button className={button} disabled={(page + 1) * 15 >= draft.rows.length || busy} onClick={() => setPage(page + 1)}>下一页</button>
          <button className={button} disabled={busy || draft.rows.some(row => !row.reason.trim())} onClick={() => void submit()}>提交审核</button>
        </div>
      </>}
    </>}
  </section>;
}

export type RouteComparison = { old: BusLine | null; proposed: BusLine; baselineChanged: boolean };
export type EditorTab = 'draw' | 'review';

const primary = 'workspace-control editor-primary inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-bold';
const secondary = 'workspace-control editor-secondary inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold';

export function RouteEditPanel({ signedIn, loading, onSignIn, onDraw, onOpenLine, version, tab, onTab, onComparison,
  tools, editing, editorName, accountName, mapReady, linkedRouteName }: {
  signedIn: boolean; loading: boolean; onSignIn: () => void; onDraw: () => void; onOpenLine?: () => void; version: number;
  tab: EditorTab; onTab: (tab: EditorTab) => void; onComparison: (pair: RouteComparison | null) => void;
  tools: ReactNode; editing: boolean; editorName?: string; accountName?: string; mapReady: boolean; linkedRouteName?: string | null;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [drawer, setDrawer] = useState<'import' | 'orders'>();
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
  const cities = user?.reviewerCities ?? [];
  const currentCity = cities.includes(city) ? city : cities[0];
  useEffect(() => {
    if (!signedIn) { setUser(undefined); return; }
    const controller = new AbortController();
    routeEditRequest<RouteEditUser>('/me', undefined, controller.signal).then(account => {
      setUser(account);
      if (!account.reviewerCities.length) onTab('draw');
    })
      .catch(error => { if (!controller.signal.aborted) setMessage(errorMessage(error)); });
    return () => controller.abort();
  }, [signedIn, refresh, onTab]);
  useEffect(() => {
    if (!signedIn || (tab === 'review' && !currentCity)) return;
    const controller = new AbortController();
    const query = tab === 'review' ? '?' + new URLSearchParams({ review: '1', city: currentCity!, offset: String(listOffset) }) : '';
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
  }, [signedIn, currentCity, listOffset, tab, version, refresh]);
  function clearItem() {
    setItem(undefined); setComparison(undefined); onComparison(null);
  }
  function resetSelection() {
    setOpen(undefined); setOrders([]); setHistory([]); setListOffset(0); setHasMore(false);
    setMessage(''); setNote(''); setKind(''); setField(''); clearItem();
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
      if (tab === 'review' && data.items[0]) await preview(data.order, data.items[0]);
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  }
  async function review(decision: 'approved' | 'rejected') {
    if (!open) return;
    setBusy(true); setMessage('');
    try {
      await routeEditRequest(`/orders/${open.order.id}/review`, { method: 'POST', body: { decision, reason: note } });
      setOpen(undefined); setNote(''); clearItem(); setRefresh(value => value + 1);
      setMessage(decision === 'approved' ? '已记录审核结果，等待发布。' : '已驳回。');
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  }
  const orderButtons = orders.map(order => <button key={order.id} className="workspace-control editor-order"
    aria-pressed={open?.order.id === order.id} disabled={busy} onClick={() => { setKind(''); setField(''); setNote(''); void detail(order.id); }}>
    <span><strong className="block">{order.city}</strong><span className="text-xs text-m3-secondary">{order.count} 个方向</span></span>
    <span className="text-xs font-semibold text-m3-secondary">{routeEditStates[order.state]}</span>
  </button>);
  const details = open && <div className="workspace-enter space-y-2 border-t border-m3-outline-variant pt-3">
    <div className="flex items-center justify-between gap-2"><strong>{open.order.city} · {routeEditStates[open.order.state]}</strong>
      <button className={button} disabled={busy} onClick={() => { setOpen(undefined); clearItem(); }}>关闭</button></div>
    {!!open.evidence.length && <div className="flex flex-wrap gap-2">{open.evidence.map((name, index) =>
      <a key={name} target="_blank" rel="noreferrer" href={`/route-editor/orders/${open.order.id}/evidence/${encodeURIComponent(name)}`}>
        <img loading="lazy" className="h-12 max-w-20 rounded-lg object-contain" alt={`审核图片 ${index + 1}`}
          src={`/route-editor/orders/${open.order.id}/evidence/${encodeURIComponent(name)}`} /></a>)}</div>}
    <div className="flex gap-1">
      <select aria-label="变更分类" className={input} value={kind} disabled={busy}
        onChange={event => { setKind(event.target.value); void detail(open.order.id, 0, event.target.value, field); }}>
        <option value="">全部分类</option><option value="new">新增</option><option value="modified">修改</option>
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
        }}>{row.kind === 'new' ? '新增' : '修改'} · {row.name}
        {!!row.fields.length && <span className="block text-xs font-normal">{row.fields.map(f => routeEditFields[f]).join('、')}</span>}
      </button>
      {(item?.item_id === row.item_id || tab === 'draw') && row.reason &&
        <p className="break-words whitespace-pre-wrap px-2 text-xs">理由：{row.reason}</p>}
      {item?.item_id === row.item_id && comparison && <details className="rounded-xl bg-m3-surface-container p-2 text-xs">
        <summary className="cursor-pointer font-bold">线路信息</summary>
        {comparison.baselineChanged && <p className="mt-1">城市基准已更新。</p>}
        {[['修改前', comparison.old], ['修改后', comparison.proposed]].map(([caption, line]) => {
          const route = line as BusLine | null;
          return <div key={String(caption)} className="mt-2"><strong>{String(caption)}</strong>
            {route ? <><p>{route.name} · {route.via_stops?.length ?? 0} 站</p>
              <p>首末班：{route.stime || '—'} / {route.etime || '—'}</p>
              <p>{route.via_stops?.map(stop => stop.name).join(' → ')}</p></> : <p>无对应基准线路</p>}
          </div>;
        })}
      </details>}
    </div>)}
    {open.total > 100 && <div className="flex gap-2">
      <button className={button} disabled={busy || offset === 0} onClick={() => void detail(open.order.id, offset - 100, kind, field)}>上一页</button>
      <button className={button} disabled={busy || offset + 100 >= open.total} onClick={() => void detail(open.order.id, offset + 100, kind, field)}>下一页</button>
    </div>}
    {tab === 'review' && open.order.state === 'pending' && <>
      <textarea className={input} value={note} placeholder="审核意见（可选）" aria-label="审核意见" maxLength={2000} onChange={event => setNote(event.target.value)} />
      <div className="flex flex-wrap gap-2"><button className={primary} disabled={busy} onClick={() => void review('approved')}>批准工单</button>
        <button className={secondary} disabled={busy} onClick={() => void review('rejected')}>驳回</button></div>
    </>}
  </div>;
  return <>
    <header className="editor-topbar">
      <a className="workspace-control editor-navlink" href="/" aria-label="返回地图">
        <ArrowLeft size={19}/><span className="hidden sm:inline">返回地图</span>
      </a>
      <nav aria-label="编辑版块" className="editor-tabs">
        <button className="workspace-control" aria-pressed={tab === 'draw'} disabled={busy}
          onClick={() => { if (tab !== 'draw') resetSelection(); onTab('draw'); }}><PencilLine size={16}/>绘制</button>
        {!!cities.length && <button className="workspace-control" aria-pressed={tab === 'review'} disabled={busy}
          onClick={() => { if (tab !== 'review') resetSelection(); onTab('review'); }}><ShieldCheck size={16}/>审核</button>}
      </nav>
      <div className="flex min-w-0 items-center justify-end gap-1">
        {user?.canManage && <a className="workspace-control editor-navlink" href="/admin/" aria-label="后台管理"><ArrowUpRight size={16}/><span className="hidden md:inline">后台</span></a>}
        <button className="workspace-control editor-navlink" onClick={onSignIn} aria-label={signedIn ? '打开个人主页' : '登录'}>
          <UserRound size={18}/><span className="hidden max-w-24 truncate sm:inline">{accountName || '登录'}</span>
        </button>
      </div>
    </header>
    {tab === 'review' && currentCity ? <aside className="editor-review workspace-enter" aria-label="审核队列">
      <div className="editor-review-heading">
        <label className="text-xs font-bold text-m3-secondary" htmlFor="route-review-city">审核城市</label>
        <select id="route-review-city" className={input} value={currentCity} disabled={busy} onChange={event => { resetSelection(); setCity(event.target.value); }}>
          {cities.map(value => <option key={value}>{value}</option>)}</select>
      </div>
      <div className="space-y-2 p-3 sm:p-4">
        {message && <p className="editor-feedback" role="status">{message}</p>}
        <h2 className="flex items-center gap-2 text-sm font-bold"><ClipboardList size={16}/>待审核工单</h2>
        {orderButtons.length ? orderButtons : <p className="editor-empty">{ordersLoading ? '正在读取工单…' : '暂无待审核工单。'}</p>}
        {(listOffset > 0 || hasMore) && <div className="flex gap-2">
          <button className={button} disabled={busy || !listOffset} onClick={() => { setOpen(undefined); clearItem(); setListOffset(listOffset - 50); }}>上一批</button>
          <button className={button} disabled={busy || !hasMore} onClick={() => { setOpen(undefined); clearItem(); setListOffset(listOffset + 50); }}>下一批</button>
        </div>}
        {details}
        {!!history.length && <details className="border-t border-m3-outline-variant pt-3"><summary className="cursor-pointer text-sm font-bold">最近变更</summary>
          {history.map(record => <button key={record.id} className={button + ' mt-1 w-full text-left'} disabled={busy} onClick={() => { setKind(''); setField(''); void detail(record.id); }}>
            {new Date(record.updated).toLocaleString('zh-CN')} · {record.count} 个方向{record.reviewerName ? ' · ' + record.reviewerName : ''}</button>)}</details>}
      </div>
    </aside> : <section className="editor-dock" aria-label="绘制工具">
      <div className="editor-dock-heading">
        <div className="flex min-w-0 items-center gap-3">
          <span className="editor-dock-icon">{loading ? <Loader2 size={19} className="animate-spin"/> : signedIn ? <PencilLine size={19}/> : <LockKeyhole size={18}/>}</span>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-bold sm:text-base">{editing ? editorName || '新线路' : linkedRouteName || '线路绘制'}</h1>
            <p className="truncate text-xs text-m3-secondary">{loading ? '正在检查登录…' : !signedIn ? '登录后即可绘制或提交线路。' : !mapReady ? '正在准备地图…' : editing ? '点地图添加节点，拖动查看周边。' : ''}</p>
          </div>
        </div>
        {!signedIn && !loading && <button className={primary + ' shrink-0'} onClick={onSignIn}>登录</button>}
        {signedIn && !editing && <div className="editor-dock-actions">
          <button className={primary} onClick={onOpenLine || onDraw} disabled={!mapReady}><PencilLine size={16}/>{onOpenLine ? '打开线路' : '绘制新线路'}</button>
          {onOpenLine && <button className={secondary} onClick={onDraw} disabled={!mapReady}>新建</button>}
          <button className={secondary} onClick={() => { setImportOpened(true); setDrawer('import'); }}><FileUp size={16}/>批量导入</button>
          <button className={secondary} onClick={() => { setOpen(undefined); clearItem(); setDrawer('orders'); }}><ClipboardList size={16}/>我的工单</button>
        </div>}
      </div>
      {tools}
      {message && !drawer && <p role="status" className="editor-feedback">{message}</p>}
    </section>}
    <dialog ref={dialog} className="workspace-dialog editor-dialog" aria-labelledby="editor-dialog-title"
      onCancel={event => { event.preventDefault(); if (!busy) setDrawer(undefined); }}
      onClick={event => { if (event.currentTarget === event.target && !busy) setDrawer(undefined); }}>
      <div className="editor-dialog-inner">
        <header className="editor-dialog-heading">
          <h2 id="editor-dialog-title" className="text-lg font-bold">{drawer === 'orders' ? '我的工单' : '批量导入'}</h2>
          <button type="button" aria-label="关闭" title="关闭" className={secondary + ' workspace-icon'} disabled={busy} onClick={() => setDrawer(undefined)}><X size={17}/></button>
        </header>
        <div className="p-4 sm:p-5">
          {signedIn && importOpened && <div hidden={drawer !== 'import'}><BatchImport onSent={() => setRefresh(value => value + 1)} /></div>}
          {drawer === 'orders' && <div className="space-y-2">
            {message && <p role="status" className="editor-feedback">{message}</p>}
            {orderButtons.length ? orderButtons : <p className="editor-empty">{ordersLoading ? '正在读取工单…' : '暂无工单。'}</p>}{details}
          </div>}
        </div>
      </div>
    </dialog>
  </>;
}
