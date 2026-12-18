import { useState, useEffect } from 'react';
import { groups, dateText, type Challenge } from '../utils/provinceChallenge';
import { routeEditRequest } from '../utils/routeEditClient';
import { ChevronDown, RefreshCw } from 'lucide-react';

type Row = {
  name: string;
  score: number;
  achieved: number;
  correct: number | null;
  multiplier: number | null;
  tags?: string[];
  excluded?: string[];
};
type Result = { entries: Row[]; total: number };
const labels = new Map(groups.flatMap((g) => g.tags.map((t) => [t.id, t.label] as const)));
export function ChallengeBoard({ item }: { item: Challenge }) {
  const [page, setPage] = useState(1);
  const [data, set] = useState<Result>();
  const [error, fail] = useState(false);
  const [refresh, reload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    set(undefined);
    fail(false);
    routeEditRequest<Result>('/challenges/' + item.id + '/board?page=' + page + '&refresh=' + refresh, undefined, controller.signal)
      .then((r) => {
        if (!controller.signal.aborted) set(r);
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      });
    return () => controller.abort();
  }, [item.id, page, refresh]);
  const pages = Math.ceil((data?.total ?? 0) / 10);
  return (
    <section className="min-w-0 space-y-2 text-xs text-slate-600">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span aria-live="polite">
          {error ? '榜单读取失败' : data ? '共 ' + data.total + ' 人 · 个人最高分 · 北京时间' : '读取中…'}
        </span>
        <button className="flex items-center gap-1 p-1 font-bold text-blue-700" onClick={() => reload(refresh + 1)}>
          <RefreshCw size={13} />
          刷新
        </button>
      </div>
      {data?.total === 0 && <p className="py-8 text-center">暂无成绩</p>}
      {data?.entries.map((r, i) => {
        const rank = (page - 1) * 10 + i + 1;
        return (
          <details key={rank} className="group rounded-xl odd:bg-blue-50/75 open:bg-white/90">
            <summary className="flex cursor-pointer list-none items-center gap-2 p-2 tabular-nums sm:gap-3 sm:p-3 [&::-webkit-details-marker]:hidden">
              <span
                className={
                  'grid size-6 shrink-0 place-items-center rounded-full font-black ' +
                  (['', 'bg-amber-100 text-amber-800', 'bg-slate-200 text-slate-700', 'bg-orange-100 text-orange-800'][rank] ||
                    'text-slate-500')
                }
              >
                {rank}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-bold text-[#162743]" title={r.name}>
                  {r.name}
                </div>
                <div className="mt-1 flex flex-wrap gap-x-2 text-[11px]">
                  {r.correct != null ? <span>答对 {r.correct} 题</span> : <span>暂无答题明细</span>}
                  {r.multiplier != null && <span>开局 {r.multiplier}×</span>}
                  {r.achieved && <span>{dateText(r.achieved)}</span>}
                </div>
              </div>
              <strong className="text-base font-black text-[#2b5fa3]">{Math.ceil(r.score)}</strong>
              <ChevronDown className="shrink-0 group-open:rotate-180" size={14} />
            </summary>
            <div className="space-y-1 break-words px-4 pb-3 leading-5 sm:pl-12">
              <p className="break-all font-semibold">{r.name}</p>
              {r.tags ? (
                <>
                  <p>开局标签　{r.tags.map((t) => labels.get(t) ?? t).join('、') || '默认设置'}</p>
                  <p>排除城市　{r.excluded?.join('、') || '无'}</p>
                </>
              ) : (
                <p>未记录开局设置</p>
              )}
              {!!item.design?.stages.length && <p>分阶段计分，开局倍率仅适用于初始阶段。</p>}
            </div>
          </details>
        );
      })}
      {pages > 1 && (
        <div className="flex items-center justify-center gap-4 pt-2 font-semibold">
          <button className="p-2 text-blue-700 disabled:opacity-40" disabled={page === 1} onClick={() => setPage(page - 1)}>
            上一页
          </button>
          {page} / {pages}
          <button className="p-2 text-blue-700 disabled:opacity-40" disabled={page >= pages} onClick={() => setPage(page + 1)}>
            下一页
          </button>
        </div>
      )}
    </section>
  );
}
