import { DepartureTimeFields, newServicePlan, ServiceCalendarFields } from '../../components/ServiceCalendarFields';
import type { useEditorSchedule } from './useEditorSchedule';

export function EditorScheduleFields({ schedule }: { schedule: ReturnType<typeof useEditorSchedule> }) {
  const {
    editorFirst, setEditorFirst, editorLast, setEditorLast, editorScheduleType, setEditorScheduleType,
    editorDepartures, setEditorDepartures, editorDatedSchedule, setEditorDatedSchedule, editorServicePlans, setEditorServicePlans,
  } = schedule;
  return <fieldset className="space-y-2">
    <legend className="text-xs font-bold">运营方式</legend>
    <div className="flex gap-3 text-xs">
      <label><input type="radio" name="editor-schedule" checked={editorScheduleType === 'frequency'}
        onChange={() => setEditorScheduleType('frequency')} /> 定频车</label>
      <label><input type="radio" name="editor-schedule" checked={editorScheduleType === 'fixed'}
        onChange={() => setEditorScheduleType('fixed')} /> 定班车</label>
    </div>
    <label className="flex items-center gap-1.5 text-xs font-semibold">
      <input type="checkbox" checked={editorDatedSchedule} onChange={event => {
        setEditorDatedSchedule(event.target.checked);
        if (event.target.checked && !editorServicePlans.length) setEditorServicePlans([newServicePlan()]);
      }} />分日期运营
    </label>
    {editorDatedSchedule ? <ServiceCalendarFields fixed={editorScheduleType === 'fixed'} plans={editorServicePlans}
      onChange={setEditorServicePlans} /> : editorScheduleType === 'frequency' ? <div className="flex gap-2">
      <label className="flex-1 text-xs">首班时间<input type="text" placeholder="06:00" value={editorFirst}
        onChange={event => setEditorFirst(event.target.value)} className="w-full rounded-xl border p-2" maxLength={20} /></label>
      <label className="flex-1 text-xs">末班时间<input type="text" placeholder="21:00" value={editorLast}
        onChange={event => setEditorLast(event.target.value)} className="w-full rounded-xl border p-2" maxLength={20} /></label>
    </div> : <DepartureTimeFields times={editorDepartures} onChange={setEditorDepartures} />}
  </fieldset>;
}
