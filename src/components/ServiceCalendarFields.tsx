import { X } from 'lucide-react';
import { serviceDayLabels, serviceWeekdays, type ServiceDay, type ServicePlanDraft } from '../utils/routeServiceCalendar';

export function newServicePlan(): ServicePlanDraft {
  return { day: { kind: 'weekday', day: 1 }, first: '', last: '', departures: [] };
}

export function DepartureTimeFields({ times, onChange }: { times: string[]; onChange: (times: string[]) => void }) {
  return <div className="space-y-2">
    <div className="flex max-h-32 flex-wrap gap-2 overflow-y-auto">
      {times.map((departure, index) => <div key={index} className="flex items-center gap-1">
        <input aria-label={`第 ${index + 1} 班发车时间`} type="time" value={departure}
          className="rounded-lg border p-1.5 text-xs"
          onChange={event => onChange(times.map((time, i) => i === index ? event.target.value : time))} />
        <button type="button" aria-label={`移除第 ${index + 1} 班`} className="rounded-lg p-1 text-m3-secondary"
          onClick={() => onChange(times.filter((_, i) => i !== index))}><X size={14} /></button>
      </div>)}
    </div>
    <button type="button" className="rounded-lg bg-m3-surface-container px-2.5 py-1.5 text-xs font-bold text-m3-primary"
      onClick={() => onChange([...times, ''])}>添加班次</button>
  </div>;
}

const weekdayOptions = serviceWeekdays.map((label, index) => <option key={label} value={index + 1}>{label}</option>);
const field = 'rounded-lg border border-m3-outline-variant bg-m3-surface p-1.5 text-xs';

export function ServiceCalendarFields({ fixed, plans, onChange }: {
  fixed: boolean; plans: ServicePlanDraft[]; onChange: (plans: ServicePlanDraft[]) => void;
}) {
  return <div className="space-y-2">
    {plans.map((plan, index) => {
      const update = (patch: Partial<ServicePlanDraft>) =>
        onChange(plans.map((previous, position) => position === index ? { ...previous, ...patch } : previous));
      const day = plan.day;
      return <fieldset key={index} className="space-y-2 rounded-xl border border-m3-outline-variant px-2.5 pb-2.5">
        <legend className="px-1 text-xs font-bold">运营计划 {index + 1}</legend>
        <div className="flex flex-wrap items-center gap-2">
          <select className={field} aria-label={`运营计划 ${index + 1} 的日期类型`} value={day.kind} onChange={event => {
            const kind = event.target.value as ServiceDay['kind'];
            update({ day: kind === 'weekday' ? { kind, day: 1 } : kind === 'range' ? { kind, from: 1, through: 5 } : { kind } });
          }}>
            {Object.entries(serviceDayLabels).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
          </select>
          {day.kind === 'weekday' && <select className={field} aria-label="运营星期" value={day.day}
            onChange={event => update({ day: { ...day, day: Number(event.target.value) } })}>{weekdayOptions}</select>}
          {day.kind === 'range' && <>
            <select className={field} aria-label="起始星期" value={day.from}
              onChange={event => update({ day: { ...day, from: Number(event.target.value) } })}>{weekdayOptions}</select>
            <span className="text-xs">至</span>
            <select className={field} aria-label="结束星期" value={day.through}
              onChange={event => update({ day: { ...day, through: Number(event.target.value) } })}>{weekdayOptions}</select>
          </>}
          <button type="button" aria-label={`移除运营计划 ${index + 1}`} className="ml-auto rounded-lg p-1 text-m3-secondary"
            onClick={() => onChange(plans.filter((_, position) => position !== index))}><X size={15} /></button>
        </div>
        {fixed ? <DepartureTimeFields times={plan.departures} onChange={departures => update({ departures })} /> :
          <div className="flex flex-wrap gap-2">
            <label className="grid gap-1 text-xs">首班时间<input type="time" className={field} value={plan.first}
              onChange={event => update({ first: event.target.value })} /></label>
            <label className="grid gap-1 text-xs">末班时间<input type="time" className={field} value={plan.last}
              onChange={event => update({ last: event.target.value })} /></label>
          </div>}
      </fieldset>;
    })}
    <button type="button" className="rounded-lg bg-m3-surface-container px-2.5 py-1.5 text-xs font-bold text-m3-primary"
      onClick={() => onChange([...plans, newServicePlan()])}>添加运营计划</button>
  </div>;
}
