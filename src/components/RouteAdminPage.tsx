import { AdminCityCleanup } from './AdminCityCleanup';
import { AdminAmapKeys } from './AdminAmapKeys';
import { useEffect, useRef, useState } from 'react';
import { Activity, Archive, ArrowLeft, ArrowRight, ArrowUpRight, Bell, CheckCircle2, ChevronLeft, ChevronRight, ClipboardCheck, Globe, History, LayoutDashboard, LockKeyhole, MessageSquare, RefreshCw, RotateCcw, Route, Search, ShieldCheck, SlidersHorizontal, Star, Trash2, UserRound, Upload, Users, X } from 'lucide-react';
import { routeEditFields, routeEditRequest, routeEditStates, type EditItem, type EditOrder, type RouteEditUser } from '../utils/routeEditClient';

import type { PublicationStatus } from '../server/routeEditApi';

type ManagedUser = { id: string; nickname: string; admin: boolean; cities: string[]; suspended: boolean; banned: boolean; owner: boolean; createdAt?: string };
type Listing = {
  users: ManagedUser[];
  page: number;
  lastPage: number;
  matches: number;
  directory: boolean;
  summary: { total: number; reviewers: number; suspended: number; pending: number; waitingPublication: number };
};
const button = 'workspace-control inline-flex items-center justify-center gap-2 rounded-xl border border-[#ddd9cb] bg-white px-3.5 py-2 text-sm font-semibold text-[#162743] transition hover:border-[#346DB3] hover:text-[#346DB3] disabled:opacity-45';
const primary = 'workspace-control inline-flex items-center justify-center gap-2 rounded-xl bg-[#346DB3] px-4 py-2 text-sm font-semibold text-white shadow-[0_6px_16px_-6px_rgba(52,109,179,0.5)] hover:bg-[#285489] disabled:opacity-45';
const input = 'rounded-xl border border-[#ddd9cb] bg-white px-3 py-2 text-sm text-[#162743] outline-none focus-visible:border-[#346DB3] focus-visible:ring-3 focus-visible:ring-[#346DB3]/15';
const panel = 'console-panel rounded-2xl border border-[#e5e0d3] bg-[#fffdf8]';
function currentSection() {
  const match = /^\/admin\/(users|orders|history|applications|city-cleanup|city-replacement|visits|snapshots|ratings|feedback|amap-keys|notification-templates)(?:\/|$)/.exec(window.location.pathname);
  return match?.[1] ?? (window.location.hash === '#users' ? 'users' : 'overview');
}
const sectionTitles: Record<string, string> = { overview: '概览', visits: '访问记录', ratings: '评分与评论', feedback: '意见反馈', users: '用户管理', orders: '审核队列', history: '变更记录', applications: '审核员申请', 'city-cleanup': '线路清理', 'city-replacement': '整城覆盖', snapshots: '历史快照', 'amap-keys': '高德 Key', 'notification-templates': '通知模板' };
const label = (user: ManagedUser) => user.nickname || '未设置昵称';

type VisitorAnalytics = {
  today: { day: string; uv: number; pv: number };
  yesterday: { day: string; uv: number; pv: number };
  last7d: { uv: number; pv: number };
  last30d: { uv: number; pv: number };
  total: { uv: number; pv: number };
  daily: { day: string; uv: number; pv: number }[];
};

function AdminVisitorStats({ revision }: { revision: number }) {
  const [stats, setStats] = useState<VisitorAnalytics>();
  useEffect(() => {
    const controller = new AbortController();
    routeEditRequest<VisitorAnalytics>('/admin/analytics', undefined, controller.signal)
      .then(data => { if (!controller.signal.aborted) setStats(data); })
      .catch(() => {});
    return () => controller.abort();
  }, [revision]);

  const maxUv = Math.max(1, ...(stats?.daily.map(d => d.uv) ?? [1]));
  const cards = [
    { label: '今日访客', uv: stats?.today.uv, pv: stats?.today.pv },
    { label: '昨日访客', uv: stats?.yesterday.uv, pv: stats?.yesterday.pv },
    { label: '近 7 日访客', uv: stats?.last7d.uv, pv: stats?.last7d.pv },
    { label: '累计访客', uv: stats?.total.uv, pv: stats?.total.pv },
  ];

  return (
    <section className={panel + ' p-4 sm:p-5 space-y-4'}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-bold text-[#162743]">
          <Activity size={16} className="text-[#346DB3]" />
          网站访问统计
        </h2>
        <div className="flex flex-wrap items-center gap-3 text-xs text-[#506785]">
          {stats && <span>近 30 日 {stats.last30d.uv.toLocaleString()} 人 / {stats.last30d.pv.toLocaleString()} 次</span>}
          <a href="/admin/visits/" className="inline-flex items-center gap-1 font-semibold text-[#346DB3] hover:underline">
            今日访问记录 <ArrowRight size={13} />
          </a>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {cards.map(card => (
          <div key={card.label} className="rounded-xl border border-[#ece7da] bg-[#fbf9f2] px-3.5 py-3">
            <span className="block text-xs font-medium text-[#506785]">{card.label}</span>
            <strong className="mt-1 block text-2xl font-bold tabular-nums text-[#162743]">{card.uv !== undefined ? card.uv.toLocaleString() : '—'}</strong>
            <span className="mt-0.5 block text-[11px] tabular-nums text-[#6d7f96]">{card.pv !== undefined ? `${card.pv.toLocaleString()} 次访问` : '—'}</span>
          </div>
        ))}
      </div>
      {stats && stats.daily.length > 0 && (
        <div className="pt-1">
          <div className="flex h-16 items-end gap-1.5" aria-label="近 14 日每日访客趋势">
            {stats.daily.map(d => {
              const pct = d.uv > 0 ? Math.max(10, Math.round((d.uv / maxUv) * 100)) : 4;
              const isToday = d.day === stats.today.day;
              return (
                <div key={d.day} className="group relative flex h-full flex-1 flex-col items-center justify-end" title={`${d.day}：${d.uv} 人 / ${d.pv} 次`}>
                  <div
                    className={`w-full rounded-t-md transition-all ${isToday ? 'bg-[#346DB3]' : d.uv > 0 ? 'bg-[#9abde8] group-hover:bg-[#346DB3]' : 'bg-[#e5e0d3]'}`}
                    style={{ height: `${pct}%` }}
                  />
                </div>
              );
            })}
          </div>
          <div className="mt-1.5 flex justify-between text-[10px] tabular-nums text-[#6d7f96]">
            <span>{stats.daily[0]?.day.slice(5)}</span>
            <span>近 14 日独立访客（UV）</span>
            <span>{stats.daily[stats.daily.length - 1]?.day.slice(5)}</span>
          </div>
        </div>
      )}
    </section>
  );
}

type VisitRecord = { id: number; visitedAt: number; ip: string; location: string; path: string };
type VisitLogResponse = { day: string; total: number; uniqueIps: number; page: number; lastPage: number; records: VisitRecord[] };

function AdminVisitLogs({ revision }: { revision: number }) {
  const [data, setData] = useState<VisitLogResponse>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ page: String(page), limit: '100' });
    if (appliedQuery) params.set('q', appliedQuery);
    routeEditRequest<VisitLogResponse>(`/admin/visits?${params}`, undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(err => { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : '无法读取访问记录。'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision, page, appliedQuery]);

  const formatTime = (ms: number) => {
    const d = new Date(ms);
    return d.toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
  };

  return (
    <section className={panel + ' overflow-hidden'}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ece7da] p-4 sm:px-5">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-bold text-[#162743]">
              今日访问明细{data?.day ? `（${data.day}）` : ''}
            </h2>
            <span className="rounded-full bg-[#eef4fc] px-2 py-0.5 text-[11px] font-medium text-[#346DB3]">
              每日 00:00 自动清除
            </span>
          </div>
          <p className="text-xs text-[#506785]">
            {data ? `共 ${data.total.toLocaleString()} 条访问 · ${data.uniqueIps.toLocaleString()} 个独立 IP` : (loading ? '正在读取今日访问记录…' : '暂无记录')}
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
              aria-label="筛选 IP 或地理位置"
              className={input + ' w-56 pl-8 py-1.5 text-xs'}
              placeholder="搜索 IP 或地理位置"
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

      {error && <p role="alert" className="p-4 text-sm text-red-700">{error}</p>}
      {!error && !loading && (!data || !data.records.length) && (
        <p className="p-6 text-center text-sm text-[#6d7f96]">{appliedQuery ? '没有匹配的今日访问记录。' : '今日暂无访问记录。'}</p>
      )}
      {!error && !!data?.records.length && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#ece7da] bg-[#fbf9f2] text-xs font-semibold text-[#506785]">
              <tr>
                <th className="px-4 py-2.5 sm:px-5">访问时间</th>
                <th className="px-4 py-2.5">IP 地址</th>
                <th className="px-4 py-2.5">地理位置</th>
                <th className="px-4 py-2.5 sm:px-5">访问页面</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f1ede1]">
              {data.records.map(row => (
                <tr key={row.id} className="hover:bg-[#fbf9f2]/70">
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs tabular-nums text-[#506785] sm:px-5">
                    {formatTime(row.visitedAt)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs font-medium tabular-nums text-[#162743]">
                    {row.ip}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-[#162743]">
                    {row.location || <span className="text-[#8a99ad]">未知地区</span>}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-[#6d7f96] sm:px-5">
                    {row.path || '/'}
                  </td>
                </tr>
              ))}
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
  const [data, setData] = useState<AdminRatingsResponse>();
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
    routeEditRequest<AdminRatingsResponse>(`/admin/ratings?${params}`, undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(err => { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : '无法读取评分记录。'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision, localRev, page, appliedQuery]);

  const formatTime = (ms: number) => {
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return '—';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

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
      setLocalRev(v => v + 1);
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
      setLocalRev(v => v + 1);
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
  const [data, setData] = useState<AdminCommentsResponse>();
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
    routeEditRequest<AdminCommentsResponse>(`/admin/comments?${params}`, undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(err => { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : '无法读取评论记录。'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision, localRev, page, appliedQuery]);

  const formatTime = (ms: number) => {
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return '—';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const deleteSingle = async (row: AdminCommentRecord) => {
    if (!window.confirm(`确定删除「${row.city} · ${row.routeKey}」的这条评论吗？`)) return;
    const key = `comment|${row.id}`;
    setBusyKey(key);
    setError('');
    setNotice('');
    try {
      const res = await routeEditRequest<{ deleted: number }>(`/admin/comments/${row.id}`, { method: 'DELETE' });
      setNotice(res.deleted > 0 ? '已删除该条评论。' : '该条评论已不存在。');
      setLocalRev(v => v + 1);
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
      setLocalRev(v => v + 1);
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

function AdminRatingsAndComments({ revision }: { revision: number }) {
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

function AdminFeedback({ revision }: { revision: number }) {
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

function AdminSnapshots({ revision }: { revision: number }) {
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

type ReviewerApplication = { id: string; nickname: string; city: string; email: string; reason: string };
function ModerationDialog({ title, target, needsReason, onClose, onSubmit }: {
  title: string; target: string; needsReason: boolean; onClose: () => void; onSubmit: (reason: string) => Promise<void>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const modal = ref.current;
    modal?.showModal();
    return () => modal?.close();
  }, []);
  async function submit() {
    setBusy(true); setError('');
    try { await onSubmit(reason.trim()); onClose(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : '操作失败，请重试。'); }
    finally { setBusy(false); }
  }
  return <dialog ref={ref} aria-labelledby="moderation-title"
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
    className="workspace-dialog m-auto max-h-[88dvh] w-[min(92vw,30rem)] rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/45">
    <form className="space-y-4 p-5" onSubmit={event => { event.preventDefault(); void submit(); }}>
      <div><h2 id="moderation-title" className="text-lg font-bold">{title}</h2>
        <p className="mt-1 break-all text-sm text-slate-600">{target}</p></div>
      {needsReason && <label className="block space-y-1.5 text-sm font-semibold">
        <span>理由（会随通知发送给该账号）</span>
        <textarea className={input + ' block w-full'} rows={4} required maxLength={2000}
          value={reason} onChange={event => setReason(event.target.value)} />
      </label>}
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
      <footer className="flex justify-end gap-2">
        <button type="button" className={button} disabled={busy} onClick={onClose}>取消</button>
        <button type="submit" className={primary} disabled={busy || (needsReason && !reason.trim())}>{busy ? '正在处理…' : title}</button>
      </footer>
    </form>
  </dialog>;
}

type NoticeTemplate = { type: string; label: string; title: string; body: string; variables: string[] };

function NotificationTemplates({ revision }: { revision: number }) {
  const [templates, setTemplates] = useState<NoticeTemplate[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    routeEditRequest<{ templates: NoticeTemplate[] }>('/admin/notification-templates', undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) setTemplates(result.templates); })
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision]);
  return <div className="space-y-4" aria-busy={loading}>
    {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
    {loading && <p role="status" className="text-sm text-slate-600">正在读取通知模板…</p>}
    {!loading && !error && <>
      <p className="text-sm text-slate-600">模板用于之后发送的通知。审核或管理操作填写的理由会随通知显示。</p>
      {templates.map(template => <NotificationTemplateForm key={template.type} template={template}/>)}
    </>}
  </div>;
}

function NotificationTemplateForm({ template }: { template: NoticeTemplate }) {
  const [title, setTitle] = useState(template.title);
  const [body, setBody] = useState(template.body);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  async function save() {
    setBusy(true); setMessage(''); setError('');
    try {
      await routeEditRequest('/admin/notification-templates/' + template.type, { method: 'PUT', body: { title, body } });
      setMessage('已保存。');
    } catch (failure) { setError(failure instanceof Error ? failure.message : '无法保存模板。'); }
    finally { setBusy(false); }
  }
  return <form className={panel + ' space-y-3 p-4 sm:p-5'} onSubmit={event => { event.preventDefault(); void save(); }}>
    <h2 className="font-bold">{template.label}</h2>
    {template.variables.length > 0 && <p className="text-sm text-slate-600">
      {template.variables.map(variable => variable === 'city' ? '{city} 城市' : '{reference} 提交编号').join('　')}
    </p>}
    <label className="block space-y-1 text-sm font-semibold">标题
      <input required maxLength={100} className={input + ' block w-full'} value={title} onChange={event => { setTitle(event.target.value); setMessage(''); }} />
    </label>
    <label className="block space-y-1 text-sm font-semibold">正文
      <textarea required maxLength={2000} rows={3} className={input + ' block w-full'} value={body} onChange={event => { setBody(event.target.value); setMessage(''); }} />
    </label>
    <div className="flex items-center gap-3">
      <button className={primary} disabled={busy || !title.trim() || !body.trim()}>{busy ? '正在保存…' : '保存模板'}</button>
      {message && <p role="status" className="text-sm text-slate-600">{message}</p>}
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
    </div>
  </form>;
}

function AdminApplications({ revision, onChange }: { revision: number; onChange: () => void }) {
  const [applications, setApplications] = useState<ReviewerApplication[]>([]);
  const [rejecting, setRejecting] = useState<ReviewerApplication>();
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [loadError, setLoadError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    routeEditRequest<{ applications: ReviewerApplication[] }>('/admin/applications', undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) setApplications(result.applications); })
      .catch(error => { if (!controller.signal.aborted) setLoadError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision]);
  async function decide(id: string, decision: 'approved' | 'rejected', reason = '') {
    setBusy(true); setMessage('');
    try {
      await routeEditRequest('/admin/applications/' + id, { method: 'POST', body: { decision, reason } });
      setApplications(rows => rows.filter(row => row.id !== id));
      setMessage(decision === 'approved' ? '已授予该城市的审核权限。' : '已拒绝申请。');
      onChange();
    } catch (error) {
      if (decision === 'rejected') throw error;
      setMessage(error instanceof Error ? error.message : '无法处理申请。');
    }
    finally { setBusy(false); }
  }
  return <section className={panel + ' divide-y divide-slate-200'}>
    {message && <p role="status" className="p-4 text-sm text-slate-700">{message}</p>}
    {loading && <p role="status" className="p-5 text-sm text-slate-600">正在读取申请…</p>}
    {loadError && <p role="alert" className="p-5 text-sm text-red-800">无法读取审核员申请。{loadError}</p>}
    {!loading && !loadError && !applications.length && <p className="p-5 text-sm text-slate-600">暂无待处理的申请。</p>}
    {!loading && !loadError && applications.map(row => <article className="space-y-3 p-4 sm:p-5" key={row.id}>
      <div><h2 className="font-bold">{row.nickname || '未设置昵称'} · {row.city}</h2>
        <a className="break-all text-sm font-medium text-[#346DB3] hover:underline" href={`mailto:${row.email}`}>{row.email}</a></div>
      <p className="whitespace-pre-wrap break-words text-sm">{row.reason}</p>
      <div className="flex gap-2">
        <button type="button" className={primary} disabled={busy} onClick={() => void decide(row.id, 'approved')}>授予审核权限</button>
        <button type="button" className={button} disabled={busy} onClick={() => setRejecting(row)}>拒绝申请</button>
      </div>
    </article>)}
    {rejecting && <ModerationDialog title="驳回申请" target={`${rejecting.nickname || '未设置昵称'} · ${rejecting.city}`}
      needsReason onClose={() => setRejecting(undefined)} onSubmit={reason => decide(rejecting.id, 'rejected', reason)}/>}

  </section>;
}

function AdminServerStatus({ revision }: { revision: number }) {
  const [status, setStatus] = useState<PublicationStatus & { queued: number; lastPublished?: { city: string; updated: number } }>();
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const result = await routeEditRequest<NonNullable<typeof status>>('/admin/server-status', undefined, controller.signal);
        if (!controller.signal.aborted) { setStatus(result); setUnavailable(false); }
      } catch {
        if (!controller.signal.aborted) setUnavailable(true);
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(poll, 8000);
      }
    };
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [revision]);
  const labels: Record<PublicationStatus['phase'], string> = {
    idle: status?.queued ? '等待发布' : '当前无线路更新',
    checking: '正在检查发布队列',
    paused: '发布已暂停',
    retrying: '发布暂缓，等待重试',
    preparing: '正在校验与整理线路',
    publishing: '正在生成瓦片与发布',
  };
  const formatTime = (value: number) => new Date(value).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
  return <section className={panel + ' flex items-start gap-3 p-5 sm:p-6'}>
    <Activity size={20} className="mt-0.5 shrink-0 text-[#346DB3]"/>
    <div className="min-w-0 space-y-1">
      <h2 className="font-bold">服务器发布状态</h2>
      <p role="status" className="break-words text-sm text-slate-700">{unavailable ? '暂时无法读取服务器状态'
        : !status ? '正在读取…'
        : [labels[status.phase], status.cities.join('、')].filter(Boolean).join(' · ')}</p>
      {!unavailable && status?.retryAt && <p className="text-xs text-slate-600">下次重试 {formatTime(status.retryAt)}</p>}
      {!unavailable && status?.lastPublished && <p className="text-xs text-slate-600">最近完成的审核发布 · {status.lastPublished.city} · {formatTime(status.lastPublished.updated)}</p>}
    </div>
  </section>;
}

function AdminCityReplacement() {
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
      const worker = new Worker(new URL('../utils/cityFileImport.worker.ts', import.meta.url), { type: 'module' });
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

function AdminOrders({ history, revision }: { history: boolean; revision: number }) {
  const [city, setCity] = useState('');
  const [state, setState] = useState(() => new URLSearchParams(location.search).get('state') || '');
  const [offset, setOffset] = useState(0);
  const [rows, setRows] = useState<EditOrder[]>([]);
  const [cities, setCities] = useState<string[]>([]);
  const [more, setMore] = useState(false);
  const [selected, setSelected] = useState<EditOrder>();
  const [detail, setDetail] = useState<{ items: EditItem[]; total: number }>();
  const detailDialog = useRef<HTMLDialogElement>(null);
  const [detailOffset, setDetailOffset] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    const params = new URLSearchParams({ offset: String(offset) });
    if (city) params.set('city', city);
    if (state && !history) params.set('state', state);
    routeEditRequest<{ records?: EditOrder[]; orders?: EditOrder[]; cities?: string[]; hasMore?: boolean }>(
      (history ? '/history?' : '/admin/orders?') + params, undefined, controller.signal)
      .then(response => { setRows(response.records ?? response.orders ?? []); setCities(response.cities ?? []); setMore(Boolean(response.hasMore)); })
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [history, city, state, offset, revision]);
  useEffect(() => {
    if (!selected) return;
    const modal = detailDialog.current;
    modal?.showModal();
    return () => modal?.close();
  }, [selected]);
  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    setDetail(undefined);
    routeEditRequest<{ items: EditItem[]; total: number }>(`/orders/${selected.id}?offset=${detailOffset}`, undefined, controller.signal)
      .then(setDetail).catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [selected, detailOffset]);
  return <section className={panel}>
    <div className="flex flex-wrap gap-2 p-4">
      {history ? <select aria-label="筛选城市" className={input} value={city} onChange={event => { setSelected(undefined); setOffset(0); setCity(event.target.value); }}>
        <option value="">全部城市</option>{cities.map(value => <option key={value}>{value}</option>)}</select> :
        <select aria-label="筛选审核状态" className={input} value={state} onChange={event => {
          setSelected(undefined); setState(event.target.value); setOffset(0);
        }}><option value="">全部状态</option>{Object.entries(routeEditStates).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>}
      {!history && <a href="/edit/?mode=review" className={button + ' ml-auto'}>打开审核地图 <ArrowUpRight size={15}/></a>}
    </div>
    {error && !selected && <p role="alert" className="p-4 text-sm text-red-800">{error}</p>}
    <div className="console-table-wrap"><table className="console-table w-full text-left text-sm">
      <thead className="border-y border-slate-200 bg-slate-50 text-slate-600"><tr>
        {['城市', history ? '审核时间' : '更新时间', '方向', '状态', ''].map(title => <th key={title} className="px-4 py-3 font-semibold">{title}</th>)}
      </tr></thead>
      <tbody className="divide-y divide-slate-100">
        {rows.map(row => <tr key={row.id} className="console-row">
          <td className="px-4 py-3 font-semibold">{row.city}</td><td data-label="时间" className="px-4 py-3 tabular-nums">{new Date(row.updated).toLocaleString('zh-CN')}</td>
          <td data-label="线路方向" className="px-4 py-3">{row.count ?? '—'}</td><td data-label="状态" className="px-4 py-3"><span className="console-badge" data-status={row.state}>{routeEditStates[row.state]}</span></td>
          <td className="px-4 py-3"><button className={button} onClick={() => {
            setDetailOffset(0); setSelected(row);
          }}>查看详情</button></td>
        </tr>)}
        {!rows.length && <tr><td colSpan={5} className="px-4 py-10 text-center text-slate-500">
          {loading ? '正在读取…' : history ? '暂无变更记录。' : '没有符合条件的提交。'}</td></tr>}
      </tbody>
    </table></div>
    {(offset > 0 || more) && <div className="flex justify-end gap-2 border-t border-slate-200 p-4">
      <button className={button} disabled={loading || !offset} onClick={() => setOffset(offset - 50)}>上一页</button>
      <button className={button} disabled={loading || !more} onClick={() => setOffset(offset + 50)}>下一页</button>
    </div>}
    {selected && <dialog ref={detailDialog} className="workspace-dialog console-detail" aria-labelledby="console-detail-title"
      onCancel={event => { event.preventDefault(); setSelected(undefined); }}>
      <div className="space-y-3 p-4 sm:p-5">
        <div className="flex items-center justify-between"><h2 id="console-detail-title" className="font-bold">{selected.city} · {routeEditStates[selected.state]}</h2>
          <button className={button + " workspace-icon"} aria-label="关闭详情" title="关闭详情" onClick={() => setSelected(undefined)}><X size={17}/></button></div>
        {selected.authorName && <p className="text-sm">提交者：{selected.authorName}</p>}
          {selected.publicationError && <p role="status" className="text-sm text-red-800">{selected.publicationError}</p>}
          {selected.reviewerName && <p className="text-sm">审核员：{selected.reviewerName}</p>}
        {selected.decision && <p className="whitespace-pre-wrap text-sm">审核意见：{selected.decision}</p>}
        {detail ? <><ul className="divide-y divide-slate-100">{detail.items.map(item => <li key={item.item_id} className="space-y-1 py-2 text-sm">
          <strong>{item.kind === 'new' ? '新增' : item.kind === 'deleted' ? '删除（不存在线路）' : '修改'} · {item.name}</strong>
          {!!item.sameName && <p className="text-amber-800">已有同名线路，请到审核地图核对方向。</p>}
          {!!item.fields.length && <p className="text-slate-600">{item.fields.map(field => routeEditFields[field]).join('、')}</p>}
          {item.reason && <p className="whitespace-pre-wrap text-slate-600">{item.reason}</p>}
        </li>)}</ul>{detail.total > 100 && <div className="flex gap-2">
          <button className={button} disabled={!detailOffset} onClick={() => setDetailOffset(detailOffset - 100)}>上一组</button>
          <button className={button} disabled={detailOffset + 100 >= detail.total} onClick={() => setDetailOffset(detailOffset + 100)}>下一组</button>
        </div>}</> : error ? <p role="alert" className="text-sm text-red-800">{error}</p> : <p className="text-sm">正在读取提交详情…</p>}
      </div>
    </dialog>}
  </section>;
}

function EditPermissions({ user, busy, error, onClose, onSave }: {
  user: ManagedUser; busy: boolean; error: string; onClose: () => void; onSave: (user: ManagedUser) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [admin, setAdmin] = useState(user.admin);
  const [suspended, setSuspended] = useState(user.suspended);
  const [cities, setCities] = useState(user.cities.join('、'));
  useEffect(() => {
    const modal = dialog.current;
    modal?.showModal();
    return () => modal?.close();
  }, []);
  return <dialog ref={dialog} onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
    className="workspace-dialog m-auto max-h-[88dvh] w-[min(92vw,30rem)] rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/45"
    aria-labelledby="permissions-title">
    <form onSubmit={event => {
      event.preventDefault();
      onSave({ ...user, admin, suspended, cities: cities.split(/[、,，\n]+/).map(city => city.trim()).filter(Boolean) });
    }}>
      <header className="flex items-start justify-between gap-3 border-b border-slate-200 p-5">
        <div><h2 id="permissions-title" className="text-lg font-bold">编辑权限</h2>
          <p className="mt-1 break-all text-sm text-slate-600">{label(user)}</p></div>
        <button type="button" className={button} onClick={onClose} disabled={busy} aria-label="关闭"><X size={16} /></button>
      </header>
      <div className="space-y-5 p-5">
        <label className="flex items-center gap-2.5 text-sm font-semibold"><input type="checkbox" checked={admin} onChange={event => setAdmin(event.target.checked)} />管理员标签</label>
        <label className="block text-sm font-semibold" htmlFor="admin-cities">审核城市</label>
        <input id="admin-cities" className={input + ' -mt-3 block w-full'} value={cities} onChange={event => setCities(event.target.value)} placeholder="例如 上海、嘉兴" />
        <p className="-mt-3 text-sm text-slate-600">管理员标签和对应城市标签同时生效时，账号才可以审核该城市。</p>
        <label className="flex items-center gap-2.5 text-sm font-semibold"><input type="checkbox" checked={suspended}
          disabled={user.owner} onChange={event => setSuspended(event.target.checked)} />暂停线路编辑和审核</label>
        {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
      </div>
      <footer className="flex justify-end gap-2 border-t border-slate-200 p-5">
        <button type="button" className={button} onClick={onClose} disabled={busy}>取消</button>
        <button className={primary} disabled={busy}>{busy ? '正在保存' : '保存权限'}</button>
      </footer>
    </form>
  </dialog>;
}

const moderationLabels = { warn: '发送违规通知', ban: '封禁账号', unban: '解除封禁' } as const;

export function RouteAdminPage() {
  const [section, setSection] = useState(currentSection);
  const [account, setAccount] = useState<RouteEditUser>();
  const [accountLoading, setAccountLoading] = useState(true);
  const [key, setKey] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState(() => new URLSearchParams(location.search).get('filter') || '');
  const [criteria, setCriteria] = useState(() => ({ query: '', filter, page: 1 }));
  const [listing, setListing] = useState<Listing>();
  const [editing, setEditing] = useState<ManagedUser>();
  const [moderation, setModeration] = useState<{ user: ManagedUser; action: keyof typeof moderationLabels }>();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const report = (failure: unknown) => setError(failure instanceof Error ? failure.message : '操作失败，请重试。');

  useEffect(() => {
    const update = () => setSection(currentSection());
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    routeEditRequest<RouteEditUser>('/me', undefined, controller.signal)
      .then(setAccount).catch(failure => { if (!controller.signal.aborted) report(failure); })
      .finally(() => { if (!controller.signal.aborted) setAccountLoading(false); });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (!account?.adminUnlocked) return;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ q: criteria.query, filter: criteria.filter, page: String(criteria.page) });
    routeEditRequest<Listing>('/admin/users?' + params, undefined, controller.signal).then(setListing)
      .catch(failure => {
        if (controller.signal.aborted) return;
        if (failure?.status === 403) {
          setAccount(current => current && { ...current, adminUnlocked: false });
          setListing(undefined);
        }
        report(failure);
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [account?.adminUnlocked, criteria, revision]);

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(''), 4000);
    return () => window.clearTimeout(timer);
  }, [message]);

  async function unlock() {
    setBusy(true); setError('');
    try {
      await routeEditRequest('/admin/session', { method: 'POST', body: { key } });
      setKey('');
      setAccount(current => current && { ...current, adminUnlocked: true });
    } catch (failure) { report(failure); }
    finally { setBusy(false); }
  }
  async function save(user: ManagedUser) {
    setBusy(true); setError('');
    try {
      await routeEditRequest('/admin/users/' + encodeURIComponent(user.id), {
        method: 'PUT', body: { admin: user.admin, cities: user.cities, suspended: user.suspended },
      });
      setEditing(undefined);
      setMessage('权限已保存。');
      setRevision(value => value + 1);
    } catch (failure) { report(failure); }
    finally { setBusy(false); }
  }

  useEffect(() => {
    document.title = account?.adminUnlocked ? '后台管理 · 巴士线路图' : '巴士线路图';
  }, [account?.adminUnlocked]);

  const totals = listing?.summary;
  const navClass = (active: boolean) => 'workspace-control flex min-w-0 items-center justify-center gap-1 rounded-xl px-2 py-2.5 text-xs font-semibold md:justify-start md:gap-2.5 md:px-3 md:text-sm ' +
    (active ? 'bg-[#dceaff] text-[#193b69] shadow-[0_1px_2px_rgba(22,39,67,0.06)]' : 'text-[#506785] hover:bg-[#f4efde] hover:text-[#162743]');

  if (accountLoading) {
    return <div className="h-dvh bg-[#f6f4ec]" />;
  }

  if (!account || !account.canManage) {
    return (
      <main className="grid h-dvh place-items-center bg-[#f6f4ec] px-6 text-center text-[#162743]">
        <div className="space-y-3">
          <p className="text-5xl font-black tracking-tight text-[#162743]/25">404</p>
          <p className="text-sm font-semibold text-[#506785]">页面不存在</p>
          <a href="/" className="inline-block text-xs font-semibold text-[#346DB3] hover:underline">返回首页</a>
        </div>
      </main>
    );
  }

  if (!account.adminUnlocked) {
    return (
      <main className="grid h-dvh place-items-center bg-[#f6f4ec] px-4 text-[#162743]">
        <section className={panel + ' w-full max-w-sm p-7 text-center'}>
          <div className="mx-auto mb-4 grid h-11 w-11 place-items-center rounded-2xl bg-[#dceaff] text-[#346DB3]"><LockKeyhole size={20}/></div>
          {error && <p role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{error}</p>}
          <form className="space-y-3 text-left" onSubmit={event => { event.preventDefault(); void unlock(); }}>
            <input id="route-admin-key" type="password" autoComplete="current-password" value={key} onChange={event => setKey(event.target.value)}
              maxLength={256} placeholder="请输入密钥" aria-label="密钥" className={input + ' block w-full'} required/>
            <button className={primary + ' w-full'} disabled={busy || !key}>进入</button>
          </form>
        </section>
      </main>
    );
  }

  return <div className="admin-console h-dvh overflow-y-auto bg-[#f6f4ec] text-[#162743]">
    <header className="console-header sticky top-0 z-20 flex h-14 items-center justify-between gap-3 bg-[#162743] px-4 text-white sm:px-7">
      <a href="/admin/" className="flex items-center gap-2.5 font-bold tracking-tight"><Route size={21} className="text-[#9abde8]" />Busline <span className="ml-1 hidden border-l border-white/20 pl-3 text-sm font-medium text-white/75 sm:inline">管理台</span></a>
      <div className="flex items-center gap-4 text-sm"><a href="/" className="flex items-center gap-1.5 text-white/80 transition hover:text-white">查看地图 <ArrowUpRight size={14}/></a>
        {account && <span className="flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-xs font-semibold"><UserRound size={14} className="text-[#9abde8]" />{account.nickname || '管理员'}</span>}</div>
    </header>
    <div className="min-h-[calc(100dvh-3.5rem)] md:grid md:grid-cols-[12.5rem_minmax(0,1fr)]">
      <aside className="console-sidebar sticky top-14 z-10 self-start border-b border-[#e5e0d3] bg-[#fffdf6] px-3 py-2.5 md:h-[calc(100dvh-3.5rem)] md:border-r md:border-b-0 md:p-4">
        <nav aria-label="管理菜单" className="grid grid-cols-3 gap-1 sm:grid-cols-4 md:block md:space-y-1">
          <a className={navClass(section === 'overview')} aria-current={section === 'overview' ? 'page' : undefined} href="/admin/"><LayoutDashboard size={17}/>概览</a>
          <a className={navClass(section === 'visits')} aria-current={section === 'visits' ? 'page' : undefined} href="/admin/visits/"><Globe size={17}/>访问记录</a>
          <a className={navClass(section === 'ratings')} aria-current={section === 'ratings' ? 'page' : undefined} href="/admin/ratings/"><Star size={17}/>评分与评论</a>
          <a className={navClass(section === 'feedback')} aria-current={section === 'feedback' ? 'page' : undefined} href="/admin/feedback/"><MessageSquare size={17}/>意见反馈</a>
          <a className={navClass(section === 'amap-keys')} aria-current={section === 'amap-keys' ? 'page' : undefined} href="/admin/amap-keys/"><LockKeyhole size={17}/>高德 Key</a>
          <a className={navClass(section === 'users')} aria-current={section === 'users' ? 'page' : undefined} href="/admin/users/"><Users size={17}/>用户管理</a>
          <a className={navClass(section === 'notification-templates')} aria-current={section === 'notification-templates' ? 'page' : undefined}
            href="/admin/notification-templates/"><Bell size={17}/>通知模板</a>
          <a className={navClass(section === 'orders')} aria-current={section === 'orders' ? 'page' : undefined} href="/admin/orders/"><ClipboardCheck size={17}/>审核队列</a>
          <a className={navClass(section === 'applications')} aria-current={section === 'applications' ? 'page' : undefined} href="/admin/applications/"><ShieldCheck size={17}/>审核员申请</a>
          <a className={navClass(section === 'city-cleanup')} aria-current={section === 'city-cleanup' ? 'page' : undefined}
            href="/admin/city-cleanup/"><Trash2 size={17}/>线路清理</a>
          <a className={navClass(section === 'city-replacement')} aria-current={section === 'city-replacement' ? 'page' : undefined}
            href="/admin/city-replacement/"><Upload size={17}/>整城覆盖</a>
          <a className={navClass(section === 'snapshots')} aria-current={section === 'snapshots' ? 'page' : undefined}
            href="/admin/snapshots/"><Archive size={17}/>历史快照</a>
          <a className={navClass(section === 'history')} aria-current={section === 'history' ? 'page' : undefined} href="/admin/history/"><History size={17}/>变更记录</a>
        </nav>
      </aside>
      <main key={section} className="workspace-enter mx-auto w-full min-w-0 max-w-[1250px] space-y-5 px-3 py-6 sm:px-7 sm:py-8 xl:px-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-black tracking-tight text-[#162743] md:text-[1.75rem]">{sectionTitles[section]}</h1>
          <button className={button + " workspace-icon"} aria-label="刷新" title="刷新" onClick={() => setRevision(value => value + 1)} disabled={loading}><RefreshCw size={17} className={loading ? 'animate-spin' : ''}/></button>
        </div>
        {error && !editing && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}
        {message && <p role="status" className="workspace-enter fixed right-4 bottom-4 z-30 flex items-center gap-2 rounded-xl border border-[#c3dafa] bg-white px-4 py-3 text-sm font-semibold text-[#193b69] shadow-lg sm:right-8"><CheckCircle2 size={17} className="text-[#346DB3]"/>{message}</p>}
        <>
          {listing && !listing.directory && <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">注册账号目录尚未接入，当前仅显示已有编辑记录的账号。</p>}
          {section === 'overview' && <>
            <AdminServerStatus revision={revision}/>
            <AdminVisitorStats revision={revision}/>
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{[
              { label: listing?.directory ? '注册账号' : '账号', value: totals?.total, icon: Users, href: '/admin/users/' },
              { label: '可审核账号', value: totals?.reviewers, icon: ShieldCheck, href: '/admin/users/?filter=reviewers' },
              { label: '待审核', value: totals?.pending, icon: ClipboardCheck, href: '/admin/orders/?state=pending' },
              { label: '待发布', value: totals?.waitingPublication, icon: Route, href: '/admin/orders/?state=approved' },
            ].map(item => <a className={panel + ' console-stat workspace-control group block p-4 sm:p-5'} href={item.href} key={item.label}>
              <span className="flex items-center justify-between gap-1.5">
                <item.icon size={18} className="box-content rounded-xl bg-[#dceaff] p-2 text-[#346DB3]"/>
                <ArrowUpRight size={16} className="text-slate-500 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5"/>
              </span>
              <strong className="mt-4 block text-3xl font-semibold tabular-nums">{item.value ?? '—'}</strong>
              <span className="mt-1 block text-sm font-medium text-slate-600">{item.label}</span>
            </a>)}</div>
            <section className={panel + ' console-activity flex flex-wrap items-center justify-between gap-3 p-5 sm:p-6'}>
              <div><h2 className="font-bold">近期线路变更</h2><p className="mt-1 text-sm text-slate-600">按城市查看审核结果与变更内容。</p></div>
              <a href="/admin/history/" className={button}>查看变更记录 <ArrowRight size={15}/></a>
            </section>
          </>}
          {section === 'amap-keys' && <AdminAmapKeys revision={revision}/>}
          {section === 'visits' && <AdminVisitLogs revision={revision}/>}
          {section === 'ratings' && <AdminRatingsAndComments revision={revision}/>}
          {section === 'feedback' && <AdminFeedback revision={revision}/>}
          {section === 'city-cleanup' && <AdminCityCleanup key={revision}/>}
          {section === 'city-replacement' && <AdminCityReplacement/>}
          {section === 'snapshots' && <AdminSnapshots revision={revision}/>}
          {section === 'notification-templates' && <NotificationTemplates revision={revision}/>}
          {section === 'applications' && <AdminApplications revision={revision} onChange={() => setRevision(value => value + 1)}/> }
          {(section === 'orders' || section === 'history') && <AdminOrders history={section === 'history'} revision={revision} />}
          {section === 'users' && <section className={panel}>
            <form className="console-user-filter flex flex-wrap gap-2 p-4" onSubmit={event => {
              event.preventDefault(); setMessage(''); setCriteria({ query: query.trim(), filter, page: 1 });
            }}>
              <label className="relative min-w-[12rem] flex-1"><Search className="pointer-events-none absolute left-3 top-2.5 text-slate-400" size={17}/>
                <input aria-label="搜索用户" className={input + ' w-full pl-9'} placeholder="搜索昵称、账号 ID 或城市" value={query} onChange={event => setQuery(event.target.value)} /></label>
              <select aria-label="筛选账号" className={input} value={filter} onChange={event => {
                const value = event.target.value;
                setFilter(value); setCriteria({ query: query.trim(), filter: value, page: 1 });
              }}><option value="">全部账号</option><option value="reviewers">可审核</option><option value="suspended">已暂停</option><option value="banned">已封禁</option></select>
              <button className={primary}>搜索</button>
            </form>
            <div className="console-table-wrap">
              <table className="console-table console-users w-full text-left text-sm">
                <thead className="border-y border-slate-200 bg-slate-50 text-slate-600"><tr>
                  {['用户', '角色', '审核城市', '状态', '操作'].map(title => <th key={title} scope="col" className="px-4 py-3 font-semibold">{title}</th>)}
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {listing?.users.map(user => <tr key={user.id} className="console-row">
                    <td className="px-4 py-3"><strong className="font-semibold">{label(user)}</strong><span className="mt-1 block break-all font-mono text-[11px] text-slate-500">{user.id}</span></td>
                    <td data-label="角色" className="px-4 py-3">{[user.owner && '后台管理员', user.admin && '审核管理员'].filter(Boolean).join('、') || '普通用户'}</td>
                    <td data-label="审核城市" className="max-w-72 px-4 py-3"><div className="flex flex-wrap gap-1">{user.owner ? <span className="rounded-md bg-[#dceaff] px-2 py-0.5 text-xs font-semibold text-[#193b69]">全部城市</span> : user.cities.length ? user.cities.map(city => <span key={city} className="rounded-md bg-[#f4efde] px-2 py-0.5 text-xs text-[#162743]">{city}</span>) : '—'}</div></td>
                    <td data-label="状态" className="px-4 py-3"><span className="console-badge" data-status={user.banned ? 'rejected' : user.suspended ? 'pending' : 'published'}>{user.banned ? '已封禁' : user.suspended ? '已暂停' : '正常'}</span></td>
                    <td className="px-4 py-3"><div className="flex flex-wrap items-center gap-2"><button className={button + " workspace-icon"} aria-label="编辑权限" title="编辑权限" onClick={() => {
                      setMessage(''); setError(''); setEditing(user);
                    }}><SlidersHorizontal size={17}/></button>
                    {!user.owner && <>
                      <button className={button} onClick={() => setModeration({ user, action: 'warn' })}>违规通知</button>
                      <button className={button + (user.banned ? '' : ' text-red-700')}
                        onClick={() => setModeration({ user, action: user.banned ? 'unban' : 'ban' })}>{user.banned ? '解除封禁' : '封禁'}</button>
                    </>}</div></td>
                  </tr>)}
                  {!listing?.users.length && <tr><td colSpan={5} className="px-4 py-12 text-center text-slate-500">{loading ? '正在读取账号…' : listing ? '没有找到匹配的账号。' : error ? '无法读取账号列表。' : '正在准备账号列表…'}</td></tr>}
                </tbody>
              </table>
            </div>
            {listing && <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-3 text-sm text-slate-600">
              <span>{listing.matches} 个账号{listing.matches !== totals?.total ? `，共 ${totals?.total} 个` : ''}</span>
              <div className="flex items-center gap-2"><button className={button} aria-label="上一页" disabled={loading || listing.page <= 1}
                onClick={() => setCriteria(current => ({ ...current, page: listing.page - 1 }))}><ChevronLeft size={15}/></button>
                <span className="tabular-nums">{listing.page} / {listing.lastPage}</span>
                <button className={button} aria-label="下一页" disabled={loading || listing.page >= listing.lastPage}
                  onClick={() => setCriteria(current => ({ ...current, page: listing.page + 1 }))}><ChevronRight size={15}/></button></div>
            </footer>}
          </section>}
        </>
      </main>
    </div>
    {moderation && <ModerationDialog title={moderationLabels[moderation.action]}
      target={`${label(moderation.user)} · ${moderation.user.id}`} needsReason={moderation.action !== 'unban'}
      onClose={() => setModeration(undefined)} onSubmit={async reason => {
        await routeEditRequest('/admin/users/' + moderation.user.id + '/moderation', {
          method: 'POST', body: { action: moderation.action, reason },
        });
        setMessage(moderation.action === 'warn' ? '已发送违规通知。' : moderation.action === 'ban' ? '已封禁并发送通知。' : '已解除封禁。');
        setRevision(value => value + 1);
      }}/>}
    {editing && <EditPermissions user={editing} busy={busy} error={error} onClose={() => { setEditing(undefined); setError(''); }} onSave={updated => void save(updated)} />}
  </div>;
}
