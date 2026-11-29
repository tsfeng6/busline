import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CityDataset } from '../utils/cityDataset';
import { importFormats, type CityImportFormat, type ImportCrs } from '../utils/cityImportFormats';
import type { Point } from '../utils/localTransit';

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

function ImportPreview({ dataset }: { dataset: CityDataset }) {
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
    <p className="text-sm font-bold">{dataset.city} · {dataset.lines.length} 个线路方向 · {dataset.stops.length} 个站点</p>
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

export function CityAddDialog({ initialCity, onClose, onSearch, onUpload, canSearch }: {
  initialCity: string; onClose: () => void; onSearch: () => void; canSearch: boolean;
  onUpload: (dataset: CityDataset, importInfo: { key: string; source: string }, progress: (percent: number) => void) => Promise<void>;
}) {
  const [method, setMethod] = useState<'search' | 'file'>('search');
  const [format, setFormat] = useState<CityImportFormat>('bundle');
  const [city, setCity] = useState(initialCity === '全国' ? '' : initialCity);
  const [crs, setCrs] = useState<ImportCrs | ''>('');
  const [file, setFile] = useState<File | null>(null);
  const [source, setSource] = useState('');
  const [key, setKey] = useState('');
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [dataset, setDataset] = useState<CityDataset | null>(null);
  const [busy, setBusy] = useState<'preview' | 'upload' | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const worker = useRef<Worker | null>(null);
  useEffect(() => () => { worker.current?.terminate(); }, []);
  const resetPreview = () => { setDataset(null); setRightsConfirmed(false); setError(''); };

  const preview = () => {
    if (!file || !crs || busy) return;
    resetPreview();
    setBusy('preview');
    try {
      const job = new Worker(new URL('../utils/cityFileImport.worker.ts', import.meta.url), { type: 'module' });
      worker.current = job;
      const finish = (data: { dataset?: CityDataset; error?: string }) => {
        job.terminate();
        worker.current = null;
        setDataset(data.dataset ?? null);
        setError(data.error ?? '');
        setBusy(null);
      };
      job.onmessage = event => finish(event.data);
      job.onerror = () => finish({ error: '读取文件失败。' });
      job.postMessage({ file, city, crs, format });
    } catch {
      worker.current?.terminate();
      worker.current = null;
      setError('无法创建文件预览。');
      setBusy(null);
    }
  };
  const upload = async () => {
    if (!dataset || !key || !source.trim() || !rightsConfirmed || busy) return;
    setError(''); setProgress(0); setBusy('upload');
    try {
      await onUpload({ ...dataset, capturedAt: new Date().toISOString() }, { key, source: source.trim() }, setProgress);
      onClose();
    } catch (error) {
      setError(error instanceof Error ? error.message : '提交失败。');
    } finally { setBusy(null); }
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
      {method === 'search' ? <>
        <p className="text-sm">从地图当前所在城市检索公交线路。</p>
        <button type="button" disabled={!canSearch} className={buttonClass} onClick={onSearch}>开始检索</button>
      </> : <>
        <fieldset disabled={!!busy} className="grid gap-3 text-sm">
          <label>城市<input className={inputClass} value={city} maxLength={60} onChange={e => { setCity(e.target.value); resetPreview(); }} /></label>
          <label>文件格式<select className={inputClass} value={format} onChange={e => {
            const next = e.target.value as CityImportFormat;
            setFormat(next); setFile(null); resetPreview();
            setCrs(next === 'gtfs' || next === 'geojson' ? 'wgs84' : '');
          }}>
            {Object.entries(importFormats).map(([id, options]) => <option key={id} value={id}>{options.label}</option>)}
          </select></label>
          {format === 'csv' && <a className="text-m3-primary underline" download="busline-template.csv"
            href={`data:text/csv;charset=utf-8,${encodeURIComponent('\ufeff' + csvTemplate)}`}>下载 CSV 模板</a>}
          {format === 'xlsx' && <p className="text-xs text-slate-600">工作表 routes 用 route_id、name、first_time、last_time，stops 用 route_id、sequence、name、lng、lat，tracks 用 route_id、sequence、lng、lat。</p>}
          {format === 'geojson' && <p className="text-xs text-slate-600">使用 LineString 和 Point，属性中以 route_id 关联，name 填写线路名或站名，站点用 sequence 标明站序。</p>}
          <label>源文件坐标系<select className={inputClass} value={crs} onChange={e => { setCrs(e.target.value as ImportCrs); resetPreview(); }}>
            <option value="">请选择源文件坐标系</option><option value="gcj02">GCJ-02（高德）</option>
            <option value="wgs84">WGS84（GPS）</option><option value="bd09">BD-09（百度）</option>
          </select></label>
          <label>线路文件<input key={format} type="file" className={inputClass} accept={importFormats[format].accept}
            onChange={e => { setFile(e.target.files?.[0] ?? null); resetPreview(); }} /></label>
          <button type="button" className={buttonClass} disabled={!city.trim() || !file || !crs || !!busy} onClick={preview}>
            {busy === 'preview' ? '正在读取文件…' : '预览线路'}
          </button>
        </fieldset>
        {dataset && <>
          <ImportPreview dataset={dataset} />
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">发布后将替换该城市当前的全部线路和站点，原版本可在历史记录查看。</p>
          <fieldset disabled={!!busy} className="space-y-3 text-sm">
            <label className="block">数据来源<input className={inputClass} value={source} maxLength={200}
              onChange={e => setSource(e.target.value)} placeholder="机构名称或数据链接" /></label>
            <label className="block">文件上传密钥<input className={inputClass} type="password" autoComplete="off" value={key}
              onChange={e => setKey(e.target.value)} /></label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={rightsConfirmed} onChange={e => setRightsConfirmed(e.target.checked)} />
              我已核对预览，确认数据可以公开发布并替换当前线网
            </label>
            <button type="button" className={buttonClass} disabled={!key || !source.trim() || !rightsConfirmed || !!busy} onClick={() => void upload()}>
              {busy === 'upload' ? '正在提交…' : '压缩并上传'}
            </button>
          </fieldset>
        </>}
        {busy === 'upload' && <p role="status" className="text-sm">{progress ? `正在上传 · ${progress}%` : '正在准备数据…'}</p>}
      </>}
      {error && <p role="alert" className="text-sm text-m3-error">{error}</p>}
    </section>
  </div>, document.body);
}
