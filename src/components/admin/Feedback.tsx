import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, MessageSquare, Search, Trash2 } from 'lucide-react';
import { routeEditRequest } from '../../utils/routeEditClient';
import { button, input, panel } from './styles';

type AdminFeedbackItem = {
  id: number;
  ip: string;
  location: string;
  content: string;
  createdAt: number;
};

type AdminFeedbackResponse = {
  total: number;
  totalAll: number;
  uniqueIps: number;
  page: number;
  lastPage: number;
  items: AdminFeedbackItem[];
};

export function AdminFeedback({ revision }: { revision: number }) {
  const [data, setData] = useState<AdminFeedbackResponse>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [localRev, setLocalRev] = useState(0);
  const [busyKey, setBusyKey] = useState('');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ page: String(page), limit: '30' });
    if (query) params.set('q', query);
    routeEditRequest<AdminFeedbackResponse>(`/admin/feedback?${params}`, undefined, controller.signal)
      .then(res => {
        if (!controller.signal.aborted) {
          setData(res);
          setSelectedIds([]);
        }
      })
      .catch(err => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : '加载意见反馈失败。');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [revision, localRev, page, query]);

  const formatTime = (ms: number) => {
    const d = new Date(ms);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const toggleSelect = (id: number) => {
    setSelectedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const toggleSelectAll = () => {
    const ids = data?.items.map(i => i.id) ?? [];
    if (!ids.length) return;
    setSelectedIds(prev => (prev.length === ids.length ? [] : ids));
  };

  const deleteSingle = async (item: AdminFeedbackItem) => {
    if (!window.confirm(`确定删除来自 ${item.ip}（${item.location || '未知地区'}）的这条反馈吗？`)) return;
    setBusyKey(`id:${item.id}`);
    setError('');
    setNotice('');
    try {
      const res = await routeEditRequest<{ deleted: number }>(`/admin/feedback/${item.id}`, { method: 'DELETE' });
      setNotice(`已删除 ${res.deleted} 条反馈。`);
      setLocalRev(v => v + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败。');
    } finally {
      setBusyKey('');
    }
  };

  const deleteSelected = async () => {
    if (!selectedIds.length) return;
    if (!window.confirm(`确定删除选中的 ${selectedIds.length} 条意见反馈吗？`)) return;
    setBusyKey('bulk');
    setError('');
    setNotice('');
    try {
      const res = await routeEditRequest<{ deleted: number }>('/admin/feedback', {
        method: 'DELETE',
        body: { ids: selectedIds },
      });
      setNotice(`已批量删除 ${res.deleted} 条反馈。`);
      setLocalRev(v => v + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : '批量删除失败。');
    } finally {
      setBusyKey('');
    }
  };

  const clearAll = async () => {
    if (!data?.totalAll) return;
    if (!window.confirm(`确定清空全部 ${data.totalAll} 条意见反馈以释放空间吗？此操作不可恢复。`)) return;
    setBusyKey('clearAll');
    setError('');
    setNotice('');
    try {
      const res = await routeEditRequest<{ deleted: number }>('/admin/feedback', {
        method: 'DELETE',
        body: { clearAll: true },
      });
      setNotice(`已清空 ${res.deleted} 条反馈。`);
      setPage(1);
      setLocalRev(v => v + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : '清空失败。');
    } finally {
      setBusyKey('');
    }
  };

  const allSelected = Boolean(data?.items.length && selectedIds.length === data.items.length);

  return (
    <section className={panel + ' overflow-hidden'}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e5e0d3] px-5 py-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-sm font-bold text-[#162743]">
            <MessageSquare size={17} className="text-[#346DB3]" />
            <span>用户意见反馈</span>
          </div>
          {data && (
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
              <span className="rounded-full bg-[#dceaff] px-2.5 py-0.5 text-[#193b69] tabular-nums">
                总计 {data.totalAll} 条
              </span>
              <span className="rounded-full bg-[#e8f5ee] px-2.5 py-0.5 text-[#14532d] tabular-nums">
                独立 IP {data.uniqueIps} 个
              </span>
              {query && (
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-amber-900 tabular-nums">
                  筛选命中 {data.total} 条
                </span>
              )}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <form
            className="flex items-center gap-2"
            onSubmit={event => {
              event.preventDefault();
              setPage(1);
              setQuery(queryInput.trim());
            }}
          >
            <div className="relative">
              <Search size={14} className="pointer-events-none absolute left-2.5 top-2.5 text-slate-400" />
              <input
                type="search"
                aria-label="筛选意见反馈"
                placeholder="搜 IP、地区或反馈内容"
                value={queryInput}
                onChange={e => setQueryInput(e.target.value)}
                className={input + ' w-52 pl-8 py-1.5 text-xs'}
              />
            </div>
            <button type="submit" className={button + ' py-1.5 text-xs'}>筛选</button>
          </form>
          {selectedIds.length > 0 && (
            <button
              type="button"
              disabled={busyKey !== ''}
              onClick={() => void deleteSelected()}
              className="workspace-control inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-45 cursor-pointer"
            >
              <Trash2 size={13} />
              删除选中 ({selectedIds.length})
            </button>
          )}
          {Boolean(data?.totalAll) && (
            <button
              type="button"
              disabled={busyKey !== ''}
              onClick={() => void clearAll()}
              className="workspace-control inline-flex items-center gap-1 rounded-xl border border-[#ddd9cb] bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:border-rose-300 hover:text-rose-700 disabled:opacity-45 cursor-pointer"
            >
              <Trash2 size={13} />
              清空全部
            </button>
          )}
        </div>
      </div>

      {error && <p className="m-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">{error}</p>}
      {notice && <p className="m-4 rounded-xl border border-[#c3dafa] bg-[#f4f8ff] px-4 py-2.5 text-xs font-semibold text-[#193b69]">{notice}</p>}

      {loading && !data ? (
        <p className="p-8 text-center text-sm text-slate-500">正在加载意见反馈…</p>
      ) : !data?.items.length ? (
        <p className="p-10 text-center text-sm text-slate-500">
          {query ? '未找到匹配的意见反馈。' : '暂无用户提交的意见反馈。'}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#e5e0d3] bg-[#faf7ee] text-xs font-semibold text-[#506785]">
                <th className="w-10 px-4 py-2.5">
                  <input
                    type="checkbox"
                    aria-label="全选当前页"
                    checked={allSelected}
                    onChange={toggleSelectAll}
                    className="h-3.5 w-3.5 rounded accent-[#346DB3] cursor-pointer"
                  />
                </th>
                <th className="px-3 py-2.5 whitespace-nowrap">提交时间</th>
                <th className="px-3 py-2.5 whitespace-nowrap">IP</th>
                <th className="px-3 py-2.5 whitespace-nowrap">地理位置</th>
                <th className="px-3 py-2.5">反馈内容</th>
                <th className="px-4 py-2.5 text-right whitespace-nowrap">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eee9dc]">
              {data.items.map(item => (
                <tr key={item.id} className="hover:bg-[#faf8f0]/80 align-top">
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      aria-label={`选择反馈 ${item.id}`}
                      checked={selectedIds.includes(item.id)}
                      onChange={() => toggleSelect(item.id)}
                      className="mt-0.5 h-3.5 w-3.5 rounded accent-[#346DB3] cursor-pointer"
                    />
                  </td>
                  <td className="px-3 py-3 font-mono text-xs text-slate-500 whitespace-nowrap tabular-nums">
                    {formatTime(item.createdAt)}
                  </td>
                  <td className="px-3 py-3 font-mono text-xs font-semibold text-[#162743] whitespace-nowrap">
                    {item.ip}
                  </td>
                  <td className="px-3 py-3 text-xs text-slate-600 whitespace-nowrap">
                    {item.location || '—'}
                  </td>
                  <td className="px-3 py-3 text-xs leading-relaxed text-[#162743] whitespace-pre-wrap break-words max-w-[34rem]">
                    {item.content}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      disabled={busyKey === `id:${item.id}`}
                      onClick={() => void deleteSingle(item)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-45 cursor-pointer"
                    >
                      <Trash2 size={12} />
                      删除
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data && data.lastPage > 1 && (
        <div className="flex items-center justify-between border-t border-[#e5e0d3] px-5 py-3 text-xs text-slate-600">
          <span className="tabular-nums">第 {data.page} / {data.lastPage} 页（共 {data.total} 条）</span>
          <div className="flex items-center gap-2">
            <button type="button" className={button + ' py-1 text-xs'} disabled={page <= 1 || loading} onClick={() => setPage(p => Math.max(1, p - 1))}>
              <ChevronLeft size={14} /> 上一页
            </button>
            <button type="button" className={button + ' py-1 text-xs'} disabled={page >= data.lastPage || loading} onClick={() => setPage(p => p + 1)}>
              下一页 <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
