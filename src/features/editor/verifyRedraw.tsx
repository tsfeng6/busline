import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { BusLine } from '../../types';
import type { AMapMap } from '../../types/amap';
import type { LatLngPoint } from '../../utils/routeDrawingGraph';
import { newDrawing, redrawRoad, roadSearch } from './redrawRoad';

type Mode = 'prepare' | 'review' | 'planAndReview';

function RoadReview({ line, mode, finish }: { line: BusLine; mode: Mode; finish: (result?: BusLine) => void }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<AMapMap | null>(null);
  const cache = useRef(new Map<string, LatLngPoint[]>());
  const [result, setResult] = useState<BusLine>();
  const [progress, setProgress] = useState('');
  const [failure, setFailure] = useState('');
  const [attempt, retry] = useState(0);
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function plan() {
      const sdk = window.AMap;
      if (!sdk || !container.current) throw Error('地图尚未加载，请重试。');
      const preview = new sdk.Map(container.current, { zoom: 13, center: line.path[0], viewMode: '2D' });
      map.current = preview;
      const stops = (line.via_stops ?? []).map(({ location }) => new sdk.CircleMarker({
        center: [location.lng, location.lat], radius: 5, strokeColor: '#fff', strokeWeight: 2,
        fillColor: '#136046', fillOpacity: 1, zIndex: 30,
      }));
      const previous = new sdk.Polyline({ path: line.path, strokeColor: '#697382', strokeWeight: 4, strokeStyle: 'dashed' });
      preview.add(mode === 'review' ? stops : [previous, ...stops]);
      if (mode !== 'review') preview.setFitView([previous], true, [32, 32, 32, 32]);
      let next = line;
      if (mode !== 'review') {
        const drawing = newDrawing(line, mode === 'prepare' ? crypto.randomUUID() : line.id);
        next = await redrawRoad(
          { ...drawing, path: line.path },
          roadSearch(sdk),
          signal,
          setProgress,
          cache.current,
          {
            paceMs: 420,
            retries: 2,
            retryDelayMs: 1200,
            maxWaypointsPerCall: 12,
            onSegment: segPath => {
              if (signal.aborted || segPath.length < 2) return;
              preview.add(new sdk.Polyline({
                path: segPath,
                strokeColor: '#2266ce',
                strokeWeight: 5,
                strokeOpacity: 0.9,
                zIndex: 20,
              }));
            },
          },
        );
      }
      if (signal.aborted) return;
      if (mode === 'prepare') return finish(next);
      const road = new sdk.Polyline({ path: next.path, strokeColor: '#2266ce', strokeWeight: 6, showDir: true, zIndex: 20 });
      preview.add(road);
      preview.setFitView([road], true, [32, 32, 32, 32]);
      setResult(next);
    }
    plan().catch(error => { if (!signal.aborted) setFailure(error.message || '地图加载失败，请重试。'); });
    return () => { controller.abort(); map.current?.destroy(); map.current = null; };
  }, [line, attempt, mode, finish]);
  return <div className="flex max-h-[92dvh] flex-col gap-3 p-4 text-sm">
    <div className="flex items-center justify-between gap-2">
      <h2 className="font-bold">基于采集数据修改 · {line.name}</h2>
      <button className="shrink-0 text-m3-primary" onClick={() => finish()}>{mode === 'prepare' ? '取消' : '返回修改'}</button>
    </div>
    <div className="flex flex-wrap items-center gap-3">
      <span className="font-bold text-blue-700">蓝线 · {mode === 'review' ? '最终走向' : '重新规划'}</span>{mode !== 'review' && <span>灰虚线 · 规划前</span>}
      <select className="min-w-0 max-w-full rounded-lg border p-1" aria-label="定位站点" defaultValue=""
        onChange={event => {
          const stop = line.via_stops?.[Number(event.target.value)];
          if (stop) map.current?.setZoomAndCenter(17, [stop.location.lng, stop.location.lat]);
        }}>
        <option disabled value="">定位站点</option>
        {line.via_stops?.map((stop, i) => <option value={i} key={i}>{i + 1}. {stop.name}</option>)}
      </select>
      <button onClick={() => map.current?.setFitView(undefined, true, [32, 32, 32, 32])}>全线</button>
    </div>
    <div className="h-[55dvh] min-h-24 rounded-xl" ref={container} />
    {failure ? <div role="alert">{failure} <button className="font-bold text-m3-primary" onClick={() => {
      setFailure(''); retry(attempt + 1);
    }}>重试</button></div> : !result ? <p role="status">{progress}</p> :
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2"><input type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)}/>我已核实蓝线走向、站序及行驶方向正确</label>
        <button disabled={!checked} className="rounded-xl bg-m3-primary px-4 py-2 font-bold text-m3-on-primary disabled:opacity-40"
          onClick={() => finish(result)}>确认走向并继续</button>
      </div>}
  </div>;
}

export function verifyRedraw(line: BusLine, signal?: AbortSignal, mode: Mode = 'planAndReview'): Promise<BusLine> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const dialog = document.createElement('dialog');
    dialog.className = 'm-auto w-[min(96vw,60rem)] rounded-2xl bg-m3-surface p-0 text-m3-on-surface backdrop:bg-black/40';
    dialog.setAttribute('aria-label', '核实重新规划的线路走向');
    document.body.append(dialog);
    const root = createRoot(dialog);
    const cancel = () => finish();
    function finish(next?: BusLine) {
      signal?.removeEventListener('abort', cancel);
      dialog.close();
      root.unmount();
      dialog.remove();
      if (next) resolve(next);
      else reject(Error(mode === 'prepare' ? '已取消重绘。' : '已取消送审，请修改后重新核实走向。'));
    }
    dialog.oncancel = event => { event.preventDefault(); cancel(); };
    signal?.addEventListener('abort', cancel, { once: true });
    dialog.showModal();
    root.render(<RoadReview mode={mode} line={line} finish={finish} />);
  });
}
