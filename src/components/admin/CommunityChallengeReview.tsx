import { useEffect, useState } from 'react';
import { Check, Clock, RotateCcw, StopCircle, Trash2, X } from 'lucide-react';
import { dailyTitles } from '../../utils/dailyPlan';
import {
  challengeProvinceLabel,
  dateText,
  names,
  type CommunitySubmission,
  type CommunitySubmissionKind,
} from '../../utils/provinceChallenge';
import { routeEditRequest } from '../../utils/routeEditClient';
import { answerText } from '../AnswerSearch';
import { button, input, panel, primary } from './styles';

const KIND_BADGE: Record<CommunitySubmissionKind, { label: string; cls: string }> = {
  community: { label: '社区挑战', cls: 'bg-sky-100 text-sky-800' },
  daily: { label: '每日挑战', cls: 'bg-indigo-100 text-indigo-800' },
  monthly: { label: '月度挑战', cls: 'bg-violet-100 text-violet-800' },
};

const PUBLISHED_BADGE: Record<NonNullable<CommunitySubmission['publishedStatus']>, { label: string; cls: string }> = {
  进行中: { label: '线上进行中', cls: 'bg-emerald-50 text-emerald-700 border border-emerald-200' },
  未开始: { label: '排期待开赛', cls: 'bg-blue-50 text-blue-700 border border-blue-200' },
  已结束: { label: '已封榜结束', cls: 'bg-slate-100 text-slate-600' },
  已删除: { label: '已从前台下架', cls: 'bg-rose-50 text-rose-700' },
};

const localDateTime = (offsetDays: number) => dateText(Date.now() + offsetDays * 86400000).replace(' ', 'T');

type StatusFilter = 'pending' | 'approved' | 'rejected' | 'all';
type KindFilter = 'all' | CommunitySubmissionKind;

type Props = {
  busy: boolean;
  onRefresh: () => void;
};

export function CommunityChallengeReview({ busy: parentBusy, onRefresh }: Props) {
  const [submissions, setSubmissions] = useState<CommunitySubmission[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('pending');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [query, setQuery] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [customNames, setCustomNames] = useState<Record<string, string>>({});
  const [dailyDates, setDailyDates] = useState<Record<string, string>>({});
  const [startDates, setStartDates] = useState<Record<string, string>>({});
  const [endDates, setEndDates] = useState<Record<string, string>>({});
  const today = dateText(Date.now()).slice(0, 10);

  async function load() {
    setLoading(true);
    setError('');
    try {
      const res = await routeEditRequest<{ submissions: CommunitySubmission[] }>('/admin/challenges', {
        method: 'POST',
        body: { action: 'communityList' },
      });
      setSubmissions(res.submissions);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function runAction(action: string, id: string, config?: Record<string, unknown>) {
    setBusy(true);
    setError('');
    try {
      const res = await routeEditRequest<{ submissions: CommunitySubmission[] }>('/admin/challenges', {
        method: 'POST',
        body: { action, id, config },
      });
      setSubmissions(res.submissions);
      onRefresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function review(sub: CommunitySubmission, action: 'communityApprove' | 'communityReject') {
    const config: Record<string, unknown> = {
      note: notes[sub.id]?.trim() || undefined,
    };
    if (action === 'communityApprove') {
      if (sub.kind !== 'daily' && customNames[sub.id]?.trim()) {
        config.name = customNames[sub.id].trim();
      }
      if (sub.kind === 'daily') {
        const date = dailyDates[sub.id]?.trim() || today;
        if (!/^\d{4}-\d\d-\d\d$/.test(date)) {
          setError('请为每日挑战选择有效的上线日期。');
          return;
        }
        config.date = date;
      } else if (sub.kind === 'monthly') {
        const startText = startDates[sub.id]?.trim() || localDateTime(0);
        const endText = endDates[sub.id]?.trim() || localDateTime(30);
        const start = Date.parse(startText + '+08:00');
        const end = Date.parse(endText + '+08:00');
        if (!Number.isFinite(start) || !Number.isFinite(end) || end <= Date.now() || start >= end) {
          setError('请为月度挑战指定有效的开始和结束时间。');
          return;
        }
        config.start = start;
        config.end = end;
      } else {
        const endText = endDates[sub.id]?.trim();
        if (endText) {
          const end = Date.parse(endText + '+08:00');
          if (!Number.isFinite(end) || end <= Date.now()) {
            setError('自定义截止时间必须晚于当前时间。');
            return;
          }
          config.end = end;
        }
      }
    }
    await runAction(action, sub.id, config);
  }

  const needle = query.trim().toLowerCase();
  const shown = submissions.filter((s) => {
    if (statusFilter !== 'all' && s.status !== statusFilter) return false;
    if (kindFilter !== 'all' && s.kind !== kindFilter) return false;
    if (!needle) return true;
    const text = [s.config.name, s.dailyPlan?.city ?? '', s.authorName, challengeProvinceLabel(s.config), s.reviewNote ?? '']
      .join(' ')
      .toLowerCase();
    return text.includes(needle);
  });

  const counts = {
    pending: submissions.filter((s) => s.status === 'pending').length,
    approved: submissions.filter((s) => s.status === 'approved').length,
    rejected: submissions.filter((s) => s.status === 'rejected').length,
    all: submissions.length,
  };

  return (
    <div className="space-y-4">
      {/* Status filters + search */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            ['pending', `待审核 (${counts.pending})`],
            ['approved', `已通过 (${counts.approved})`],
            ['rejected', `已驳回 (${counts.rejected})`],
            ['all', `全部记录 (${counts.all})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={statusFilter === key ? primary : button}
            onClick={() => setStatusFilter(key)}
          >
            {label}
          </button>
        ))}
        <input
          className={input + ' sm:ml-auto'}
          placeholder="搜索挑战名称、投稿人或地区"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {/* Type filter row */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-semibold text-slate-500">类型筛选：</span>
        {(
          [
            ['all', '全部类型'],
            ['community', '社区挑战'],
            ['daily', '每日挑战'],
            ['monthly', '月度挑战'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setKindFilter(key)}
            className={`rounded-full px-3 py-1 font-bold transition ${
              kindFilter === key ? 'bg-[#245ca1] text-white' : 'bg-slate-100 text-slate-600 hover:bg-blue-50'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {error && (
        <p role="alert" className="text-sm font-semibold text-red-700">
          {error}
        </p>
      )}

      <div className={panel + ' divide-y divide-slate-200/60 overflow-hidden'}>
        {loading && !submissions.length && <p className="p-8 text-center text-sm text-slate-500">正在读取社区投稿…</p>}
        {!loading && !shown.length && (
          <p className="p-8 text-center text-sm text-slate-500">
            {statusFilter === 'pending' ? '当前没有待审核的投稿' : '暂无匹配的挑战投稿记录'}
          </p>
        )}
        {shown.map((sub) => {
          const isLivePublished = sub.status === 'approved' && sub.publishedStatus && sub.publishedStatus !== '已删除';
          const canEndPublished = sub.publishedStatus === '进行中' || sub.publishedStatus === '未开始';
          return (
            <section key={sub.id} className="space-y-3 p-4 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${KIND_BADGE[sub.kind].cls}`}>
                      {KIND_BADGE[sub.kind].label}
                    </span>
                    <strong className="text-base">
                      {sub.kind === 'daily' ? `${sub.dailyPlan?.city ?? sub.config.name} · 每日 5 题` : sub.config.name}
                    </strong>
                    <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-bold text-[#245ca1]">
                      投稿人：{sub.authorName}
                    </span>
                    {sub.status === 'pending' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">
                        <Clock size={12} />
                        待审核
                      </span>
                    )}
                    {sub.status === 'approved' && (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800">
                        已通过 · {sub.reviewerName}
                      </span>
                    )}
                    {sub.status === 'rejected' && (
                      <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-800">
                        已驳回 · {sub.reviewerName}
                      </span>
                    )}
                    {sub.publishedStatus && (
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${PUBLISHED_BADGE[sub.publishedStatus].cls}`}>
                        {PUBLISHED_BADGE[sub.publishedStatus].label}
                      </span>
                    )}
                  </div>

                  {sub.kind === 'daily' && sub.dailyPlan ? (
                    <ol className="grid gap-1 pt-1 text-xs text-slate-700 sm:grid-cols-2">
                      {sub.dailyPlan.picks.map((pick, idx) => (
                        <li key={idx}>
                          <span className="font-semibold text-slate-500">{idx + 1}. {dailyTitles[idx]}：</span>
                          <strong>{answerText(pick)}</strong>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="text-xs text-slate-600">
                      {challengeProvinceLabel(sub.config)} · {names(sub.config)} · 单局 {sub.config.design?.minutes ?? 30} 分钟 / 每题 {sub.config.design?.seconds ?? 300} 秒
                      {sub.config.design?.limit ? ` / 限 ${sub.config.design.limit} 题` : ' / 不限题数'}
                    </p>
                  )}

                  <p className="text-xs tabular-nums text-slate-400">
                    提交于 {dateText(sub.createdAt)}
                    {sub.reviewedAt ? ` · 审核于 ${dateText(sub.reviewedAt)}` : ''}
                    {sub.reviewNote ? ` · 备注：${sub.reviewNote}` : ''}
                  </p>
                  {sub.config.description && (
                    <p className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 border border-slate-200/70">
                      简介：{sub.config.description}
                    </p>
                  )}
                </div>

                {/* Quick management actions for processed records */}
                {sub.status !== 'pending' && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {canEndPublished && (
                      <button
                        type="button"
                        disabled={busy || parentBusy}
                        onClick={() =>
                          confirm(`确认立即结束并封榜「${sub.config.name}」？`) &&
                          void runAction('communityEndPublished', sub.id)
                        }
                        className={button + ' inline-flex items-center gap-1 text-amber-800'}
                      >
                        <StopCircle size={13} />
                        结束封榜
                      </button>
                    )}
                    {sub.status === 'rejected' && (
                      <button
                        type="button"
                        disabled={busy || parentBusy}
                        onClick={() => void runAction('communityReopen', sub.id)}
                        className={button + ' inline-flex items-center gap-1'}
                      >
                        <RotateCcw size={13} />
                        退回待审
                      </button>
                    )}
                    {isLivePublished ? (
                      <>
                        <button
                          type="button"
                          disabled={busy || parentBusy}
                          onClick={() =>
                            confirm(`下架「${sub.config.name}」并删除此审核记录？（前台挑战和榜单将不再展示）`) &&
                            void runAction('communityDelete', sub.id, { deletePublished: true })
                          }
                          className={button + ' inline-flex items-center gap-1 text-red-700'}
                        >
                          <Trash2 size={13} />
                          下架并删除
                        </button>
                        <button
                          type="button"
                          disabled={busy || parentBusy}
                          onClick={() =>
                            confirm('仅删除审核历史记录，保留已发布的线上挑战？') &&
                            void runAction('communityDelete', sub.id, { deletePublished: false })
                          }
                          className="text-xs font-semibold text-slate-500 hover:text-slate-800 px-2 py-1"
                        >
                          仅删记录
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={busy || parentBusy}
                        onClick={() =>
                          confirm('确认删除这条社区投稿记录？') &&
                          void runAction('communityDelete', sub.id, { deletePublished: false })
                        }
                        className={button + ' inline-flex items-center gap-1 text-red-700'}
                      >
                        <Trash2 size={13} />
                        删除记录
                      </button>
                    )}
                  </div>
                )}
              </div>

              {sub.status === 'pending' && (
                <div className="flex flex-wrap items-end gap-3 pt-1">
                  {sub.kind !== 'daily' && (
                    <label className="grid gap-1 text-xs text-slate-600">
                      调整标题（可选）
                      <input
                        className={input + ' w-48'}
                        maxLength={48}
                        placeholder={sub.config.name}
                        value={customNames[sub.id] ?? ''}
                        onChange={(e) => setCustomNames((prev) => ({ ...prev, [sub.id]: e.target.value }))}
                      />
                    </label>
                  )}

                  <label className="grid gap-1 text-xs text-slate-600">
                    审核备注（可选）
                    <input
                      className={input + ' w-48'}
                      placeholder="通过说明或驳回理由"
                      value={notes[sub.id] ?? ''}
                      onChange={(e) => setNotes((prev) => ({ ...prev, [sub.id]: e.target.value }))}
                    />
                  </label>

                  {sub.kind === 'daily' && (
                    <label className="grid gap-1 text-xs text-slate-600">
                      安排上线日期（北京时间）
                      <input
                        type="date"
                        min={today}
                        className={input}
                        value={dailyDates[sub.id] ?? today}
                        onChange={(e) => setDailyDates((prev) => ({ ...prev, [sub.id]: e.target.value }))}
                      />
                    </label>
                  )}

                  {sub.kind === 'monthly' && (
                    <>
                      <label className="grid gap-1 text-xs text-slate-600">
                        开始时间（北京时间）
                        <input
                          type="datetime-local"
                          className={input}
                          value={startDates[sub.id] ?? localDateTime(0)}
                          onChange={(e) => setStartDates((prev) => ({ ...prev, [sub.id]: e.target.value }))}
                        />
                      </label>
                      <label className="grid gap-1 text-xs text-slate-600">
                        结束时间（北京时间）
                        <input
                          type="datetime-local"
                          className={input}
                          value={endDates[sub.id] ?? localDateTime(30)}
                          onChange={(e) => setEndDates((prev) => ({ ...prev, [sub.id]: e.target.value }))}
                        />
                      </label>
                    </>
                  )}

                  {sub.kind === 'community' && (
                    <label className="grid gap-1 text-xs text-slate-600">
                      可选截止时间（留空则长期开放）
                      <input
                        type="datetime-local"
                        className={input}
                        value={endDates[sub.id] ?? ''}
                        onChange={(e) => setEndDates((prev) => ({ ...prev, [sub.id]: e.target.value }))}
                      />
                    </label>
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy || parentBusy}
                      onClick={() => void review(sub, 'communityApprove')}
                      className={primary + ' inline-flex items-center gap-1'}
                    >
                      <Check size={14} />
                      {sub.kind === 'daily' ? '通过并排期发布' : sub.kind === 'monthly' ? '通过并发布月度' : '通过并发布'}
                    </button>
                    <button
                      type="button"
                      disabled={busy || parentBusy}
                      onClick={() => void review(sub, 'communityReject')}
                      className={button + ' inline-flex items-center gap-1 text-red-700'}
                    >
                      <X size={14} />
                      驳回
                    </button>
                    <button
                      type="button"
                      disabled={busy || parentBusy}
                      onClick={() =>
                        confirm('确认直接删除这条待审核投稿？') &&
                        void runAction('communityDelete', sub.id, { deletePublished: false })
                      }
                      className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-red-700 px-2 py-1.5"
                    >
                      <Trash2 size={13} />
                      删除
                    </button>
                  </div>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
