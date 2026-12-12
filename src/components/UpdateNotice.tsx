import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';

declare const __BUSLINE_BUILD__: string;

export function UpdateNotice() {
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    if (available) return;
    let request: AbortController | undefined;
    let lastCheck = -Infinity;
    const check = async () => {
      if (document.hidden || request || performance.now() - lastCheck < 15000) return;
      lastCheck = performance.now();
      const controller = new AbortController();
      request = controller;
      const timeout = window.setTimeout(() => controller.abort(), 10000);
      try {
        const response = await fetch('/version.json', { cache: 'no-store', signal: controller.signal });
        if (!response.ok) return;
        const { buildId } = await response.json();
        if (!controller.signal.aborted && typeof buildId === 'string'
          && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(buildId)
          && buildId !== __BUSLINE_BUILD__) setAvailable(true);
      } catch {
        // A failed check is not evidence of an update. Retry on the next tick.
      } finally {
        window.clearTimeout(timeout);
        request = undefined;
      }
    };
    void check();
    const timer = window.setInterval(check, 120000);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pageshow', check);
    window.addEventListener('online', check);
    return () => {
      request?.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('pageshow', check);
      window.removeEventListener('online', check);
    };
  }, [available]);

  if (!available) return null;
  return (
    <div className="fixed left-1/2 z-[100000] flex -translate-x-1/2 items-center gap-3 whitespace-nowrap rounded-full bg-slate-800 py-1.5 pl-5 pr-1.5 text-sm font-semibold text-white shadow-lg"
      style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 16px)' }}>
      <span role="status">巴士线路图已更新</span>
      <button type="button" aria-label="刷新页面" title="刷新页面" onClick={() => window.location.reload()}
        className="flex size-10 items-center justify-center rounded-full bg-blue-100 text-blue-800 hover:bg-white focus-visible:outline-2 focus-visible:outline-white">
        <RefreshCw size={19} aria-hidden="true" />
      </button>
    </div>
  );
}
