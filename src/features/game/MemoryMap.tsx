import { useEffect, useRef } from 'react';
import type { AMapMap } from '../../types/amap';
import type { Point } from '../../utils/localTransit';
import type { MemoryRoute, MemorySketch } from '../../utils/memoryRoute';

export function fitSketch(map: AMapMap, route: MemoryRoute, extra: Point[] = []) {
  let west = 180, south = 90, east = -180, north = -90;
  function include([lng, lat]: Point) {
    west = Math.min(west, lng);
    east = Math.max(east, lng);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  route.path.forEach(include);
  extra.forEach(include);
  const Bounds = window.AMap?.Bounds;
  if (!Bounds) return;
  const h = map.getSize().height;
  map.setBounds(new Bounds([west, south], [east, north]), true,
    [Math.min(h * .24, 125), Math.min(h * .37, extra.length ? 215 : 180), 45, 84]);
}

export function MemoryMap({map, route, sketch}: {
  map: AMapMap; route: MemoryRoute; sketch: MemorySketch;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const context = canvas.getContext('2d');
    if (!context) return;
    const ctx = context;
    let frame = 0;
    const render = () => {
      frame = 0;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (canvas.width !== Math.round(w*ratio) || canvas.height !== Math.round(h*ratio)) {
        canvas.width = Math.round(w*ratio);
        canvas.height = Math.round(h*ratio);
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0,0,w,h);
      ctx.lineJoin = ctx.lineCap = 'round';
      function line(points: Point[], color: string, width: number, dashed = false) {
        ctx.beginPath();
        points.forEach((point, index) => {
          const {x,y} = map.lngLatToContainer(point);
          if (!index) ctx.moveTo(x,y);
          else ctx.lineTo(x,y);
        });
        ctx.setLineDash(dashed ? [10,7] : []);
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      function dot(point: Point, color: string, r: number) {
        const {x,y} = map.lngLatToContainer(point);
        if (x < -20 || y < -20 || x > w+20 || y > h+20) return;
        ctx.beginPath();
        ctx.arc(x,y,r,0,2*Math.PI);
        ctx.fillStyle=color;
        ctx.fill();
        ctx.strokeStyle='white';
        ctx.lineWidth=1.6;
        ctx.stroke();
      }
      line(route.path,'#c24b0b',7);
      for (const stop of route.stops) dot(stop.point,'#c24b0b',6);
      line(sketch.path,'#215eaf',4,true);
      for (const stop of sketch.stops) dot(stop,'#215eaf',4);
    };
    const update = () => { if (!frame) frame = requestAnimationFrame(render); };
    const events = ['mapmove','zoomchange','moveend','zoomend','resize'];
    for (const event of events) map.on(event,update);
    update();
    return () => {
      for (const event of events) map.off(event,update);
      cancelAnimationFrame(frame);
    };
  },[map,route,sketch]);
  return <canvas ref={ref} aria-hidden="true" className="pointer-events-none absolute inset-0 z-20 h-full w-full"/>;
}
