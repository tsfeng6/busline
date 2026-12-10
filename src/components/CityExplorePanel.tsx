import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronDown,
  ChevronRight,
  Clock,
  Compass,
  Eye,
  EyeOff,
  History,
  Layers,
  Loader2,
  MapPin,
  Pause,
  Play,
  Route,
  Search,
  X,
} from 'lucide-react';
import type { BusLine } from '../types';
import { ContributorAvatar, type PublicContributor } from './ContributorProfileDialog';
import { routeEditRequest } from '../utils/routeEditClient';
import { formatTimelineMinute } from '../utils/timeline';
import {
  leafGroupIds,
  shortCityName,
  type ExploreChangeRecord,
  type ExploreRouteEntry,
  type ExploreRouteGroup,
} from '../utils/cityExplore';

export type ExploreViewMode = 'overview' | 'routes' | 'timeline';

interface CityExplorePanelProps {
  city: string;
  loading: boolean;
  error: string;
  capturedAt?: string;
  groups: ExploreRouteGroup[];
  totalRoutes: number;
  totalDirections: number;
  totalStops: number;
  history: ExploreChangeRecord[];
  historyLoading: boolean;
  view: ExploreViewMode;
  onViewChange: (view: ExploreViewMode) => void;
  onClose: () => void;
  onOpenContributor: (id: string) => void;
  visibleGroupIds: Set<string>;
  onToggleGroupIds: (ids: string[]) => void;
  onSoloGroupIds: (ids: string[]) => void;
  onShowAllGroups: () => void;
  selectedLine: BusLine | null;
  onSelectLine: (line: BusLine | null) => void;
  minute: number;
  onMinuteChange: (minute: number) => void;
  playing: boolean;
  onTogglePlaying: () => void;
  activeTimelineDirections: number;
  scheduledTimelineDirections: number;
}

const TIMELINE_MARKS = [0, 180, 360, 540, 720, 900, 1080, 1260, 1439];
const QUICK_SLOTS = [
  { label: '早高峰', minute: 450 },
  { label: '午间', minute: 720 },
  { label: '晚高峰', minute: 1080 },
  { label: '深夜', minute: 1410 },
];

function formatShortDate(timestamp: number): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '';
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${m}-${d}`;
}

function filterRoutes(routes: ExploreRouteEntry[], q: string): ExploreRouteEntry[] {
  return routes.filter(
    r => r.baseName.toLowerCase().includes(q) || r.directions.some(d => d.name.toLowerCase().includes(q)),
  );
}

function CityContributors({ city, onOpen }: { city: string; onOpen: (id: string) => void }) {
  const [people, setPeople] = useState<PublicContributor[]>([]);
  const [offset, setOffset] = useState(0);
  const [next, setNext] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    const query = new URLSearchParams({ city, offset: String(offset) });
    routeEditRequest<{ contributors: PublicContributor[]; next: number | null }>('/public-contributors?' + query, undefined, controller.signal)
      .then(result => {
        if (controller.signal.aborted) return;
        setPeople(previous => offset ? [...previous, ...result.contributors.filter(person => !previous.some(saved => saved.id === person.id))]
          : result.contributors);
        setNext(result.next);
      })
      .catch(() => { if (!controller.signal.aborted) setError('暂时无法读取贡献者。'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [city, offset, retry]);

  if (!people.length && !loading && !error) return null;
  return <div aria-label="贡献者（排名不分先后）" className="mb-4 space-y-2 border-b border-m3-outline-variant/55 pb-3">
    {!!people.length && <ul className="flex flex-wrap gap-2">
      {people.map(person => <li key={person.id}>
        <button type="button" onClick={() => onOpen(person.id)}
          title={[person.name, person.roles?.includes('author') ? '线路贡献' : '', person.roles?.includes('reviewer') ? '审核贡献' : ''].filter(Boolean).join(' · ')}
          aria-label={'查看 ' + person.name + ' 的个人主页'}
          className="workspace-control block rounded-full ring-1 ring-m3-outline-variant hover:ring-2 hover:ring-m3-primary">
          <ContributorAvatar person={person} className="h-8 w-8" />
        </button>
      </li>)}
    </ul>}
    {loading && <p role="status" className="text-xs text-m3-secondary">正在加载贡献者…</p>}
    {error && <button type="button" className="text-xs font-semibold text-m3-primary" onClick={() => setRetry(value => value + 1)}>
      {error} 重试
    </button>}
    {next !== null && !loading && !error && <button type="button" className="text-xs font-semibold text-m3-primary" onClick={() => setOffset(next)}>
      更多贡献者
    </button>}
  </div>;
}

export function CityExplorePanel({
  city,
  loading,
  error,
  capturedAt,
  groups,
  totalRoutes,
  totalDirections,
  totalStops,
  history,
  historyLoading,
  view,
  onViewChange,
  onClose,
  onOpenContributor,
  visibleGroupIds,
  onToggleGroupIds,
  onSoloGroupIds,
  onShowAllGroups,
  selectedLine,
  onSelectLine,
  minute,
  onMinuteChange,
  playing,
  onTogglePlaying,
  activeTimelineDirections,
  scheduledTimelineDirections,
}: CityExplorePanelProps) {
  const [expandedGroupId, setExpandedGroupId] = useState<string | null>(null);
  const [expandedSubgroupId, setExpandedSubgroupId] = useState<string | null>(null);
  const [routeFilter, setRouteFilter] = useState('');
  const trackRef = useRef<HTMLDivElement>(null);
  const hTrackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef<'vertical' | 'horizontal' | null>(null);

  const shortName = shortCityName(city);
  const displayHistory = history.slice(0, 5);
  const allLeafIds = useMemo(() => leafGroupIds(groups), [groups]);
  const allVisible = allLeafIds.length > 0 && allLeafIds.every(id => visibleGroupIds.has(id));

  const filteredGroups = useMemo(() => {
    const q = routeFilter.trim().toLowerCase();
    if (!q) return groups;
    const out: ExploreRouteGroup[] = [];
    for (const group of groups) {
      if (group.label.toLowerCase().includes(q)) {
        out.push(group);
        continue;
      }
      if (group.subgroups?.length) {
        const subs = group.subgroups
          .map(sub => {
            if (sub.label.toLowerCase().includes(q)) return sub;
            const routes = filterRoutes(sub.routes, q);
            return routes.length ? { ...sub, routes } : null;
          })
          .filter((s): s is ExploreRouteGroup => s !== null);
        if (subs.length) {
          out.push({
            ...group,
            subgroups: subs,
            routes: subs.flatMap(s => s.routes),
          });
        }
      } else {
        const routes = filterRoutes(group.routes, q);
        if (routes.length) out.push({ ...group, routes });
      }
    }
    return out;
  }, [groups, routeFilter]);

  const updateMinuteFromClientY = (clientY: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.height <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    onMinuteChange(Math.round(ratio * 1439));
  };

  const updateMinuteFromClientX = (clientX: number) => {
    const rect = hTrackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    onMinuteChange(Math.round(ratio * 1439));
  };

  const handleTrackPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = 'vertical';
    event.currentTarget.setPointerCapture(event.pointerId);
    updateMinuteFromClientY(event.clientY);
  };

  const handleTrackPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (draggingRef.current !== 'vertical') return;
    updateMinuteFromClientY(event.clientY);
  };

  const handleHTrackPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = 'horizontal';
    event.currentTarget.setPointerCapture(event.pointerId);
    updateMinuteFromClientX(event.clientX);
  };

  const handleHTrackPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (draggingRef.current !== 'horizontal') return;
    updateMinuteFromClientX(event.clientX);
  };

  const handleTrackPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = null;
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch {}
  };

  const progressPct = Math.max(0, Math.min(100, (minute / 1439) * 100));

  const renderRouteList = (routes: ExploreRouteEntry[], dotColor: string) => (
    <ul className="max-h-56 space-y-1 overflow-y-auto custom-scrollbar pr-0.5">
      {routes.map(route => (
        <li key={route.baseName}>
          {route.directions.map(dir => {
            const active = selectedLine?.id === dir.id && selectedLine?.name === dir.name;
            const dirLabel = dir.name.includes('(') || dir.name.includes('（')
              ? dir.name.slice(dir.name.search(/[（(]/))
              : '';
            return (
              <button
                key={`${dir.id}-${dir.name}`}
                type="button"
                onClick={() => onSelectLine(active ? null : dir)}
                className={`workspace-control flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs ${
                  active
                    ? 'bg-m3-primary text-white font-bold shadow-xs'
                    : 'text-m3-on-surface hover:bg-m3-primary-container/60'
                }`}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: active ? '#ffffff' : dotColor }}
                  />
                  <span className="shrink-0 font-bold">{route.baseName}</span>
                  {dirLabel && (
                    <span className={`truncate text-[10px] ${active ? 'text-white/85' : 'text-m3-secondary'}`}>
                      {dirLabel}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </li>
      ))}
    </ul>
  );

  return (
    <motion.aside
      aria-label={`探索${shortName}线路`}
      initial={{ opacity: 0, x: -24 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -24 }}
      transition={{ type: 'spring', damping: 28, stiffness: 280 }}
      className={`fixed inset-x-3 bottom-3 top-auto z-40 flex flex-col gap-2.5 overflow-hidden md:inset-y-3.5 md:left-3.5 md:right-auto md:h-auto md:max-h-none md:w-[356px] ${
        view === 'timeline' ? 'max-h-[42dvh]' : 'h-[56dvh]'
      }`}
    >
      {/* A 处：城市名称 */}
      <header className="flex shrink-0 items-center justify-between gap-2 rounded-2xl border border-m3-outline-variant/80 bg-m3-surface px-3 py-2.5 shadow-[0_6px_20px_-8px_rgba(22,39,67,0.14)]">
        <h1 className="min-w-0 truncate px-1 text-xl font-black tracking-tight text-m3-on-surface">{shortName}</h1>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭"
          title="关闭"
          className="workspace-control grid h-8 w-8 shrink-0 place-items-center rounded-full text-m3-secondary hover:bg-m3-surface-container hover:text-m3-on-surface"
        >
          <X size={16} />
        </button>
      </header>

      {view !== 'overview' && <div className="flex shrink-0 items-center justify-between px-1">
        <span className="text-xs font-bold text-m3-secondary">{view === 'routes' ? '探索线路' : '时间轴'}</span>
        <button type="button" onClick={() => { onSelectLine(null); onViewChange('overview'); }}
          className="workspace-control rounded-lg bg-m3-surface-container px-2 py-1 text-xs font-bold text-m3-primary">城市概览</button>
      </div>}
      {/* 主体内容区 */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <AnimatePresence mode="wait" initial={false}>
          {view === 'overview' && (
            <motion.div
              key="overview"
              initial={{ opacity: 0, x: -12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -12 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="custom-scrollbar flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto overscroll-contain touch-pan-y pr-0.5 pb-1"
            >
              {/* B 处：城市线路情况 */}
              <section
                aria-label="城市线路情况"
                className="rounded-2xl border border-m3-outline-variant/75 bg-m3-surface/96 p-4 shadow-[0_6px_20px_-8px_rgba(22,39,67,0.10)]"
              >
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-xs font-bold text-m3-secondary">线路概况</span>
                  {loading && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-m3-primary">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      加载中
                    </span>
                  )}
                </div>
                {error ? (
                  <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">{error}</p>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-xl border border-m3-outline-variant/50 bg-m3-surface-container/65 p-3">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold text-m3-secondary">
                        <Route className="h-3.5 w-3.5 text-m3-primary" />
                        线路
                      </div>
                      <div className="mt-1.5 flex items-baseline gap-1">
                        <strong className="text-2xl font-black tabular-nums tracking-tight text-m3-primary">
                          {loading ? '—' : totalRoutes.toLocaleString()}
                        </strong>
                        <span className="text-[11px] font-semibold text-m3-secondary">条</span>
                      </div>
                      <p className="mt-0.5 text-[10px] font-medium text-m3-secondary/80 tabular-nums">
                        {loading ? '—' : `${totalDirections.toLocaleString()} 方向`}
                      </p>
                    </div>
                    <div className="rounded-xl border border-m3-outline-variant/50 bg-m3-surface-container/65 p-3">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold text-m3-secondary">
                        <MapPin className="h-3.5 w-3.5 text-m3-primary" />
                        站点
                      </div>
                      <div className="mt-1.5 flex items-baseline gap-1">
                        <strong className="text-2xl font-black tabular-nums tracking-tight text-m3-on-surface">
                          {loading ? '—' : totalStops.toLocaleString()}
                        </strong>
                        <span className="text-[11px] font-semibold text-m3-secondary">个</span>
                      </div>
                    </div>
                  </div>
                )}
              </section>

              <button
                type="button"
                disabled={loading || totalDirections === 0}
                onClick={() => onViewChange('routes')}
                className="workspace-control group flex shrink-0 items-center justify-between gap-3 rounded-2xl border border-m3-primary/35 bg-m3-primary px-4 py-3 text-left text-white shadow-[0_8px_20px_-8px_rgba(52,109,179,0.55)] hover:bg-[#285489] disabled:opacity-50"
              >
                <div className="flex items-center gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/15">
                    <Layers size={18} />
                  </span>
                  <span className="text-sm font-black tracking-tight">探索线路</span>
                </div>
                <ChevronRight size={18} className="shrink-0 transition-transform group-hover:translate-x-0.5" />
              </button>

              <button
                type="button"
                disabled={loading || totalDirections === 0}
                onClick={() => onViewChange('timeline')}
                className="workspace-control group flex shrink-0 items-center justify-between gap-3 rounded-2xl border border-m3-outline-variant/80 bg-m3-surface/96 px-4 py-3 text-left text-m3-on-surface shadow-[0_6px_18px_-8px_rgba(22,39,67,0.12)] hover:border-m3-primary/50 hover:bg-m3-primary-container/45 disabled:opacity-50"
              >
                <div className="flex items-center gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-m3-primary-container text-m3-primary">
                    <Clock size={18} />
                  </span>
                  <span className="text-sm font-black tracking-tight">时间轴</span>
                </div>
                <ChevronRight size={18} className="shrink-0 text-m3-secondary transition-transform group-hover:translate-x-0.5 group-hover:text-m3-primary" />
              </button>
              <section
                aria-label="贡献人员名单及更动"
                className="flex-1 rounded-2xl border border-m3-outline-variant/75 bg-m3-surface/96 p-4 shadow-[0_6px_20px_-8px_rgba(22,39,67,0.10)]"
              >
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="flex items-center gap-1.5 text-xs font-bold text-m3-secondary">
                    <History className="h-3.5 w-3.5 text-m3-primary" />
                    贡献人员名单及更动
                  </h2>
                  {displayHistory.length > 0 && (
                    <span className="text-[10px] font-semibold text-m3-secondary/80">
                      最近 {displayHistory.length} 次
                    </span>
                  )}
                </div>

                <CityContributors key={city} city={city} onOpen={onOpenContributor} />
                {historyLoading ? (
                  <div className="flex items-center justify-center py-6 text-xs text-m3-secondary">
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin text-m3-primary" />
                    加载中
                  </div>
                ) : displayHistory.length > 0 ? (
                  <div className="relative py-1">
                    <div className="pointer-events-none absolute bottom-2 left-1/2 top-2 w-0.5 -translate-x-1/2 rounded-full bg-m3-outline-variant/80" />
                    <ol className="space-y-3">
                      {displayHistory.map((item, idx) => {
                        const isLeft = idx % 2 === 0;
                        return (
                          <li key={item.id} className="relative grid grid-cols-[1fr_18px_1fr] items-center">
                            {isLeft ? (
                              <div className="pr-1.5 text-right">
                                <div className="inline-block w-full rounded-xl border border-m3-outline-variant/60 bg-m3-surface-container/70 px-2.5 py-1.5 text-left shadow-[0_1px_2px_rgba(22,39,67,0.04)]">
                                  <div className="flex items-center justify-between gap-1 text-[10px] font-bold text-m3-primary tabular-nums">
                                    <span>{formatShortDate(item.updated)}</span>
                                    <span>{item.count} 方向</span>
                                  </div>
                                  <p className="mt-0.5 line-clamp-2 text-[11px] font-semibold leading-snug text-m3-on-surface">
                                    {item.summary}
                                  </p>
                                </div>
                              </div>
                            ) : (
                              <div />
                            )}
                            <div className="relative flex items-center justify-center">
                              <span
                                className={`absolute top-1/2 h-0.5 w-2 -translate-y-1/2 bg-m3-primary/45 ${isLeft ? 'right-1/2' : 'left-1/2'}`}
                                aria-hidden="true"
                              />
                              <span className="relative z-10 h-2.5 w-2.5 rounded-full border-2 border-m3-surface bg-m3-primary shadow-xs" />
                            </div>
                            {!isLeft ? (
                              <div className="pl-1.5">
                                <div className="inline-block w-full rounded-xl border border-m3-outline-variant/60 bg-m3-surface-container/70 px-2.5 py-1.5 text-left shadow-[0_1px_2px_rgba(22,39,67,0.04)]">
                                  <div className="flex items-center justify-between gap-1 text-[10px] font-bold text-m3-primary tabular-nums">
                                    <span>{formatShortDate(item.updated)}</span>
                                    <span>{item.count} 方向</span>
                                  </div>
                                  <p className="mt-0.5 line-clamp-2 text-[11px] font-semibold leading-snug text-m3-on-surface">
                                    {item.summary}
                                  </p>
                                </div>
                              </div>
                            ) : (
                              <div />
                            )}
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                ) : (
                  <div className="relative py-2">
                    <div className="pointer-events-none absolute bottom-2 left-1/2 top-2 w-0.5 -translate-x-1/2 rounded-full bg-m3-outline-variant/60" />
                    <div className="relative grid grid-cols-[1fr_18px_1fr] items-center">
                      <div className="pr-1.5">
                        <div className="rounded-xl border border-m3-outline-variant/60 bg-m3-surface-container/60 px-2.5 py-2">
                          <span className="text-[10px] font-bold text-m3-primary tabular-nums">
                            {capturedAt ? formatShortDate(Date.parse(capturedAt)) : '当前版本'}
                          </span>
                          <p className="mt-0.5 text-[11px] font-semibold text-m3-on-surface">当前快照</p>
                        </div>
                      </div>
                      <div className="flex justify-center">
                        <span className="relative z-10 h-2.5 w-2.5 rounded-full border-2 border-m3-surface bg-m3-primary" />
                      </div>
                      <div className="pl-1.5">
                        <p className="text-[11px] text-m3-secondary">暂无已发布的更动</p>
                      </div>
                    </div>
                  </div>
                )}
              </section>

            </motion.div>
          )}

          {view === 'routes' && (
            <motion.div
              key="routes"
              initial={{ opacity: 0, x: 14 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 14 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-m3-outline-variant/80 bg-m3-surface/96 shadow-[0_6px_20px_-8px_rgba(22,39,67,0.12)]"
            >
              {/* 搜索与操作 */}
              <div className="shrink-0 space-y-2 border-b border-m3-outline-variant/50 p-3">
                <div className="relative flex items-center">
                  <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-m3-secondary" />
                  <input
                    type="text"
                    value={routeFilter}
                    onChange={e => setRouteFilter(e.target.value)}
                    placeholder="搜索线路或分类"
                    className="w-full rounded-xl border border-m3-outline-variant/75 bg-white/90 py-1.5 pl-8 pr-8 text-xs font-medium text-m3-on-surface outline-none focus:border-m3-primary focus:ring-2 focus:ring-m3-primary/15"
                  />
                  {routeFilter && (
                    <button
                      type="button"
                      aria-label="清空"
                      onClick={() => setRouteFilter('')}
                      className="absolute right-2 rounded-full p-1 text-m3-secondary hover:bg-m3-surface-container"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-m3-secondary">
                    {groups.length} 类 · {totalRoutes} 条
                  </span>
                  <div className="flex items-center gap-1.5">
                    {selectedLine && (
                      <button
                        type="button"
                        onClick={() => onSelectLine(null)}
                        className="rounded-full bg-m3-primary-container px-2 py-0.5 font-bold text-m3-primary hover:bg-[#c8dffd]"
                      >
                        取消选中
                      </button>
                    )}
                    {!allVisible && (
                      <button
                        type="button"
                        onClick={onShowAllGroups}
                        className="rounded-full bg-m3-surface-container px-2 py-0.5 font-bold text-m3-primary hover:bg-m3-primary-container"
                      >
                        全部显示
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* 分类手风琴列表 */}
              <div className="custom-scrollbar min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2.5">
                {filteredGroups.map(group => {
                      const groupLeafIds = group.subgroups?.length ? group.subgroups.map(s => s.id) : [group.id];
                      const visibleCount = groupLeafIds.filter(id => visibleGroupIds.has(id)).length;
                      const visible = visibleCount > 0;
                      const isSolo = visibleCount === groupLeafIds.length && visibleGroupIds.size === groupLeafIds.length;
                      const isOpen = expandedGroupId === group.id || Boolean(routeFilter.trim());
                      const isRegularMajor = group.label === '常规线';
                      const isRegionalMajor = group.label === '区域线路';
                      const isMajor = isRegularMajor || isRegionalMajor;

                      return (
                        <div
                          key={group.id}
                          className={`overflow-hidden transition-all ${
                            isMajor
                              ? `rounded-2xl border ${
                                  isRegularMajor
                                    ? 'border-m3-primary/35 bg-m3-primary shadow-[0_8px_18px_-8px_rgba(52,109,179,0.52)]'
                                    : 'border-[#0F766E]/35 bg-[#0F766E] shadow-[0_8px_18px_-8px_rgba(15,118,110,0.48)]'
                                } ${visible ? '' : 'opacity-55'}`
                              : `rounded-xl border ${
                                  visible
                                    ? 'border-m3-outline-variant/65 bg-m3-surface-container/45'
                                    : 'border-m3-outline-variant/35 bg-m3-surface-container/20 opacity-65'
                                }`
                          }`}
                        >
                          <div className={`flex items-center ${isMajor ? 'gap-2.5 px-3 py-2.5 text-white' : 'gap-1.5 px-2.5 py-2'}`}>
                            {isMajor ? (
                              <button
                                type="button"
                                onClick={() => onToggleGroupIds(groupLeafIds)}
                                aria-label={visible ? `隐藏${group.label}` : `显示${group.label}`}
                                title={visible ? `点击隐藏${group.label}` : `点击显示${group.label}`}
                                className={`workspace-control grid h-8 w-8 shrink-0 place-items-center rounded-xl transition ${
                                  visible ? 'bg-white/18 text-white hover:bg-white/25' : 'bg-white/10 text-white/60 hover:bg-white/20'
                                }`}
                              >
                                {isRegularMajor ? <Route size={16} /> : <MapPin size={16} />}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onToggleGroupIds(groupLeafIds)}
                                aria-label={visible ? `隐藏${group.label}` : `显示${group.label}`}
                                className="workspace-control flex h-6 w-6 shrink-0 items-center justify-center rounded-lg hover:bg-m3-surface"
                              >
                                <span
                                  className="h-3 w-3 rounded-full"
                                  style={{
                                    backgroundColor: visible ? group.color : 'transparent',
                                    border: `2px solid ${group.color}`,
                                  }}
                                />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setExpandedGroupId(prev => (prev === group.id ? null : group.id))}
                              className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                            >
                              <span className={isMajor ? 'truncate text-[13px] font-black tracking-tight text-white' : 'truncate text-xs font-extrabold text-m3-on-surface'}>
                                {group.label}
                              </span>
                              <span className={`flex shrink-0 items-center gap-1 font-bold tabular-nums ${isMajor ? 'text-xs text-white/90' : 'text-[11px] text-m3-secondary'}`}>
                                {group.routes.length} 条
                                {isOpen ? <ChevronDown size={isMajor ? 16 : 14} /> : <ChevronRight size={isMajor ? 16 : 14} />}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onSoloGroupIds(groupLeafIds)}
                              aria-label={`仅看${group.label}`}
                              title="仅看"
                              className={
                                isMajor
                                  ? 'workspace-control grid h-7 w-7 shrink-0 place-items-center rounded-lg text-white/80 hover:bg-white/15 hover:text-white'
                                  : 'workspace-control grid h-6 w-6 shrink-0 place-items-center rounded-lg text-m3-secondary hover:bg-m3-primary-container hover:text-m3-primary'
                              }
                            >
                              {isSolo ? <Eye size={isMajor ? 14 : 13} /> : <EyeOff size={isMajor ? 14 : 13} />}
                            </button>
                          </div>

                          {isOpen && (
                            <div className={isMajor ? 'border-t border-white/15 bg-m3-surface px-2 py-1.5 text-m3-on-surface' : 'border-t border-m3-outline-variant/40 bg-m3-surface/85 px-2 py-1.5'}>
                              {group.subgroups?.length ? (
                                <div className="space-y-1">
                                  {group.subgroups.map(sub => {
                                    const subVisible = visibleGroupIds.has(sub.id);
                                    const subSolo = subVisible && visibleGroupIds.size === 1;
                                    const subOpen = expandedSubgroupId === sub.id || Boolean(routeFilter.trim());
                                    return (
                                      <div
                                        key={sub.id}
                                        className={`overflow-hidden rounded-lg border ${
                                          subVisible
                                            ? 'border-m3-outline-variant/55 bg-m3-surface-container/40'
                                            : 'border-m3-outline-variant/30 bg-m3-surface-container/15 opacity-60'
                                        }`}
                                      >
                                        <div className="flex items-center gap-1.5 px-2 py-1.5">
                                          <button
                                            type="button"
                                            onClick={() => onToggleGroupIds([sub.id])}
                                            aria-label={subVisible ? `隐藏${sub.label}` : `显示${sub.label}`}
                                            className="workspace-control flex h-5 w-5 shrink-0 items-center justify-center rounded hover:bg-m3-surface"
                                          >
                                            <span
                                              className="h-2.5 w-2.5 rounded-full"
                                              style={{
                                                backgroundColor: subVisible ? sub.color : 'transparent',
                                                border: `2px solid ${sub.color}`,
                                              }}
                                            />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => setExpandedSubgroupId(prev => (prev === sub.id ? null : sub.id))}
                                            className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                                          >
                                            <span className="truncate text-xs font-bold tabular-nums text-m3-on-surface">{sub.label}</span>
                                            <span className="flex shrink-0 items-center gap-1 text-[11px] font-semibold tabular-nums text-m3-secondary">
                                              {sub.routes.length} 条
                                              {subOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                                            </span>
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => onSoloGroupIds([sub.id])}
                                            aria-label={`仅看${sub.label}`}
                                            title="仅看"
                                            className="workspace-control grid h-5 w-5 shrink-0 place-items-center rounded text-m3-secondary hover:bg-m3-primary-container hover:text-m3-primary"
                                          >
                                            {subSolo ? <Eye size={12} /> : <EyeOff size={12} />}
                                          </button>
                                        </div>
                                        {subOpen && (
                                          <div className="border-t border-m3-outline-variant/35 bg-m3-surface px-1.5 py-1">
                                            {renderRouteList(sub.routes, sub.color)}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              ) : (
                                renderRouteList(group.routes, group.color)
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                {filteredGroups.length === 0 && (
                  <p className="py-8 text-center text-xs text-m3-secondary">暂无匹配线路</p>
                )}
              </div>
            </motion.div>
          )}

          {view === 'timeline' && (() => {
            const timelineUnsupported = !loading && scheduledTimelineDirections === 0;
            return (
            <motion.div
              key="timeline"
              initial={{ opacity: 0, x: 14 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 14 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-m3-outline-variant/80 bg-m3-surface/96 p-3.5 md:p-4 shadow-[0_6px_20px_-8px_rgba(22,39,67,0.12)]"
            >
              {timelineUnsupported && (
                <div role="status" className="mb-3 flex shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-100 px-3 py-2.5 text-xs font-bold text-slate-600">
                  <Clock size={14} className="shrink-0 text-slate-500" />
                  <span>该城市暂不支持时间轴</span>
                </div>
              )}

              <div className={timelineUnsupported ? 'flex flex-1 flex-col overflow-hidden opacity-45 grayscale pointer-events-none select-none' : 'flex flex-1 flex-col overflow-hidden'}>
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-m3-outline-variant/50 pb-2.5 md:pb-3">
                <div>
                  <div className="text-2xl md:text-3xl font-black tabular-nums tracking-tight text-m3-primary">
                    {formatTimelineMinute(minute)}
                  </div>
                  <p className="mt-0.5 text-[11px] font-semibold text-m3-secondary tabular-nums">
                    运营中 <strong className="text-m3-on-surface">{activeTimelineDirections}</strong> / {scheduledTimelineDirections}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={timelineUnsupported}
                  onClick={onTogglePlaying}
                  aria-label={playing ? '暂停' : '播放'}
                  className="workspace-control inline-flex items-center gap-1.5 rounded-full bg-m3-primary px-4 py-2 text-xs font-bold text-white shadow-[0_6px_14px_-6px_rgba(52,109,179,0.5)] hover:bg-[#285489] disabled:opacity-50"
                >
                  {playing ? <><Pause size={14} />暂停</> : <><Play size={14} />播放</>}
                </button>
              </div>

              <div className="mt-2.5 md:mt-3 flex shrink-0 gap-1.5">
                {QUICK_SLOTS.map(slot => (
                  <button
                    key={slot.label}
                    type="button"
                    disabled={timelineUnsupported}
                    onClick={() => onMinuteChange(slot.minute)}
                    className={`workspace-control flex-1 rounded-lg py-1.5 text-[11px] font-bold ${
                      Math.abs(minute - slot.minute) <= 15
                        ? 'bg-m3-primary-container text-m3-on-primary-container'
                        : 'bg-m3-surface-container/70 text-m3-secondary hover:bg-m3-surface-container'
                    }`}
                  >
                    {slot.label}
                  </button>
                ))}
              </div>

              {/* Mobile horizontal timeline */}
              <div className="mt-3 flex flex-col gap-2 px-1 py-1 select-none md:hidden">
                <div
                  ref={hTrackRef}
                  role="slider"
                  tabIndex={timelineUnsupported ? -1 : 0}
                  aria-disabled={timelineUnsupported}
                  aria-label="运营时间轴"
                  aria-orientation="horizontal"
                  aria-valuemin={0}
                  aria-valuemax={1439}
                  aria-valuenow={Math.round(minute)}
                  aria-valuetext={formatTimelineMinute(minute)}
                  onPointerDown={timelineUnsupported ? undefined : handleHTrackPointerDown}
                  onPointerMove={timelineUnsupported ? undefined : handleHTrackPointerMove}
                  onPointerUp={timelineUnsupported ? undefined : handleTrackPointerUp}
                  onPointerCancel={timelineUnsupported ? undefined : handleTrackPointerUp}
                  onKeyDown={e => {
                    if (timelineUnsupported) return;
                    if (e.key === 'ArrowRight') { e.preventDefault(); onMinuteChange(Math.min(1439, minute + 15)); }
                    else if (e.key === 'ArrowLeft') { e.preventDefault(); onMinuteChange(Math.max(0, minute - 15)); }
                  }}
                  className="relative h-9 w-full cursor-ew-resize touch-none"
                >
                  <div className="absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 rounded-full bg-m3-surface-container-highest" />
                  <div
                    className="absolute left-0 top-1/2 h-2 -translate-y-1/2 rounded-full bg-m3-primary/80"
                    style={{ width: `${progressPct}%` }}
                  />
                  {[0, 360, 720, 1080, 1439].map(mark => (
                    <span
                      key={mark}
                      className="pointer-events-none absolute top-1/2 h-3.5 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-m3-outline-variant"
                      style={{ left: `${(mark / 1439) * 100}%` }}
                    />
                  ))}
                  <div
                    className="pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2"
                    style={{ left: `${progressPct}%` }}
                  >
                    <div className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-m3-primary shadow-[0_4px_12px_rgba(52,109,179,0.45)]">
                      <span className="h-2 w-2 rounded-full bg-white" />
                    </div>
                  </div>
                </div>
                <div className="flex justify-between text-[10px] font-bold tabular-nums text-m3-secondary">
                  {[0, 360, 720, 1080, 1439].map(mark => (
                    <button
                      key={mark}
                      type="button"
                      disabled={timelineUnsupported}
                      onClick={() => onMinuteChange(mark)}
                      className="transition hover:text-m3-primary"
                    >
                      {mark === 1439 ? '24:00' : formatTimelineMinute(mark)}
                    </button>
                  ))}
                </div>
              </div>

              {/* Desktop vertical timeline */}
              <div className="mt-4 hidden min-h-[200px] flex-1 items-stretch justify-center gap-6 px-4 py-2 select-none md:flex">
                <div className="relative flex w-12 flex-col justify-between text-right text-[11px] font-bold tabular-nums text-m3-secondary">
                  {TIMELINE_MARKS.map(mark => (
                    <button
                      key={mark}
                      type="button"
                      disabled={timelineUnsupported}
                      onClick={() => onMinuteChange(mark)}
                      className="leading-none transition hover:text-m3-primary"
                    >
                      {mark === 1439 ? '24:00' : formatTimelineMinute(mark)}
                    </button>
                  ))}
                </div>

                <div
                  ref={trackRef}
                  role="slider"
                  tabIndex={timelineUnsupported ? -1 : 0}
                  aria-disabled={timelineUnsupported}
                  aria-label="运营时间轴"
                  aria-orientation="vertical"
                  aria-valuemin={0}
                  aria-valuemax={1439}
                  aria-valuenow={Math.round(minute)}
                  aria-valuetext={formatTimelineMinute(minute)}
                  onPointerDown={timelineUnsupported ? undefined : handleTrackPointerDown}
                  onPointerMove={timelineUnsupported ? undefined : handleTrackPointerMove}
                  onPointerUp={timelineUnsupported ? undefined : handleTrackPointerUp}
                  onPointerCancel={timelineUnsupported ? undefined : handleTrackPointerUp}
                  onKeyDown={e => {
                    if (timelineUnsupported) return;
                    if (e.key === 'ArrowDown') { e.preventDefault(); onMinuteChange(Math.min(1439, minute + 15)); }
                    else if (e.key === 'ArrowUp') { e.preventDefault(); onMinuteChange(Math.max(0, minute - 15)); }
                  }}
                  className="relative w-10 cursor-ns-resize touch-none"
                >
                  <div className="absolute bottom-0 left-1/2 top-0 w-2 -translate-x-1/2 rounded-full bg-m3-surface-container-highest" />
                  <div
                    className="absolute left-1/2 top-0 w-2 -translate-x-1/2 rounded-full bg-m3-primary/80"
                    style={{ height: `${progressPct}%` }}
                  />
                  {TIMELINE_MARKS.map(mark => (
                    <span
                      key={mark}
                      className="pointer-events-none absolute left-1/2 h-1 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-m3-outline-variant"
                      style={{ top: `${(mark / 1439) * 100}%` }}
                    />
                  ))}
                  <div
                    className="pointer-events-none absolute left-1/2 -translate-x-1/2 -translate-y-1/2"
                    style={{ top: `${progressPct}%` }}
                  >
                    <div className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-m3-primary shadow-[0_4px_12px_rgba(52,109,179,0.45)]">
                      <span className="h-2 w-2 rounded-full bg-white" />
                    </div>
                  </div>
                </div>

                <div className="relative hidden w-24 sm:block">
                  <div
                    className="pointer-events-none absolute left-0 -translate-y-1/2 rounded-xl border border-m3-primary/25 bg-m3-primary-container/90 px-2.5 py-1 text-xs font-extrabold tabular-nums text-m3-on-primary-container shadow-xs"
                    style={{ top: `${progressPct}%` }}
                  >
                    {formatTimelineMinute(minute)}
                  </div>
                </div>
              </div>
              </div>
            </motion.div>
            );
          })()}
        </AnimatePresence>
      </div>
    </motion.aside>
  );
}

export function CityExplorePill({ city, onEnter }: { city: string; onEnter: () => void }) {
  const shortName = shortCityName(city);
  if (!shortName) return null;
  return (
    <motion.div
      initial={{ opacity: 0, y: -32, scale: 0.92 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -28, scale: 0.94 }}
      transition={{ type: 'spring', damping: 24, stiffness: 320 }}
      className="pointer-events-none fixed inset-x-0 top-5 z-[55] flex justify-center px-4"
    >
      <button
        type="button"
        onClick={onEnter}
        className="workspace-control pointer-events-auto inline-flex h-[42px] items-center gap-2 rounded-full border border-m3-primary/30 bg-m3-surface/94 px-4 text-[13px] font-extrabold text-m3-primary shadow-[0_8px_24px_-6px_rgba(22,39,67,0.20),0_2px_6px_rgba(52,109,179,0.12)] backdrop-blur-xl hover:bg-m3-primary hover:text-white hover:shadow-[0_10px_28px_-6px_rgba(52,109,179,0.45)]"
      >
        <Compass className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="whitespace-nowrap">探索{shortName}线路</span>
      </button>
    </motion.div>
  );
}
