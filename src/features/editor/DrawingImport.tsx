import { fullContestRouteName } from '../../utils/contestRouteName';
import { parseDrawingCsv } from '../../utils/drawingCsv';
import { useRef, useState } from 'react';
import { FileUp, X } from 'lucide-react';
import { parseDrawingFile, drawingDrafts } from '../../utils/drawingImport';
import type { EditorDraft } from '../../utils/routeEditClient';

export function DrawingImport({ city, drafts, disabled, onImport }: {
  city: string; drafts: EditorDraft[]; disabled: boolean; onImport: (rows: EditorDraft[], replaceId?: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const sequence = useRef(0);
  const [data, setData] = useState<ReturnType<typeof parseDrawingFile> & { csvId?: string }>();
  const [selected, setSelected] = useState<boolean[]>([]);
  const [error, setError] = useState('');
  const original = data?.csvId && drafts.find(d => d.localId === data.csvId
    && d.city.replace(/市$/, '') === data.city.trim().replace(/市$/, '')
    && fullContestRouteName(d.line.name) === data.name.trim());
  const field = 'block mt-1 w-full rounded-xl border border-m3-outline-variant bg-m3-surface px-3 py-2';
  async function read(file?: File) {
    const token = ++sequence.current;
    setData(undefined);
    setError('');
    if (!file) return;
    try {
      if (file.size > 16 * 1024 * 1024) throw Error('文件不能超过 16 MB。');
      const raw = await file.text();
      if (token !== sequence.current) return;
      const parsed = /\.csv$/i.test(file.name) ? parseDrawingCsv(raw) : parseDrawingFile(raw);
      setData({ ...parsed, city: parsed.city || (city === '全国' ? '' : city) });
      setSelected(parsed.directions.map(() => true));
    } catch (e) { if (token === sequence.current) setError(e instanceof Error ? e.message : '读取失败。'); }
  }
  return <>
    <button type="button" disabled={disabled} className="workspace-control inline-flex items-center justify-center gap-1 rounded-xl bg-m3-primary-container py-2 text-xs font-bold text-m3-on-primary-container disabled:opacity-40"
      onClick={() => dialog.current?.showModal()}><FileUp size={15}/>导入线路</button>
    <dialog ref={dialog} className="workspace-dialog m-auto w-[min(26rem,90vw)] rounded-2xl bg-m3-surface p-5 text-sm text-m3-on-surface shadow-xl"
      aria-label="导入线路" onClose={() => { void read(); dialog.current?.querySelector('form')?.reset(); }}>
      <form className="space-y-4" onSubmit={event => {
        event.preventDefault();
        if (!data || disabled || !selected.some(Boolean)) return;
        try {
          const rows = drawingDrafts({ ...data, directions: data.directions.filter((_,i) => selected[i]) },
            original ? drafts.filter(d => d !== original) : drafts);
          if (original && !window.confirm('用 CSV 中的站点、走向和首末班时间覆盖「' + original.line.name + '」当前草稿？')) return;
          onImport(rows, original ? original.localId : undefined);
          dialog.current?.close();
        } catch (e) { setError(e instanceof Error ? e.message : '导入失败。'); }
      }}>
        <div className="flex items-center justify-between"><strong className="text-base">导入线路</strong>
          <button type="button" aria-label="关闭" onClick={() => dialog.current?.close()}><X size={18}/></button></div>
        <label className="block">绘制文件（.bll / .csv · GCJ-02）
          <input type="file" className={field + ' editor-file-input'} accept=".bll,.csv" onChange={e => void read(e.target.files?.[0])}/>
        </label>
        <p className="text-xs text-m3-secondary">在方向的“更多操作”中导出 CSV，每个文件一个方向。route 为线路，stop 为站点，track 为轨迹点。请保留表头和 route_id，按 sequence 排序。</p>
        {data && <>
          <label className="block">城市<input required className={field} value={data.city} onChange={e => setData({...data,city:e.target.value})}/></label>
          <label className="block">线路名<input required className={field} value={data.name} onChange={e => setData({...data,name:e.target.value})}/></label>
          {data.directions.map(({label,via,stime,etime,hours,unnamed},i) => <label key={label} className="flex items-start gap-2 rounded-xl bg-m3-surface-container p-3">
            <input type="checkbox" className="mt-1" checked={selected[i]} onChange={() => setSelected(selected.map((v,j) => i === j ? !v : v))}/>
            <span>{label} · {via[0].name || '未命名'} → {via.at(-1)!.name || '未命名'}
              <small className="block text-m3-secondary">{via.length} 站 · {stime || etime ? (stime || '—') + '–' + (etime || '—') : hours ? '请手动填写运营时间' : '暂无时间'}</small>
              {unnamed > 0 && <small className="block text-amber-800">{unnamed} 个站名待补，导入后可编辑</small>}</span>
          </label>)}
        </>}
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <button type="submit" disabled={disabled || !data || !selected.some(Boolean)} className="editor-primary w-full rounded-xl p-3 font-bold disabled:opacity-40">{original ? '更新原方向' : '加入工作区'}</button>
      </form>
    </dialog>
  </>;
}
