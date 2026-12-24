import { GameLoading } from './GameLoading';
import { contestLineDataset } from '../../utils/contestLineDataset';
import { gameUrbanArea } from '../../utils/gameUrbanArea';
import { motion } from 'motion/react';
import { DrawingRail } from '../editor/DrawingTools';
import { DrawingContextMenu } from '../editor/DrawingContextMenu';
import { StopNameDialog } from '../editor/StopNameDialog';
import { EditorStopList } from '../editor/EditorStopList';
import { usePracticeDrawing } from '../editor/usePracticeDrawing';
import { EMPTY_DRAWING_GRAPH, type DrawingGraph } from '../../utils/routeDrawingGraph';
import { useEffect, useState, useMemo, useLayoutEffect, useRef } from 'react';
import { Check, Clock3, PenTool, LocateFixed, ListOrdered, Minus, Plus, X } from 'lucide-react';
import type { AMapMap } from '../../types/amap';
import { loadGameCity } from '../../utils/publishedTransit';
import { formatGameTime } from '../../utils/gameTimer';
import { drawMemoryRoute, gradeMemoryRoute, readMemorySketch, memoryPool, remainingSeconds, roundSeconds,
  type MemoryRoute } from '../../utils/memoryRoute';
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
    Promise.all([
      loadGameCity(request.city).then(contestLineDataset),
      gameUrbanArea(request.city).catch(() => { throw Error('暂时无法读取城市范围，请重试或更换城市。'); }),
    ]).then(([data,polygons]) => {
      if (cancelled) return;
      const choices = memoryPool(data.lines,polygons);
      setRoute(drawMemoryRoute(choices));
      setPool(choices);
    }).catch(reason => { if (!cancelled) setError(reason.message); });
    return () => { cancelled = true; };
  },[request]);
  if (!map || !pool || !route) return (
    <motion.div initial={{opacity:0}} animate={{opacity:1}}
      className="fixed inset-0 z-[120] flex flex-col items-center justify-center gap-3 bg-slate-950/80 text-white backdrop-blur-md pointer-events-auto">
      {error ? <div className="mx-4 max-w-sm rounded-2xl border border-white/15 bg-slate-900/90 p-6 text-center shadow-2xl">
        <p role="alert" className="text-sm font-bold">{error}</p>
        <div className="mt-4 flex justify-center gap-2">
          <button className={secondary} onClick={exit}>返回大厅</button>
          <button className={primary} onClick={()=>retry({city})}>重试</button>
        </div>
      </div> : <GameLoading icon={PenTool} exit={exit} label={!map && mapSlow
        ? '地图尚未就绪，请检查网络或浏览器的硬件加速设置。'
        : route ? '正在加载底图' : '正在出题'}/>}
    </motion.div>
  );
  return <MemoryRound key={round} route={route} city={city} map={map} exit={exit} again={()=>{
    setRoute(drawMemoryRoute(pool,route.name));
    setRound(n=>n+1);
  }}/>;
}

function MemoryRound({city,map,route,exit,again}: {
  city:string; map:AMapMap; route:MemoryRoute; exit:()=>void; again:()=>void;
}) {
  const [graph,setGraph] = useState(EMPTY_DRAWING_GRAPH);
  const sketch = useMemo(()=>readMemorySketch(graph),[graph]);
  const [confirm,setConfirm] = useState<'exit'|'submit'>();
  const [deadline] = useState(()=>Date.now()+roundSeconds*1000);
  const [seconds,setSeconds] = useState(roundSeconds);
  const [result,setResult] = useState<ReturnType<typeof gradeMemoryRoute>>();
  const count = sketch.stops.length;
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
    if (!seconds && !reveal) {
      setConfirm(undefined);
      setResult(gradeMemoryRoute(route,sketch));
      fitSketch(map,route,sketch.path);
    }
  },[seconds,reveal,route,sketch,map]);

  return <>
    {result ? <MemoryMap map={map} route={route} sketch={sketch}/> :
      <MemoryEditor map={map} update={setGraph} blocked={!!confirm} error={sketch.error} count={count} submit={()=>setConfirm('submit')}/>}
    <header className={panel+' top-3 flex items-center gap-3'}>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold text-m3-primary">{city} · 凭记忆画线路</p>
        <h2 className="truncate text-lg font-black" title={route.name}>{route.name}</h2>
        <p className="line-clamp-2 break-words text-xs font-semibold">{route.stops[0].name} → {route.stops.at(-1)!.name}</p>
      </div>
      {!result && <span role="timer" className={'flex items-center gap-1 font-black tabular-nums '+(seconds<=60?'text-m3-error':'text-m3-primary')}>
        <Clock3 size={16}/>{formatGameTime(seconds)}</span>}
      <button className={icon} aria-label="退出练习" onClick={()=>result || !graph.nodes.length ? exit() : setConfirm('exit')}><X size={18}/></button>
    </header>
    <div className="fixed right-3 top-[42%] z-[120] grid gap-1 rounded-2xl bg-m3-surface p-1 shadow-lg max-[520px]:top-[34%]">
      <button className={icon} aria-label="放大" onClick={()=>map.zoomIn()}><Plus size={18}/></button>
      <button className={icon} aria-label="缩小" onClick={()=>map.zoomOut()}><Minus size={18}/></button>
      <button className={icon} aria-label="查看全程" onClick={()=>fitSketch(map,route,sketch.path)}><LocateFixed size={18}/></button>
    </div>
    {result && <section className={panel+' bottom-[max(12px,env(safe-area-inset-bottom))] max-h-[48dvh] space-y-2 overflow-auto'}>
      {sketch.error && <p className="text-xs">未形成连续线路，本局计 0 分。</p>}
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
    </section>}
    {confirm && !result && <div className="fixed inset-0 z-[130] grid place-items-center bg-slate-950/40">
      <div role="dialog" aria-modal="true" aria-label="确认操作" className="w-80 max-w-[94vw] space-y-4 rounded-3xl bg-m3-surface p-5 shadow-xl">
        <p className="font-bold">{confirm==='exit' ? '退出后将放弃本局画稿。' : '已画 '+count+' 站，确认交卷吗？'}</p>
        <div className="grid grid-cols-2 gap-2"><button className={secondary} onClick={()=>setConfirm(undefined)}>继续绘制</button>
          <button className={primary} onClick={()=>{
            if (Date.now() >= deadline) { setSeconds(0); return; }
            if (confirm==='exit') { exit(); return; }
            setResult(gradeMemoryRoute(route,sketch));
            setConfirm(undefined);
            fitSketch(map,route,sketch.path);
          }}>{confirm==='exit'?'确认退出':'确认交卷'}</button></div>
      </div>
    </div>}
  </>;
}

function MemoryEditor({map,update,blocked,error,count,submit}: {
  map:AMapMap; update:(graph:DrawingGraph)=>void; blocked:boolean; error?:string; count:number; submit:()=>void;
}) {
  const surface = useRef(map.getContainer() as HTMLDivElement|null);
  const d = usePracticeDrawing(map,surface);
  const { points,edges,selected,actions,menu,setInfo } = d;
  const [list,setList] = useState(false);
  useLayoutEffect(()=>update({nodes:points,edges,startNodeId:null}),[points,edges,update]);
  useLayoutEffect(()=>setInfo(blocked),[blocked,setInfo]);
  const hint = d.busy ? '正在吸附道路…' : d.hint || (edges.length && error) ||
    (!points.length ? '点击地图绘制起点' : '选中节点后点「添加站点」，站名不计分');
  return <>
    <div className="pointer-events-none fixed inset-x-0 top-[116px] bottom-[106px] z-[120] [&_.studio-rail]:top-2 [&_.studio-rail]:max-h-[96%] [&_.studio-rail]:shadow-lg">
      <DrawingRail drawingSubMode={d.mode} setDrawingSubMode={d.setMode} pointCount={points.length}
        edgeCount={edges.length} selectedPointIdx={selected} canUndo={d.canUndo} canRedo={d.canRedo}
        handleUndo={d.undo} handleRedo={d.redo} editorSubmitting={d.busy} handleAddStopAtSelected={actions.handleAddStopAtSelected}/>
    </div>
    <section className={panel+' bottom-[max(12px,env(safe-area-inset-bottom))] space-y-2'}>
      <p className="text-center text-xs" role="status">{hint}</p>
      <div className="grid grid-cols-2 gap-2">
        <button className={secondary} onClick={()=>setList(true)}><ListOrdered size={17}/>站序 {error ? points.filter(p=>p.isStop).length : count}</button>
        <button className={primary} disabled={!!error || d.busy} onClick={submit}><Check size={17}/>交卷</button>
      </div>
    </section>
    {list && <aside className={panel+' bottom-3 flex max-h-[50dvh] flex-col'}>
      <div className="flex items-center justify-between"><strong>站序</strong>
        <button className={icon} aria-label="关闭站序" onClick={()=>setList(false)}><X size={18}/></button></div>
      {!points.some(p=>p.isStop) && <p className="p-3 text-sm">选中节点，点击「添加站点」。</p>}
      <EditorStopList drawnPoints={points} drawnEdges={edges} selectedPointIdx={selected} pendingPlatforms={0}
        onConfirmDirection={()=>{}} resolvePlatform={actions.resolvePlatform} onSwap={actions.swapEditorStops}
        handleClearStopAtIndex={actions.handleClearStopAtIndex} handleDeletePointAtIndex={actions.handleDeletePointAtIndex}
        onFocus={i=>{d.setEdge(null);d.setSelected(i);map.setCenter([points[i].lng,points[i].lat]);}}
        onRename={d.rename}/>
    </aside>}
    {menu.drawingMenu && <DrawingContextMenu menu={menu.drawingMenu} menuRef={menu.drawingMenuRef} points={points}
      onClose={menu.closeDrawingMenu} onMove={actions.beginStationMove} onRename={d.rename} onInsert={d.setInsertion}
      onClearStop={actions.handleClearStopAtIndex} onDeleteEdge={actions.handleDeleteDrawingEdge} onDeletePoint={actions.handleDeletePointAtIndex}/>}
    {actions.stationMoveOverlay}
    {(d.naming!==null || d.insertion) && <StopNameDialog editorPage inserting={!!d.insertion} {...d.namingProps}/>}
  </>;
}
