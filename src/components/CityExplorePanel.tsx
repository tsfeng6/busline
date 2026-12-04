import React, { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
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
import { formatTimelineMinute } from '../utils/timeline';
import { shortCityName, type ExploreChangeRecord, type ExploreRouteGroup } from '../utils/cityExplore';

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
  visibleGroupIds: Set<string>;
  onToggleGroup: (groupId: string) => void;
  onSoloGroup: (groupId: string) => void;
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
  visibleGroupIds,
  onToggleGroup,
  onSoloGroup,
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
  const [routeFilter, setRouteFilter] = useState('');
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const shortName = shortCityName(city);
  const displayHistory = history.slice(0, 5);
  const allVisible = groups.length > 0 && visibleGroupIds.size === groups.length;

  const filteredGroups = useMemo(() => {
    const q = routeFilter.trim().toLowerCase();
    if (!q) return groups;
    return groups
      .map(group => {
        const labelMatch = group.label.toLowerCase().includes(q);
        const routes = labelMatch
          ? group.routes
          : group.routes.filter(r =>
              r.baseName.toLowerCase().includes(q) ||
              r.directions.some(d => d.name.toLowerCase().includes(q)),
            );
        return routes.length ? { ...group, routes } : null;
      })
      .filter((g): g is ExploreRouteGroup => g !== null);
  }, [groups, routeFilter]);

  const updateMinuteFromClientY = (clientY: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.height <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    onMinuteChange(Math.round(ratio * 1439));
  };

  const handleTrackPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    updateMinuteFromClientY(event.clientY);
  };

  const handleTrackPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    updateMinuteFromClientY(event.clientY);
  };

  const handleTrackPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch {}
  };

  const progressPct = Math.max(0, Math.min(100, (minute / 1439) * 100));

  return (
    <motion.aside
      aria-label={`探索${shortName}线路`}
      initial={{ opacity: 0, x: -24 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -24 }}
      transition={{ type: 'spring', damping: 28, stiffness: 280 }}
      className="fixed inset-x-3 bottom-3 top-auto z-40 flex max-h-[54dvh] flex-col gap-2.5 overflow-hidden md:inset-y-3.5 md:left-3.5 md:right-auto md:max-h-none md:w-[356px]"
    >
      {/* A 处：城市名称与返回栏 */}
      <header className="flex shrink-0 items-center justify-between gap-2 rounded-2xl border border-m3-outline-variant/80 bg-m3-surface/96 px-3 py-2.5 shadow-[0_6px_20px_-8px_rgba(22,39,67,0.14)] backdrop-blur-xl">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              if (view !== 'overview') {
                onSelectLine(null);
                onViewChange('overview');
              } else {
                onClose();
              }
            }}
            aria-label={view === 'overview' ? '退出探索模式' : '返回城市概览'}
            title={view === 'overview' ? '返回地图' : '返回概览'}
            className="workspace-control grid h-9 w-9 shrink-0 place-items-center rounded-full bg-m3-surface-container text-m3-primary hover:bg-m3-primary-container"
          >
            <ArrowLeft size={18} />
          </button>
          <div className="min-w-0">
            <div className="flex items-baseline gap-1.5">
              <h1 className="truncate text-lg font-black tracking-tight text-m3-on-surface">{shortName}</h1>
              {city !== shortName && (
                <span className="truncate text-[11px] font-semibold text-m3-secondary">{city}</span>
              )}
            </div>
            <p className="text-[11px] font-medium text-m3-secondary">
              {view === 'overview' ? '城市公交线网探索' : view === 'routes' ? '按前缀分类探索线路' : '24 小时运营时间轴'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭探索模式"
          title="关闭"
          className="workspace-control grid h-8 w-8 shrink-0 place-items-center rounded-full text-m3-secondary hover:bg-m3-surface-container hover:text-m3-on-surface"
        >
          <X size={16} />
        </button>
      </header>

      {/* 主体内容区 */}
      <div className="min-h-0 flex-1 overflow-hidden">
        <AnimatePresence mode="wait" initial={false}>
          {view === 'overview' && (
            <motion.div
              key="overview"
              initial={{ opacity: 0, x: -12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -12 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="custom-scrollbar flex h-full flex-col gap-2.5 overflow-y-auto pr-0.5"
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
                      加载中…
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
                        公交线路
                      </div>
                      <div className="mt-1.5 flex items-baseline gap-1">
                        <strong className="text-2xl font-black tabular-nums tracking-tight text-m3-primary">
                          {loading ? '—' : totalRoutes.toLocaleString()}
                        </strong>
                        <span className="text-[11px] font-semibold text-m3-secondary">条</span>
                      </div>
                      <p className="mt-0.5 text-[10px] font-medium text-m3-secondary/80 tabular-nums">
                        共 {loading ? '—' : totalDirections.toLocaleString()} 个方向
                      </p>
                    </div>
                    <div className="rounded-xl border border-m3-outline-variant/50 bg-m3-surface-container/65 p-3">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold text-m3-secondary">
                        <MapPin className="h-3.5 w-3.5 text-m3-primary" />
                        收录站点
                      </div>
                      <div className="mt-1.5 flex items-baseline gap-1">
                        <strong className="text-2xl font-black tabular-nums tracking-tight text-m3-on-surface">
                          {loading ? '—' : totalStops.toLocaleString()}
                        </strong>
                        <span className="text-[11px] font-semibold text-m3-secondary">个</span>
                      </div>
                      <p className="mt-0.5 text-[10px] font-medium text-m3-secondary/80">
                        {groups.length ? `${groups.length} 个前缀分类` : '去重站点统计'}
                      </p>
                    </div>
                  </div>
                )}
              </section>

              {/* C 处：近期该城市的改动（最多五个，左右交替竖向时间轴） */}
              <section
                aria-label="近期城市改动"
                className="flex-1 rounded-2xl border border-m3-outline-variant/75 bg-m3-surface/96 p-4 shadow-[0_6px_20px_-8px_rgba(22,39,67,0.10)]"
              >
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="flex items-center gap-1.5 text-xs font-bold text-m3-secondary">
                    <History className="h-3.5 w-3.5 text-m3-primary" />
                    近期改动
                  </h2>
                  <span className="text-[10px] font-semibold text-m3-secondary/80">
                    {displayHistory.length ? `最近 ${displayHistory.length} 次` : '快照记录'}
                  </span>
                </div>

                {historyLoading ? (
                  <div className="flex items-center justify-center py-6 text-xs text-m3-secondary">
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin text-m3-primary" />
                    正在读取变更记录…
                  </div>
                ) : displayHistory.length > 0 ? (
                  <div className="relative py-1">
                    {/* 中轴线 */}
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
                            {/* 轴点 + 横向连接短线 */}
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
                          <p className="mt-0.5 text-[11px] font-semibold text-m3-on-surface">
                            已收录城市线网快照
                          </p>
                        </div>
                      </div>
                      <div className="flex justify-center">
                        <span className="relative z-10 h-2.5 w-2.5 rounded-full border-2 border-m3-surface bg-m3-primary" />
                      </div>
                      <div className="pl-1.5">
                        <p className="text-[11px] leading-snug text-m3-secondary">暂无近期审核更新记录</p>
                      </div>
                    </div>
                  </div>
                )}
              </section>

              {/* D 处：探索线路 */}
              <button
                type="button"
                disabled={loading || groups.length === 0}
                onClick={() => onViewChange('routes')}
                className="workspace-control group flex shrink-0 items-center justify-between gap-3 rounded-2xl border border-m3-primary/35 bg-m3-primary px-4 py-3.5 text-left text-white shadow-[0_8px_20px_-8px_rgba(52,109,179,0.55)] hover:bg-[#285489] disabled:opacity-50"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/15">
                    <Layers size={18} />
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-black tracking-tight">探索线路</div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-white/80">
                      <span>按前缀分类查看与地图着色</span>
                      <span className="inline-flex items-center gap-0.5">
                        {groups.slice(0, 4).map(g => (
                          <span key={g.id} className="h-2 w-2 rounded-full ring-1 ring-white/70" style={{ backgroundColor: g.color }} />
                        ))}
                      </span>
                    </div>
                  </div>
                </div>
                <ChevronRight size={18} className="shrink-0 transition-transform group-hover:translate-x-0.5" />
              </button>

              {/* E 处：时间轴 */}
              <button
                type="button"
                disabled={loading || totalDirections === 0}
                onClick={() => onViewChange('timeline')}
                className="workspace-control group flex shrink-0 items-center justify-between gap-3 rounded-2xl border border-m3-outline-variant/80 bg-m3-surface/96 px-4 py-3.5 text-left text-m3-on-surface shadow-[0_6px_18px_-8px_rgba(22,39,67,0.12)] hover:border-m3-primary/50 hover:bg-m3-primary-container/45 disabled:opacity-50"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-m3-primary-container text-m3-primary">
                    <Clock size={18} />
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-black tracking-tight">时间轴</div>
                    <div className="mt-0.5 text-[11px] text-m3-secondary">上下滑动查看全天运营变化</div>
                  </div>
                </div>
                <ChevronRight size={18} className="shrink-0 text-m3-secondary transition-transform group-hover:translate-x-0.5 group-hover:text-m3-primary" />
              </button>
            </motion.div>
          )}

          {view === 'routes' && (
            <motion.div
              key="routes"
              initial={{ opacity: 0, x: 14 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 14 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="flex h-full flex-col overflow-hidden rounded-2xl border border-m3-outline-variant/80 bg-m3-surface/96 shadow-[0_6px_20px_-8px_rgba(22,39,67,0.12)]"
            >
              {/* 搜索与全显控制 */}
              <div className="shrink-0 space-y-2 border-b border-m3-outline-variant/50 p-3">
                <div className="relative flex items-center">
                  <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-m3-secondary" />
                  <input
                    type="text"
                    value={routeFilter}
                    onChange={e => setRouteFilter(e.target.value)}
                    placeholder={`筛选${shortName}线路或分类…`}
                    className="w-full rounded-xl border border-m3-outline-variant/75 bg-white/90 py-2 pl-8 pr-8 text-xs font-medium text-m3-on-surface outline-none focus:border-m3-primary focus:ring-2 focus:ring-m3-primary/15"
                  />
                  {routeFilter && (
                    <button
                      type="button"
                      aria-label="清空筛选"
                      onClick={() => setRouteFilter('')}
                      className="absolute right-2 rounded-full p-1 text-m3-secondary hover:bg-m3-surface-container"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-m3-secondary">
                    共 {groups.length} 类 · {totalRoutes} 条线路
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
                        显示全部分类
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* 分类手风琴列表 */}
              <div className="custom-scrollbar min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2.5">
                {filteredGroups.map(group => {
                  const isOpen = expandedGroupId === group.id || Boolean(routeFilter.trim());
                  const visible = visibleGroupIds.has(group.id);
                  return (
                    <div
                      key={group.id}
                      className={`overflow-hidden rounded-xl border transition-colors ${
                        visible
                          ? 'border-m3-outline-variant/65 bg-m3-surface-container/45'
                          : 'border-m3-outline-variant/35 bg-m3-surface-container/20 opacity-65'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 px-2.5 py-2">
                        <button
                          type="button"
                          onClick={() => onToggleGroup(group.id)}
                          aria-label={visible ? `隐藏${group.label}` : `显示${group.label}`}
                          title={visible ? '点击隐藏该分类' : '点击显示该分类'}
                          className="workspace-control flex h-6 w-6 shrink-0 items-center justify-center rounded-lg hover:bg-m3-surface"
                        >
                          <span
                            className="h-3 w-3 rounded-full transition-transform"
                            style={{
                              backgroundColor: visible ? group.color : 'transparent',
                              border: `2px solid ${group.color}`,
                            }}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => setExpandedGroupId(prev => (prev === group.id ? null : group.id))}
                          className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                        >
                          <span className="truncate text-xs font-extrabold text-m3-on-surface">{group.label}</span>
                          <span className="flex shrink-0 items-center gap-1 text-[11px] font-bold tabular-nums text-m3-secondary">
                            {group.routes.length} 条
                            {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onSoloGroup(group.id)}
                          aria-label={`仅看${group.label}`}
                          title="仅看此分类"
                          className="workspace-control grid h-6 w-6 shrink-0 place-items-center rounded-lg text-m3-secondary hover:bg-m3-primary-container hover:text-m3-primary"
                        >
                          {visible && visibleGroupIds.size === 1 ? <Eye size={13} /> : <EyeOff size={13} />}
                        </button>
                      </div>

                      {isOpen && (
                        <div className="border-t border-m3-outline-variant/40 bg-m3-surface/85 px-2 py-1.5">
                          <ul className="max-h-60 space-y-1 overflow-y-auto custom-scrollbar pr-0.5">
                            {group.routes.map(route => (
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
                                          style={{ backgroundColor: active ? '#ffffff' : group.color }}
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
                        </div>
                      )}
                    </div>
                  );
                })}
                {filteredGroups.length === 0 && (
                  <p className="py-8 text-center text-xs text-m3-secondary">没有找到匹配的线路。</p>
                )}
              </div>
            </motion.div>
          )}

          {view === 'timeline' && (
            <motion.div
              key="timeline"
              initial={{ opacity: 0, x: 14 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 14 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="flex h-full flex-col overflow-hidden rounded-2xl border border-m3-outline-variant/80 bg-m3-surface/96 p-4 shadow-[0_6px_20px_-8px_rgba(22,39,67,0.12)]"
            >
              {/* 顶部当前时刻与播放控制 */}
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-m3-outline-variant/50 pb-3">
                <div>
                  <div className="text-3xl font-black tabular-nums tracking-tight text-m3-primary">
                    {formatTimelineMinute(minute)}
                  </div>
                  <p className="mt-0.5 text-[11px] font-semibold text-m3-secondary tabular-nums">
                    运营中 <strong className="text-m3-on-surface">{activeTimelineDirections}</strong> / {scheduledTimelineDirections} 个方向
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onTogglePlaying}
                  aria-label={playing ? '暂停时间轴' : '播放时间轴'}
                  className="workspace-control inline-flex items-center gap-1.5 rounded-full bg-m3-primary px-4 py-2 text-xs font-bold text-white shadow-[0_6px_14px_-6px_rgba(52,109,179,0.5)] hover:bg-[#285489]"
                >
                  {playing ? <><Pause size={14} />暂停</> : <><Play size={14} />播放</>}
                </button>
              </div>

              {/* 快捷时段 */}
              <div className="mt-3 flex shrink-0 gap-1.5">
                {QUICK_SLOTS.map(slot => (
                  <button
                    key={slot.label}
                    type="button"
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

              {/* 左侧上下滑动竖向时间轴 */}
              <div className="mt-4 flex min-h-[200px] flex-1 items-stretch justify-center gap-6 px-4 py-2 select-none">
                {/* 时刻刻度 */}
                <div className="relative flex w-12 flex-col justify-between text-right text-[11px] font-bold tabular-nums text-m3-secondary">
                  {TIMELINE_MARKS.map(mark => (
                    <button
                      key={mark}
                      type="button"
                      onClick={() => onMinuteChange(mark)}
                      className="leading-none transition hover:text-m3-primary"
                    >
                      {mark === 1439 ? '24:00' : formatTimelineMinute(mark)}
                    </button>
                  ))}
                </div>

                {/* 竖向滑轨 */}
                <div
                  ref={trackRef}
                  role="slider"
                  tabIndex={0}
                  aria-label="城市运营时间轴"
                  aria-orientation="vertical"
                  aria-valuemin={0}
                  aria-valuemax={1439}
                  aria-valuenow={Math.round(minute)}
                  aria-valuetext={formatTimelineMinute(minute)}
                  onPointerDown={handleTrackPointerDown}
                  onPointerMove={handleTrackPointerMove}
                  onPointerUp={handleTrackPointerUp}
                  onPointerCancel={handleTrackPointerUp}
                  onKeyDown={e => {
                    if (e.key === 'ArrowDown') { e.preventDefault(); onMinuteChange(Math.min(1439, minute + 15)); }
                    else if (e.key === 'ArrowUp') { e.preventDefault(); onMinuteChange(Math.max(0, minute - 15)); }
                  }}
                  className="relative w-10 cursor-ns-resize touch-none"
                >
                  {/* 轨道底槽 */}
                  <div className="absolute bottom-0 left-1/2 top-0 w-2 -translate-x-1/2 rounded-full bg-m3-surface-container-highest" />
                  {/* 进度填充 */}
                  <div
                    className="absolute left-1/2 top-0 w-2 -translate-x-1/2 rounded-full bg-m3-primary/80"
                    style={{ height: `${progressPct}%` }}
                  />
                  {/* 刻度小点 */}
                  {TIMELINE_MARKS.map(mark => (
                    <span
                      key={mark}
                      className="pointer-events-none absolute left-1/2 h-1 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-m3-outline-variant"
                      style={{ top: `${(mark / 1439) * 100}%` }}
                    />
                  ))}
                  {/* 滑块手柄 */}
                  <div
                    className="pointer-events-none absolute left-1/2 -translate-x-1/2 -translate-y-1/2"
                    style={{ top: `${progressPct}%` }}
                  >
                    <div className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-m3-primary shadow-[0_4px_12px_rgba(52,109,179,0.45)]">
                      <span className="h-2 w-2 rounded-full bg-white" />
                    </div>
                  </div>
                </div>

                {/* 右侧实时提示标签 */}
                <div className="relative hidden w-24 sm:block">
                  <div
                    className="pointer-events-none absolute left-0 -translate-y-1/2 rounded-xl border border-m3-primary/25 bg-m3-primary-container/90 px-2.5 py-1 text-xs font-extrabold tabular-nums text-m3-on-primary-container shadow-xs"
                    style={{ top: `${progressPct}%` }}
                  >
                    {formatTimelineMinute(minute)}
                  </div>
                </div>
              </div>

              <p className="mt-2 shrink-0 text-center text-[10px] text-m3-secondary/85">
                上下拖动滑块查看全天各时段运营线网（按首末班估算）
              </p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.aside>
  );
}

/**
 * 顶部降下的自适应文字小球入口：“探索xx线路”
 */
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
