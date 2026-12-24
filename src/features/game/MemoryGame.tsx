import { useEffect, useState } from 'react';
import { Check, Clock3, LocateFixed, MapPin, Minus, Plus, Redo2, Route, Undo2, X } from 'lucide-react';
import type { AMapEvent, AMapMap } from '../../types/amap';
import { loadGameCity } from '../../utils/publishedTransit';
import { formatGameTime } from '../../utils/gameTimer';
import { drawMemoryRoute, gradeMemoryRoute, maxSketchPoints, memoryPool, remainingSeconds, roundSeconds,
  type MemoryRoute, type SketchPoint } from '../../utils/memoryRoute';
import { fitSketch, MemoryMap } from './MemoryMap';

const panel = 'fixed left-1/2 z-[121] w-[580px] max-w-[94vw] -translate-x-1/2 rounded-[22px] border border-m3-outline-variant/40 bg-m3-surface/95 p-3 shadow-xl backdrop-blur-xl sm:p-4';
const control = 'workspace-control inline-flex min-h-10 items-center justify-center gap-1 rounded-xl px-3 text-sm font-bold disabled:opacity-40';
const secondary = control + ' bg-m3-surface-container text-m3-primary';
const primary = control + ' bg-m3-primary text-m3-on-primary';
const icon = secondary + ' w-10 shrink-0 px-0';

export function MemoryGame({city,map,exit}: {city:string; map:AMapMap|null; exit:()=>void}) {
  const [pool,setPool] = useState<ReturnType<typeof memoryPool>>();
  const [route,setRoute] = useState<MemoryRoute>();
  const [error,setError] = useState('');
  const [request,retry] = useState({city});
  const [mapSlow,setMapSlow] = useState(false);
  useEffect(() => {
    if (map) return;
    const timer = window.setTimeout(() => setMapSlow(true), 15000);
    return () => window.clearTimeout(timer);
  }, [map]);
  const [round,setRound] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setError('');
    loadGameCity(request.city).then(data => {
      if (cancelled) return;
      const choices = memoryPool(data.lines);
      setRoute(drawMemoryRoute(choices));
      setPool(choices);
    }).catch(reason => { if (!cancelled) setError(reason.message); });
    return () => { cancelled = true; };
  },[request]);
  if (!map || !pool || !route) return <div className={panel+' top-1/2 -translate-y-1/2 space-y-4 text-center'}>
    <h2 className="font-black">凭记忆画线路 · {city}</h2>
    <p role="status" className="text-sm">{error || (!map && mapSlow ? '地图尚未就绪，请检查网络或浏览器的硬件加速设置。' : !map ? '正在准备地图…' : '正在抽取线路…')}</p>
    <div className="flex justify-center gap-2"><button className={secondary} onClick={exit}>返回大厅</button>
      {error && <button className={primary} onClick={()=>retry({city})}>重试</button>}</div>
  </div>;
  return <MemoryRound key={round} route={route} city={city} map={map} exit={exit} again={()=>{
    setRoute(drawMemoryRoute(pool,route.name));
    setRound(n=>n+1);
  }}/>;
}

function MemoryRound({city,map,route,exit,again}: {
  city:string; map:AMapMap; route:MemoryRoute; exit:()=>void; again:()=>void;
}) {
  const [station,setStation] = useState(true);
  const [sketch,setSketch] = useState<SketchPoint[]>([]);
  const [redo,setRedo] = useState<SketchPoint[]>([]);
  const [confirm,setConfirm] = useState<'exit'|'submit'>();
  const [deadline] = useState(()=>Date.now()+roundSeconds*1000);
  const [seconds,setSeconds] = useState(roundSeconds);
  const [result,setResult] = useState<ReturnType<typeof gradeMemoryRoute>>();
  const count = sketch.filter(item=>item.stop).length;
  const full = sketch.length >= maxSketchPoints;
  const reveal = Boolean(result);

  useEffect(()=>{ fitSketch(map,route); },[map,route]);
  useEffect(()=>{
    if (reveal) return;
    const tick = ()=>setSeconds(remainingSeconds(deadline,Date.now()));
    tick();
    const timer = window.setInterval(tick,250);
    document.addEventListener('visibilitychange',tick);
    return ()=>{
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange',tick);
    };
  },[deadline,reveal]);
  useEffect(()=>{
    if (!confirm && !reveal && !full) {
      const add = ({lnglat}: AMapEvent)=>{
        if (Date.now() >= deadline) return;
        const point: SketchPoint = {point:[lnglat.lng,lnglat.lat],stop:station};
        setSketch(current=>current.length < maxSketchPoints ? [...current,point] : current);
        setRedo([]);
      };
      map.on('click',add);
      return ()=>map.off('click',add);
    }
  },[map,deadline,confirm,station,reveal,full]);
  useEffect(()=>{
    if (!seconds && !reveal) {
      setConfirm(undefined);
      setResult(gradeMemoryRoute(route,sketch));
      fitSketch(map,route,sketch);
    }
  },[seconds,reveal,route,sketch,map]);

  function transfer(undo:boolean) {
    if (Date.now() >= deadline) return;
    const source = undo ? sketch : redo;
    const last = source.at(-1);
    if (!last) return;
    if (undo) { setRedo([...redo,last]); setSketch(sketch.slice(0,-1)); }
    else { setSketch([...sketch,last]); setRedo(redo.slice(0,-1)); }
  }
  return <>
    <MemoryMap map={map} route={route} sketch={sketch} reveal={reveal}/>
    <header className={panel+' top-3 flex items-center gap-3'}>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold text-m3-primary">{city} · 凭记忆画线路</p>
        <h2 className="truncate text-lg font-black" title={route.name}>{route.name}</h2>
        <p className="line-clamp-2 break-words text-xs font-semibold">{route.stops[0].name} → {route.stops.at(-1)!.name}</p>
      </div>
      {!result && <span role="timer" className={'flex items-center gap-1 font-black tabular-nums '+(seconds<=60?'text-m3-error':'text-m3-primary')}>
        <Clock3 size={16}/>{formatGameTime(seconds)}</span>}
      <button className={icon} aria-label="退出练习" onClick={()=>result || !sketch.length ? exit() : setConfirm('exit')}><X size={18}/></button>
    </header>
    <div className="fixed right-3 top-[42%] z-[120] grid gap-1 rounded-2xl bg-m3-surface p-1 shadow-lg max-[520px]:top-[34%]">
      <button className={icon} aria-label="放大" onClick={()=>map.zoomIn()}><Plus size={18}/></button>
      <button className={icon} aria-label="缩小" onClick={()=>map.zoomOut()}><Minus size={18}/></button>
      <button className={icon} aria-label="查看全程" onClick={()=>fitSketch(map,route,sketch)}><LocateFixed size={18}/></button>
    </div>
    <section className={panel+' bottom-[max(12px,env(safe-area-inset-bottom))] max-h-[48dvh] space-y-2 overflow-auto'}>
      {result ? <>
        <div role="status" className="flex items-center justify-between gap-2">
          <div><p className="text-xs font-semibold">{seconds ? '本局得分' : '时间到，已自动交卷'}</p>
            <strong className="text-3xl font-black text-m3-primary">{result.total} <span className="text-sm">/ 100 分</span></strong></div>
          <div className="text-right text-xs font-bold leading-5">
            <p>走向 {result.pathScore} / 60　站点 {result.stopScore} / 40</p>
            <p>画了 {count} 站 · 按序匹配 {result.matched} / {route.stops.length} 站</p>
          </div>
        </div>
        <div className="flex items-center justify-center gap-4 text-xs font-semibold">
          <span className="flex items-center gap-2"><i className="w-6 border-t-4 border-dashed border-[#215eaf]"/>我的走向</span>
          <span className="flex items-center gap-2"><i className="w-6 border-t-4 border-[#c24b0b]"/>实际走向</span>
        </div>
        <div className="grid grid-cols-2 gap-2"><button className={secondary} onClick={exit}>返回大厅</button><button className={primary} onClick={again}>再来一局</button></div>
      </> : <>
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-bold text-m3-primary">已画 {count} 站</span>
          <span>{full ? '已达绘制上限，请撤销或交卷' : station ? '点击地图设站，拖动平移' : '点击地图添加转弯点，不计站数'}</span>
        </div>
        <div className="flex gap-1.5">
          <button className={(station?primary:secondary)+' flex-1 px-1'} aria-pressed={station} onClick={()=>setStation(true)}><MapPin size={16}/>站点</button>
          <button className={(!station?primary:secondary)+' flex-1 px-1'} aria-pressed={!station} onClick={()=>setStation(false)}><Route size={16}/>转弯点</button>
          <button className={icon} aria-label="撤销" disabled={!sketch.length} onClick={()=>transfer(true)}><Undo2 size={17}/></button>
          <button className={icon} aria-label="重做" disabled={!redo.length} onClick={()=>transfer(false)}><Redo2 size={17}/></button>
        </div>
        <button className={primary+' w-full'} disabled={sketch.length<2} onClick={()=>setConfirm('submit')}><Check size={17}/>交卷</button>
      </>}
    </section>
    {confirm && !result && <div className="fixed inset-0 z-[130] grid place-items-center bg-slate-950/40">
      <div role="dialog" aria-modal="true" aria-label="确认操作" className="w-80 max-w-[94vw] space-y-4 rounded-3xl bg-m3-surface p-5 shadow-xl">
        <p className="font-bold">{confirm==='exit' ? '退出后将放弃本局画稿。' : '已画 '+count+' 站，确认交卷吗？'}</p>
        <div className="grid grid-cols-2 gap-2"><button className={secondary} onClick={()=>setConfirm(undefined)}>继续绘制</button>
          <button className={primary} onClick={()=>{
            if (Date.now() >= deadline) { setSeconds(0); return; }
            if (confirm==='exit') { exit(); return; }
            setResult(gradeMemoryRoute(route,sketch));
            setConfirm(undefined);
            fitSketch(map,route,sketch);
          }}>{confirm==='exit'?'确认退出':'确认交卷'}</button></div>
      </div>
    </div>}
  </>;
}
