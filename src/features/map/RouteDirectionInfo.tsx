import type { MouseEvent } from 'react';
import { AlertTriangle, ChevronDown, MessageSquarePlus, Pause } from 'lucide-react';
import { OperatingHours } from '../../components/OperatingHours';
import { RouteSourceBadge } from '../../components/RouteSourceBadge';
import { operatingHoursRows } from '../../utils/operatingHours';
import type { BusLine } from '../../types';

export function RouteDirectionInfo({ line, currentCity, onEdit }: {
  line: BusLine;
  currentCity: string;
  onEdit?: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const editParams = new URLSearchParams({ city: line.city || currentCity, id: line.id, name: line.name });
  const description = line.scheduleDescription?.trim();
  return <div className="space-y-2 px-4 pb-3">
    {(line.departures?.length || line.serviceCalendar || operatingHoursRows(description).length) ? (
      <OperatingHours align="left" description={description} departures={line.departures} serviceCalendar={line.serviceCalendar} />
    ) : description ? <p className="break-words text-xs text-m3-secondary">{description}</p> : null}
    {line.directionNote?.trim() && (
      <p className="rounded-xl bg-m3-surface-container-low px-3 py-2 break-words text-xs leading-relaxed text-m3-secondary">
        <span className="mr-1.5 font-semibold">方向备注</span>{line.directionNote}
      </p>
    )}
    {line.routeNote?.trim() && (
      <p className="rounded-xl bg-m3-surface-container-low px-3 py-2 break-words text-xs leading-relaxed text-m3-secondary">
        <span className="mr-1.5 font-semibold">线路备注</span>{line.routeNote}
      </p>
    )}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <RouteSourceBadge city={line.city || currentCity}
        id={line.id} name={line.name} lookup={Boolean(onEdit)}
        legacyCreator={line.isUserSubmitted ? line.creatorNickname || '线路贡献者' : undefined} />
      {onEdit && (
        <details className="group open:w-full">
          <summary className="workspace-control inline-flex min-h-8 cursor-pointer list-none items-center gap-1.5 rounded-full bg-m3-surface-container px-2.5 text-xs font-bold text-m3-secondary hover:bg-m3-primary-container hover:text-m3-primary [&::-webkit-details-marker]:hidden">
            <MessageSquarePlus size={13} aria-hidden="true" />
            反馈
            <ChevronDown size={12} aria-hidden="true" className="group-open:rotate-180" />
          </summary>
          <div className="mt-2 flex flex-wrap gap-2">
            <a href={'/edit/?' + editParams + '&report=suspended'} onClick={onEdit}
              className="workspace-control inline-flex min-h-8 items-center gap-1.5 rounded-full bg-slate-200 px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-300">
              <Pause size={13} aria-hidden="true" />报告停运
            </a>
            <a href={'/edit/?' + editParams + '&report=deleted'} onClick={onEdit}
              className="workspace-control inline-flex min-h-8 items-center gap-1.5 rounded-full bg-red-100 px-2.5 text-xs font-bold text-red-700 hover:bg-red-200">
              <AlertTriangle size={13} aria-hidden="true" />错误线路（删除）
            </a>
          </div>
        </details>
      )}
    </div>
  </div>;
}
