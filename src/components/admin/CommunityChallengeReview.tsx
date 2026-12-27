import { useEffect, useState } from 'react';
import { Check, Clock, X } from 'lucide-react';
import {
  challengeProvinceLabel,
  dateText,
  names,
  type CommunitySubmission,
} from '../../utils/provinceChallenge';
import { routeEditRequest } from '../../utils/routeEditClient';
import { button, input, panel, primary } from './styles';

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
  const [endDates, setEndDates] = useState<Record<string, string>>({});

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

  async function review(id: string, action: 'communityApprove' | 'communityReject') {
    setBusy(true);
    setError('');
    try {
      const endText = endDates[id]?.trim();
      const end = endText ? Date.parse(endText + '+08:00') : undefined;
      if (action === 'communityApprove' && endText && (!Number.isFinite(end) || (end as number) <= Date.now())) {
        setError('自定义截止时间必须晚于当前时间。');
        setBusy(false);
        return;
      }
      const res = await routeEditRequest<{ submissions: CommunitySubmission[] }>('/admin/challenges', {
        method: 'POST',
        body: {
          action,
          id,
          config: {
            note: notes[id]?.trim() || undefined,
            end,
          },
        },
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
            {filter === 'pending' ? '当前没有待审核的社区挑战' : '暂无社区挑战投稿记录'}
          </p>
        )}
        {shown.map((sub) => (
          <section key={sub.id} className="space-y-3 p-4 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="text-base">{sub.config.name}</strong>
                  <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-bold text-[#245ca1]">
                    发起人：{sub.authorName}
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
                <p className="text-xs text-slate-600">
                  {challengeProvinceLabel(sub.config)} · {names(sub.config)} · 单局 {sub.config.design?.minutes ?? 30} 分钟 / 每题 {sub.config.design?.seconds ?? 300} 秒
                  {sub.config.design?.limit ? ` / 限 ${sub.config.design.limit} 题` : ' / 不限题数'}
                </p>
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
                    className={input + ' w-56'}
                    placeholder="通过说明或驳回理由"
                    value={notes[sub.id] ?? ''}
                    onChange={(e) => setNotes((prev) => ({ ...prev, [sub.id]: e.target.value }))}
                  />
                </label>
                <label className="grid gap-1 text-xs text-slate-600">
                  可选截止时间（留空则长期开放）
                  <input
                    type="datetime-local"
                    className={input}
                    value={endDates[sub.id] ?? ''}
                    onChange={(e) => setEndDates((prev) => ({ ...prev, [sub.id]: e.target.value }))}
                  />
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy || parentBusy}
                    onClick={() => void review(sub.id, 'communityApprove')}
                    className={primary + ' inline-flex items-center gap-1'}
                  >
                    <Check size={14} />
                    通过并发布
                  </button>
                  <button
                    type="button"
                    disabled={busy || parentBusy}
                    onClick={() => void review(sub.id, 'communityReject')}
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
