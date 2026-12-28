import { directionForLine } from './routeCardActions';
import { RouteDirectionInfo } from './RouteDirectionInfo';
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { ChevronLeft, Edit3, X } from 'lucide-react';
import type { BusLine } from '../../types';
import { routeEditRequest, type RouteDirection } from '../../utils/routeEditClient';
import { BUS_CATEGORY_BADGE_CLASSES, BUS_CATEGORY_DOT_CLASSES, STOP_MODE_BADGE_CLASS } from '../../utils/routeTags';
import { OperatingHours } from '../../components/OperatingHours';
import { RouteCommentsSection } from '../../components/RouteCommentsSection';
import { RouteRatingSection } from '../../components/RouteRatingSection';
import { directionKey, directionLabel, useRouteDirections } from '../../components/useRouteDirections';
import type { RouteHoverTarget } from './useRouteHoverPreview';

export type RouteFamily = { city: string; name: string; local: RouteDirection[]; initial?: BusLine };

export function RouteFamilyWindow({ family, signedIn, onSignIn, onClose, onBack, onEdit, onPreview, onHoverRoute, onLeaveRoute, renderStops }: {
  family: RouteFamily; signedIn: boolean; onSignIn: () => void; onClose: () => void;
  onBack?: () => void;
  onPreview: (line: BusLine) => void;
  onHoverRoute?: (target: RouteHoverTarget) => void;
  onLeaveRoute?: () => void;
  renderStops: (line: BusLine) => ReactNode;
  onEdit?: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const preview = useRef(onPreview);
  useEffect(() => { preview.current = onPreview; }, [onPreview]);
  const heading = useRef<HTMLHeadingElement>(null);
  const { directions: published, error, retry } = useRouteDirections(family.city, family.name, true);
  const available = published?.length ? [
    ...published,
    ...family.local.filter(local => !published.some(direction => local.id ? direction.id === local.id : direction.name === local.name)),
  ] : family.local;
  const loadedDetails = useRef(new Map<string, BusLine>());
  const [selected, setSelected] = useState<RouteDirection>();
  const [detail, setDetail] = useState<BusLine | undefined>(family.initial);
  const active = detail && directionForLine(detail, family.city);
  const directions = available.map(row => {
    if (!active || directionKey(row) !== directionKey(active)) return row;
    return {
      ...row,
      startStop: row.startStop || active.startStop, endStop: row.endStop || active.endStop,
      stime: active.stime || row.stime, etime: active.etime || row.etime,
      fixedSchedule: active.fixedSchedule || row.fixedSchedule, datedSchedule: active.datedSchedule || row.datedSchedule,
      suspended: active.suspended ?? row.suspended,
    };
  });
  const [detailError, setDetailError] = useState('');
  const [tab, setTab] = useState<'stops' | 'comments'>('stops');
  const [commentCount, setCommentCount] = useState(0);
  const [ratingRevision, setRatingRevision] = useState(0);
  const suspended = directions.length > 0 && directions.every(direction => direction.suspended);
  const busCategory = detail?.busCategory ?? directions.find(direction => direction.busCategory)?.busCategory;
  const stopMode = detail?.stopMode ?? directions.find(direction => direction.stopMode)?.stopMode;
  const editParams = new URLSearchParams({ city: family.city, family: family.name });
  const current = selected ?? family.initial;
  if (current) { editParams.set('id', current.id); editParams.set('name', current.name); }

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!selected) return;
    const key = directionKey(selected);
    const saved = family.initial && key === directionKey(family.initial) ? family.initial : loadedDetails.current.get(key);
    if (saved) {
      setDetail(saved);
      preview.current(saved);
      return;
    }
    const controller = new AbortController();
    const query = new URLSearchParams({ city: selected.city, id: selected.id, name: selected.name });
    routeEditRequest<{ line: BusLine }>('/search/line?' + query, undefined, controller.signal)
      .then(({ line }) => {
        if (controller.signal.aborted) return;
        const direction = { ...line, buslineOnly: true };
        loadedDetails.current.set(key, direction);
        setDetail(direction);
        preview.current(direction);
      })
      .catch(failure => { if (!controller.signal.aborted) setDetailError(failure.message); });
    return () => controller.abort();
  }, [selected, family.initial]);

  return <aside aria-labelledby="route-family-title"
    className="workspace-enter pointer-events-auto fixed bottom-[var(--busline-dock-clearance)] left-4 right-4 z-[55] md:top-[80px] md:bottom-auto md:right-auto md:w-[340px]"
    onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}>
    <div className="flex max-h-[54dvh] flex-col overflow-hidden rounded-[1.75rem] border border-m3-outline-variant/40 bg-m3-surface/98 shadow-xl backdrop-blur-xl md:max-h-[calc(100dvh-120px)]">
      <header className="editor-dialog-heading shrink-0">
        <div className="flex min-w-0 items-center gap-2">
          {onBack && <button type="button" aria-label="返回上一层" title="返回上一层" onClick={onBack}
            className="workspace-control grid h-8 w-8 shrink-0 place-items-center rounded-full bg-m3-surface-container text-m3-primary">
            <ChevronLeft size={16} />
          </button>}
          <h2 id="route-family-title" ref={heading} tabIndex={-1} className="min-w-0 truncate font-extrabold" title={family.name}>{family.name}</h2>
          {!!detail?.via_stops?.length && <span className="shrink-0 rounded-full bg-m3-surface-container px-2 py-0.5 text-xs font-semibold text-m3-secondary tabular-nums">
            {detail.via_stops.length} 站
          </span>}
        </div>
        <div className="flex shrink-0 gap-2">
          {onEdit && <a href={'/edit/?' + editParams} onClick={onEdit}
            className="workspace-control inline-flex items-center gap-1 rounded-xl bg-m3-primary-container px-3 py-2 text-xs font-bold text-m3-primary">
            <Edit3 size={14} aria-hidden="true" />编辑线路
          </a>}
          <button type="button" aria-label="关闭" onClick={onClose}
            className="workspace-control grid h-8 w-8 place-items-center rounded-full bg-m3-surface-container"><X size={16}/></button>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain custom-scrollbar">
        {(busCategory || stopMode || detail?.suspended || detail?.isUserSubmitted) && (
          <div className="flex flex-wrap items-center gap-1.5 px-4 pt-3 pb-0.5">
            {busCategory && (
              <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${BUS_CATEGORY_BADGE_CLASSES[busCategory]}`}>
                <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${BUS_CATEGORY_DOT_CLASSES[busCategory]}`} />
                {busCategory}
              </span>
            )}
            {detail?.suspended && <span className="rounded-full bg-m3-surface-container px-2 py-0.5 text-[11px] font-bold text-m3-secondary">停运</span>}
            {detail?.isUserSubmitted && <span className="rounded-full bg-m3-tertiary-container px-2 py-0.5 text-[11px] font-semibold text-m3-on-tertiary-container">用户添加</span>}
            {stopMode && (
              <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${STOP_MODE_BADGE_CLASS}`}>
                {stopMode}
              </span>
            )}
          </div>
        )}
        <div className="space-y-2 px-4 py-3">
          {family.city && family.city !== '全国' && !published && !error && <p role="status" className="text-xs text-m3-secondary">正在读取全部方向…</p>}
          {error && <button type="button" className="text-xs font-semibold text-m3-primary" onClick={retry}>重新读取全部方向</button>}
          {directions.map(direction => <button type="button" key={directionKey(direction)}
            className="editor-order workspace-control"
            aria-pressed={Boolean(current && directionKey(current) === directionKey(direction))}
            onMouseEnter={() => {
              if (current && directionKey(current) === directionKey(direction)) return;
              const cached = loadedDetails.current.get(directionKey(direction));
              onHoverRoute?.({ city: direction.city || family.city, id: direction.id, name: direction.name, line: cached });
            }}
            onMouseLeave={() => onLeaveRoute?.()}
            onFocus={() => {
              if (current && directionKey(current) === directionKey(direction)) return;
              const cached = loadedDetails.current.get(directionKey(direction));
              onHoverRoute?.({ city: direction.city || family.city, id: direction.id, name: direction.name, line: cached });
            }}
            onBlur={() => onLeaveRoute?.()}
            onClick={() => {
              onLeaveRoute?.();
              setTab('stops');
              if (current && directionKey(current) === directionKey(direction) && !detailError) return;
              setDetail(undefined); setDetailError(''); setSelected({ ...direction });
            }}>
            <span className="min-w-0 break-words font-semibold">{directionLabel(direction)}</span>
            <span className="shrink-0"><OperatingHours compact first={direction.stime} last={direction.etime} fixedSchedule={direction.fixedSchedule} datedSchedule={direction.datedSchedule}/></span>
          </button>)}
        </div>
        {detail && <RouteDirectionInfo key={directionKey(detail)} line={detail} currentCity={family.city} onEdit={onEdit} />}
        <RouteRatingSection city={family.city} routeName={family.name} signedIn={signedIn} suspended={suspended}
          onRequireSignIn={onSignIn} onCommentCountChange={setCommentCount} onRatingSaved={() => setRatingRevision(value => value + 1)} />
        <div className="grid grid-cols-2 border-b border-m3-outline-variant/35 bg-m3-surface-container-low px-3">
          <button type="button" aria-pressed={tab === 'stops'} onClick={() => setTab('stops')}
            className={`py-2 text-sm font-bold ${tab === 'stops' ? 'border-b-2 border-m3-primary text-m3-primary' : 'text-m3-secondary'}`}>
            站点{detail?.via_stops?.length ? ` (${detail.via_stops.length})` : ''}
          </button>
          <button type="button" aria-pressed={tab === 'comments'} onClick={() => setTab('comments')}
            className={`py-2 text-sm font-bold ${tab === 'comments' ? 'border-b-2 border-m3-primary text-m3-primary' : 'text-m3-secondary'}`}>
            评论{commentCount ? ` (${commentCount})` : ''}
          </button>
        </div>
        {tab === 'comments' ? <RouteCommentsSection city={family.city} routeName={family.name}
          signedIn={signedIn} suspended={suspended} ratingRevision={ratingRevision}
          onRequireSignIn={onSignIn} onTotalChange={setCommentCount}/> : <div className="min-h-16 px-4 py-3">
          {detailError ? <p role="alert" className="text-sm text-m3-error">{detailError}</p> :
            !detail ? <p role="status" className="text-sm text-m3-secondary">{selected ? '正在读取站点…' : '请选择方向查看站点。'}</p> :
            !detail.via_stops?.length ? <p className="text-sm text-m3-secondary">暂无站点。</p> :
            renderStops(detail)}
        </div>}
      </div>
    </div>
  </aside>;
}
