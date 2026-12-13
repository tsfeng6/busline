import { useEffect, useState } from 'react';
import { RotateCcw, Search, Trash2 } from 'lucide-react';
import { routeEditRequest } from '../../utils/routeEditClient';
import { button, input, panel } from './styles';

type SnapshotItem = {
  id: string;
  city: string;
  capturedAt: string;
  lineDirections: number;
  stops: number;
  storage?: string;
  sizeBytes?: number;
  active?: boolean;
};
type SnapshotCitySummary = {
  cityKey: string;
  city: string;
  current: SnapshotItem | null;
  historyCount: number;
  totalBytes: number;
};
type SnapshotCityDetail = {
  cityKey: string;
  city: string;
  current: SnapshotItem | null;
  history: SnapshotItem[];
  totalBytes: number;
};

function formatBytes(bytes?: number) {
  if (!bytes || bytes <= 0) return '—';
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 ** 3)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 ** 2)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

function formatSnapshotTime(iso?: string) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('zh-CN', { hour12: false });
}

export function AdminSnapshots({ revision }: { revision: number }) {
  const [cities, setCities] = useState<SnapshotCitySummary[]>([]);
  const [query, setQuery] = useState('');
  const [onlyHistory, setOnlyHistory] = useState(true);
  const [loadingList, setLoadingList] = useState(true);
  const [selectedCity, setSelectedCity] = useState('');
  const [detail, setDetail] = useState<SnapshotCityDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [listTick, setListTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoadingList(true);
    setError('');
    const params = new URLSearchParams();
    if (query.trim()) params.set('q', query.trim());
    if (onlyHistory) params.set('onlyHistory', '1');
    routeEditRequest<{ cities: SnapshotCitySummary[] }>(`/admin/snapshots?${params}`, undefined, controller.signal)
      .then(result => {
        if (controller.signal.aborted) return;
        setCities(result.cities);
        setSelectedCity(prev => {
          if (prev && result.cities.some(c => c.cityKey === prev)) return prev;
          return result.cities[0]?.cityKey ?? '';
        });
      })
      .catch(err => { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : '无法读取快照列表。'); })
      .finally(() => { if (!controller.signal.aborted) setLoadingList(false); });
    return () => controller.abort();
  }, [revision, query, onlyHistory, listTick]);

  useEffect(() => {
    if (!selectedCity) { setDetail(null); return; }
    const controller = new AbortController();
    setLoadingDetail(true);
    setError('');
    routeEditRequest<SnapshotCityDetail>(`/admin/snapshots/${encodeURIComponent(selectedCity)}`, undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) setDetail(result); })
      .catch(err => { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : '无法读取城市快照详情。'); })
      .finally(() => { if (!controller.signal.aborted) setLoadingDetail(false); });
    return () => controller.abort();
  }, [selectedCity, revision]);

  async function restore(item: SnapshotItem) {
    if (!detail) return;
    const ok = window.confirm(
      `确认将「${detail.city}」恢复为 ${formatSnapshotTime(item.capturedAt)}（${item.lineDirections} 条方向）吗？\n\n当前线上版本会自动保留在历史快照中，恢复后服务器会自动重新生成瓦片并同步搜索（约 2–3 分钟）。`
    );
    if (!ok) return;
    setBusyId(item.id); setError(''); setNotice('');
    try {
      const result = await routeEditRequest<{ detail: SnapshotCityDetail | null; publishing: boolean }>(
        `/admin/snapshots/${encodeURIComponent(detail.cityKey)}/restore`,
        { method: 'POST', body: { snapshotId: item.id } }
      );
      if (result.detail) setDetail(result.detail);
      setListTick(v => v + 1);
      setNotice(result.publishing
        ? `已将「${detail.city}」恢复至 ${formatSnapshotTime(item.capturedAt)}，服务器正在生成瓦片并发布。`
        : `已将「${detail.city}」恢复至 ${formatSnapshotTime(item.capturedAt)}。`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '恢复快照失败。');
    } finally {
      setBusyId('');
    }
  }

  async function removeOne(item: SnapshotItem) {
    if (!detail) return;
    const ok = window.confirm(
      `确认永久删除「${detail.city}」${formatSnapshotTime(item.capturedAt)}（${item.lineDirections} 条方向）的历史快照吗？`
    );
    if (!ok) return;
    setBusyId(item.id); setError(''); setNotice('');
    try {
      const result = await routeEditRequest<{ detail: SnapshotCityDetail | null }>(
        `/admin/snapshots/${encodeURIComponent(detail.cityKey)}/${encodeURIComponent(item.id)}`,
        { method: 'DELETE' }
      );
      if (result.detail) setDetail(result.detail);
      setListTick(v => v + 1);
      setNotice(`已删除「${detail.city}」的历史快照并释放无用分片。`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除快照失败。');
    } finally {
      setBusyId('');
    }
  }

  async function clearAll() {
    if (!detail) return;
    const removableCount = detail.history.filter(item => !item.active).length;
    if (!removableCount) return;
    const ok = window.confirm(`确认删除「${detail.city}」全部 ${removableCount} 个历史快照吗？（当前线上版本不受影响）`);
    if (!ok) return;
    setBusyId('__all__'); setError(''); setNotice('');
    try {
      const result = await routeEditRequest<{ deleted: number; detail: SnapshotCityDetail | null }>(
        `/admin/snapshots/${encodeURIComponent(detail.cityKey)}`,
        { method: 'DELETE' }
      );
      if (result.detail) setDetail(result.detail);
      setListTick(v => v + 1);
      setNotice(`已清理「${detail.city}」的 ${result.deleted} 个历史快照。`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '清理历史快照失败。');
    } finally {
      setBusyId('');
    }
  }

  const removableHistory = detail?.history.filter(item => !item.active) ?? [];

  return (
    <div className="space-y-4">
      {notice && <p role="status" className="rounded-xl border border-[#c3dafa] bg-[#eef5ff] px-4 py-3 text-sm font-medium text-[#193b69]">{notice}</p>}
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}
      <div className="grid gap-4 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <section className={panel + ' flex max-h-[calc(100dvh-13rem)] flex-col overflow-hidden'}>
          <div className="space-y-2.5 border-b border-[#ece7da] p-3.5">
            <label className="relative block">
              <Search className="pointer-events-none absolute left-3 top-2.5 text-slate-400" size={15} />
              <input
                aria-label="搜索城市快照"
                className={input + ' w-full py-1.5 pl-8 text-xs'}
                placeholder="搜索城市，如 嘉兴、北京"
                value={query}
                onChange={event => setQuery(event.target.value)}
              />
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-[#506785]">
              <input type="checkbox" checked={onlyHistory} onChange={event => setOnlyHistory(event.target.checked)} />
              仅看包含历史版本的城市（{cities.length}）
            </label>
          </div>
          <div className="flex-1 divide-y divide-[#f1ede1] overflow-y-auto">
            {loadingList && <p className="p-4 text-xs text-[#6d7f96]">正在扫描城市快照…</p>}
            {!loadingList && !cities.length && <p className="p-4 text-xs text-[#6d7f96]">没有匹配的城市。</p>}
            {cities.map(city => {
              const active = city.cityKey === selectedCity;
              return (
                <button
                  key={city.cityKey}
                  type="button"
                  onClick={() => { setSelectedCity(city.cityKey); setNotice(''); setError(''); }}
                  className={`flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition ${active ? 'bg-[#e8f0fc] text-[#162743]' : 'hover:bg-[#fbf9f2]'}`}
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-bold">{city.city}</div>
                    <div className="mt-0.5 text-[11px] tabular-nums text-[#6d7f96]">
                      {city.current ? `${city.current.lineDirections} 条方向` : '无版本'} · {formatBytes(city.totalBytes)}
                    </div>
                  </div>
                  {city.historyCount > 0 && (
                    <span className="shrink-0 rounded-full bg-[#dceaff] px-2 py-0.5 text-[11px] font-semibold text-[#285489]">
                      {city.historyCount} 历史
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        <section className={panel + ' overflow-hidden'}>
          {!selectedCity && <p className="p-6 text-sm text-[#6d7f96]">请从左侧选择一个城市查看快照。</p>}
          {selectedCity && loadingDetail && !detail && <p className="p-6 text-sm text-[#6d7f96]">正在读取快照详情…</p>}
          {detail && (
            <div className="divide-y divide-[#ece7da]">
              <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
                <div>
                  <h2 className="text-base font-bold text-[#162743]">{detail.city}</h2>
                  <p className="mt-0.5 text-xs text-[#506785]">
                    目录占用 {formatBytes(detail.totalBytes)} · 共 {removableHistory.length} 个可管理历史快照
                  </p>
                </div>
                {removableHistory.length > 0 && (
                  <button
                    type="button"
                    className={button + ' border-red-200 text-red-700 hover:border-red-400 hover:text-red-800'}
                    disabled={!!busyId}
                    onClick={() => void clearAll()}
                  >
                    <Trash2 size={14} />
                    {busyId === '__all__' ? '清理中…' : `清理全部历史（${removableHistory.length}）`}
                  </button>
                )}
              </div>

              {detail.current && (
                <div className="bg-[#f5f9ff] p-4 sm:p-5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-[#346DB3] px-2.5 py-0.5 text-[11px] font-bold text-white">当前线上</span>
                    <span className="text-sm font-bold text-[#162743]">{formatSnapshotTime(detail.current.capturedAt)}</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums text-[#506785]">
                    <span>{detail.current.lineDirections} 条方向</span>
                    <span>{detail.current.stops} 个站点</span>
                    <span>约 {formatBytes(detail.current.sizeBytes)}</span>
                    <span className="font-mono text-[11px] text-[#7a8ca3]">{detail.current.id}</span>
                  </div>
                </div>
              )}

              <div className="divide-y divide-[#f1ede1]">
                {!removableHistory.length && (
                  <p className="p-6 text-sm text-[#6d7f96]">该城市暂无旧的历史快照。</p>
                )}
                {removableHistory.map(item => (
                  <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 p-4 sm:px-5">
                    <div className="min-w-0 space-y-1">
                      <div className="text-sm font-bold text-[#162743]">{formatSnapshotTime(item.capturedAt)}</div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums text-[#506785]">
                        <span>{item.lineDirections} 条方向</span>
                        <span>{item.stops} 个站点</span>
                        <span>约 {formatBytes(item.sizeBytes)}</span>
                        <span className="font-mono text-[11px] text-[#7a8ca3]">{item.id}</span>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        className={button + ' py-1.5 text-xs'}
                        disabled={!!busyId}
                        onClick={() => void restore(item)}
                      >
                        <RotateCcw size={13} />
                        {busyId === item.id ? '处理中…' : '恢复此版本'}
                      </button>
                      <button
                        type="button"
                        className={button + ' border-red-200 py-1.5 text-xs text-red-700 hover:border-red-400 hover:text-red-800'}
                        disabled={!!busyId}
                        onClick={() => void removeOne(item)}
                      >
                        <Trash2 size={13} />
                        删除
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
