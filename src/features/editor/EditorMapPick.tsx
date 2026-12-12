import { useEffect } from 'react';
import { MapPin, Plus, X } from 'lucide-react';
import type { ViewportRoute, ViewportTransitSelection } from '../../components/ViewportTransitLayer';
import type { StationToRename } from '../../utils/stationRename';
import type { Point } from '../../utils/localTransit';

type Pixel = { x: number; y: number };
export type MapPick = Pixel & { station?: StationToRename; routes: ViewportRoute[] };

export function pickEditorFeature(layer: ViewportTransitSelection, point: Point, project: (p: Point) => Pixel): MapPick | undefined {
  const pixel = project(point);
  let nearest = 12;
  let selected: MapPick | undefined;
  for (const stop of layer.stops()) {
    const location: Point = [stop.location.lng, stop.location.lat];
    const { x, y } = project(location);
    const distance = Math.hypot(pixel.x - x, pixel.y - y);
    if (distance >= nearest) continue;
    nearest = distance;
    selected = { x, y, station: { city: stop.city, name: stop.name, location }, routes: [] };
  }
  if (selected) return selected;
  const routes = layer.routesAt(point).sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true }));
  if (routes.length) return { x: pixel.x, y: pixel.y, routes };
}

export function EditorMapPick({ pick, width, height, close, addRoute, addStation }: {
  pick: MapPick; width: number; height: number; close: () => void;
  addRoute: (route: ViewportRoute) => void; addStation: (station: StationToRename) => void;
}) {
  useEffect(() => {
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [close]);
  const { station, routes, x, y } = pick;
  const cols = station ? 1 : Math.min(routes.length, 3, Math.max(1, Math.floor((width - 16) / 136)));
  const size = Math.min(width - 16, station ? 220 : cols * 146 + 20);
  const left = Math.max(8, Math.min(width - size - 8, x - size / 2));
  const above = y > height / 2;
  const button = 'flex items-center justify-between gap-1 rounded-xl bg-m3-primary/10 p-2 text-left text-sm font-bold text-m3-primary hover:bg-m3-primary/20';
  return <div className="absolute inset-0 z-[45] pointer-events-none">
    <MapPin className="absolute -translate-x-1/2 -translate-y-full fill-m3-primary text-white drop-shadow" size={26} style={{ left: x, top: y }}/>
    <section aria-label="加入工作区" className="pointer-events-auto absolute rounded-2xl border border-m3-outline-variant bg-m3-surface p-2 shadow-xl"
      style={{ left, width: size, ...(above ? { bottom: height - y + 34 } : { top: y + 10 }) }}>
      <div className="mb-1 flex items-center justify-between pl-1 text-xs font-bold text-m3-secondary">
        加入工作区
        <button type="button" aria-label="关闭" className="rounded-full p-1 hover:bg-m3-surface-container" onClick={close}><X size={16}/></button>
      </div>
      <div className="grid gap-1.5 overflow-y-auto overscroll-contain" style={{ gridTemplateColumns: `repeat(${cols},minmax(0,1fr))`, maxHeight: Math.min(240, Math.max(52, (above ? y - 34 : height - y - 10) - 56)) }}>
        {station && <button type="button" className={button} onClick={() => addStation(station)}>{station.name}<Plus size={16}/></button>}
        {routes.map(route => {
          const parts = /^(.+?)[（(](.*)--(.*)[）)]$/.exec(route.name);
          return <button key={JSON.stringify([route.city, route.id, route.name])} type="button" title={route.name}
            className={button} onClick={() => addRoute(route)}>
            <span className="min-w-0 break-all">{parts?.[1] ?? route.name}
              {parts && <span className="mt-0.5 block text-xs font-medium text-m3-secondary">往 {parts[3]}</span>}
            </span><Plus className="shrink-0" size={15}/>
          </button>;
        })}
      </div>
    </section>
  </div>;
}
