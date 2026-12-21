import { useEffect, useState } from 'react';
import { Map, UserRound } from 'lucide-react';
import { routeEditRequest, type RouteDataSource } from '../utils/routeEditClient';

const mapBase = { type: 'map_base' } as const;

function ChangeTime({ updatedAt }: { updatedAt?: number }) {
  if (!updatedAt || updatedAt < 0) return null;
  const date = new Date(updatedAt);
  if (!Number.isFinite(date.getTime())) return null;
  const text = date.toLocaleString('sv-SE', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  return <time dateTime={date.toISOString()} title="最近更改（北京时间）"
    className="whitespace-nowrap text-[11px] font-normal text-m3-on-surface-variant">{text} 更新</time>;
}

function ContributorAvatar({ avatarUrl }: { avatarUrl?: string }) {
  const [failed, setFailed] = useState(false);
  return avatarUrl && !failed
    ? <img src={avatarUrl} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="h-5 w-5 shrink-0 rounded-full object-cover" />
    : <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-m3-primary-container text-m3-primary"><UserRound size={12} aria-hidden="true" /></span>;
}

export function RouteSourceBadge({ city, id, name, lookup, legacyCreator }: {
  city: string; id?: string; name: string; lookup: boolean; legacyCreator?: string;
}) {
  const [source, setSource] = useState<RouteDataSource>();
  useEffect(() => {
    if (!lookup || legacyCreator) return;
    const controller = new AbortController();
    routeEditRequest<RouteDataSource>('/line/source?' + new URLSearchParams({ city, id: id ?? '', name }), undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) setSource(result); })
      .catch(() => {});
    return () => controller.abort();
  }, [city, id, name, lookup, legacyCreator]);

  const displayed: RouteDataSource | undefined = legacyCreator
    ? { type: 'contributor', name: legacyCreator } : lookup ? source : mapBase;
  if (!displayed) return null;

  const isMapBase = displayed.type === 'map_base' || (displayed as { type: string }).type === 'amap';

  return <p className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-m3-secondary">
    {isMapBase ? <>
      <span className="grid h-5 w-5 shrink-0 place-items-center rounded bg-m3-primary-container text-m3-primary">
        <Map size={14} aria-hidden="true" />
      </span>
      <span>网络综合数据</span>
    </> : <>
      <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
        <span className="flex min-w-0 items-center gap-1.5">
          <ContributorAvatar key={displayed.avatarUrl} avatarUrl={displayed.avatarUrl} />
          <span className="truncate" aria-label={`最近编辑者 ${displayed.name}`} title={`最近编辑者 · ${displayed.name}`}>{displayed.name}</span>
        </span>
        <ChangeTime updatedAt={displayed.updatedAt} />
      </span>
    </>}
  </p>;
}
