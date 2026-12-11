import { ChevronRight, Loader2, MapPin, RotateCcw, X } from 'lucide-react';
import type { NearbyTransitRoute } from '../utils/nearbyTransitTiles';
import { routeName } from '../utils/localTransit';

export type NearbyState = {
  status: 'locating' | 'loading' | 'ready' | 'denied' | 'missing' | 'error';
  lines: NearbyTransitRoute[];
  message?: string;
  accuracy?: number;
};

function formatDistance(meters: number) {
  const rounded = Math.max(1, Math.round(meters));
  return rounded >= 1000 ? `${(rounded / 1000).toFixed(1)}km` : `${rounded}m`;
}

export function NearbyRoutes({
  state,
  onClose,
  onSelect,
  onRetry,
}: {
  state: NearbyState;
  onClose: () => void;
  onSelect: (route: NearbyTransitRoute) => void;
  onRetry: () => void;
}) {
  const multiCity = new Set(state.lines.map(item => item.city.replace(/市$/, ''))).size > 1;

  return (
    <section
      role="region"
      aria-label="附近线路"
      className="pointer-events-auto fixed inset-x-3 bottom-[var(--busline-dock-clearance)] z-40 flex max-h-[48dvh] flex-col overflow-hidden rounded-[22px] border border-m3-outline-variant/65 bg-m3-surface/96 shadow-[0_14px_36px_-10px_rgba(22,39,67,0.2)] backdrop-blur-xl md:inset-x-auto md:bottom-auto md:left-4 md:top-[76px] md:max-h-[calc(100dvh-6.5rem)] md:w-[320px] md:rounded-[20px]"
    >
      {/* Mobile sheet handle */}
      <div className="flex justify-center pt-2 md:hidden" aria-hidden="true">
        <span className="h-1 w-9 rounded-full bg-slate-300/80" />
      </div>

      {/* Compact single-line header */}
      <div className="flex items-center justify-between gap-2 border-b border-m3-outline-variant/40 px-4 py-2.5 md:py-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-m3-primary-container text-m3-primary">
            <MapPin className="h-3.5 w-3.5" />
          </span>
          <h2 className="truncate text-[13px] font-black tracking-tight text-m3-on-surface">附近线路</h2>
          <span className="shrink-0 rounded-full bg-m3-primary-container/80 px-2 py-0.5 text-[10px] font-bold tabular-nums text-m3-primary">
            {state.status === 'ready' ? `500m · ${state.lines.length} 条` : '500m'}
          </span>
        </div>
        <button
          type="button"
          aria-label="关闭附近线路"
          onClick={onClose}
          className="workspace-control grid h-7 w-7 shrink-0 place-items-center rounded-full text-m3-secondary hover:bg-m3-surface-container hover:text-m3-on-surface"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Body */}
      <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto px-3 py-2.5">
        {(state.status === 'locating' || state.status === 'loading') && (
          <p role="status" className="flex items-center justify-center gap-2 py-6 text-xs font-medium text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-m3-primary" />
            {state.status === 'locating' ? '定位中…' : '加载线路…'}
          </p>
        )}

        {state.status === 'ready' && (
          <div className="space-y-1.5">
            {state.lines.map(item => {
              const name = routeName(item.line.name);
              return (
                <button
                  key={`${item.city}:${name}`}
                  type="button"
                  onClick={() => onSelect(item)}
                  className="group flex w-full items-center justify-between gap-2.5 rounded-2xl border border-m3-outline-variant/35 bg-white/85 px-3 py-2.5 text-left transition hover:border-m3-primary/40 hover:bg-m3-primary-container/25 active:scale-[0.99] cursor-pointer"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-[13px] font-extrabold text-[#162743] group-hover:text-m3-primary">
                      {name}
                    </span>
                    {multiCity && (
                      <span className="shrink-0 rounded-md bg-m3-surface-container px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                        {item.city.replace(/市$/, '')}
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <span className="rounded-full bg-[#f1efe6] px-2 py-0.5 text-[11px] font-bold tabular-nums text-slate-600">
                      {formatDistance(item.distance)}
                    </span>
                    <ChevronRight className="h-3.5 w-3.5 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-m3-primary" />
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {state.accuracy && state.accuracy > 500 && (
          <p className="mt-2 text-center text-[10px] text-slate-400">
            当前定位精度约 {formatDistance(state.accuracy)}
          </p>
        )}

        {state.message && (
          <p role="status" className="py-3 text-center text-xs leading-relaxed text-slate-500">
            {state.message}
          </p>
        )}

        {['denied', 'error'].includes(state.status) && (
          <div className="flex justify-center pb-1">
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 rounded-full bg-m3-primary-container px-3.5 py-1.5 text-xs font-bold text-m3-primary hover:bg-m3-primary hover:text-white transition cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              重新定位
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
