import { useRef, useState, type PointerEvent } from 'react';
import type { Point } from '../../utils/localTransit';
import type { gradeFreehand } from '../../utils/memoryRoute';

type Props = {
  strokes: Point[][];
  result?: ReturnType<typeof gradeFreehand>;
  blocked: boolean;
  onStroke: (stroke:Point[])=>void;
  active: {current:Point[]};
};

const coords=(points:Point[])=>points.map(([x,y])=>x+','+y).join(' ');

export function FreehandBoard({strokes,result,blocked,onStroke,active}:Props) {
  const pointer=useRef<number|null>(null);
  const trace=useRef<SVGPolylineElement>(null);
  const [frame,setFrame]=useState<string>();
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
    if (!frame) setFrame('0 0 '+svg.clientWidth+' '+svg.clientHeight);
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
        style={{cursor:result?'default':'crosshair'}} viewBox={result?'-0.09 -0.09 1.18 1.18':frame}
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
    </div>
  </div>;
}
