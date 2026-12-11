import { normalizeRouteDepartures } from './routeDepartures';

export const serviceWeekdays = ['星期一', '星期二', '星期三', '星期四', '星期五', '星期六', '星期日'] as const;
export const serviceDayLabels = {
  weekday: '指定星期', range: '星期范围', workday: '工作日', nonWorkday: '非工作日', holiday: '法定节假日',
} as const;
export type ServiceDay =
  | { kind: 'weekday'; day: number }
  | { kind: 'range'; from: number; through: number }
  | { kind: 'workday' | 'nonWorkday' | 'holiday' };
export type ServicePlanDraft = { day: ServiceDay; first: string; last: string; departures: string[] };
export type ServiceCalendarDraft = { mode: 'frequency' | 'fixed'; plans: ServicePlanDraft[] };
export type ServiceCalendar =
  | { mode: 'frequency'; plans: { day: ServiceDay; first: string; last: string }[] }
  | { mode: 'fixed'; plans: { day: ServiceDay; departures: string[] }[] };

export function serviceDayLabel(day: ServiceDay) {
  if (day.kind === 'weekday') return serviceWeekdays[day.day - 1];
  if (day.kind === 'range') return `${serviceWeekdays[day.from - 1]}至${serviceWeekdays[day.through - 1]}`;
  return serviceDayLabels[day.kind];
}

function serviceDay(value: unknown): ServiceDay | undefined {
  if (!value || typeof value !== 'object' || !('kind' in value)) return;
  const day = value as ServiceDay;
  const weekday = (number: number) => Number.isInteger(number) && number >= 1 && number <= 7;
  if (day.kind === 'weekday' && weekday(day.day)) return { kind: 'weekday', day: day.day };
  if (day.kind === 'range' && weekday(day.from) && weekday(day.through)) {
    return { kind: 'range', from: day.from, through: day.through };
  }
  if (day.kind === 'workday' || day.kind === 'nonWorkday' || day.kind === 'holiday') return { kind: day.kind };
}

/** Validate every rule together so a partially completed calendar cannot be published. */
export function normalizeServiceCalendar(value: unknown): ServiceCalendar | undefined {
  if (!value || typeof value !== 'object' || !('mode' in value) || !('plans' in value)
    || !Array.isArray(value.plans) || !value.plans.length) return;
  const { mode, plans } = value;
  if (mode === 'frequency') {
    const result: ServiceCalendar = { mode, plans: [] };
    for (const plan of plans) {
      const day = serviceDay(plan?.day);
      const [first] = normalizeRouteDepartures([plan?.first]), [last] = normalizeRouteDepartures([plan?.last]);
      if (!day || !first || !last) return;
      result.plans.push({ day, first, last });
    }
    return result;
  }
  if (mode === 'fixed') {
    const result: ServiceCalendar = { mode, plans: [] };
    for (const plan of plans) {
      const day = serviceDay(plan?.day);
      const departures = normalizeRouteDepartures(plan?.departures);
      if (!day || !departures.length || plan.departures.some((time: unknown) => !normalizeRouteDepartures([time]).length)) return;
      result.plans.push({ day, departures });
    }
    return result;
  }
}
