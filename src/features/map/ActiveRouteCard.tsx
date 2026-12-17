import type { MouseEvent, ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, ChevronDown, ChevronLeft, MessageSquarePlus, Pause, X } from 'lucide-react';
import { OperatingHours } from '../../components/OperatingHours';
import { RouteSourceBadge } from '../../components/RouteSourceBadge';
import type { BusLine } from '../../types';
import { fullContestRouteName } from '../../utils/contestRouteName';
import type { RouteFamily } from './RouteFamilyWindow';
import type { LineCardInfo } from './selectionCards';

type Props = {
  visible: boolean;
  activeBusLine: BusLine | null;
  parseLineInfo: (name: string) => LineCardInfo;
  hasBackList: boolean;
  currentCity: string;
  enterEditor: (href: string) => void;
  setTopCard: (card: 'stop' | 'line') => void;
  closeActiveLine: () => void;
  setRouteFamily: (family: RouteFamily) => void;
  closeRouteCards: () => void;
  routeEditorEnabled: boolean;
  renderDirectionStops: (line: BusLine) => ReactNode;
};

export function ActiveRouteCard({
  visible, activeBusLine, parseLineInfo, hasBackList, currentCity, enterEditor, setTopCard,
  closeActiveLine, setRouteFamily, closeRouteCards, routeEditorEnabled, renderDirectionStops,
}: Props) {
  return <AnimatePresence>
    {visible && activeBusLine && (() => {
      const lineInfo = parseLineInfo(activeBusLine.name);
      const stopCount = activeBusLine.via_stops?.length ?? 0;
      const editParams = new URLSearchParams({ city: activeBusLine.city || currentCity, id: activeBusLine.id, name: activeBusLine.name });
      const followEditorLink = (event: MouseEvent<HTMLAnchorElement>) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        enterEditor(event.currentTarget.href);
      };
      return (
      <motion.div
        layout
        transition={{ type: "spring", stiffness: 260, damping: 26 }}
        initial={{ opacity: 0, x: -20 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: -20 }}
        onPointerDown={() => setTopCard('line')}
        className="fixed inset-x-3 bottom-[var(--busline-dock-clearance)] md:inset-x-auto md:bottom-auto md:top-[76px] md:left-4 z-[55] md:w-[360px] max-h-[54dvh] md:max-h-[calc(100dvh-6.5rem)] pointer-events-auto flex flex-col"
      >
        <div className="bg-m3-surface border border-m3-outline-variant/70 rounded-3xl shadow-xl flex flex-col min-h-0 flex-1 overflow-hidden">
          {/* Mobile sheet handle */}
          <div className="flex justify-center pt-2 md:hidden" aria-hidden="true">
            <span className="h-1 w-9 rounded-full bg-slate-300/80" />
          </div>

          {/* Header */}
          <div className="px-4 py-3 border-b border-m3-outline-variant/60 max-h-[65%] overflow-y-auto overscroll-contain custom-scrollbar shrink-0 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                {hasBackList && (
                  <button
                    type="button"
                    onClick={closeActiveLine}
                    aria-label="返回站点或路段列表"
                    title="返回列表"
                    className="workspace-control grid size-8 shrink-0 place-items-center rounded-full bg-m3-surface-container text-m3-primary hover:bg-m3-primary-container"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                )}
                <button type="button" className="workspace-control min-w-0 line-clamp-2 text-left break-words text-lg leading-snug font-bold text-m3-primary hover:underline"
                  onClick={() => {
                    const city = activeBusLine.city || currentCity;
                    setRouteFamily({ city, name: fullContestRouteName(activeBusLine.name) || lineInfo.name, initial: activeBusLine,
                      local: [{ city, id: activeBusLine.id || '', name: activeBusLine.name,
                        startStop: lineInfo.start === '-' ? undefined : lineInfo.start, endStop: lineInfo.end === '-' ? undefined : lineInfo.end, suspended: activeBusLine.suspended,
                        stime: activeBusLine.stime, etime: activeBusLine.etime }] });
                  }}>
                  {fullContestRouteName(activeBusLine.name) || lineInfo.name}
                </button>
                {stopCount > 0 && (
                  <span className="shrink-0 rounded-full bg-m3-surface-container px-2 py-0.5 text-xs font-semibold text-m3-secondary tabular-nums">
                    {stopCount} 站
                  </span>
                )}
                {activeBusLine.suspended && (
                  <span className="px-1.5 py-0.5 rounded bg-slate-200/90 text-[10px] font-bold text-slate-600 border border-slate-300 whitespace-nowrap">
                    停运
                  </span>
                )}
                {activeBusLine.isUserSubmitted && (
                  <span className="px-1.5 py-0.5 rounded bg-m3-tertiary-container text-[11px] font-semibold text-m3-on-tertiary-container whitespace-nowrap">
                    用户添加
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  aria-label="关闭线路详情"
                  onClick={closeRouteCards}
                  className="workspace-control grid size-8 place-items-center rounded-xl bg-m3-surface-container text-m3-secondary hover:bg-m3-surface-container-high hover:text-m3-primary transition"
                >
                  <X className="size-4" />
                </button>
              </div>
            </div>

            <p className="text-sm text-m3-on-surface font-medium break-words">
              {lineInfo.start !== '-' ? `${lineInfo.start} → ${lineInfo.end}` : '环线 / 方向未知'}
            </p>
            <OperatingHours align="left" first={activeBusLine.stime} last={activeBusLine.etime} description={activeBusLine.scheduleDescription} departures={activeBusLine.departures} serviceCalendar={activeBusLine.serviceCalendar} />
            {activeBusLine.routeNote?.trim() && (
              <p className="rounded-xl bg-m3-surface-container-low px-3 py-2 break-words text-xs leading-relaxed text-m3-secondary">
                <span className="mr-1.5 font-semibold">线路备注</span>{activeBusLine.routeNote}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <RouteSourceBadge key={'source:' + editParams.toString()} city={activeBusLine.city || currentCity}
                id={activeBusLine.id} name={activeBusLine.name} lookup={routeEditorEnabled}
                legacyCreator={activeBusLine.isUserSubmitted ? activeBusLine.creatorNickname || '线路贡献者' : undefined} />
              {routeEditorEnabled && (
                <details key={editParams.toString()} className="group open:w-full">
                  <summary className="workspace-control inline-flex min-h-8 cursor-pointer list-none items-center gap-1.5 rounded-full bg-m3-surface-container px-2.5 text-xs font-bold text-m3-secondary hover:bg-m3-primary-container hover:text-m3-primary [&::-webkit-details-marker]:hidden">
                    <MessageSquarePlus size={13} aria-hidden="true" />
                    反馈
                    <ChevronDown size={12} aria-hidden="true" className="group-open:rotate-180" />
                  </summary>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <a href={'/edit/?' + editParams + '&report=suspended'} onClick={followEditorLink}
                      className="workspace-control inline-flex min-h-8 items-center gap-1.5 rounded-full bg-slate-200 px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-300">
                      <Pause size={13} aria-hidden="true" />报告停运
                    </a>
                    <a href={'/edit/?' + editParams + '&report=deleted'} onClick={followEditorLink}
                      className="workspace-control inline-flex min-h-8 items-center gap-1.5 rounded-full bg-red-100 px-2.5 text-xs font-bold text-red-700 hover:bg-red-200">
                      <AlertTriangle size={13} aria-hidden="true" />错误线路（删除）
                    </a>
                  </div>
                </details>
              )}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar px-4 py-3 overscroll-contain">
            {renderDirectionStops(activeBusLine)}
          </div>
        </div>
      </motion.div>
      );
    })()}
  </AnimatePresence>;
}
