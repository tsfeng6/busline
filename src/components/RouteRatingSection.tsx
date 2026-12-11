import { useEffect, useState } from 'react';
import { Star } from 'lucide-react';

type RatingSummary = {
  count: number;
  overall: number | null;
  punctuality: number | null;
  headway: number | null;
  comfort: number | null;
  speed: number | null;
  mine: { punctuality: number; headway: number; comfort: number; speed: number } | null;
  commentCount?: number;
};

const DIMENSIONS = [
  { key: 'punctuality' as const, label: '准点率' },
  { key: 'headway' as const, label: '间隔' },
  { key: 'comfort' as const, label: '舒适度' },
  { key: 'speed' as const, label: '速度' },
];

function formatScore(value: number | null) {
  return value === null ? '—' : value.toFixed(1);
}

export function RouteRatingSection({
  city,
  routeName,
  signedIn,
  suspended = false,
  onRequireSignIn,
  onCommentCountChange,
  onRatingSaved,
}: {
  city: string;
  routeName: string;
  signedIn: boolean;
  suspended?: boolean;
  onRequireSignIn: () => void;
  onCommentCountChange?: (count: number) => void;
  onRatingSaved?: () => void;
}) {
  const [summary, setSummary] = useState<RatingSummary | null>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ punctuality: 0, headway: 0, comfort: 0, speed: 0 });
  const [hovered, setHovered] = useState<{ key: 'punctuality' | 'headway' | 'comfort' | 'speed'; value: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  const cleanCity = city.trim();
  const cleanRoute = routeName.split(/[（(]/)[0].trim();

  useEffect(() => {
    setOpen(false);
    setStatusMsg('');
    if (!cleanCity || cleanCity === '全国' || !cleanRoute) {
      setSummary(null);
      return;
    }
    const controller = new AbortController();
    const qs = new URLSearchParams({ city: cleanCity, route: cleanRoute });
    fetch(`/route-editor/ratings?${qs}`, { credentials: 'include', signal: controller.signal })
      .then(res => (res.ok ? res.json() : null))
      .then((data: RatingSummary | null) => {
        if (controller.signal.aborted || !data) return;
        setSummary(data);
        if (typeof data.commentCount === 'number') onCommentCountChange?.(data.commentCount);
        if (data.mine) setDraft({ punctuality: data.mine.punctuality || 0, headway: data.mine.headway || 0, comfort: data.mine.comfort || 0, speed: data.mine.speed || 0 });
        else setDraft({ punctuality: 0, headway: 0, comfort: 0, speed: 0 });
      })
      .catch(() => {});
    return () => controller.abort();
  }, [cleanCity, cleanRoute, signedIn]);

  const canSubmit = draft.punctuality >= 1 && draft.headway >= 1 && draft.comfort >= 1 && draft.speed >= 1;
  const draftOverall = canSubmit
    ? (((draft.punctuality + draft.headway + draft.comfort + draft.speed) / 4) * 2).toFixed(1)
    : null;

  const handleToggleForm = () => {
    if (suspended) return;
    if (!signedIn) {
      onRequireSignIn();
      return;
    }
    setStatusMsg('');
    setOpen(prev => !prev);
  };

  const handleSubmit = async () => {
    if (suspended) return;
    if (!signedIn) {
      onRequireSignIn();
      return;
    }
    if (!canSubmit || busy) return;
    setBusy(true);
    setStatusMsg('');
    try {
      const res = await fetch('/route-editor/ratings', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          city: cleanCity,
          route: cleanRoute,
          punctuality: draft.punctuality,
          headway: draft.headway,
          comfort: draft.comfort,
          speed: draft.speed,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) throw Error(data?.error || '评分提交失败，请重试。');
      setSummary(data);
      setOpen(false);
      setStatusMsg('已保存评分');
      onRatingSaved?.();
    } catch (error) {
      setStatusMsg(error instanceof Error ? error.message : '评分提交失败。');
    } finally {
      setBusy(false);
    }
  };

  if (!cleanCity || cleanCity === '全国' || !cleanRoute) return null;

  return (
    <div className="border-b border-m3-outline-variant/25 bg-[#fbf9f3]/80 px-4 py-2.5 shrink-0">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex items-baseline gap-1 shrink-0">
            <span className={`text-lg font-black tabular-nums leading-none ${summary?.overall !== null && summary?.overall !== undefined ? 'text-amber-600' : 'text-slate-400'}`}>
              {summary ? formatScore(summary.overall) : '—'}
            </span>
            {summary?.overall !== null && summary?.overall !== undefined && (
              <span className="text-[10px] font-bold text-slate-400">/10</span>
            )}
          </div>
          <div className="min-w-0">
            {summary && summary.count > 0 ? (
              <>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-bold tabular-nums text-slate-600">
                  <span>准点 {formatScore(summary.punctuality)}</span>
                  <span>间隔 {formatScore(summary.headway)}</span>
                  <span>舒适 {formatScore(summary.comfort)}</span>
                  <span>速度 {formatScore(summary.speed)}</span>
                </div>
                <p className="text-[10px] text-slate-400 tabular-nums">{summary.count} 人评分</p>
              </>
            ) : (
              <p className="text-[11px] font-medium text-slate-400">
                {suspended ? '已停运线路，暂不可评分' : '暂无评分，欢迎评价'}
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          disabled={suspended}
          title={suspended ? '已停运线路不可评分' : undefined}
          onClick={handleToggleForm}
          className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
            suspended
              ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
              : open
                ? 'bg-slate-200 text-slate-700 hover:bg-slate-300 cursor-pointer'
                : 'bg-m3-primary-container text-m3-primary hover:bg-m3-primary hover:text-white cursor-pointer'
          }`}
        >
          {open && !suspended ? '收起' : summary?.mine ? '改分' : '评分'}
        </button>
      </div>

      {statusMsg && !open && (
        <p className="mt-1 text-[10px] font-semibold text-emerald-700">{statusMsg}</p>
      )}

      {open && !suspended && (
        <div className="mt-2.5 space-y-2 rounded-xl border border-m3-outline-variant/40 bg-white/95 p-3">
          {DIMENSIONS.map(({ key, label }) => {
            const activeVal = hovered?.key === key ? hovered.value : draft[key];
            return (
              <div key={key} className="flex items-center justify-between gap-2">
                <span className="w-11 shrink-0 text-xs font-bold text-slate-700">{label}</span>
                <div
                  className="flex items-center gap-1"
                  onMouseLeave={() => setHovered(null)}
                >
                  {[1, 2, 3, 4, 5].map(star => {
                    const filled = star <= activeVal;
                    return (
                      <button
                        key={star}
                        type="button"
                        aria-label={`${label} ${star} 星（${star * 2}.0 分）`}
                        onMouseEnter={() => setHovered({ key, value: star })}
                        onClick={() => setDraft(prev => ({ ...prev, [key]: star }))}
                        className="p-0.5 transition hover:scale-110 cursor-pointer"
                      >
                        <Star
                          size={16}
                          className={filled ? 'fill-amber-400 text-amber-500' : 'text-slate-300'}
                        />
                      </button>
                    );
                  })}
                </div>
                <span className="w-8 shrink-0 text-right font-mono text-[11px] font-bold tabular-nums text-slate-600">
                  {activeVal > 0 ? `${(activeVal * 2).toFixed(1)}` : '—'}
                </span>
              </div>
            );
          })}

          <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
            <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
              {draftOverall ? `综合 ${draftOverall} / 10.0` : '请点选四项星级'}
            </span>
            <button
              type="button"
              disabled={!canSubmit || busy}
              onClick={() => void handleSubmit()}
              className="rounded-lg bg-m3-primary px-3 py-1.5 text-xs font-bold text-white transition hover:bg-[#285489] disabled:opacity-45 cursor-pointer"
            >
              {busy ? '提交中…' : '提交评分'}
            </button>
          </div>
          {statusMsg && <p className="text-[11px] font-medium text-red-600">{statusMsg}</p>}
        </div>
      )}
    </div>
  );
}
