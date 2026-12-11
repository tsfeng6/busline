import { serviceDayLabel, type ServiceCalendar } from '../utils/routeServiceCalendar';
import React from 'react';
import { formatOperatingTime, operatingHoursRows } from '../utils/operatingHours';

export function OperatingHours({ first, last, description, departures, fixedSchedule, serviceCalendar, datedSchedule, align = 'right', compact = false }: { first?: unknown; last?: unknown; description?: string; departures?: string[]; fixedSchedule?: boolean; serviceCalendar?: ServiceCalendar; datedSchedule?: boolean; align?: 'left' | 'right'; compact?: boolean }) {
  if (serviceCalendar || datedSchedule) {
    const fixed = fixedSchedule || serviceCalendar?.mode === 'fixed';
    return (
      <div className="text-[10px] leading-relaxed text-m3-secondary">
        <span className="font-bold text-m3-primary">{!compact && fixed ? '定班车 · 分日期运营' : '分日期运营'}</span>
        {!compact && serviceCalendar && <ul aria-label="分日期运营计划" className="mt-1 max-h-32 space-y-1 overflow-y-auto tabular-nums">
          {serviceCalendar.plans.map((plan, index) => <li key={index} className="rounded-md bg-m3-surface-container px-2 py-1">
            <span className="mr-2 font-bold">{serviceDayLabel(plan.day)}</span>
            {'departures' in plan ? plan.departures.join('、') : `首班 ${plan.first} · 末班 ${plan.last}`}
          </li>)}
        </ul>}
      </div>
    );
  }
  if (fixedSchedule || departures?.length) return (
    <div className="text-[10px] leading-relaxed text-m3-secondary">
      <span className="font-bold text-m3-primary">定班车</span>
      {!compact && Boolean(departures?.length) && <ul aria-label="始发站发车班次" className="mt-1 flex max-h-24 flex-wrap gap-1 overflow-auto tabular-nums">
        {departures?.map(time => <li key={time} className="rounded-md bg-m3-surface-container px-1.5 py-0.5">{time}</li>)}
      </ul>}
    </div>
  );
  const start = formatOperatingTime(first), end = formatOperatingTime(last);
  const rows = compact ? [] : operatingHoursRows(description);
  const remark = description?.includes('分日期运营') ? undefined : description?.trim();
  const isLeft = align === 'left';
  return (
    <div className={isLeft
      ? 'w-full max-h-20 overflow-y-auto custom-scrollbar text-left text-[10px] leading-relaxed tabular-nums text-slate-500'
      : 'ml-auto max-w-[120px] text-right text-[10px] leading-relaxed tabular-nums text-slate-500 md:max-w-44'}
      title={remark || '该方向始发站首末班发车时间，以公交运营方公告为准'}>
      {rows.length ? rows.map((row, index) => <div className="break-words" key={index}>{row}</div>)
        : start || end ? (isLeft ? (
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
            <span>首班 <span className="font-bold text-m3-primary">{start || '暂无'}</span></span>
            <span>末班 <span className="font-bold text-slate-700">{end || '暂无'}</span></span>
          </div>
        ) : <>
          <div className="whitespace-nowrap">首班 <span className="font-bold text-m3-primary">{start || '暂无'}</span></div>
          <div className="whitespace-nowrap">末班 <span className="font-bold text-slate-700">{end || '暂无'}</span></div>
        </>) : <span className="line-clamp-2 text-slate-400">{remark || '暂无时间'}</span>}
    </div>
  );
}
