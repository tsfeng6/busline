import { useState } from 'react';
import { newServicePlan } from '../../components/ServiceCalendarFields';
import type { BusLine } from '../../types';
import { normalizeRouteDepartures } from '../../utils/routeDepartures';
import { normalizeServiceCalendar, type ServiceCalendarDraft, type ServicePlanDraft } from '../../utils/routeServiceCalendar';

export function useEditorSchedule() {
  const [editorFirst, setEditorFirst] = useState('');
  const [editorLast, setEditorLast] = useState('');
  const [editorScheduleType, setEditorScheduleType] = useState<'frequency' | 'fixed'>('frequency');
  const [editorDepartures, setEditorDepartures] = useState<string[]>([]);
  const [editorDatedSchedule, setEditorDatedSchedule] = useState(false);
  const [editorServicePlans, setEditorServicePlans] = useState<ServicePlanDraft[]>([]);

  const loadEditorSchedule = (line: BusLine, unfinished?: ServiceCalendarDraft) => {
    const calendar = line.serviceCalendar;
    setEditorFirst(line.stime || '');
    setEditorLast(line.etime || '');
    setEditorScheduleType(unfinished?.mode ?? calendar?.mode ?? (line.departures?.length ? 'fixed' : 'frequency'));
    setEditorDepartures(line.departures ?? []);
    setEditorDatedSchedule(Boolean(calendar || unfinished));
    setEditorServicePlans(unfinished?.plans ?? calendar?.plans.map(plan => ({
      ...newServicePlan(), ...plan,
    })) ?? []);
  };
  const serviceCalendarDraft: ServiceCalendarDraft = { mode: editorScheduleType, plans: editorServicePlans };
  const editorCalendar = editorDatedSchedule ? normalizeServiceCalendar(serviceCalendarDraft) : undefined;

  const editorScheduleIncomplete = editorDatedSchedule ? !editorCalendar : editorScheduleType === 'fixed' &&
    (!editorDepartures.length || editorDepartures.some(time => !normalizeRouteDepartures([time]).length));
  const editedSchedule = (original: BusLine): Pick<BusLine, 'departures' | 'stime' | 'etime' | 'scheduleDescription' | 'serviceCalendar'> => {
    if (editorDatedSchedule || editorScheduleType === 'fixed') return {
      serviceCalendar: editorCalendar,
      departures: editorDatedSchedule ? undefined : normalizeRouteDepartures(editorDepartures),
      stime: undefined, etime: undefined, scheduleDescription: undefined,
    };
    const stime = editorFirst.trim(), etime = editorLast.trim();
    return { serviceCalendar: undefined, departures: undefined, stime, etime,
      scheduleDescription: (original.stime || '') === stime && (original.etime || '') === etime ? original.scheduleDescription : undefined };
  };

  const scheduleChanged = (original: BusLine) => editorDatedSchedule ? !editorCalendar || JSON.stringify(original.serviceCalendar) !== JSON.stringify(editorCalendar)
      : Boolean(original.serviceCalendar) || (editorScheduleType === 'fixed'
        ? JSON.stringify(original.departures ?? []) !== JSON.stringify(normalizeRouteDepartures(editorDepartures))
        : Boolean(original.departures?.length) || (original.stime || '').trim() !== editorFirst.trim()
          || (original.etime || '').trim() !== editorLast.trim());

  return {
    editorFirst, setEditorFirst, editorLast, setEditorLast, editorScheduleType, setEditorScheduleType,
    editorDepartures, setEditorDepartures, editorDatedSchedule, setEditorDatedSchedule, editorServicePlans,
    setEditorServicePlans, loadEditorSchedule, serviceCalendarDraft, editorCalendar,
    editorScheduleIncomplete, editedSchedule, scheduleChanged,
  };
}
