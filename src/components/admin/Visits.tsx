import { useEffect, useState } from 'react';
import { Activity, ArrowRight, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { routeEditRequest } from '../../utils/routeEditClient';
import { button, input, panel } from './styles';

type VisitorAnalytics = {
  today: { day: string; uv: number; pv: number };
  yesterday: { day: string; uv: number; pv: number };
  last7d: { uv: number; pv: number };
  last30d: { uv: number; pv: number };
  total: { uv: number; pv: number };
  daily: { day: string; uv: number; pv: number }[];
};

export function AdminVisitorStats({ revision }: { revision: number }) {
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

type RegionRow = { name: string; ips: number; views: number };

function RegionRanking({ title, rows, total }: { title: string; rows: RegionRow[]; total: number }) {
  const [expanded, setExpanded] = useState(false);
  const max = Math.max(1, ...rows.map(row => row.ips));
  return <section className="min-w-0 rounded-xl border border-[#ece7da] bg-[#fbf9f2] p-4">
    <div className="mb-3 flex items-center justify-between">
      <h3 className="text-sm font-bold text-[#162743]">{title}</h3>
      {rows.length > 5 && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
        className="text-xs font-semibold text-[#346DB3]">{expanded ? '收起' : `查看全部（${rows.length}）`}</button>}
    </div>
    <div className="max-h-80 overflow-y-auto text-xs tabular-nums text-[#506785]">
      <div className="sticky top-0 z-10 flex justify-end gap-3 bg-[#fbf9f2] pb-2">
        <span>独立 IP</span><span className="w-12 text-right">占比</span><span className="w-14 text-right">访问次数</span>
      </div>
      {(expanded ? rows : rows.slice(0, 5)).map(row => <div key={row.name} className="relative mb-1 flex items-center gap-3 py-2">
        <div aria-hidden className="absolute inset-y-0 rounded bg-[#346DB3]/10" style={{ width: row.ips / max * 100 + '%' }} />
        <span title={row.name} className="relative flex-1 truncate pl-2 font-medium text-[#162743]">{row.name}</span>
        <strong className="text-[#346DB3]">{row.ips}</strong>
        <span className="w-12 text-right">{(row.ips / total * 100).toFixed(1)}%</span>
        <span className="w-14 pr-1 text-right">{row.views}</span>
      </div>)}
    </div>
  </section>;
}

type VisitRecord = { id: number; visitedAt: number; ip: string; location: string; path: string };
type VisitLogResponse = { day: string; total: number; uniqueIps: number; regions?: { provinces: RegionRow[]; cities: RegionRow[] }; page: number; lastPage: number; records: VisitRecord[] };

export function AdminVisitLogs({ revision }: { revision: number }) {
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

      {!loading && !error && data?.regions && data.uniqueIps > 0 && <div className="border-b border-[#ece7da] p-4 sm:p-5">
        <div className="grid items-start gap-3 lg:grid-cols-2">
          <RegionRanking title="省份分布" rows={data.regions.provinces} total={data.uniqueIps} />
          <RegionRanking title="城市分布" rows={data.regions.cities} total={data.uniqueIps} />
        </div>
        <p className="mt-2 text-xs text-[#506785]">今日{appliedQuery ? '搜索结果' : '全部记录'}按独立 IP 统计，归属地仅供参考，独立 IP 数不等于实际人数。</p>
      </div>}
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
