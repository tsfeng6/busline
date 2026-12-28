import { preloadMapDirections } from '../../utils/mapDirections';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X, Edit3, Flag, ChevronLeft, ChevronRight } from 'lucide-react';
import { OperatingHours } from '../../components/OperatingHours';
import type { BusLine } from '../../types';
import type { StationToRename } from '../../utils/stationRename';
import type { BuslineSearchResult } from '../../utils/buslineSearch';
import type { Point } from '../../utils/localTransit';
import { getLatLng } from '../../utils/mapGeometry';
import type { RouteFamily } from './RouteFamilyWindow';
import type { RouteHoverTarget } from './useRouteHoverPreview';
import { splitPlatformLines, type AddressLookup, type CoverageSelection, type MapSelectedStop, type RouteCardGroup } from './selectionCards';

type Props = {
  visible: boolean;
  selectedStop: MapSelectedStop | null;
  topCard: 'stop' | 'line';
  setTopCard: (card: 'stop' | 'line') => void;
  closeStopOrSegment: () => void;
  routeEditorEnabled: boolean;
  selectionPos: Point | null;
  currentCity: string;
  signedIn: boolean;
  openSignIn: () => void;
  setStationEditNotice: (message: string) => void;
  setStationRename: (station: StationToRename) => void;
  selectedSegmentName: string | null;
  cardLineGroups: RouteCardGroup[];
  t: (key: string) => string;
  isTerminalStation: (stop: MapSelectedStop) => boolean;
  selectedSegmentAddress: string | null;
  addressLookup: AddressLookup | null;
  lookupSelectionLocation: () => void;
  clearPriorityCoverage: () => void;
  setConnectivityToast: (message: string | null) => void;
  setStationConnectivityCard: (selection: CoverageSelection) => void;
  stationEditNotice: string;
  setRouteFamily: (family: RouteFamily) => void;
  fetchedLinesCache: RefObject<Map<string, BusLine>>;
  approvedUserLines: BusLine[];
  selectBuslineSearchResult: (result: BuslineSearchResult) => Promise<void>;
  handleManualSearch: (query: { name: string; type: 'busline'; routeId?: string; sourceCity?: string }) => Promise<void>;
  onSelectPlatform: (key: string) => void;
  onHoverRoute?: (target: RouteHoverTarget) => void;
  onLeaveRoute?: () => void;
};

export function MapSelectionCard({
  visible, selectedStop, topCard, setTopCard, closeStopOrSegment, routeEditorEnabled, selectionPos, currentCity,
  signedIn, openSignIn, setStationEditNotice, setStationRename, selectedSegmentName, cardLineGroups, t,
  isTerminalStation, selectedSegmentAddress, addressLookup, lookupSelectionLocation, clearPriorityCoverage,
  setConnectivityToast, setStationConnectivityCard, stationEditNotice, setRouteFamily, fetchedLinesCache,
  approvedUserLines, selectBuslineSearchResult, handleManualSearch,
  onSelectPlatform, onHoverRoute, onLeaveRoute,
}: Props) {
  const [overview, setOverview] = useState<Point | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const sectionRefs = useRef(new Map<string, HTMLElement>());
  const selectedPlatformKey = selectedStop?.platforms?.find(platform => platform.selected)?.key;
  const canShowOverview = Boolean(selectedStop?.platforms?.length && selectionPos);
  const isOverview = canShowOverview && overview === selectionPos;
  const split = canShowOverview && selectedStop && !isOverview ? splitPlatformLines(selectedStop, cardLineGroups) : undefined;
  useEffect(() => {
    if (!visible) onLeaveRoute?.();
  }, [visible, onLeaveRoute]);
  useEffect(() => {
    if (!selectedPlatformKey || isOverview) return;
    const container = scrollRef.current, node = sectionRefs.current.get(selectedPlatformKey);
    if (!container || !node) return;
    const containerRect = container.getBoundingClientRect(), nodeRect = node.getBoundingClientRect();
    const top = nodeRect.top - containerRect.top + container.scrollTop;
    container.scrollTo({ top: Math.max(0, top - 8), behavior: 'smooth' });
  }, [selectedPlatformKey, isOverview, split?.platforms.length]);
  const sections = split
    ? [
        ...split.platforms.filter(platform => platform.selected || platform.groups.length)
          .map(({ key, selected, groups, ordinal }, index) => ({
            key, selected, heading: `站台${ordinal ?? index + 1}`, groups, framed: true,
          })),
        ...(split.unlocated.length
          ? [{ key: 'unlocated', selected: false, heading: '站台未确认', groups: split.unlocated, framed: true }] : []),
      ]
    : [{ key: 'routes', selected: false, heading: isOverview ? '所有线路' : undefined, groups: cardLineGroups, framed: false }];
  const title = selectedStop?.name || (selectedSegmentName === '正在获取路段信息...' ? '当前位置' : selectedSegmentName || '当前位置');

  return <AnimatePresence>
    {visible && (
      <motion.div
        layout
        transition={{ type: "spring", stiffness: 260, damping: 26 }}
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 20 }}
        className={`fixed bottom-[var(--busline-dock-clearance)] left-3 right-3 md:top-[76px] md:bottom-auto md:left-4 md:right-auto ${topCard === 'stop' ? 'z-[55]' : 'z-[45]'} pointer-events-auto`}
        onPointerDown={() => setTopCard('stop')}
      >
        <div className="bg-m3-surface border border-m3-outline-variant/70 p-3 rounded-3xl shadow-xl w-full max-h-[54dvh] md:w-[360px] md:max-h-[calc(100dvh-6.5rem)] overflow-hidden flex flex-col relative select-none">
          <button
            aria-label="关闭站点或路段"
            onClick={() => { setOverview(null); closeStopOrSegment(); }}
            type="button"
            className="absolute top-3 right-3 size-8 flex items-center justify-center rounded-full bg-m3-surface-container text-m3-secondary hover:text-m3-primary hover:bg-m3-primary-container transition-colors z-10 select-none"
          >
            <X className="size-4" />
          </button>

          {routeEditorEnabled && selectedStop && selectedStop.isBusStop !== false
            && (selectedStop.location || selectionPos) && (selectedStop.city || currentCity) !== '全国' && (
            <button type="button" aria-label="修改站点" title="修改站点"
              onClick={() => {
                if (!signedIn) { openSignIn(); return; }
                const location = selectedStop.location ? getLatLng(selectedStop.location) : selectionPos;
                if (!location) return;
                setStationEditNotice('');
                setStationRename({ name: selectedStop.name, city: selectedStop.city || currentCity, location });
              }}
              className="workspace-control absolute right-12 top-3 z-10 grid size-8 place-items-center rounded-full bg-m3-primary-container text-m3-on-primary-container hover:bg-m3-primary hover:text-white">
              <Edit3 size={14} aria-hidden="true" />
            </button>
          )}

          <div className={`mb-3 border-b border-m3-outline-variant/60 pb-3 pl-1 ${routeEditorEnabled && selectedStop?.isBusStop !== false && selectedStop ? 'pr-[4.5rem]' : 'pr-9'}`}>
            <div className="flex flex-wrap items-center gap-1.5 mb-1 min-h-8">
              {isOverview && <button type="button" aria-label="返回站台线路" title="返回站台线路"
                onClick={() => setOverview(null)}
                className="workspace-control grid size-8 shrink-0 place-items-center rounded-full bg-m3-surface-container text-m3-primary">
                <ChevronLeft size={16} aria-hidden="true" />
              </button>}
              <h3 className="min-w-0 break-words text-lg font-bold leading-snug text-m3-on-surface">
                {canShowOverview && !isOverview ? <button type="button" onClick={() => setOverview(selectionPos)}
                  aria-label={`查看${title}的所有线路`} title="查看此站所有线路"
                  className="workspace-control inline-flex max-w-full items-center gap-1 text-m3-primary hover:underline">
                  <span className="text-left break-words">{title}</span><ChevronRight size={14} className="shrink-0" aria-hidden="true" />
                </button> : title}
              </h3>
              {cardLineGroups.length > 0 && (
                <div className="shrink-0 rounded-full border border-m3-outline-variant/20 bg-m3-primary-container px-2.5 py-0.5 text-[11px] font-extrabold text-m3-on-primary-container">
                  {cardLineGroups.length} {t('lines')}
                </div>
              )}
              {selectedStop && (selectedStop.terminal || isTerminalStation(selectedStop)) && (
                <div className="bg-amber-500/15 text-amber-800 border border-amber-500/30 px-2 py-0.5 rounded-full text-[11px]/none font-black tracking-wider shrink-0 select-none flex items-center gap-1">
                  <Flag className="w-2.5 h-2.5 fill-current" />
                  <span>终点站</span>
                </div>
              )}
            </div>
            <div className="flex items-center justify-between gap-2">
              {(selectedStop?.address || selectedSegmentAddress) && (
                <p
                  title={selectedStop?.address || selectedSegmentAddress || undefined}
                  className={`text-xs font-medium text-slate-500 truncate ${selectedStop ? 'max-w-[65%]' : 'max-w-full'}`}
                >
                  {selectedStop?.address || selectedSegmentAddress}
                </p>
              )}
              {selectionPos && !selectedStop?.address && !selectedSegmentAddress && (
                <button
                  type="button"
                  className="workspace-control shrink-0 text-[11px] font-semibold text-m3-primary disabled:opacity-50"
                  disabled={addressLookup?.point === selectionPos && addressLookup.status === 'loading'}
                  onClick={lookupSelectionLocation}
                >
                  {addressLookup?.point !== selectionPos ? '查询地址' : addressLookup.status === 'loading' ? '正在查询地址…' : '查询失败，重试'}
                </button>
              )}
              {selectedStop && (selectedStop.location || selectionPos) && selectedStop.isBusStop !== false && (
                <button
                  type="button"
                  onClick={() => {
                    const location = selectedStop.location ? getLatLng(selectedStop.location) : selectionPos;
                    if (!location) return;
                    clearPriorityCoverage();
                    setConnectivityToast(null);
                    setStationConnectivityCard({
                      stop: { name: selectedStop.name, city: selectedStop.city || currentCity, location },
                      depth: 0,
                    });
                  }}
                  className="text-xs font-bold text-m3-primary hover:bg-m3-primary-container hover:text-m3-on-primary-container bg-m3-surface-container-high px-3 py-1 rounded-full border border-m3-outline-variant/30 shadow-xs transition-colors shrink-0 cursor-pointer"
                >
                  {t('connectivity')}
                </button>
              )}
            </div>
            {selectedStop?.segmentName && (
              <div className="mt-2 text-[11px] md:text-[12px] font-bold text-slate-700 bg-m3-primary-container/30 border border-m3-outline-variant/30 px-3 py-1.5 rounded-xl flex items-center justify-center truncate select-none">
                {selectedStop.segmentName}
              </div>
            )}
          </div>

          {stationEditNotice && selectedStop && <p role="status" className="mb-2 text-xs text-m3-primary">{stationEditNotice}</p>}
          <div ref={scrollRef} key={isOverview ? 'station' : 'selection'} className="custom-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain pr-1">
            {sections.map(({ key, selected, heading, groups, framed }) => (
              <section key={key} ref={node => {
                if (node) sectionRefs.current.set(key, node);
                else sectionRefs.current.delete(key);
              }} aria-label={heading}
                title={framed ? '切换到该站台' : undefined}
                onClick={framed ? () => onSelectPlatform(key) : undefined}
                className={`space-y-2 ${framed
                  ? `cursor-pointer rounded-2xl border p-2.5 transition ${selected
                    ? 'border-m3-primary/35 bg-m3-primary-container/25'
                    : 'border-m3-outline-variant bg-m3-surface-container/50 hover:border-m3-primary/35 hover:bg-m3-primary-container/15'}`
                  : ''}`}>
                {heading && <h4 className={`px-1 py-0.5 text-xs font-extrabold ${selected ? 'text-m3-primary' : 'text-m3-secondary'}`}>{heading}</h4>}
                {framed && !groups.length && <p className="px-1 text-xs text-m3-secondary">暂无线路</p>}
                {groups.map(group => (
                  <section key={group.key} onClick={event => event.stopPropagation()}
                    className="route-family-group overflow-hidden rounded-xl border bg-m3-surface">
                    <button type="button"
                      className="workspace-control flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left route-family-group-heading"
                      onClick={() => {
                        const city = group.city;
                        preloadMapDirections(city, group.name);
                        const local = group.directions.map(({ route, saved, info, line }) => ({
                          city, id: route?.id || saved?.id || '', name: line, startStop: info.start === '-' ? undefined : info.start,
                          endStop: info.end === '-' ? undefined : info.end, stime: route?.stime || saved?.stime,
                          etime: route?.etime || saved?.etime, fixedSchedule: route?.fixedSchedule || Boolean(saved?.departures?.length || saved?.serviceCalendar?.mode === 'fixed'),
                          datedSchedule: route?.datedSchedule || Boolean(saved?.serviceCalendar), suspended: saved?.suspended,
                        }));
                        setRouteFamily({ city, name: group.name, local });
                      }}>
                      <span className="min-w-0 flex-1 break-words text-sm font-bold">{group.name}</span>
                      <ChevronRight size={14} aria-hidden="true" className="shrink-0 text-m3-secondary" />
                    </button>
                    <ul className="divide-y divide-m3-outline-variant/35 border-t border-m3-outline-variant/35 px-2">
                      {group.directions.map(({ key, line, info, route, saved }) => {
                        const schedule = (route && (route.stime || route.etime || route.fixedSchedule || route.datedSchedule) ? route : undefined)
                          || saved || (route?.id ? route : fetchedLinesCache.current.get(line) || route);
                        const isUserSub = saved?.isUserSubmitted || fetchedLinesCache.current.get(line)?.isUserSubmitted
                          || approvedUserLines.some(userLine => userLine.name === line);
                        const routeCity = saved?.city || route?.city || group.city || (selectedStop?.key?.startsWith('tile:') ? selectedStop.city : currentCity);
                        return <li key={key}>
                          <button type="button" className={`workspace-control flex min-h-12 w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-m3-surface-container-high`}
                            onMouseEnter={() => onHoverRoute?.({ city: routeCity, id: route?.id || saved?.id, name: line, line: saved })}
                            onMouseLeave={() => onLeaveRoute?.()}
                            onFocus={() => onHoverRoute?.({ city: routeCity, id: route?.id || saved?.id, name: line, line: saved })}
                            onBlur={() => onLeaveRoute?.()}
                            onClick={() => {
                              onLeaveRoute?.();
                              if (saved) {
                                selectBuslineSearchResult({ type: 'busline', name: line, city: saved.city, line: saved });
                                return;
                              }
                              void handleManualSearch({ name: line, type: 'busline', routeId: route?.id,
                                sourceCity: route?.city || (selectedStop?.key?.startsWith('tile:') ? selectedStop.city : undefined) });
                            }}>
                            <div className="min-w-0 flex-1">
                              <p className="break-words text-[13px] leading-5 font-medium text-m3-on-surface">{info.start === '-' ? t('noDirection') : `${info.start} → ${info.end}`}</p>
                              {isUserSub && <p className="mt-0.5 text-[11px] font-semibold text-m3-tertiary">用户添加</p>}
                            </div>
                            <div className="shrink-0"><OperatingHours compact first={schedule?.stime} last={schedule?.etime} description={schedule?.scheduleDescription} fixedSchedule={schedule && 'fixedSchedule' in schedule ? schedule.fixedSchedule : undefined} departures={schedule && 'departures' in schedule ? schedule.departures : undefined}
                              datedSchedule={schedule && 'datedSchedule' in schedule ? schedule.datedSchedule : undefined}
                              serviceCalendar={schedule && 'serviceCalendar' in schedule ? schedule.serviceCalendar : undefined} /></div>
                          </button>
                        </li>;
                      })}
                    </ul>
                  </section>
                ))}
              </section>
            ))}
          </div>
        </div>
      </motion.div>
    )}
  </AnimatePresence>;
}
