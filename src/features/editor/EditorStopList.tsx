import { useRef, useState } from 'react';
import { List, ChevronDown, ChevronUp, Trash2, GripVertical, Edit3 } from 'lucide-react';
import { orderDrawingStopIndices, type DrawnNode, type DrawnEdge } from '../../utils/routeDrawingGraph';
import type { PlatformChoice } from '../../utils/reverseDirection';

type Props = {
  drawnPoints: DrawnNode[];
  drawnEdges: DrawnEdge[];
  reference?: DrawnNode[];
  selectedPointIdx: number | null;
  reversePending?: boolean;
  pendingPlatforms: number;
  editorStopsOpen: boolean;
  setEditorStopsOpen: (open: boolean) => void;
  onConfirmDirection: () => void;
  onFocus: (index: number, zoom?: number) => void;
  onRename: (index: number, name: string) => void;
  onSwap: (first: string, second: string) => void;
  resolvePlatform: (index: number, choice?: PlatformChoice) => void;
  handleClearStopAtIndex: (index: number) => void;
  handleDeletePointAtIndex: (index: number) => void;
};

export function EditorStopList({
  drawnPoints, drawnEdges, reference, selectedPointIdx, reversePending, pendingPlatforms,
  editorStopsOpen, setEditorStopsOpen, onConfirmDirection, onFocus, onRename, onSwap,
  resolvePlatform, handleClearStopAtIndex, handleDeletePointAtIndex,
}: Props) {
  const [swapSource, setSwapSource] = useState<string>();
  const [swapTarget, setSwapTarget] = useState<string>();
  const stopDrag = useRef<{ id: string; x: number; y: number; moved: boolean } | null>(null);
  const swapEditorStops = (first: string, second: string) => {
    setSwapSource(undefined);
    setSwapTarget(undefined);
    onSwap(first, second);
  };
  const pickStationName = (id: string) => {
    if (swapSource && swapSource !== id) swapEditorStops(swapSource, id);
    else setSwapSource(swapSource === id ? undefined : id);
  };

  const stopAtPointer = (event: React.PointerEvent<HTMLButtonElement>) =>
    document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-swap-stop]')?.getAttribute('data-swap-stop');

  const orderedStopIndices = orderDrawingStopIndices(drawnPoints, drawnEdges, reference);
  if (!orderedStopIndices.length) return null;
  return (
    <div
      className="pointer-events-none absolute top-[3.65rem] bottom-3 left-3 z-20 flex flex-col"
      onClick={e => e.stopPropagation()}
      onMouseDown={e => e.stopPropagation()}
    >
      {!editorStopsOpen ? (
        <button
          type="button"
          onClick={() => setEditorStopsOpen(true)}
          className="pointer-events-auto inline-flex h-9 items-center gap-1.5 rounded-2xl border border-m3-outline-variant/75 bg-m3-surface/96 px-3 text-xs font-bold text-slate-800 shadow-md backdrop-blur-md transition hover:bg-m3-surface"
        >
          <List size={14} className="text-m3-primary" />
          <span>站点 ({orderedStopIndices.length})</span>
          <ChevronDown size={14} className="text-slate-500" />
        </button>
      ) : (
        <div className="pointer-events-auto flex w-[min(calc(100vw-2rem),17.5rem)] md:w-[272px] max-h-[42dvh] md:max-h-full flex-col overflow-hidden rounded-2xl border border-m3-outline-variant/75 bg-m3-surface/96 shadow-xl backdrop-blur-md">
          <div className="flex shrink-0 items-center justify-between border-b border-m3-outline-variant/40 px-3 py-2">
            <div className="flex items-center gap-1.5">
              <List size={14} className="text-m3-primary" />
              <span className="text-xs font-extrabold text-slate-800">站点 ({orderedStopIndices.length})</span>
            </div>
            <button
              type="button"
              onClick={() => setEditorStopsOpen(false)}
              aria-label="收起站点列表"
              className="inline-flex items-center gap-0.5 rounded-lg px-2 py-1 text-[11px] font-bold text-slate-500 transition hover:bg-m3-surface-container hover:text-slate-800"
            >
              <span>收起</span>
              <ChevronUp size={13} />
            </button>
          </div>
          {(reversePending || pendingPlatforms > 0) && <button id="reverse-confirmation" type="button" className="shrink-0 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900"
            onClick={() => {
              const index = drawnPoints.findIndex(point => point.isStop && point.reverseChoices);
              if (index >= 0) {
                onFocus(index, 17);
                document.querySelectorAll('[data-swap-stop]')[orderedStopIndices.indexOf(index)]?.scrollIntoView({ block: 'nearest' });
                return;
              }
              onConfirmDirection();
            }}>{pendingPlatforms ? `待核实 ${pendingPlatforms} 站 · 定位下一站` : '确认走向和运营时间'}</button>}
          <div className="min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain px-2 py-1.5 custom-scrollbar">
            <div className="relative flex flex-col">
              {orderedStopIndices.map((pointIdx, orderPos) => {
                const point = drawnPoints[pointIdx];
                if (!point) return null;
                const isSelected = selectedPointIdx === pointIdx;
                const isFirst = orderPos === 0;
                const isLast = orderPos === orderedStopIndices.length - 1;
                return (
                  <div
                    key={point.id || pointIdx}
                    data-swap-stop={point.id}
                    className={`relative rounded-xl transition-colors ${swapTarget === point.id || swapSource === point.id ? 'outline outline-2 outline-offset-[-2px] outline-m3-primary' : ''} ${
                      isSelected
                        ? 'bg-m3-primary-container/65 ring-1 ring-m3-primary/30'
                        : 'hover:bg-m3-surface-container/70'
                    }`}
                  >
                    {/* Vertical transit rail connecting stops from top to bottom */}
                    {orderedStopIndices.length > 1 && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute left-[17px] w-[2px] bg-m3-primary/28"
                        style={{
                          top: isFirst ? '18px' : '0px',
                          bottom: isLast ? 'calc(100% - 18px)' : '0px',
                        }}
                      />
                    )}
                    <div className="flex items-center gap-2 px-2 py-2 md:py-1.5">
                      <button
                        type="button"
                        onClick={() => onFocus(pointIdx)}
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      >
                        <span
                          className={`relative z-10 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border-2 text-[9px] font-black transition ${
                            isSelected
                              ? 'border-m3-primary bg-m3-primary text-white shadow-sm'
                              : 'border-m3-primary bg-white text-m3-primary'
                          }`}
                        >
                          {orderPos + 1}
                        </span>
                        <span className={`truncate text-xs ${isSelected ? 'font-extrabold text-m3-on-primary-container' : 'font-semibold text-slate-800'}`}>
                          {point.reverseChoices && <span className={point.roadSuggested || point.reverseChoices.length ? 'text-amber-700' : 'text-red-600'}>{point.reviewIncomingRoad ? '核实上段 · ' : '待核实 · '}</span>}
                          {point.name || '未命名站点'}
                        </span>
                      </button>
                      <button type="button" title="拖到另一站互换站名，也可依次点选两站"
                        aria-label={`选择互换站名 · ${point.name}`} aria-pressed={swapSource === point.id}
                        className="workspace-control touch-none shrink-0 cursor-grab rounded-lg p-1.5 text-slate-500 hover:bg-white/80 active:cursor-grabbing"
                        onPointerDown={event => {
                          if (event.button !== 0 || !event.isPrimary) return;
                          stopDrag.current = { id: point.id, x: event.clientX, y: event.clientY, moved: false };
                          event.currentTarget.setPointerCapture(event.pointerId);
                        }}
                        onPointerMove={event => {
                          const drag = stopDrag.current;
                          if (!event.isPrimary || drag?.id !== point.id) return;
                          if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
                          drag.moved = true;
                          setSwapSource(point.id);
                          setSwapTarget(stopAtPointer(event) || undefined);
                        }}
                        onPointerUp={event => {
                          const drag = stopDrag.current;
                          if (!event.isPrimary || drag?.id !== point.id) return;
                          stopDrag.current = null;
                          if (!drag.moved) { pickStationName(point.id); return; }
                          const target = stopAtPointer(event);
                          if (target) swapEditorStops(point.id, target);
                          else { setSwapSource(undefined); setSwapTarget(undefined); }
                        }}
                        onLostPointerCapture={() => {
                          if (stopDrag.current?.id !== point.id) return;
                          stopDrag.current = null;
                          setSwapSource(undefined);
                          setSwapTarget(undefined);
                        }}
                        onClick={event => { if (event.detail === 0) pickStationName(point.id); }}>
                        <GripVertical size={14} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={'重命名 ' + (point.name || '站点')}
                        title="重命名站点"
                        onClick={() => onRename(pointIdx, point.name || '')}
                        className="shrink-0 rounded-lg p-1.5 text-slate-500 transition hover:bg-white/80 hover:text-m3-primary"
                      >
                        <Edit3 size={13} />
                      </button>
                    </div>
                    {isSelected && point.reverseChoices && <div className="flex flex-wrap gap-1 pb-2 pl-9 pr-2 text-[11px]">
                      {point.reverseChoices.map((choice, i) => <button key={i} className="rounded bg-amber-100 p-1 text-amber-900"
                        onClick={() => resolvePlatform(pointIdx, choice)}>{i + 1} · {choice.name !== point.name ? choice.name : null} {choice.meters}米 {choice.direction}</button>)}
                      <button className="rounded bg-white p-1 text-blue-800" onClick={() => resolvePlatform(pointIdx)}>{point.roadSuggested ? '确认建议站台' : '保留本站台'}</button>
                    </div>}
                    {isSelected && (
                      <div className="flex items-center gap-1.5 pb-2 pl-9 pr-2">
                        <button
                          type="button"
                          onClick={() => handleClearStopAtIndex(pointIdx)}
                          title="仅清空此点的站数据，保留节点和连线"
                          className="inline-flex min-h-[28px] items-center gap-1 rounded-lg border border-amber-300/80 bg-amber-50/90 px-2 py-1 text-[11px] font-bold text-amber-800 transition hover:bg-amber-100 active:scale-95"
                        >
                          <span>删除站点</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeletePointAtIndex(pointIdx)}
                          title="删除此节点并去掉其与相邻两点的连线"
                          className="inline-flex min-h-[28px] items-center gap-1 rounded-lg border border-red-200 bg-red-50/95 px-2 py-1 text-[11px] font-bold text-red-700 transition hover:bg-red-100 active:scale-95"
                        >
                          <Trash2 size={11} />
                          <span>删除</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
