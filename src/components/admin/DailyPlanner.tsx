import { useEffect, useState } from 'react';
import { Calendar, Shuffle, Sparkles } from 'lucide-react';
import { AnswerSearch, answerDetail, answerText } from '../AnswerSearch';
import { dailySeconds, dailyStart, dailyTitles, type DailyPick, type DailyPlan } from '../../utils/dailyPlan';
import { dateText, type Challenge } from '../../utils/provinceChallenge';
import { loadPublishedCities } from '../../utils/publishedTransit';
import { gameCityCenter } from '../../utils/gameUrbanArea';
import { provinceForCity } from '../../utils/localTransit';
import { routeEditRequest } from '../../utils/routeEditClient';
import { button, input, panel, primary } from './styles';

type Props = {
  items: Challenge[];
  now: number;
  busy: boolean;
  update: (action: string, id?: string, config?: unknown) => Promise<boolean>;
};
type Field = { value: string; pick?: DailyPick };
const blank = () => dailyTitles.map((): Field => ({ value: '' }));
const DAY_MS = 86_400_000;
const PAGE_DAYS = 14;
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function addDays(dateStr: string, offset: number): string {
  return dateText(dailyStart(dateStr) + offset * DAY_MS).slice(0, 10);
}

function weekdayLabel(dateStr: string, today: string): string {
  if (dateStr === today) return '今天';
  const d = new Date(dailyStart(dateStr) + 8 * 3600_000);
  return WEEKDAYS[d.getUTCDay()];
}

export function DailyPlanner({ items, now, busy, update }: Props) {
  const today = dateText(now).slice(0, 10);
  const [windowStart, setWindowStart] = useState(today);
  const [date, setDate] = useState(today);
  const [cities, setCities] = useState<string[]>([]);
  const [city, setCity] = useState('');
  const [fields, setFields] = useState(blank);
  const [message, notify] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [rolling, setRolling] = useState(false);

  const existing = items.find((c) => c.id === 'daily-' + date);
  const locked = !!existing && existing.start <= now;

  useEffect(() => {
    loadPublishedCities()
      .then((rows) =>
        setCities(
          rows
            .filter((r) => provinceForCity(r.city) && gameCityCenter(r.city))
            .map((r) => r.city)
            .sort((a, b) => a.localeCompare(b, 'zh-CN')),
        ),
      )
      .catch(() => setError('城市目录加载失败，请刷新重试。'));
  }, []);

  useEffect(() => {
    setFields(blank());
    setCity('');
    setLoading(!!existing);
    if (!existing) return;
    const controller = new AbortController();
    routeEditRequest<{ plan: DailyPlan }>('/admin/challenges', { method: 'POST', body: { action: 'dailyRead', id: existing.id } }, controller.signal)
      .then(({ plan }) => {
        if (controller.signal.aborted || !plan) return;
        setCity(plan.city);
        setFields(plan.picks.map((pick) => ({ value: answerText(pick), pick })));
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('读取题目失败，请刷新。');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [existing]);

  const choose = (value: string) => {
    setDate(value);
    notify('');
    setError('');
  };

  async function rollRandom(keepCity: boolean) {
    setRolling(true);
    setError('');
    notify('');
    try {
      const generated = await routeEditRequest<{ city: string; picks: DailyPick[] }>('/admin/challenges', {
        method: 'POST',
        body: { action: 'dailyRandom', config: keepCity && city ? { city } : {} },
      });
      setCity(generated.city);
      setFields(generated.picks.map((pick) => ({ value: answerText(pick), pick })));
      notify(`已随机抽取「${generated.city}」的 5 道大众题目，可直接发布或逐题微调。`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRolling(false);
    }
  }

  async function batchFillNext7Days() {
    const next7 = Array.from({ length: 7 }, (_, i) => addDays(today, i)).filter(
      (d) => !items.some((c) => c.id === 'daily-' + d),
    );
    if (!next7.length) {
      notify('未来 7 天均已有排期，无需补充。');
      return;
    }
    if (!confirm(`将为未来 7 天中尚未排期的 ${next7.length} 天（${next7.join('、')}）随机抽取城市并发布大众 5 题，确认执行？`)) {
      return;
    }
    setRolling(true);
    setError('');
    notify('');
    try {
      const ok = await update('dailyBatchRandom', undefined, { dates: next7 });
      if (ok) notify(`已为未来 ${next7.length} 天自动生成并发布每日挑战排期。`);
    } finally {
      setRolling(false);
    }
  }

  const disabled = loading || busy || locked || rolling;
  const pageDates = Array.from({ length: PAGE_DAYS }, (_, i) => addDays(windowStart, i));

  return (
    <div className="space-y-4">
      {/* Multi-day schedule calendar strip */}
      <section className={panel + ' space-y-3 p-4 text-sm'}>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="mr-auto flex items-center gap-1.5 text-base font-bold">
            <Calendar size={16} className="text-[#245ca1]" />
            未来每日排期一览
          </h3>
          <button type="button" className={button} disabled={windowStart === today} onClick={() => setWindowStart(today)}>
            回到今天
          </button>
          <button
            type="button"
            className={button}
            disabled={windowStart === today}
            onClick={() => {
              const prev = addDays(windowStart, -PAGE_DAYS);
              setWindowStart(prev < today ? today : prev);
            }}
          >
            前 14 天
          </button>
          <button type="button" className={button} onClick={() => setWindowStart(addDays(windowStart, PAGE_DAYS))}>
            后 14 天
          </button>
          <button
            type="button"
            className={primary + ' inline-flex items-center gap-1.5'}
            disabled={busy || rolling}
            onClick={() => void batchFillNext7Days()}
          >
            <Sparkles size={14} />
            {rolling ? '生成中…' : '随机填满未来 7 天'}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-7">
          {pageDates.map((d) => {
            const slot = items.find((c) => c.id === 'daily-' + d);
            const selected = d === date;
            return (
              <button
                key={d}
                type="button"
                disabled={busy}
                onClick={() => choose(d)}
                className={`rounded-xl border px-2.5 py-2 text-left transition ${
                  selected
                    ? 'border-[#245ca1] bg-blue-50/90 ring-2 ring-[#245ca1]/20'
                    : slot
                      ? 'border-emerald-200 bg-emerald-50/50 hover:bg-emerald-50'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 tabular-nums">
                  <span>{d.slice(5)}</span>
                  <span>{weekdayLabel(d, today)}</span>
                </div>
                <div className={`mt-1 truncate text-xs font-bold ${slot ? 'text-[#162743]' : 'text-slate-400'}`}>
                  {slot ? slot.name : '待排期'}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Single-day 5-question editor */}
      <div className={panel + ' space-y-4 p-4 sm:p-6'}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold">每日挑战 · {date}（5 题）</h3>
          {!locked && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={disabled}
                onClick={() => void rollRandom(false)}
                className={button + ' inline-flex items-center gap-1.5 text-xs'}
              >
                <Shuffle size={13} />
                {rolling ? '抽取中…' : '随机城市 + 5 题'}
              </button>
              <button
                type="button"
                disabled={disabled || !city}
                onClick={() => void rollRandom(true)}
                className={button + ' inline-flex items-center gap-1.5 text-xs'}
              >
                <Shuffle size={13} />
                当前城市随机 5 题
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-3">
          <label className="grid gap-1 text-xs font-semibold">
            日期（北京时间）
            <input type="date" className={input} value={date} min={today} disabled={busy} onChange={(e) => choose(e.target.value)} />
          </label>
          <label className="grid gap-1 text-xs font-semibold">
            出题城市
            <select
              className={input}
              disabled={disabled}
              value={city}
              onChange={(e) => {
                setCity(e.target.value);
                setFields(blank());
                notify('');
                setError('');
              }}
            >
              <option value="">选择城市</option>
              {cities.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
        </div>

        {fields.map(({ value, pick }, i) => {
          const stop = i === 1 || i === 2;
          return (
            <div key={date + city + i} className="grid gap-2 sm:grid-cols-[16rem_1fr] sm:items-center">
              <div className="text-sm font-semibold">
                {i + 1}. {dailyTitles[i]}
                <small className="ml-2 text-slate-500">{dailySeconds[i] / 60} 分钟</small>
              </div>
              <div className="min-w-0">
                <div className="flex">
                  <AnswerSearch
                    city={city}
                    stop={stop}
                    label={'第 ' + (i + 1) + ' 题答案'}
                    value={value}
                    disabled={disabled || !city}
                    placeholder={stop ? '搜索并选择站点' : '搜索并选择线路方向'}
                    change={(val, nextPick) => {
                      notify('');
                      setError('');
                      setFields((old) => old.map((f, j) => (i === j ? { value: val, pick: nextPick } : f)));
                    }}
                  />
                </div>
                {pick && <p className="mt-1 text-xs text-slate-600">已选 · {answerDetail(pick) || pick.name}</p>}
              </div>
            </div>
          );
        })}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className={primary}
            disabled={disabled || !date || !city || fields.some((f) => !f.pick)}
            onClick={async () => {
              if (await update('dailyPublish', existing?.id, { date, city, picks: fields.map((f) => f.pick) }))
                notify('已发布 ' + date + ' 的每日挑战');
            }}
          >
            {locked ? '题目已锁定' : existing ? '保存排期' : '发布每日挑战'}
          </button>
          <span className="text-xs text-slate-500">
            随机出题仅抽取大众常规线路与多线路热门站点；当天发布立即生效，未来日期可在开赛前随时调整。
          </span>
        </div>

        {error && (
          <p role="alert" className="text-sm font-semibold text-red-700">
            {error}
          </p>
        )}
        {message && (
          <p role="status" className="text-sm font-semibold text-emerald-700">
            {message}
          </p>
        )}
      </div>
    </div>
  );
}
