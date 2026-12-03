import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import type { CityImportCapacityWait, StagedCityUpload } from '../utils/cityUploadClient';
import { MAX_BATCH_EXPANDED_BYTES, MAX_PARALLEL_CITY_UPLOADS } from '../utils/cityTransfer';
import type { CityUpdateJob } from '../utils/cityUpdateJobs';
import { cityDataKey, type CityDataset } from '../utils/cityDataset';
import { importFormats, makeCityImportDataset, type CityImportGeometry, type CityImportDraft, type CityImportFormat, type ImportCrs } from '../utils/cityImportFormats';
import type { Point, PublishedCity } from '../utils/localTransit';
import { loadPublishedCities } from '../utils/publishedTransit';
import { detectImportCity, makeImportCityLookup, type ImportCityMatch } from '../utils/cityImportDetection';

const defaultImportCrs: ImportCrs = 'wgs84';
const inputClass = 'w-full rounded-xl border border-m3-outline-variant bg-m3-surface px-3 py-2 text-sm';
const buttonClass = 'rounded-xl bg-m3-primary px-4 py-2 font-bold text-m3-on-primary disabled:opacity-40';
function limitConcurrentWork(limit: number) {
  let active = 0;
  const queue: (() => void)[] = [];
  return async <T,>(work: () => Promise<T>) => {
    if (active < limit) active++;
    else await new Promise<void>(resolve => queue.push(resolve));
    try { return await work(); }
    finally {
      const resume = queue.shift();
      if (resume) resume();
      else active--;
    }
  };
}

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

type ImportFile = {
  id: number;
  file: File;
  format: CityImportFormat;
  city: string;
  crs: ImportCrs;
  source: string;
  rightsConfirmed: boolean;
  cityChecked: boolean;
  geometry?: CityImportGeometry;
  match?: ImportCityMatch;
  error?: string;
};

function fileFormat(name: string): CityImportFormat | undefined {
  const suffix = '.' + name.split('.').at(-1)?.toLowerCase();
  return (Object.keys(importFormats) as CityImportFormat[]).find(format => importFormats[format].accept.split(',').includes(suffix));
}

export function CityAddDialog({ initialCity, onClose, onSearch, onUpload, canSearch, jobs, drafts, setDrafts, onPublish, onDiscard, serverImports, uploadRedirect }: {
  serverImports?: boolean;
  uploadRedirect?: string;
  initialCity: string; onClose: () => void; onSearch: () => void; canSearch: boolean; jobs: CityUpdateJob[];
  drafts: CityImportDraft[]; setDrafts: Dispatch<SetStateAction<CityImportDraft[]>>;
  onPublish: (uploads: { draft: CityImportDraft; upload: StagedCityUpload }[]) => Promise<void>;
  onDiscard: (upload: StagedCityUpload) => void;
  onUpload: (dataset: CityDataset, importInfo: { key: string; source?: string }, progress: (percent: number) => void, capacityWait: CityImportCapacityWait) => Promise<void>;
}) {
  const [method, setMethod] = useState<'search' | 'file'>(jobs.length || drafts.length ? 'file' : 'search');
  const [files, setFiles] = useState<ImportFile[]>([]);
  const [selectedId, setSelectedId] = useState<number>();
  const [bulkConfirmed, setBulkConfirmed] = useState(false);
  const nextFileId = useRef(0);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState<'preview' | 'upload' | null>(null);
  const [previewingFile, setPreviewingFile] = useState('');
  const [uploads, setUploads] = useState<Record<string, { city: string; progress: number; waiting: boolean }>>({});
  const batchController = useRef<AbortController | null>(null);
  const previewController = useRef<AbortController | null>(null);
  const [error, setError] = useState('');
  useEffect(() => () => {
    previewController.current?.abort();
    batchController.current?.abort();
  }, []);
  const selected = files.find(item => item.id === selectedId);
  const geometry = selected?.geometry;
  const cityMatch = selected?.match;
  const city = selected?.city ?? '';
  const format = selected?.format ?? 'bundle';
  let cityKey = '';
  try { cityKey = cityDataKey(city); } catch { /* The city can be blank until the preview is ready. */ }
  const conflictingCity = cityMatch?.kind === 'matched' && cityKey && cityKey !== cityMatch.city.trim().replace(/市$/, '');
  const needsCityReview = conflictingCity || cityMatch?.kind === 'mixed';
  const reservedCities = new Set(drafts.map(draft => draft.cityKey));
  const readyCities = files.flatMap(item => {
    if (!item.geometry || item.error || item.match?.kind !== 'matched') return [];
    const key = item.city.trim().replace(/市$/, '');
    if (key !== item.match.city.trim().replace(/市$/, '') || reservedCities.has(key)) return [];
    return [{item, key}];
  });
  const cityCounts = new Map<string, number>();
  for (const item of files) {
    const key = item.city.trim().replace(/市$/, '');
    if (key) cityCounts.set(key, (cityCounts.get(key) ?? 0) + 1);
  }
  const bulkReady = readyCities.filter(({key}) => cityCounts.get(key) === 1);
  const patchFile = (id: number, patch: Partial<ImportFile>) => {
    setBulkConfirmed(false);
    setFiles(list => list.map(item => item.id === id ? { ...item, ...patch } : item));
  };
  const changeSelected = (patch: Partial<ImportFile>) => {
    if (selected) patchFile(selected.id, patch);
  };
  const changeCity = (value: string) => changeSelected({ city: value, cityChecked: false, rightsConfirmed: false });
  const removeFile = (id: number) => {
    setBulkConfirmed(false);
    const remaining = files.filter(item => item.id !== id);
    setFiles(remaining);
    if (selectedId === id) setSelectedId(remaining[0]?.id);
  };

  const previewFiles = async (entries: ImportFile[]) => {
    if (!entries.length || previewController.current) return;
    const controller = new AbortController();
    previewController.current = controller;
    setError('');
    setBusy('preview');
    setPreviewingFile(entries[0].file.name);
    let worker: Worker | undefined;
    try {
      const parser = worker = new Worker(new URL('../utils/cityFileImport.worker.ts', import.meta.url), { type: 'module' });
      const parse = (item: ImportFile) => new Promise<CityImportGeometry>((resolve, reject) => {
        const abort = () => reject(controller.signal.reason);
        controller.signal.addEventListener('abort', abort, { once: true });
        parser.onmessage = ({ data }: MessageEvent<{ geometry?: CityImportGeometry; error?: string }>) => {
          controller.signal.removeEventListener('abort', abort);
          if (data.geometry) resolve(data.geometry);
          else reject(Error(data.error || '无法解析文件。'));
        };
        parser.onerror = event => {
          event.preventDefault();
          controller.signal.removeEventListener('abort', abort);
          reject(Error('读取文件失败。'));
        };
        parser.postMessage({ file: item.file, crs: item.crs, format: item.format });
      });
      const catalogTask = Promise.race([
        loadPublishedCities().catch(() => []),
        new Promise<PublishedCity[]>(resolve => window.setTimeout(() => resolve([]), 2500)),
      ]);
      const lookup = makeImportCityLookup();
      for (const item of entries) {
        if (controller.signal.aborted) break;
        setPreviewingFile(item.file.name);
        patchFile(item.id, { geometry: undefined, match: undefined, error: undefined, cityChecked: false, rightsConfirmed: false });
        try {
          const data = await parse(item);
          if (controller.signal.aborted) break;
          const match = await detectImportCity(data, await catalogTask, lookup)
            .catch((): ImportCityMatch => ({ kind: 'unknown', candidates: [] }));
          if (controller.signal.aborted) break;
          patchFile(item.id, { geometry: data, match, city: item.city || (match.kind === 'matched' ? match.city : '') });
        } catch (failure) {
          if (!controller.signal.aborted) patchFile(item.id, { error: failure instanceof Error ? failure.message : '读取文件失败。' });
        }
      }
    } catch {
      if (!controller.signal.aborted) setError('无法创建文件预览。');
    } finally {
      worker?.terminate();
      previewController.current = null;
      if (!controller.signal.aborted) { setBusy(null); setPreviewingFile(''); }
    }
  };

  const selectFiles = (incoming: FileList | null) => {
    const entries = Array.from(incoming ?? [], (file): ImportFile => {
      const detectedFormat = fileFormat(file.name);
      return {
        id: ++nextFileId.current, file, format: detectedFormat ?? 'bundle', crs: defaultImportCrs,
        city: '', source: '', rightsConfirmed: false, cityChecked: false,
        error: detectedFormat ? undefined : '请选择文件格式后重新预览。',
      };
    });
    if (!entries.length) return;
    setBulkConfirmed(false);
    setFiles(list => [...list, ...entries]);
    setSelectedId(entries[0].id);
    void previewFiles(entries.filter(item => !item.error));
  };

  const addCity = () => {
    if (!selected || !geometry || !cityKey || (needsCityReview && !selected.cityChecked) || !selected.rightsConfirmed || busy) return;
    let dataset: CityDataset;
    try { dataset = makeCityImportDataset(geometry, city); }
    catch (failure) { setError(failure instanceof Error ? failure.message : '无法准备城市数据。'); return; }
    const draft = { cityKey, dataset, source: selected.source.trim() || undefined };
    const replaced = drafts.find(item => item.cityKey === cityKey)?.staged;
    if (replaced) onDiscard(replaced);
    setDrafts(list => [...list.filter(item => item.cityKey !== cityKey), draft]);
    removeFile(selected.id);
    setError('');
  };

  const addRecognizedCities = () => {
    if (!bulkConfirmed || busy || !bulkReady.length) return;
    const additions: CityImportDraft[] = [];
    const addedIds = new Set<number>();
    for (const {item, key} of bulkReady) {
      try {
        if (!item.geometry) continue;
        additions.push({ cityKey: key, dataset: makeCityImportDataset(item.geometry, item.city), source: item.source.trim() || undefined });
        addedIds.add(item.id);
      } catch (failure) {
        patchFile(item.id, { error: failure instanceof Error ? failure.message : '无法准备城市数据。' });
      }
    }
    setDrafts(list => [...list, ...additions]);
    const remaining = files.filter(item => !addedIds.has(item.id));
    setFiles(list => list.filter(item => !addedIds.has(item.id)));
    if (selectedId !== undefined && addedIds.has(selectedId)) setSelectedId(remaining[0]?.id);
    setBulkConfirmed(false);
  };

  const submitAll = async () => {
    if (!drafts.length || !key || busy) return;
    setError('');
    setBusy('upload');
    const controller = new AbortController();
    batchController.current = controller;
    const fresh = drafts.filter(draft => !draft.staged);
    const parallelCities = Math.min(MAX_PARALLEL_CITY_UPLOADS, fresh.length);
    const chunkConcurrency = Math.min(3, Math.floor(MAX_PARALLEL_CITY_UPLOADS / Math.max(1, parallelCities)));
    const prepare = limitConcurrentWork(4);
    const openSession = limitConcurrentWork(4);

    const updateDraft = (id: string, patch: Partial<CityImportDraft>) =>
      setDrafts(list => list.map(item => item.cityKey === id ? { ...item, ...patch } : item));
    const removeDrafts = (ids: Set<string>) => setDrafts(list => list.filter(item => !ids.has(item.cityKey)));
    const ready: { draft: CityImportDraft; upload: StagedCityUpload }[] = [];
    let readyBytes = 0;
    let publishing = Promise.resolve();
    let capacityFlush: ReturnType<typeof setTimeout> | undefined;
    const waiting = new Set<string>();
    const flush = () => {
      clearTimeout(capacityFlush);
      capacityFlush = undefined;
      if (!ready.length) return;
      const uploads = ready.splice(0);
      readyBytes = 0;
      publishing = publishing.then(async () => {
        try {
          await onPublish(uploads);
          removeDrafts(new Set(uploads.map(item => item.draft.cityKey)));
        } catch (failure) {
          const message = failure instanceof Error ? failure.message : '批量提交失败。';
          const status = (failure as { status?: number })?.status;
          for (const { draft, upload } of uploads) {
            if (status === 409) onDiscard(upload);
            updateDraft(draft.cityKey, { error: message, ...(status === 409 ? { staged: undefined } : {}) });
          }
        }
      });
    };
    const flushForCapacity = () => {
      if (waiting.size && ready.length && !capacityFlush) capacityFlush = setTimeout(flush, 250);
    };
    const stage = (draft: CityImportDraft, upload: StagedCityUpload) => {
      updateDraft(draft.cityKey, { staged: upload, error: undefined });
      if (readyBytes + upload.expandedBytes > MAX_BATCH_EXPANDED_BYTES) flush();
      ready.push({ draft, upload });
      readyBytes += upload.expandedBytes;
      if (ready.length === MAX_PARALLEL_CITY_UPLOADS || readyBytes >= MAX_BATCH_EXPANDED_BYTES) flush();
      else flushForCapacity();
    };

    const individually = drafts.length === 1 && fresh.length === 1;
    let next = 0;
    const submitWorker = async () => {
      while (!controller.signal.aborted && next < fresh.length) {
        const draft = fresh[next++];
        const id = draft.cityKey;
        const report = (patch: Partial<{ progress: number; waiting: boolean }>) => setUploads(active => ({
          ...active, [id]: { city: draft.dataset.city, progress: 0, waiting: false, ...(active[id] ?? {}), ...patch },
        }));
        report({});
        try {
          await onUpload({ ...draft.dataset, capturedAt: new Date().toISOString() }, { key, source: draft.source },
            progress => report({ progress }), { signal: controller.signal, chunkConcurrency, prepare, openSession,
              onStaged: individually ? undefined : upload => stage(draft, upload),
              onWaiting(isWaiting) {
                report({ waiting: isWaiting });
                if (isWaiting) { waiting.add(id); flushForCapacity(); }
                else waiting.delete(id);
              },
            });
          if (individually) removeDrafts(new Set([id]));
        } catch (failure) {
          if (controller.signal.aborted) return;
          const message = failure instanceof Error ? failure.message : '提交失败。';
          const status = failure as { status?: number; code?: string };
          if (status?.status === 401 || status?.code === 'upload_capacity') {
            controller.abort();
            setError(message);
          } else updateDraft(id, { error: message });
        } finally {
          waiting.delete(id);
          setUploads(active => {
            const remaining = { ...active };
            delete remaining[id];
            return remaining;
          });
        }
      }
    };

    try {
      for (const draft of drafts) if (draft.staged) stage(draft, draft.staged);
      await Promise.all(Array.from({ length: parallelCities }, submitWorker));
      flush();
      await publishing;
    } finally {
      clearTimeout(capacityFlush);
      batchController.current = null;
      setUploads({});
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
          disabled={!!busy} aria-pressed={method === id} onClick={() => { if (id === 'file' && uploadRedirect) window.location.href = uploadRedirect; else setMethod(id); }}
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
              {draft.staged && !draft.error && <p>已上传，等待批量保存。</p>}
              {draft.error && <p className="text-m3-error">{draft.error}</p>}
            </div>
            <button type="button" aria-label={`移除${draft.dataset.city}`} className="shrink-0 text-m3-primary"
              onClick={() => {
                if (draft.staged) onDiscard(draft.staged);
                setDrafts(list => list.filter(item => item.cityKey !== draft.cityKey));
              }}>移除</button>
          </li>)}
        </ul>
        <label className="block">文件上传密钥<input className={inputClass} type="password" autoComplete="off" value={key}
          onChange={e => setKey(e.target.value)} /></label>
        <button type="button" className={buttonClass} disabled={!key || !!busy} onClick={() => void submitAll()}>
          {serverImports ? '一键提交到服务器' : '一键提交到 GitHub'}
        </button>
      </fieldset>}
      {busy === 'upload' && <div className="space-y-1 text-sm">
        {Object.entries(uploads).map(([id, task]) => <p key={id} role="status">
          {task.waiting ? `${task.city} · 等待上传名额，空出后会自动继续。`
            : task.progress ? `${task.city} · 正在上传 ${task.progress}%` : `正在准备${task.city}的数据…`}
        </p>)}
        {Object.values(uploads).some(task => task.waiting) && <button type="button" className="font-bold text-m3-primary"
          onClick={() => batchController.current?.abort()}>停止等待</button>}
      </div>}
      {method === 'search' ? <>
        <p className="text-sm">从地图当前所在城市检索公交线路。</p>
        <button type="button" disabled={!canSearch} className={buttonClass} onClick={onSearch}>开始检索</button>
      </> : <>
        <label className="block text-sm font-bold">线路文件
          <input type="file" multiple disabled={!!busy} className={inputClass}
            aria-describedby="city-import-formats"
            onClick={event => { event.currentTarget.value = ''; }}
            onChange={event => selectFiles(event.currentTarget.files)} />
        </label>
        <p id="city-import-formats" className="text-xs text-slate-600">支持 .js、.zip、.geojson、.json、.xlsx、.csv，可多选。</p>
        {previewingFile && <p role="status" className="text-xs">正在识别 {previewingFile}</p>}
        {files.length > 0 && <ul aria-label="待核对文件" className="max-h-44 space-y-1 overflow-y-auto text-sm">
          {files.map(item => <li key={item.id} className="flex items-center gap-2">
            <button type="button" disabled={!!busy} aria-pressed={item.id === selectedId} onClick={() => { setSelectedId(item.id); setError(''); }}
              className="min-w-0 flex-1 rounded-xl bg-m3-surface-container px-3 py-2 text-left aria-pressed:bg-m3-primary-container">
              <span className="block break-all font-bold">{item.file.name}</span>
              <span className="text-xs">{item.error || (item.match?.kind === 'mixed' ? '涉及多个城市，待核对'
                : item.match?.kind === 'matched' && item.city.trim().replace(/市$/, '') !== item.match.city.trim().replace(/市$/, '')
                  ? '城市填报与识别结果不一致' : item.city || (item.geometry ? '待确认城市' : '待识别'))}</span>
            </button>
            <button type="button" disabled={!!busy} aria-label={`移除文件 ${item.file.name}`} className="text-xs text-m3-primary"
              onClick={() => removeFile(item.id)}>移除</button>
          </li>)}
        </ul>}
        {bulkReady.length > 1 && <fieldset disabled={!!busy} className="space-y-2 rounded-xl bg-m3-surface-container p-3 text-sm">
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={bulkConfirmed} onChange={event => setBulkConfirmed(event.target.checked)} />
            我确认这 {bulkReady.length} 份文件可公开发布，并同意替换对应城市的当前线网
          </label>
          <button type="button" className={buttonClass} disabled={!bulkConfirmed || !!busy} onClick={addRecognizedCities}>
            批量加入待提交列表
          </button>
        </fieldset>}
        {selected && <fieldset disabled={!!busy} className="grid gap-3 text-sm">
          <legend className="mb-2 font-bold">核对所选文件</legend>
          <label>城市<input className={inputClass} value={city} maxLength={60}
            placeholder={initialCity === '全国' ? '请核对识别结果' : `当前地图为 ${initialCity}`} onChange={e => changeCity(e.target.value)} /></label>
          <label>文件格式<select className={inputClass} value={format} onChange={e => changeSelected({
            format: e.target.value as CityImportFormat, geometry: undefined, match: undefined, error: undefined, rightsConfirmed: false,
          })}>
            {Object.entries(importFormats).map(([id, options]) => <option key={id} value={id}>{options.label}</option>)}
          </select></label>
          {format === 'csv' && <a className="text-m3-primary underline" download="busline-template.csv"
            href={`data:text/csv;charset=utf-8,${encodeURIComponent('\ufeff' + csvTemplate)}`}>下载 CSV 模板</a>}
          {format === 'xlsx' && <p className="text-xs text-slate-600">工作表 routes 用 route_id、name、first_time、last_time，stops 用 route_id、sequence、name、lng、lat，tracks 用 route_id、sequence、lng、lat。</p>}
          {format === 'geojson' && <p className="text-xs text-slate-600">使用 LineString 和 Point，属性中以 route_id 关联，name 填写线路名或站名，站点用 sequence 标明站序。</p>}
          <label>源文件坐标系<select className={inputClass} value={selected.crs} onChange={e => changeSelected({
            crs: e.target.value as ImportCrs, geometry: undefined, match: undefined, error: undefined, rightsConfirmed: false,
          })}>
            <option value="wgs84">WGS84（GPS）</option>
            <option value="gcj02">GCJ-02（高德）</option><option value="bd09">BD-09（百度）</option>
          </select></label>
          {selected.error && <p role="alert" className="text-m3-error">{selected.error}</p>}
          <button type="button" className={buttonClass} disabled={!!busy} onClick={() => void previewFiles([selected])}>重新识别所选文件</button>
        </fieldset>}
        {selected && geometry && <>
          <div role="status" className={`rounded-xl px-3 py-2 text-sm ${needsCityReview ? 'bg-amber-50 text-amber-900' : 'bg-m3-surface-container'}`}>
            {cityMatch?.kind === 'matched' && (conflictingCity
              ? <>识别到 <strong>{cityMatch.city}</strong>，与所填城市不一致。 <button type="button" disabled={!!busy}
                className="font-bold underline" onClick={() => changeCity(cityMatch.city)}>使用识别结果</button></>
              : <>识别到 <strong>{cityMatch.city}</strong>，请核对城市及地图。</>)}
            {cityMatch?.kind === 'mixed' && <>线路分布在多个城市（{cityMatch.candidates.join('、')}），请核对文件和发布城市。</>}
            {cityMatch?.kind === 'unknown' && <>无法确定城市{cityMatch.candidates.length ? `（候选：${cityMatch.candidates.join('、')}）` : ''}，请核对地图后填写。</>}
          </div>
          <ImportPreview key={selected.id} dataset={geometry} city={city.trim()} />
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">发布后将替换该城市当前的全部线路和站点，原版本可在历史记录查看。</p>
          <fieldset disabled={!!busy} className="space-y-3 text-sm">
            <label className="block">数据来源（选填）<input className={inputClass} value={selected.source} maxLength={200}
              onChange={e => changeSelected({ source: e.target.value })} placeholder="机构名称或数据链接" /></label>
            {needsCityReview && <label className="flex items-center gap-2">
              <input type="checkbox" checked={selected.cityChecked} onChange={e => changeSelected({ cityChecked: e.target.checked })} />
              我已核对城市，确认这份文件应发布到{city.trim() || '所选城市'}
            </label>}
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={selected.rightsConfirmed} onChange={e => changeSelected({ rightsConfirmed: e.target.checked })} />
              我已核对预览，确认数据可以公开发布并替换当前线网
            </label>
            <button type="button" className={buttonClass} disabled={!cityKey || (needsCityReview && !selected.cityChecked) || !selected.rightsConfirmed || !!busy} onClick={addCity}>
              {drafts.some(draft => draft.cityKey === cityKey) ? '替换该城市的待提交数据' : '加入待提交列表'}
            </button>
          </fieldset>
        </>}
      </>}
      {error && <p role="alert" className="text-sm text-m3-error">{error}</p>}
    </section>
  </div>, document.body);
}
