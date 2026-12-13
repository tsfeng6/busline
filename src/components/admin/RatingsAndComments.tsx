import { useEffect, useState } from 'react';
import { CheckCircle2, ChevronLeft, ChevronRight, Search, Star, Trash2, X } from 'lucide-react';
import { routeEditRequest } from '../../utils/routeEditClient';
import { button, input, panel } from './styles';

const formatTime = (ms: number) => {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

type ReviewResponses = { ratings: AdminRatingsResponse; comments: AdminCommentsResponse };

function useReviewList<K extends keyof ReviewResponses>(resource: K, revision: number) {
  const failure = resource === 'ratings' ? '无法读取评分记录。' : '无法读取评论记录。';
  const [data, setData] = useState<ReviewResponses[K]>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [page, setPage] = useState(1);
  const [busyKey, setBusyKey] = useState('');
  const [localRev, setLocalRev] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ page: String(page), limit: '50' });
    if (appliedQuery) params.set('q', appliedQuery);
    routeEditRequest<ReviewResponses[K]>(`/admin/${resource}?${params}`, undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(err => { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : failure); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [resource, failure, revision, localRev, page, appliedQuery]);

  return {
    data, loading, error, setError, notice, setNotice, query, setQuery,
    appliedQuery, setAppliedQuery, page, setPage, busyKey, setBusyKey,
    refresh: () => setLocalRev(v => v + 1),
  };
}

type AdminRatingRecord = {
  city: string;
  routeKey: string;
  userId: string;
  nickname: string;
  punctuality: number;
  headway: number | null;
  comfort: number;
  speed: number;
  overall: number;
  punctualityScore: number;
  headwayScore: number | null;
  comfortScore: number;
  speedScore: number;
  updatedAt: number;
};

type AdminRatingsResponse = {
  total: number;
  totalAll: number;
  routeCount: number;
  userCount: number;
  page: number;
  lastPage: number;
  records: AdminRatingRecord[];
};

function AdminRatings({ revision }: { revision: number }) {
  const {
    data, loading, error, setError, notice, setNotice, query, setQuery,
    appliedQuery, setAppliedQuery, page, setPage, busyKey, setBusyKey, refresh,
  } = useReviewList('ratings', revision);

  const deleteSingle = async (row: AdminRatingRecord) => {
    const userLabel = row.nickname || row.userId.slice(0, 8);
    if (!window.confirm(`确定删除用户「${userLabel}」对「${row.city} · ${row.routeKey}」的这条评分记录吗？删除后该线路评分会立即重新计算。`)) return;
    const key = `${row.city}|${row.routeKey}|${row.userId}`;
    setBusyKey(key);
    setError('');
    setNotice('');
    try {
      const res = await routeEditRequest<{ deleted: number }>('/admin/ratings', {
        method: 'DELETE',
        body: { city: row.city, routeKey: row.routeKey, userId: row.userId },
      });
      setNotice(res.deleted > 0 ? `已删除「${row.city} · ${row.routeKey}」的该条评分记录。` : '该条记录已不存在。');
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除评分失败。');
    } finally {
      setBusyKey('');
    }
  };

  const clearRouteRatings = async (row: AdminRatingRecord) => {
    if (!window.confirm(`确定清空「${row.city} · ${row.routeKey}」的所有用户打分吗？此操作不可撤销。`)) return;
    const key = `route|${row.city}|${row.routeKey}`;
    setBusyKey(key);
    setError('');
    setNotice('');
    try {
      const res = await routeEditRequest<{ deleted: number }>('/admin/ratings', {
        method: 'DELETE',
        body: { city: row.city, routeKey: row.routeKey, allForRoute: true },
      });
      setNotice(`已清空「${row.city} · ${row.routeKey}」共 ${res.deleted} 条评分。`);
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '清空线路评分失败。');
    } finally {
      setBusyKey('');
    }
  };

  return (
    <section className={panel + ' overflow-hidden'}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ece7da] p-4 sm:px-5">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-bold text-[#162743]">用户打分记录</h2>
            {data && (
              <span className="rounded-full bg-[#fef7e6] px-2 py-0.5 text-[11px] font-semibold text-[#b45309]">
                10 分制 · 实时汇总
              </span>
            )}
          </div>
          <p className="text-xs text-[#506785]">
            {data
              ? `共 ${data.totalAll.toLocaleString()} 条评分 · 覆盖 ${data.routeCount.toLocaleString()} 条线路 · ${data.userCount.toLocaleString()} 位用户${appliedQuery ? `（当前筛选命中 ${data.total.toLocaleString()} 条）` : ''}`
              : (loading ? '正在读取评分记录…' : '暂无记录')}
          </p>
        </div>
        <form className="flex flex-wrap items-center gap-2" onSubmit={event => {
          event.preventDefault();
          setPage(1);
          setAppliedQuery(query.trim());
        }}>
          <label className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 text-slate-400" size={15} />
            <input
              aria-label="搜索城市、线路或用户"
              className={input + ' w-60 pl-8 py-1.5 text-xs'}
              placeholder="搜索城市、线路、用户昵称或 ID"
              value={query}
              onChange={event => setQuery(event.target.value)}
            />
          </label>
          <button type="submit" className={button + ' py-1.5 text-xs'}>筛选</button>
          {appliedQuery && (
            <button type="button" className={button + ' py-1.5 text-xs'} onClick={() => { setQuery(''); setAppliedQuery(''); setPage(1); }}>
              清除
            </button>
          )}
        </form>
      </div>

      {notice && (
        <div className="flex items-center justify-between border-b border-[#dceaff] bg-[#f4f8ff] px-4 py-2.5 text-xs font-medium text-[#193b69] sm:px-5">
          <span className="flex items-center gap-1.5"><CheckCircle2 size={14} className="text-[#346DB3]" />{notice}</span>
          <button type="button" className="text-[#506785] hover:text-[#162743]" onClick={() => setNotice('')}><X size={14} /></button>
        </div>
      )}
      {error && <p role="alert" className="p-4 text-sm text-red-700">{error}</p>}
      {!error && !loading && (!data || !data.records.length) && (
        <p className="p-6 text-center text-sm text-[#6d7f96]">{appliedQuery ? '没有匹配的评分记录。' : '暂无用户打分记录。'}</p>
      )}
      {!error && !!data?.records.length && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#ece7da] bg-[#fbf9f2] text-xs font-semibold text-[#506785]">
              <tr>
                <th className="px-4 py-2.5 sm:px-5">打分时间</th>
                <th className="px-4 py-2.5">城市 / 线路</th>
                <th className="px-4 py-2.5">评分用户</th>
                <th className="px-4 py-2.5">综合分</th>
                <th className="px-4 py-2.5">分项明细（10分制）</th>
                <th className="px-4 py-2.5 text-right sm:px-5">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f1ede1]">
              {data.records.map(row => {
                const rowKey = `${row.city}|${row.routeKey}|${row.userId}`;
                const routeBusyKey = `route|${row.city}|${row.routeKey}`;
                const isBusy = busyKey === rowKey || busyKey === routeBusyKey;
                return (
                  <tr key={rowKey} className="hover:bg-[#fbf9f2]/70">
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs tabular-nums text-[#506785] sm:px-5">
                      {formatTime(row.updatedAt)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-xs">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="rounded-md bg-[#f1ede1] px-1.5 py-0.5 font-medium text-[#506785]">{row.city}</span>
                        <strong className="font-bold text-[#162743]">{row.routeKey}</strong>
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-xs">
                      <div className="font-medium text-[#162743]">{row.nickname || '未设置昵称'}</div>
                      <div className="font-mono text-[11px] text-[#7c8ea6]" title={row.userId}>{row.userId.slice(0, 8)}…</div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#fef7e6] px-2.5 py-0.5 text-xs font-bold tabular-nums text-[#b45309]">
                        <Star size={12} className="fill-[#f59e0b] text-[#f59e0b]" />
                        {row.overall.toFixed(1)}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-xs tabular-nums text-[#506785]">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                        <span title={`${row.punctuality} 星`}>准点 <strong className="text-[#162743]">{row.punctualityScore.toFixed(1)}</strong></span>
                        <span title={row.headway != null ? `${row.headway} 星` : '未评'}>间隔 <strong className="text-[#162743]">{row.headwayScore != null ? row.headwayScore.toFixed(1) : '—'}</strong></span>
                        <span title={`${row.comfort} 星`}>舒适 <strong className="text-[#162743]">{row.comfortScore.toFixed(1)}</strong></span>
                        <span title={`${row.speed} 星`}>速度 <strong className="text-[#162743]">{row.speedScore.toFixed(1)}</strong></span>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right sm:px-5">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void deleteSingle(row)}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-45"
                        >
                          <Trash2 size={12} /> 删除
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void clearRouteRatings(row)}
                          title={`清空 ${row.city} · ${row.routeKey} 的全部打分`}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#ddd9cb] bg-white px-2 py-1 text-xs font-medium text-[#506785] transition hover:border-red-300 hover:text-red-700 disabled:opacity-45"
                        >
                          清空该线
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {data && data.lastPage > 1 && (
        <div className="flex items-center justify-between border-t border-[#ece7da] px-4 py-3 text-xs text-[#506785] sm:px-5">
          <span>第 {data.page} / {data.lastPage} 页</span>
          <div className="flex gap-2">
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

type AdminCommentRecord = {
  id: number;
  city: string;
  routeKey: string;
  userId: string;
  nickname: string;
  content: string;
  createdAt: number;
  overall: number | null;
};

type AdminCommentsResponse = {
  total: number;
  totalAll: number;
  routeCount: number;
  userCount: number;
  page: number;
  lastPage: number;
  records: AdminCommentRecord[];
};

function AdminComments({ revision }: { revision: number }) {
  const {
    data, loading, error, setError, notice, setNotice, query, setQuery,
    appliedQuery, setAppliedQuery, page, setPage, busyKey, setBusyKey, refresh,
  } = useReviewList('comments', revision);

  const deleteSingle = async (row: AdminCommentRecord) => {
    if (!window.confirm(`确定删除「${row.city} · ${row.routeKey}」的这条评论吗？`)) return;
    const key = `comment|${row.id}`;
    setBusyKey(key);
    setError('');
    setNotice('');
    try {
      const res = await routeEditRequest<{ deleted: number }>(`/admin/comments/${row.id}`, { method: 'DELETE' });
      setNotice(res.deleted > 0 ? '已删除该条评论。' : '该条评论已不存在。');
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除评论失败。');
    } finally {
      setBusyKey('');
    }
  };

  const clearRouteComments = async (row: AdminCommentRecord) => {
    if (!window.confirm(`确定清空「${row.city} · ${row.routeKey}」的全部用户评论吗？此操作不可撤销。`)) return;
    const key = `route|${row.city}|${row.routeKey}`;
    setBusyKey(key);
    setError('');
    setNotice('');
    try {
      const res = await routeEditRequest<{ deleted: number }>('/admin/comments', {
        method: 'DELETE',
        body: { city: row.city, routeKey: row.routeKey, allForRoute: true },
      });
      setNotice(`已清空「${row.city} · ${row.routeKey}」共 ${res.deleted} 条评论。`);
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '清空线路评论失败。');
    } finally {
      setBusyKey('');
    }
  };

  return (
    <section className={panel + ' overflow-hidden'}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ece7da] p-4 sm:px-5">
        <div className="space-y-0.5">
          <h2 className="text-sm font-bold text-[#162743]">用户评论记录</h2>
          <p className="text-xs text-[#506785]">
            {data
              ? `共 ${data.totalAll.toLocaleString()} 条评论 · 覆盖 ${data.routeCount.toLocaleString()} 条线路 · ${data.userCount.toLocaleString()} 位用户${appliedQuery ? `（当前筛选命中 ${data.total.toLocaleString()} 条）` : ''}`
              : (loading ? '正在读取评论记录…' : '暂无记录')}
          </p>
        </div>
        <form className="flex flex-wrap items-center gap-2" onSubmit={event => {
          event.preventDefault();
          setPage(1);
          setAppliedQuery(query.trim());
        }}>
          <label className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 text-slate-400" size={15} />
            <input
              aria-label="搜索城市、线路、评论内容或用户"
              className={input + ' w-64 pl-8 py-1.5 text-xs'}
              placeholder="搜索城市、线路、评论内容或用户"
              value={query}
              onChange={event => setQuery(event.target.value)}
            />
          </label>
          <button type="submit" className={button + ' py-1.5 text-xs'}>筛选</button>
          {appliedQuery && (
            <button type="button" className={button + ' py-1.5 text-xs'} onClick={() => { setQuery(''); setAppliedQuery(''); setPage(1); }}>
              清除
            </button>
          )}
        </form>
      </div>

      {notice && (
        <div className="flex items-center justify-between border-b border-[#dceaff] bg-[#f4f8ff] px-4 py-2.5 text-xs font-medium text-[#193b69] sm:px-5">
          <span className="flex items-center gap-1.5"><CheckCircle2 size={14} className="text-[#346DB3]" />{notice}</span>
          <button type="button" className="text-[#506785] hover:text-[#162743]" onClick={() => setNotice('')}><X size={14} /></button>
        </div>
      )}
      {error && <p role="alert" className="p-4 text-sm text-red-700">{error}</p>}
      {!error && !loading && (!data || !data.records.length) && (
        <p className="p-6 text-center text-sm text-[#6d7f96]">{appliedQuery ? '没有匹配的评论记录。' : '暂无用户评论记录。'}</p>
      )}
      {!error && !!data?.records.length && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#ece7da] bg-[#fbf9f2] text-xs font-semibold text-[#506785]">
              <tr>
                <th className="px-4 py-2.5 sm:px-5">评论时间</th>
                <th className="px-4 py-2.5">城市 / 线路</th>
                <th className="px-4 py-2.5">用户</th>
                <th className="px-4 py-2.5">评论内容</th>
                <th className="px-4 py-2.5 text-right sm:px-5">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f1ede1]">
              {data.records.map(row => {
                const isBusy = busyKey === `comment|${row.id}` || busyKey === `route|${row.city}|${row.routeKey}`;
                return (
                  <tr key={row.id} className="hover:bg-[#fbf9f2]/70">
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs tabular-nums text-[#506785] sm:px-5">
                      {formatTime(row.createdAt)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-xs">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="rounded-md bg-[#f1ede1] px-1.5 py-0.5 font-medium text-[#506785]">{row.city}</span>
                        <strong className="font-bold text-[#162743]">{row.routeKey}</strong>
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-xs">
                      <div className="font-medium text-[#162743]">{row.nickname || '未设置昵称'}</div>
                      <div className="font-mono text-[11px] text-[#7c8ea6]" title={row.userId}>{row.userId.slice(0, 8)}…</div>
                    </td>
                    <td className="max-w-[360px] px-4 py-2.5 text-xs leading-relaxed text-[#162743] break-words whitespace-pre-wrap">
                      {row.overall !== null && (
                        <span className="mr-1.5 inline-flex items-center gap-0.5 rounded-full bg-[#fef7e6] px-2 py-0.5 text-[11px] font-bold tabular-nums text-[#b45309] align-middle">
                          <Star size={10} className="fill-[#f59e0b] text-[#f59e0b]" />
                          {row.overall.toFixed(1)}
                        </span>
                      )}
                      {row.content}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right sm:px-5">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void deleteSingle(row)}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-45"
                        >
                          <Trash2 size={12} /> 删除
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void clearRouteComments(row)}
                          title={`清空 ${row.city} · ${row.routeKey} 的全部评论`}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#ddd9cb] bg-white px-2 py-1 text-xs font-medium text-[#506785] transition hover:border-red-300 hover:text-red-700 disabled:opacity-45"
                        >
                          清空该线
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {data && data.lastPage > 1 && (
        <div className="flex items-center justify-between border-t border-[#ece7da] px-4 py-3 text-xs text-[#506785] sm:px-5">
          <span>第 {data.page} / {data.lastPage} 页</span>
          <div className="flex gap-2">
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

export function AdminRatingsAndComments({ revision }: { revision: number }) {
  const [subTab, setSubTab] = useState<'ratings' | 'comments'>('ratings');
  return (
    <div className="space-y-4">
      <div className="inline-flex rounded-xl border border-[#e5e0d3] bg-[#fffdf8] p-1">
        <button
          type="button"
          onClick={() => setSubTab('ratings')}
          className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${subTab === 'ratings' ? 'bg-[#346DB3] text-white shadow-xs' : 'text-[#506785] hover:text-[#162743]'}`}
        >
          打分记录
        </button>
        <button
          type="button"
          onClick={() => setSubTab('comments')}
          className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${subTab === 'comments' ? 'bg-[#346DB3] text-white shadow-xs' : 'text-[#506785] hover:text-[#162743]'}`}
        >
          评论记录
        </button>
      </div>
      {subTab === 'ratings' ? <AdminRatings revision={revision} /> : <AdminComments revision={revision} />}
    </div>
  );
}
