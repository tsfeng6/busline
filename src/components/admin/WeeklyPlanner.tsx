import { useState } from 'react';
import {
  challengeProvinceLabel,
  challengeWeekStart,
  dateText,
  phase,
  WEEK_MS,
  type Challenge,
} from '../../utils/provinceChallenge';
import { weekCode } from '../../utils/weeklyPlanner';
import { button, input, panel, primary } from './styles';

const page = 8;
const day = (time: number) => dateText(time).slice(0, 10);
type Props = {
  items: Challenge[];
  now: number;
  week: number;
  busy: boolean;
  jump: (week: number) => void;
  arrange: (start: number, source?: Challenge) => void;
  manage: (challenge: Challenge) => void;
};

export function WeeklyPlanner({ items, now, week, busy, jump, arrange, manage }: Props) {
  const [sourceId, select] = useState('');
  const current = challengeWeekStart(now);
  const first = Math.max(week, current);
  const sessions = items.filter((c) => c.labels?.includes('周度挑战')).sort((a, b) => b.start - a.start);
  const source = sessions.find((c) => c.id === sourceId);
  return (
    <section className={panel + ' text-sm'}>
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="mr-auto text-base font-bold">周度排期</h3>
          <button className={button} disabled={first === current} onClick={() => jump(current)}>
            回到本周
          </button>
          <button
            className={button}
            disabled={first === current}
            onClick={() => jump(Math.max(current, first - page * WEEK_MS))}
          >
            前 8 周
          </button>
          <input
            className={input}
            aria-label="跳到日期所在周"
            type="date"
            min={day(current)}
            value={day(first)}
            onChange={(e) => {
              if (e.target.value && e.target.validity.valid)
                jump(challengeWeekStart(Date.parse(e.target.value + 'T00:00:00+08:00')));
            }}
          />
          <button className={button} onClick={() => jump(first + page * WEEK_MS)}>
            后 8 周
          </button>
        </div>
        <p className="text-slate-600">
          北京时间周一 00:00 开赛，下周一 00:00 结束。本周从现在开始。每周限开赛一场，发布后将在大厅预告。
        </p>
        {!!sessions.length && (
          <label className="flex flex-wrap items-center gap-2">
            新排期使用
            <select className={input + ' max-w-full'} value={sourceId} onChange={(e) => select(e.target.value)}>
              <option value="">默认规则</option>
              {sessions.map((c) => (
                <option key={c.id} value={c.id}>
                  复制 {c.name}（{day(c.start)}）
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {Array.from({ length: page }, (_, i) => {
        const start = first + i * WEEK_MS;
        const slot = sessions.find((c) => challengeWeekStart(c.start) === start);
        return (
          <div key={start} className="flex flex-wrap items-center gap-4 border-t border-slate-200 p-4">
            <div className="w-44">
              <strong className="text-[#245ca1]">
                {weekCode(start)}
                {start === current ? ' · 本周' : ''}
              </strong>
              <p className="mt-1 text-xs tabular-nums">
                {day(start)} 至 {day(start + WEEK_MS - 1).slice(5)}
              </p>
            </div>
            {slot ? (
              <>
                <div className="min-w-0 flex-1 basis-48 break-all">
                  <strong>{slot.name}</strong> · {phase(slot, now)}
                  <p className="mt-1 text-xs text-slate-600">
                    {challengeProvinceLabel(slot)} · {dateText(slot.start)} 至 {dateText(slot.end)}
                  </p>
                </div>
                <button className={button} disabled={busy} onClick={() => manage(slot)}>
                  编辑
                </button>
              </>
            ) : (
              <>
                <span className="flex-1 text-slate-500">{busy ? '待确认' : '未安排'}</span>
                <button className={primary} disabled={busy} onClick={() => arrange(start, source)}>
                  安排挑战
                </button>
              </>
            )}
          </div>
        );
      })}
    </section>
  );
}
