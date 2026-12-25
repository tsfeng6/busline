import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import type { Point } from '../../utils/localTransit';
import { freehandEndpoints, freehandExtentMeters, freehandScaleBar, type MemoryRoute, type gradeFreehand } from '../../utils/memoryRoute';

type Props = {
  route: MemoryRoute;
  strokes: Point[][];
  result?: ReturnType<typeof gradeFreehand>;
  blocked: boolean;
  onStroke: (stroke:Point[])=>void;
  active: {current:Point[]};
};

const coords=(points:Point[])=>points.map(([x,y])=>x+','+y).join(' ');

const reviewPadding=.14;

function EndpointHints({route,frame,review}:{route:MemoryRoute;frame?:Point;review:boolean}) {
  const container=useRef<HTMLDivElement>(null);
  const [[width,height],resize]=useState<Point>([0,0]);
  const [start,finish]=useMemo(()=>freehandEndpoints(route),[route]);
  const extentMeters=useMemo(()=>freehandExtentMeters(route.path),[route]);
  useLayoutEffect(()=>{
    const el=container.current!;
    const measure=()=>resize([el.clientWidth,el.clientHeight]);
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(el);
    return ()=>observer.disconnect();
  },[]);
  // Preserve the stroke coordinate system across device rotations.
  const [w,h]=frame ?? [width,height];
  const extent=review ? Math.min(width,height)/(1+2*reviewPadding)
    : Math.max(0,Math.min(w,h)-84)*Math.min(width/w,height/h);
  const scaleBar=width>0 && height>0 ? freehandScaleBar(extentMeters,extent,Math.min(112,width*.28)) : null;
  function marker([x,y]:Point,label:string,color:string,above:boolean) {
    return <span className="absolute" style={{left:width/2+(x-.5)*extent,top:height/2+(y-.5)*extent}}>
      <i className="absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-sm" style={{backgroundColor:color}}/>
      <span className="absolute -translate-x-1/2 whitespace-nowrap rounded-lg px-2 py-0.5 text-xs font-bold text-white shadow-sm"
        style={{backgroundColor:color,top:above?-33:10}}>{label}</span>
    </span>;
  }
  const joined=start && finish && Math.hypot(start[0]-finish[0],start[1]-finish[1])*extent<13;
  return <div ref={container} className="pointer-events-none absolute inset-0 select-none">
    {width>0 && height>0 && start && finish && (joined
      ? marker(start,'起终点','#6546a1',start[1]>.5)
      : <>
        {marker(start,'起点','#047857',start[1]<=finish[1])}
        {marker(finish,'终点','#be374d',start[1]>finish[1])}
      </>)}
    {scaleBar && (
      <div className="absolute bottom-3 left-3.5 flex flex-col items-start rounded-lg bg-white/80 px-2 py-1 backdrop-blur-[2px]" aria-label={`比例尺 ${scaleBar.label}`}>
        <span className="mb-0.5 text-[11px] font-bold leading-none tabular-nums text-slate-600">{scaleBar.label}</span>
        <span className="block h-1.5 border-b-[2px] border-l-[2px] border-r-[2px] border-slate-500" style={{width:scaleBar.width}}/>
      </div>
    )}
  </div>;
}

export function FreehandBoard({route,strokes,result,blocked,onStroke,active}:Props) {
  const pointer=useRef<number|null>(null);
  const trace=useRef<SVGPolylineElement>(null);
  const [frame,setFrame]=useState<Point>();
  const end=strokes.at(-1)?.at(-1);
  function move(e:PointerEvent<SVGSVGElement>) {
    if (blocked || result || e.pointerId!==pointer.current) return;
    const svg=e.currentTarget;
    const matrix=svg.getScreenCTM();
    if (!matrix) return;
    const local=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());
    const {width,height}=svg.viewBox.baseVal;
    const x=Math.max(0,Math.min(local.x,width || svg.clientWidth));
    const y=Math.max(0,Math.min(local.y,height || svg.clientHeight));
    const last=active.current.at(-1) ?? end;
    if (last && Math.hypot(last[0]-x,last[1]-y)<2) return;
    active.current.push([x,y]);
    const point=svg.createSVGPoint();
    point.x=x; point.y=y;
    trace.current?.points.appendItem(point);
  }
  function start(e:PointerEvent<SVGSVGElement>) {
    if (blocked || result || pointer.current!==null || e.button!==0 || !e.isPrimary) return;
    const svg=e.currentTarget;
    if (!frame) setFrame([svg.clientWidth,svg.clientHeight]);
    pointer.current=e.pointerId;
    svg.setPointerCapture(e.pointerId);
    trace.current?.setAttribute('points',end ? end.join(',') : '');
    move(e);
  }
  function finish(e:PointerEvent<SVGSVGElement>) {
    if (pointer.current!==e.pointerId) return;
    if (e.type==='pointerup') move(e);
    pointer.current=null;
    if (!blocked && !result && active.current.length) onStroke(active.current);
    active.current=[];
    trace.current?.points.clear();
  }
  const ink=strokes.flat();
  return <div className="fixed inset-0 z-[119] flex flex-col items-center bg-m3-surface-container-low px-3 pb-3 pt-[120px]">
    <div className="relative min-h-0 w-full max-w-4xl flex-1 overflow-hidden rounded-[22px] border border-m3-outline-variant/50 bg-white shadow-sm"
      style={{marginBottom:result?'min(48dvh, 185px)':'106px'}}>
      <svg className="absolute inset-0 h-full w-full touch-none select-none" role="img" aria-label={result?'手绘走向对比':'空白画板'}
        style={{cursor:result?'default':'crosshair'}} viewBox={result ? [-reviewPadding,-reviewPadding,1+2*reviewPadding,1+2*reviewPadding].join(' ') : frame && '0 0 '+frame.join(' ')}
        fill="none" strokeLinecap="round" strokeLinejoin="round" onPointerDown={start} onPointerMove={move}
        onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}>
        {result ? <>
          <polyline points={coords(result.answer)} stroke="#c24b0b" strokeWidth="7" vectorEffect="non-scaling-stroke"/>
          <polyline points={coords(result.drawn)} stroke="#215eaf" strokeWidth="4" strokeDasharray="8 6" vectorEffect="non-scaling-stroke"/>
        </> : <>
          <polyline points={coords(ink)} stroke="#215eaf" strokeWidth="4"/>
          <polyline ref={trace} stroke="#215eaf" strokeWidth="4"/>
          {end && <circle cx={end[0]} cy={end[1]} r="5" fill="#215eaf"/>}
        </>}
      </svg>
      <EndpointHints route={route} frame={frame} review={!!result}/>
    </div>
  </div>;
}
