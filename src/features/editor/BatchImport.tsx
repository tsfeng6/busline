import { useState } from 'react';
import { FileUp } from 'lucide-react';
import { ContributionFields } from '../review/ContributionFields';
import { signedContribution, emptyContribution } from '../../utils/contributionAgreement';
import { importFormats, makeCityImportDataset, type CityImportFormat, type CityImportGeometry, type ImportCrs } from '../../utils/cityImportFormats';
import { detectImportCity, makeImportCityLookup } from '../../utils/cityImportDetection';
import { loadPublishedCities } from '../../utils/publishedTransit';
import { routeEditChunks, routeEditFields, routeEditRequest, submitRouteEdit, type EditDelta, type RouteSubmissionItem } from '../../utils/routeEditClient';

const button = 'workspace-control rounded-xl px-3 py-2 text-sm font-bold bg-m3-primary-container text-m3-on-primary-container disabled:opacity-40';
const input = 'w-full rounded-xl border border-m3-outline-variant bg-m3-surface px-3 py-2 text-sm';
const errorMessage = (error: unknown) => error instanceof Error ? error.message : '操作失败，请稍后重试。';

type Candidate = { file: File; city: string; candidates?: string[]; mixed?: boolean; format: CityImportFormat; geometry?: CityImportGeometry; error?: string };
type Draft = { city: string; revision: string; rows: (RouteSubmissionItem & { delta: EditDelta })[]; ambiguous: number };

function parseFile(file: File, format: CityImportFormat, crs: ImportCrs) {
  return new Promise<CityImportGeometry>((resolve, reject) => {
    const worker = new Worker(new URL('../../utils/cityFileImport.worker.ts', import.meta.url), { type: 'module' });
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

export function BatchImport({ onSent }: { onSent: () => void }) {
  const [files, setFiles] = useState<Candidate[]>([]);
  const [crs, setCrs] = useState<ImportCrs>('wgs84');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [selected, setSelected] = useState(0);
  const [commonReason, setCommonReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [page, setPage] = useState(0);
  const [contributionInput, setContributionInput] = useState(emptyContribution);
  const contribution = signedContribution(contributionInput);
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
        <ContributionFields signed value={contributionInput} onChange={setContributionInput} disabled={busy} multiple />
        <div className="flex gap-2">
          <button className={button} disabled={!page || busy} onClick={() => setPage(page - 1)}>上一页</button>
          <button className={button} disabled={(page + 1) * 15 >= draft.rows.length || busy} onClick={() => setPage(page + 1)}>下一页</button>
          <button className={button} disabled={busy || !contribution || draft.rows.some(row => !row.reason.trim())} onClick={() => void submit()}>提交审核</button>
        </div>
      </>}
    </>}
  </section>;
}
