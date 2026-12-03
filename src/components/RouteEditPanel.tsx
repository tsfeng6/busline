import { useEffect, useState } from 'react';
import { importFormats, makeCityImportDataset, type CityImportFormat, type CityImportGeometry, type ImportCrs } from '../utils/cityImportFormats';
import { detectImportCity } from '../utils/cityImportDetection';
import { loadPublishedCities } from '../utils/publishedTransit';
import { routeEditChunks, routeEditFields, routeEditRequest, routeEditStates, submitRouteEdit, type EditDelta, type EditItem, type EditOrder, type RouteEditUser } from '../utils/routeEditClient';
import type { BusLine } from '../types';

const button = 'rounded-xl px-3 py-2 text-sm font-bold bg-m3-primary-container text-m3-on-primary-container disabled:opacity-40';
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
    <h2 className="font-bold">批量上传</h2>
    <label className="text-sm">源文件坐标系
      <select className={input} value={crs} disabled={busy} onChange={event => {
        setCrs(event.target.value as ImportCrs); setFiles([]); setDraft(null);
      }}>
        <option value="wgs84">WGS84（GPS）</option><option value="gcj02">GCJ-02（高德）</option><option value="bd09">BD-09（百度）</option>
      </select>
    </label>
    <input className={input} aria-label="选择线路文件" type="file" multiple disabled={busy}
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

function LineComparison({ published, proposed }: { published: BusLine | null; proposed: BusLine }) {
  const routes = [published, proposed];
  let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity;
  for (const line of routes) for (const [lng, lat] of line?.path ?? []) {
    west = Math.min(west, lng); east = Math.max(east, lng); south = Math.min(south, lat); north = Math.max(north, lat);
  }
  const dimensions = { w: 360, h: 130, pad: 8 };
  const longitudeScale = Math.max(0.01, Math.cos((north + south) * Math.PI / 360));
  const scale = Math.min((dimensions.w - dimensions.pad * 2) / Math.max(1e-7, (east - west) * longitudeScale),
    (dimensions.h - dimensions.pad * 2) / Math.max(1e-7, north - south));
  const points = (line: BusLine) => line.path.map(([lng,lat]) => `${(dimensions.w/2+(lng-(west+east)/2)*scale*longitudeScale).toFixed(2)},${(dimensions.h/2+((north+south)/2-lat)*scale).toFixed(2)}`).join(' ');
  return <div className="space-y-2 rounded-xl bg-m3-surface p-2">
    <svg role="img" aria-label="基准和拟更新线路的走向" className="w-full rounded bg-m3-surface-container" viewBox="0 0 360 130">
      {published && <polyline points={points(published)} fill="none" stroke="#b45309" strokeWidth="4" />}
      <polyline points={points(proposed)} fill="none" stroke="#2563eb" strokeWidth="2" />
    </svg>
    {routes.map((line, index) => line && <div key={index} className="text-xs">
      <strong className={index ? 'text-blue-700' : 'text-amber-700'}>{index ? '拟更新' : '当前基准'}</strong>
      <p>{line.stime || '—'} 至 {line.etime || '—'}</p>
      <p>{(line.via_stops ?? []).map(stop => stop.name).join(' → ')}</p>
    </div>)}
  </div>;
}

export function RouteEditPanel({ signedIn, loading, onSignIn, onDraw, onOpenLine, version }:
  { signedIn: boolean; loading: boolean; onSignIn: () => void; onDraw: () => void; onOpenLine?: () => void; version: number }) {
  const [user, setUser] = useState<RouteEditUser>();
  const [tab, setTab] = useState<'draw' | 'review'>('draw');
  const [orders, setOrders] = useState<EditOrder[]>([]);
  const [open, setOpen] = useState<ReviewData>();
  const [offset, setOffset] = useState(0);
  const [kind, setKind] = useState('');
  const [field, setField] = useState('');
  const [comparison, setComparison] = useState<{ item: string; old: BusLine | null; proposed: BusLine; baselineChanged: boolean }>();
  const [message, setMessage] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const mayReview = Boolean(user?.reviewerCities.length);
  useEffect(() => {
    if (!signedIn) { setUser(undefined); return; }
    const controller = new AbortController();
    routeEditRequest<RouteEditUser>('/me', undefined, controller.signal).then(setUser)
      .catch(error => { if (!controller.signal.aborted) setMessage(errorMessage(error)); });
    return () => controller.abort();
  }, [signedIn, refresh]);
  useEffect(() => {
    if (!signedIn || (tab === 'review' && !mayReview)) return;
    const controller = new AbortController();
    routeEditRequest<{ orders: EditOrder[] }>(tab === 'review' ? '/orders?review=1' : '/orders', undefined, controller.signal)
      .then(result => setOrders(result.orders)).catch(error => { if (!controller.signal.aborted) setMessage(errorMessage(error)); });
    return () => controller.abort();
  }, [signedIn, mayReview, tab, version, refresh]);
  async function detail(id: string, page: number, kindFilter = kind, fieldFilter = field) {
    setBusy(true); setMessage(''); setComparison(undefined);
    const query = new URLSearchParams({ offset: String(page), kind: kindFilter, field: fieldFilter });
    try { setOpen(await routeEditRequest<ReviewData>(`/orders/${id}?${query}`)); setOffset(page); }
    catch (error) { setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  }
  async function review(decision: 'approved' | 'rejected') {
    if (!open) return;
    setBusy(true); setMessage('');
    try {
      await routeEditRequest(`/orders/${open.order.id}/review`, { method: 'POST', body: { decision, reason: note } });
      setOpen(undefined); setNote(''); setRefresh(value => value + 1);
      setMessage(decision === 'approved' ? '审核通过，等待发布。' : '已驳回。');
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  }
  return <aside className="absolute right-4 top-24 z-[80] max-h-[calc(100dvh-8rem)] w-[min(27rem,calc(100%-2rem))] space-y-3 overflow-auto rounded-3xl bg-m3-surface p-4 shadow-xl">
    <header className="flex items-center justify-between"><h1 className="text-lg font-black">绘制线路图</h1><a className="text-sm text-m3-primary" href="/">返回地图</a></header>
    {loading ? <p>正在检查登录。</p> : !signedIn ? <button className={button} onClick={onSignIn}>登录后继续</button> : <>
      {mayReview && <nav className="flex gap-2" aria-label="编辑版块">
        <button className={button} aria-pressed={tab === 'draw'} onClick={() => { setTab('draw'); setOpen(undefined); setMessage(''); }}>绘制</button>
        <button className={button} aria-pressed={tab === 'review'} onClick={() => { setTab('review'); setOpen(undefined); setMessage(''); }}>审核</button>
      </nav>}
      {message && <p role="status" className="text-sm">{message}</p>}
      {tab === 'draw' && user && <>
        <button className={button} onClick={onDraw}>绘制新线路</button>
        {onOpenLine && <button className={button + ' ml-2'} onClick={onOpenLine}>打开待修改线路</button>}
        <BatchImport onSent={() => setRefresh(value => value + 1)} />
      </>}
      {(tab === 'draw' || mayReview) && <section className="space-y-2 border-t border-m3-outline-variant pt-3">
        <h2 className="font-bold">{tab === 'draw' ? '我的工单' : '待审核工单'}</h2>
        {orders.map(order => <button key={order.id} className={button + ' block w-full text-left'} disabled={busy}
          onClick={() => { setNote(''); setKind(''); setField(''); void detail(order.id, 0, '', ''); }}>{order.city} · {order.count} 个方向 · {routeEditStates[order.state]}</button>)}
        {open && <div className="space-y-2 rounded-xl border border-m3-outline-variant p-2">
          <div className="flex justify-between"><strong>{open.order.city} · {routeEditStates[open.order.state]}</strong>
            <button onClick={() => setOpen(undefined)} className={button}>关闭</button></div>
          {!!open.evidence.length && <div className="flex flex-wrap gap-2">
            {open.evidence.map((name, index) => <img key={name} loading="lazy" className="max-h-28 max-w-full rounded-lg object-contain"
              alt={`审核图片 ${index + 1}`} src={`/route-editor/orders/${open.order.id}/evidence/${encodeURIComponent(name)}`} />)}
          </div>}
          <div className="flex gap-2">
            <select aria-label="筛选新增或修改" value={kind} className={input} disabled={busy} onChange={event => {
              setKind(event.target.value); void detail(open.order.id, 0, event.target.value);
            }}><option value="">全部条目</option><option value="new">新增</option><option value="modified">修改</option></select>
            <select aria-label="筛选变化类型" value={field} className={input} disabled={busy} onChange={event => {
              setField(event.target.value); void detail(open.order.id, 0, kind, event.target.value);
            }}><option value="">全部变化</option>
              {Object.entries(routeEditFields).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          {open.items.map(item => <div key={item.item_id} className="rounded-xl bg-m3-surface-container p-2 text-sm">
            <strong>{item.kind === 'new' ? '新增' : '修改'} · {item.name}</strong>
            {!!item.fields.length && <p>{item.fields.map(f => routeEditFields[f]).join('、')}</p>}
            {item.reason && <p className="whitespace-pre-wrap break-words">{item.reason}</p>}
            <button className={button} disabled={busy} onClick={async () => {
              setBusy(true);
              try {
                const pair = await routeEditRequest<{ old: BusLine | null; proposed: BusLine; baselineChanged: boolean }>(
                  `/orders/${open.order.id}/items/${item.item_id}`);
                setComparison({ ...pair, item: item.item_id });
              } catch (error) { setMessage(errorMessage(error)); }
              finally { setBusy(false); }
            }}>查看变更</button>
            {comparison?.item === item.item_id && <>
              {comparison.baselineChanged && <p className="text-xs">基准已更新，显示该提案。</p>}
              <LineComparison published={comparison.old} proposed={comparison.proposed} />
            </>}
          </div>)}
          <div className="flex gap-2">
            <button className={button} disabled={busy || offset === 0} onClick={() => void detail(open.order.id, offset - 100)}>上一页</button>
            <button className={button} disabled={busy || offset + 100 >= open.total} onClick={() => void detail(open.order.id, offset + 100)}>下一页</button>
          </div>
          {tab === 'review' && mayReview && open.order.state === 'pending' && <>
            <textarea className={input} value={note} placeholder="审核意见（可选）" aria-label="审核意见" maxLength={2000} onChange={event => setNote(event.target.value)} />
            <div className="flex gap-2">
              <button disabled={busy} className={button} onClick={() => void review('approved')}>批准</button>
              <button disabled={busy} className={button} onClick={() => void review('rejected')}>驳回</button>
            </div>
          </>}
        </div>}
        {user?.canManage && <a className="text-sm text-m3-primary" href="/admin">后台管理</a>}
      </section>}
    </>}
  </aside>;
}
