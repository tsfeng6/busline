import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Wrench } from 'lucide-react';
import { maintenanceNames, type MaintenanceKey, type MaintenanceState } from '../maintenance';
import { routeEditRequest } from '../utils/routeEditClient';
import { QQGroupLink } from './QQIcon';

type Page = 'map' | 'edit' | 'game';
const Status = createContext({
  blocked: (_key: MaintenanceKey): boolean => false,
  setPage: (_page: Page) => {},
  closed: [] as MaintenanceKey[],
});
export const useMaintenance = () => useContext(Status);

export function MaintenanceNotice({ feature }: { feature: MaintenanceKey }) {
  return <section role="status" className="rounded-3xl border border-[#e5e0d3] bg-[#fffdf8] px-5 py-8 text-center text-[#162743]">
    <Wrench aria-hidden className="mx-auto mb-4 text-[#346db3]" size={30} />
    <h2 className="text-lg font-bold">{maintenanceNames[feature]} 当前正在维护，请稍后访问。</h2>
    <p className="mt-2 text-sm leading-6 text-[#506785]">您可以加入巴士线路图社区获取恢复讯息。</p>
    <QQGroupLink label="加入 QQ 群" className="mt-5 inline-flex items-center gap-2 rounded-full bg-[#346db3] px-5 py-3 text-sm font-bold text-white hover:bg-[#285489]" />
  </section>;
}

function Blocker({ feature, close, home }: { feature: MaintenanceKey; close?: () => void; home: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return <dialog ref={ref} onCancel={event => { event.preventDefault(); close?.(); }}
    className="m-auto w-[min(92vw,28rem)] rounded-3xl bg-[#fffdf8] text-center shadow-xl backdrop:bg-slate-900/40">
    <MaintenanceNotice feature={feature}/>
    {close ? <button type="button" onClick={close} className="p-4 text-sm font-bold text-[#346db3]">知道了</button>
      : home && <a href="/" className="inline-block p-4 text-sm font-bold text-[#346db3]">返回地图</a>}
  </dialog>;
}

export function MaintenanceGate({ initialPage, children }: { initialPage: Page; children: ReactNode }) {
  const [page, setPage] = useState(initialPage);
  const [target, setTarget] = useState<MaintenanceKey>();
  const [closed, setClosed] = useState<MaintenanceKey[]>();
  const [started, setStarted] = useState(false);
  useEffect(() => {
    let active = true;
    let pending = false;
    const refresh = async () => {
      if (pending || document.hidden) return;
      pending = true;
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 3500);
      try {
        const result = await routeEditRequest<MaintenanceState>('/maintenance', undefined, controller.signal);
        if (!Array.isArray(result.closed)) throw Error();
        if (active) {
          const next = result.bypass ? [] : result.closed;
          setClosed(previous => previous?.join() === next.join() ? previous : next);
          setTarget(key => key && next.includes(key) ? key : undefined);
        }
      } catch {
        if (active) setClosed(previous => previous ?? []);
      } finally {
        pending = false;
        clearTimeout(timer);
      }
    };
    void refresh();
    const interval = window.setInterval(refresh, 30000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  const unavailable = closed?.includes(page);
  useEffect(() => { if (closed && !unavailable) setStarted(true); }, [closed, unavailable]);
  if (!closed) return null;
  const blocked = (key: MaintenanceKey) => {
    if (!closed.includes(key)) return false;
    setTarget(key);
    return true;
  };
  return <Status.Provider value={{ closed, blocked, setPage }}>
    {(started || !unavailable) && children}
    {unavailable ? <Blocker feature={page} home={!closed.includes('map')} />
      : target && <Blocker feature={target} home={false} close={() => setTarget(undefined)} />}
  </Status.Provider>;
}
