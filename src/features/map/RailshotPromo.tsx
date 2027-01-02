import { useEffect, useState } from 'react';
import { X } from 'lucide-react';

const DISMISS_KEY = 'busline:railshot-promo-dismissed';

function wasDismissed() {
  try { return window.localStorage.getItem(DISMISS_KEY) === '1'; }
  catch { return false; }
}

/** A small, first-party cross-project card, shown only on the idle bus map. */
export function RailshotPromo({ visible }: { visible: boolean }) {
  const [dismissed, setDismissed] = useState(wasDismissed);
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === DISMISS_KEY || event.key === null) setDismissed(wasDismissed());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  if (!visible || dismissed || (window.location.hostname !== 'bus.cnlines.top' && !import.meta.env.DEV)) return null;

  return (
    <aside
      aria-label="窗外项目推广"
      className="absolute bottom-[calc(var(--busline-dock-clearance)+1.75rem)] left-3 z-20 flex max-w-[calc(100vw-6.25rem)] items-center overflow-hidden rounded-2xl border border-[#174b3d]/40 bg-m3-surface shadow-xl ring-1 ring-[#174b3d]/10 pointer-events-auto md:bottom-7 md:left-6"
    >
      <a
        href="https://railshot.cnlines.top/"
        target="_blank"
        rel="noopener noreferrer"
        aria-label="打开窗外，铁路风景地图（新标签页）"
        className="flex min-w-0 items-center gap-3 rounded-l-2xl py-3 pl-3 pr-2.5 md:gap-3.5 md:py-3.5 md:pl-3.5 md:pr-3 text-left hover:bg-m3-surface-container-low focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-m3-primary"
      >
        <span aria-hidden="true" className="grid h-12 w-[3.5rem] shrink-0 md:h-14 md:w-16 place-items-center rounded-lg bg-[#174b3d] text-[#f6f0df]">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 44 32" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-9 w-11 md:h-10 md:w-12">
            <rect x="4" y="4" width="36" height="24" rx="5" />
            <path d="M7 23l10-10 8 8 4-5 8 7" />
            <circle cx="30" cy="11" r="2.4" />
          </svg>
        </span>
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span className="text-lg font-bold leading-tight text-m3-on-surface md:text-xl">窗外</span>
            <span className="whitespace-nowrap rounded border border-m3-outline-variant px-1 py-px text-[10px] font-medium leading-tight text-m3-on-surface-variant">我的其他项目</span>
          </span>
          <span className="mt-1.5 block text-xs md:text-sm leading-tight text-m3-on-surface-variant">沿着铁路看风景</span>
        </span>
        <span aria-hidden="true" className="shrink-0 text-sm font-semibold text-m3-on-surface-variant">↗</span>
      </a>
      <button
        type="button"
        aria-label="关闭窗外推广"
        title="关闭后不再显示"
        onClick={() => {
          setDismissed(true);
          try { window.localStorage.setItem(DISMISS_KEY, '1'); }
          catch { /* Keep dismissed for this page when storage is unavailable. */ }
        }}
        className="mr-1.5 flex h-9 w-9 md:h-10 md:w-10 shrink-0 items-center justify-center rounded-full text-m3-on-surface-variant hover:bg-m3-surface-container-high focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-m3-primary"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </aside>
  );
}
