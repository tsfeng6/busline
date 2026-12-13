import { useEffect, useState } from 'react';
import { Upload } from 'lucide-react';
import { routeEditRequest, routeEditStates, type EditOrder } from '../../utils/routeEditClient';
import { button, input, panel, primary } from './styles';

export function AdminCityReplacement() {
  const [city, setCity] = useState('');
  const [crs, setCrs] = useState('wgs84');
  const [file, setFile] = useState<File>();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState<'parsing' | 'uploading' | ''>('');
  const [order, setOrder] = useState<EditOrder>();
  const [error, setError] = useState('');
  const [id, setId] = useState('');
  useEffect(() => {
    if (!id || (order && order.state !== 'approved')) return;
    const controller = new AbortController();
    const poll = async () => {
      try {
        const result = await routeEditRequest<{ order: EditOrder }>('/orders/' + id, undefined, controller.signal);
        if (!controller.signal.aborted) { setOrder(result.order); setError(''); }
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : '无法读取发布状态。');
      }
    };
    void poll();
    const timer = window.setInterval(poll, 5000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [id, order?.state]);
  const packBundleInWorker = (bundleFile: File, cityName: string, coordSystem: string) =>
    new Promise<Uint8Array>((resolve, reject) => {
      const worker = new Worker(new URL('../../utils/cityFileImport.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<{ packed?: Uint8Array; error?: string }>) => {
        worker.terminate();
        if (data.packed) resolve(data.packed);
        else reject(Error(data.error || '无法解析 Bundle 文件。'));
      };
      worker.onerror = () => { worker.terminate(); reject(Error('解析 Bundle 失败。')); };
      worker.postMessage({ file: bundleFile, format: 'bundle', crs: coordSystem, city: cityName, packReplacement: true });
    });
  return <form className={panel + ' grid max-w-2xl gap-4 p-5 sm:p-6'} onSubmit={async event => {
    event.preventDefault();
    if (!file || !confirm || busy || (id && (!order || order.state === 'approved'))) return;
    if (!file.name.toLowerCase().endsWith('.js') || !file.size) {
      setError('请选择有效的 Bundle.js 文件。'); return;
    }
    setBusy('parsing'); setError('');
    try {
      const packed = await packBundleInWorker(file, city.trim(), crs);
      setBusy('uploading');
      const query = new URLSearchParams({ city: city.trim(), crs, format: 'dataset-gz' });
      const response = await fetch('/route-editor/admin/city-replacement?' + query, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: new Blob([packed as Uint8Array<ArrayBuffer>]),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.id) throw Error(result?.error || '上传失败，请重新选择文件。');
      setOrder(undefined); setId(result.id); setConfirm(false);
    } catch (failure) { setError(failure instanceof Error ? failure.message : '上传失败。'); }
    finally { setBusy(''); }
  }}>
    <label className="grid gap-1 text-sm font-semibold">城市<input className={input} required value={city}
      onChange={event => { setCity(event.target.value); setConfirm(false); }} placeholder="例如 石家庄"/></label>
    <label className="grid gap-1 text-sm font-semibold">源文件坐标系<select className={input} value={crs}
      onChange={event => { setCrs(event.target.value); setConfirm(false); }}>
      <option value="wgs84">WGS84（GPS）</option><option value="gcj02">GCJ-02（高德）</option><option value="bd09">BD-09（百度）</option>
    </select></label>
    <label className="grid gap-1 text-sm font-semibold">完整 Bundle<input className={input} type="file" accept=".js" required
      onChange={event => { setFile(event.target.files?.[0]); setConfirm(false); }}/></label>
    <label className="flex items-start gap-2 text-sm"><input className="mt-1" type="checkbox" checked={confirm}
      onChange={event => setConfirm(event.target.checked)}/>确认覆盖{city.trim() || '该城市'}，未包含在线路文件中的旧线路会下线。</label>
    <button type="submit" className={primary + ' justify-self-start'}
      disabled={!!busy || !file || !city.trim() || !confirm || (!!id && (!order || order.state === 'approved'))}>
      <Upload size={17}/>{busy === 'parsing' ? '正在本地解析…' : busy === 'uploading' ? '正在上传…' : '覆盖并发布'}
    </button>
    {id && <p role="status" className="text-sm">{order ? (routeEditStates[order.state] ?? order.state) : '已接收，等待发布。'}
      {order?.publicationError && ` · ${order.publicationError}`}</p>}
    {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
  </form>;
}
