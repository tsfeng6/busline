import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import type { CityImportCapacityWait } from '../utils/cityUploadClient';
import type { CityUpdateJob } from '../utils/cityUpdateJobs';
import { cityDataKey, type CityDataset } from '../utils/cityDataset';
import { importFormats, makeCityImportDataset, type CityImportGeometry, type CityImportDraft, type CityImportFormat, type ImportCrs } from '../utils/cityImportFormats';
import type { Point, PublishedCity } from '../utils/localTransit';
import { loadPublishedCities } from '../utils/publishedTransit';
import { detectImportCity, makeImportCityLookup, type ImportCityMatch } from '../utils/cityImportDetection';

const defaultImportCrs: ImportCrs = 'wgs84';
const inputClass = 'w-full rounded-xl border border-m3-outline-variant bg-m3-surface px-3 py-2 text-sm';
const buttonClass = 'rounded-xl bg-m3-primary px-4 py-2 font-bold text-m3-on-primary disabled:opacity-40';
const csvTemplate = [
  'type,route_id,name,sequence,lng,lat,first_time,last_time',
  'route,route-1,示例线路,,,,06:00,21:00',
  'stop,route-1,示例起点,1,116.39,39.90,,',
  'stop,route-1,示例终点,2,116.42,39.92,,',
  'track,route-1,,1,116.39,39.90,,',
  'track,route-1,,2,116.42,39.92,,',
].join('\n');

function ImportPreview({ dataset, city }: { dataset: CityImportGeometry; city: string }) {
  const mapContainer = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const [basemapReady, setBasemapReady] = useState(false);
  const [basemapUnavailable, setBasemapUnavailable] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [index, setIndex] = useState(-1);
  const line = dataset.lines[index];
  useEffect(() => {
    const AMap = (window as any).AMap;
    if (!AMap?.Map || !mapContainer.current) {
      setBasemapUnavailable(true);
      return;
    }
    let previewMap: any;
    const ready = () => {
      window.clearTimeout(timeout);
      setBasemapReady(true);
    };
    const timeout = window.setTimeout(() => {
      previewMap.off('complete', ready);
      previewMap.destroy();
      map.current = null;
      setBasemapUnavailable(true);
    }, 12000);
    try {
      previewMap = new AMap.Map(mapContainer.current, {
        center: dataset.lines[0].path[0], zoom: 14, viewMode: '2D',
        mapStyle: 'amap://styles/light', features: ['bg', 'point', 'road', 'building'], lang: 'zh_cn',
      });
      map.current = previewMap;
      previewMap.on('complete', ready);
    } catch {
      window.clearTimeout(timeout);
      previewMap?.destroy();
      map.current = null;
      setBasemapUnavailable(true);
      return;
    }
    return () => {
      window.clearTimeout(timeout);
      if (map.current !== previewMap) return;
      previewMap.off('complete', ready);
      previewMap.destroy();
      map.current = null;
    };
  }, [dataset]);

  useEffect(() => {
    const previewMap = map.current;
    if (!previewMap || !basemapReady) return;
    const AMap = (window as any).AMap;
    const lines = line ? [line] : dataset.lines;
    const overlays = lines.map(route => new AMap.Polyline({
      path: route.path, strokeColor: '#3269aa', strokeWeight: line ? 5 : 3,
      strokeOpacity: line ? 0.95 : 0.65, strokeJoin: 'round',
    }));
    for (const stop of line?.via_stops ?? []) {
      overlays.push(new AMap.CircleMarker({
        center: [stop.location.lng, stop.location.lat], radius: 4,
        fillColor: '#3269aa', fillOpacity: 1, strokeColor: '#fff', strokeWeight: 1.5,
      }));
    }
    previewMap.add(overlays);
    previewMap.setFitView(overlays, false, [24, 24, 24, 24], 17);
    return () => { if (map.current === previewMap) previewMap.remove(overlays); };
  }, [dataset, line, basemapReady]);

  useEffect(() => {
    if (!basemapUnavailable) return;
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    const lines = line ? [line] : dataset.lines;
    let west = Infinity, east = -Infinity, north = -Infinity, south = Infinity;
    for (const route of lines) for (const [lng, lat] of route.path) {
      west = Math.min(west, lng); east = Math.max(east, lng);
      north = Math.max(north, lat); south = Math.min(south, lat);
    }
    const longitudeScale = Math.max(0.01, Math.cos((north + south) * Math.PI / 360));
    const scale = Math.min(680 / Math.max(1e-7, (east - west) * longitudeScale), 300 / Math.max(1e-7, north - south));
    const xy = ([lng, lat]: Point): Point => [
      360 + (lng - (east + west) / 2) * longitudeScale * scale,
      170 + ((north + south) / 2 - lat) * scale,
    ];
    ctx.clearRect(0, 0, 720, 340);
    ctx.strokeStyle = line ? '#3269aa' : '#3269aa99';
    ctx.lineWidth = line ? 4 : 2;
    for (const route of lines) {
      ctx.beginPath();
      ctx.moveTo(...xy(route.path[0]));
      for (let i = 1; i < route.path.length; i++) ctx.lineTo(...xy(route.path[i]));
      ctx.stroke();
    }
    ctx.fillStyle = '#173c64';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    for (const stop of line?.via_stops ?? []) {
      const [x, y] = xy([stop.location.lng, stop.location.lat]);
      ctx.beginPath();
      ctx.arc(x, y, 4.5, 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
    }
  }, [dataset, line, basemapUnavailable]);
  return <section className="space-y-2">
    <p className="text-sm font-bold">{city || '待确认城市'} · {dataset.lines.length} 个线路方向 · {dataset.stops.length} 个站点</p>
    <select aria-label="预览线路方向" className={inputClass} value={index} onChange={event => setIndex(Number(event.target.value))}>
      <option value={-1}>全部线路</option>
      {dataset.lines.map((route, i) => <option key={route.id} value={i}>{route.name}</option>)}
    </select>
    {basemapUnavailable ? <canvas ref={canvas} width={720} height={340} role="img" aria-label="导入线路的轨迹预览"
      className="w-full rounded-xl bg-m3-primary-container/35" />
      : <div ref={mapContainer} aria-label="高德底图上的导入线路" className="h-64 w-full rounded-xl bg-m3-primary-container/35 sm:h-80" />}
    <p className="text-xs text-slate-600" role="status">{basemapUnavailable ? '高德底图不可用，当前预览只能查看轨迹形状。'
      : basemapReady ? '可缩放到熟悉的路口核对。若线路整体偏离道路，请更改源文件坐标系后重新预览。' : '正在加载高德底图…'}</p>
    {line && <ol aria-label="站点顺序" className="max-h-24 overflow-y-auto rounded-xl bg-m3-surface-container px-3 py-2 text-xs">
      {line.via_stops?.map((stop, i) => <li key={i}>{i + 1}. {stop.name}</li>)}
    </ol>}
  </section>;
}

export function CityAddDialog({ initialCity, onClose, onSearch, onUpload, canSearch, jobs, drafts, setDrafts }: {
  initialCity: string; onClose: () => void; onSearch: () => void; canSearch: boolean; jobs: CityUpdateJob[];
  drafts: CityImportDraft[]; setDrafts: Dispatch<SetStateAction<CityImportDraft[]>>;
  onUpload: (dataset: CityDataset, importInfo: { key: string; source?: string }, progress: (percent: number) => void, capacityWait: CityImportCapacityWait) => Promise<void>;
}) {
  const [method, setMethod] = useState<'search' | 'file'>(jobs.length || drafts.length ? 'file' : 'search');
  const [format, setFormat] = useState<CityImportFormat>('bundle');
  const [city, setCity] = useState(initialCity === '全国' ? '' : initialCity);
  const [crs, setCrs] = useState<ImportCrs>(defaultImportCrs);
  const [file, setFile] = useState<File | null>(null);
  const [source, setSource] = useState('');
  const [key, setKey] = useState('');
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [geometry, setGeometry] = useState<CityImportGeometry | null>(null);
  const [cityMatch, setCityMatch] = useState<ImportCityMatch | null>(null);
  const [cityChecked, setCityChecked] = useState(false);
  const [detectingCity, setDetectingCity] = useState(false);
  const [busy, setBusy] = useState<'preview' | 'upload' | null>(null);
  const [progress, setProgress] = useState(0);
  const [uploadingCity, setUploadingCity] = useState('');
  const [waitingForSlot, setWaitingForSlot] = useState(false);
  const batchController = useRef<AbortController | null>(null);
  const [error, setError] = useState('');
  const worker = useRef<Worker | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  useEffect(() => () => { worker.current?.terminate(); worker.current = null; batchController.current?.abort(); }, []);
  const resetPreview = () => {
    setGeometry(null); setCityMatch(null); setCityChecked(false); setRightsConfirmed(false); setError('');
  };
  const changeCity = (next: string) => {
    setCity(next); setCityChecked(false); setRightsConfirmed(false); setError('');
  };
  let cityKey = '';
  try { cityKey = cityDataKey(city); } catch { /* The city can be blank until the preview is ready. */ }
  const conflictingCity = cityMatch?.kind === 'matched' && cityKey && cityKey !== cityMatch.city.trim().replace(/市$/, '');
  const needsCityReview = conflictingCity || cityMatch?.kind === 'mixed';

  const preview = () => {
    if (!file || busy) return;
    resetPreview();
    setBusy('preview');
    try {
      const job = new Worker(new URL('../utils/cityFileImport.worker.ts', import.meta.url), { type: 'module' });
      worker.current = job;
      const finish = async (data: { geometry?: CityImportGeometry; error?: string }) => {
        job.terminate();
        if (worker.current !== job) return;
        if (data.geometry) {
          setDetectingCity(true);
          const catalog = await Promise.race([
            loadPublishedCities().catch(() => []),
            new Promise<PublishedCity[]>(resolve => window.setTimeout(() => resolve([]), 2500)),
          ]);
          if (worker.current !== job) return;
          const match = await detectImportCity(data.geometry, catalog, makeImportCityLookup())
            .catch((): ImportCityMatch => ({ kind: 'unknown', candidates: [] }));
          if (worker.current !== job) return;
          setGeometry(data.geometry);
          setCityMatch(match);
          if (match.kind === 'matched' && !city.trim()) setCity(match.city);
        }
        worker.current = null;
        setDetectingCity(false);
        setError(data.error ?? '');
        setBusy(null);
      };
      job.onmessage = event => void finish(event.data);
      job.onerror = () => void finish({ error: '读取文件失败。' });
      job.postMessage({ file, crs, format });
    } catch {
      worker.current?.terminate();
      worker.current = null;
      setError('无法创建文件预览。');
      setBusy(null);
    }
  };
  const addCity = () => {
    if (!geometry || !cityKey || (needsCityReview && !cityChecked) || !rightsConfirmed || busy) return;
    let dataset: CityDataset;
    try { dataset = makeCityImportDataset(geometry, city); }
    catch (error) { setError(error instanceof Error ? error.message : '无法准备城市数据。'); return; }
    const draft = { cityKey, dataset, source: source.trim() || undefined };
    setDrafts(list => [...list.filter(item => item.cityKey !== cityKey), draft]);
    resetPreview();
    setCity('');
    setFile(null);
    setSource('');
    setCrs(defaultImportCrs);
    if (fileInput.current) fileInput.current.value = '';
  };

  const submitAll = async () => {
    if (!drafts.length || !key || busy) return;
    setError('');
    setBusy('upload');
    const controller = new AbortController();
    batchController.current = controller;
    try {
      for (const draft of drafts) {
        if (controller.signal.aborted) break;
        setUploadingCity(draft.dataset.city);
        setProgress(0);
        try {
          await onUpload({ ...draft.dataset, capturedAt: new Date().toISOString() }, { key, source: draft.source }, setProgress,
            { signal: controller.signal, onWaiting: setWaitingForSlot });
          setDrafts(list => list.filter(item => item.cityKey !== draft.cityKey));
        } catch (error) {
          const message = error instanceof Error ? error.message : '提交失败。';
          if (controller.signal.aborted) break;
          const failure = error as { status?: number; code?: string };
          if (failure?.status === 401 || failure?.code === 'upload_capacity') {
            setError(message);
            break;
          }
          setDrafts(list => list.map(item => item.cityKey === draft.cityKey ? { ...item, error: message } : item));
        }
      }
    } finally {
      batchController.current = null;
      setWaitingForSlot(false);
      setUploadingCity('');
      setBusy(null);
    }
  };
  return createPortal(<div className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-900/35 p-4">
    <section role="dialog" aria-modal="true" aria-labelledby="city-add-title" className="w-full max-w-lg max-h-[90dvh] space-y-4 overflow-y-auto rounded-3xl bg-m3-surface p-5 text-slate-800 shadow-xl">
      <header className="flex items-center justify-between">
        <h2 id="city-add-title" className="text-lg font-black">数据添加</h2>
        <button type="button" onClick={onClose} disabled={busy === 'upload'} className="rounded-xl px-3 py-2 text-sm disabled:opacity-40">关闭</button>
      </header>
      <div className="grid grid-cols-2 gap-2">
        {([['search', '检索线路'], ['file', '上传文件']] as const).map(([id, label]) => <button key={id} type="button"
          disabled={!!busy} aria-pressed={method === id} onClick={() => setMethod(id)}
          className={`rounded-xl px-3 py-2 text-sm font-bold ${method === id ? 'bg-m3-primary-container text-m3-on-primary-container' : 'bg-m3-surface-container'}`}>{label}</button>)}
      </div>
      {jobs.length > 0 && <section aria-label="城市提交记录" className="rounded-xl bg-m3-surface-container p-3 text-xs">
        <h3 className="mb-1 font-bold">城市提交记录</h3>
        <ul aria-live="polite" className="max-h-28 space-y-1 overflow-y-auto">
          {[...jobs].reverse().map(job => <li key={job.id} className="flex items-start gap-2">
            <span className="shrink-0 font-bold">{job.city}</span>
            <span>{job.state === 'completed' ? '已保存，网站可能仍在同步。' : job.message}</span>
          </li>)}
        </ul>
      </section>}
      {method === 'file' && drafts.length > 0 && <fieldset disabled={!!busy} className="space-y-2 rounded-xl border border-m3-outline-variant/40 p-3 text-sm">
        <legend className="px-1 font-bold">待提交 · {drafts.length} 个城市</legend>
        <ul className="max-h-36 space-y-2 overflow-y-auto">
          {drafts.map(draft => <li key={draft.cityKey} className="flex items-start justify-between gap-2 text-xs">
            <div><strong>{draft.dataset.city}</strong> · {draft.dataset.lines.length} 个线路方向
              {draft.error && <p className="text-m3-error">{draft.error}</p>}
            </div>
            <button type="button" aria-label={`移除${draft.dataset.city}`} className="shrink-0 text-m3-primary"
              onClick={() => setDrafts(list => list.filter(item => item.cityKey !== draft.cityKey))}>移除</button>
          </li>)}
        </ul>
        <label className="block">文件上传密钥<input className={inputClass} type="password" autoComplete="off" value={key}
          onChange={e => setKey(e.target.value)} /></label>
        <button type="button" className={buttonClass} disabled={!key || !!busy} onClick={() => void submitAll()}>
          一键提交到 GitHub
        </button>
      </fieldset>}
      {busy === 'upload' && <div className="space-y-1 text-sm">
        <p role="status">{waitingForSlot ? `${uploadingCity} · 等待上传名额，空出后会自动继续。`
          : progress ? `${uploadingCity} · 正在上传 ${progress}%` : `正在准备${uploadingCity}的数据…`}</p>
        {waitingForSlot && <button type="button" className="font-bold text-m3-primary" onClick={() => batchController.current?.abort()}>
          停止等待
        </button>}
      </div>}
      {method === 'search' ? <>
        <p className="text-sm">从地图当前所在城市检索公交线路。</p>
        <button type="button" disabled={!canSearch} className={buttonClass} onClick={onSearch}>开始检索</button>
      </> : <>
        <fieldset disabled={!!busy} className="grid gap-3 text-sm">
          {(jobs.length > 0 || drafts.length > 0) && <legend className="mb-2 font-bold">继续添加城市</legend>}
          <label>城市<input className={inputClass} value={city} maxLength={60} placeholder="可留空，预览时自动识别" onChange={e => changeCity(e.target.value)} /></label>
          <label>文件格式<select className={inputClass} value={format} onChange={e => {
            const next = e.target.value as CityImportFormat;
            setFormat(next); setFile(null); resetPreview();
            setCrs(defaultImportCrs);
          }}>
            {Object.entries(importFormats).map(([id, options]) => <option key={id} value={id}>{options.label}</option>)}
          </select></label>
          {format === 'csv' && <a className="text-m3-primary underline" download="busline-template.csv"
            href={`data:text/csv;charset=utf-8,${encodeURIComponent('\ufeff' + csvTemplate)}`}>下载 CSV 模板</a>}
          {format === 'xlsx' && <p className="text-xs text-slate-600">工作表 routes 用 route_id、name、first_time、last_time，stops 用 route_id、sequence、name、lng、lat，tracks 用 route_id、sequence、lng、lat。</p>}
          {format === 'geojson' && <p className="text-xs text-slate-600">使用 LineString 和 Point，属性中以 route_id 关联，name 填写线路名或站名，站点用 sequence 标明站序。</p>}
          <label>源文件坐标系<select className={inputClass} value={crs} onChange={e => { setCrs(e.target.value as ImportCrs); resetPreview(); }}>
            <option value="wgs84">WGS84（GPS）</option>
            <option value="gcj02">GCJ-02（高德）</option><option value="bd09">BD-09（百度）</option>
          </select></label>
          <label>线路文件<input ref={fileInput} key={format} type="file" className={inputClass} accept={importFormats[format].accept}
            onChange={e => { setFile(e.target.files?.[0] ?? null); resetPreview(); }} /></label>
          <button type="button" className={buttonClass} disabled={!file || !!busy} onClick={preview}>
            {busy === 'preview' ? (detectingCity ? '正在识别城市…' : '正在读取文件…') : '预览线路'}
          </button>
        </fieldset>
        {geometry && <>
          <div role="status" className={`rounded-xl px-3 py-2 text-sm ${needsCityReview ? 'bg-amber-50 text-amber-900' : 'bg-m3-surface-container'}`}>
            {cityMatch?.kind === 'matched' && (conflictingCity
              ? <>识别到 <strong>{cityMatch.city}</strong>，与所填城市不一致。 <button type="button" disabled={!!busy}
                className="font-bold underline" onClick={() => changeCity(cityMatch.city)}>使用识别结果</button></>
              : <>识别到 <strong>{cityMatch.city}</strong>，请核对城市及地图。</>)}
            {cityMatch?.kind === 'mixed' && <>线路分布在多个城市（{cityMatch.candidates.join('、')}），请核对文件和发布城市。</>}
            {cityMatch?.kind === 'unknown' && <>无法确定城市{cityMatch.candidates.length ? `（候选：${cityMatch.candidates.join('、')}）` : ''}，请核对地图后填写。</>}
          </div>
          <ImportPreview dataset={geometry} city={city.trim()} />
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">发布后将替换该城市当前的全部线路和站点，原版本可在历史记录查看。</p>
          <fieldset disabled={!!busy} className="space-y-3 text-sm">
            <label className="block">数据来源（选填）<input className={inputClass} value={source} maxLength={200}
              onChange={e => setSource(e.target.value)} placeholder="机构名称或数据链接" /></label>
            {needsCityReview && <label className="flex items-center gap-2">
              <input type="checkbox" checked={cityChecked} onChange={e => setCityChecked(e.target.checked)} />
              我已核对城市，确认这份文件应发布到{city.trim() || '所选城市'}
            </label>}
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={rightsConfirmed} onChange={e => setRightsConfirmed(e.target.checked)} />
              我已核对预览，确认数据可以公开发布并替换当前线网
            </label>
            <button type="button" className={buttonClass} disabled={!cityKey || (needsCityReview && !cityChecked) || !rightsConfirmed || !!busy} onClick={addCity}>
              {drafts.some(draft => draft.cityKey === cityKey) ? '替换该城市的待提交数据' : '加入待提交列表'}
            </button>
          </fieldset>
        </>}
      </>}
      {error && <p role="alert" className="text-sm text-m3-error">{error}</p>}
    </section>
  </div>, document.body);
}
