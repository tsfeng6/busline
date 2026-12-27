import { useEffect, useState } from 'react';
import { Check, Clock, X } from 'lucide-react';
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

const localDateTime = (offsetDays: number) => dateText(Date.now() + offsetDays * 86400000).replace(' ', 'T');

type Props = {
  busy: boolean;
  onRefresh: () => void;
};

export function CommunityChallengeReview({ busy: parentBusy, onRefresh }: Props) {
  const [submissions, setSubmissions] = useState<CommunitySubmission[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<'pending' | 'all'>('pending');
  const [notes, setNotes] = useState<Record<string, string>>({});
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

  async function review(sub: CommunitySubmission, action: 'communityApprove' | 'communityReject') {
    setBusy(true);
    setError('');
    try {
      const config: Record<string, unknown> = {
        note: notes[sub.id]?.trim() || undefined,
      };
      if (action === 'communityApprove') {
        if (sub.kind === 'daily') {
          const date = dailyDates[sub.id]?.trim() || today;
          if (!/^\d{4}-\d\d-\d\d$/.test(date)) {
            setError('请为每日挑战选择有效的上线日期。');
            setBusy(false);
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
            setBusy(false);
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
              setBusy(false);
              return;
            }
            config.end = end;
          }
        }
      }
      const res = await routeEditRequest<{ submissions: CommunitySubmission[] }>('/admin/challenges', {
        method: 'POST',
        body: { action, id: sub.id, config },
      });
      setSubmissions(res.submissions);
      onRefresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const shown = filter === 'pending' ? submissions.filter((s) => s.status === 'pending') : submissions;
  const pendingCount = submissions.filter((s) => s.status === 'pending').length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={filter === 'pending' ? primary : button}
          onClick={() => setFilter('pending')}
        >
          待审核 ({pendingCount})
        </button>
        <button
          type="button"
          className={filter === 'all' ? primary : button}
          onClick={() => setFilter('all')}
        >
          全部记录 ({submissions.length})
        </button>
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
            {filter === 'pending' ? '当前没有待审核的投稿' : '暂无挑战投稿记录'}
          </p>
        )}
        {shown.map((sub) => (
          <section key={sub.id} className="space-y-3 p-4 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1 min-w-0">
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
              </div>
            </div>

            {sub.status === 'pending' && (
              <div className="flex flex-wrap items-end gap-3 pt-1">
                <label className="grid gap-1 text-xs text-slate-600">
                  审核备注（可选）
                  <input
                    className={input + ' w-52'}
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
                </div>
              </div>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
