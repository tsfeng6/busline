import type { Dispatch, SetStateAction } from 'react';
import { PenTool, Info, Magnet, MapPinPlus, MousePointer2, Redo2, Scissors, Trash2, Undo2, X } from 'lucide-react';
import type { DrawingSubMode } from './drawingState';

type LineStatus = 'normal' | 'suspended' | 'deleted';
type DrawingToolsProps = {
  editorLineStatus: LineStatus;
  setEditorLineStatus: Dispatch<SetStateAction<LineStatus>>;
  drawingSubMode: DrawingSubMode;
  setDrawingSubMode: Dispatch<SetStateAction<DrawingSubMode>>;
  pointCount: number;
  edgeCount: number;
  selectedPointIdx: number | null;
  selectedEdgeId: string | null;
  isSelectedStop: boolean;
  canUndo: boolean;
  canRedo: boolean;
  hasExistingDirection: boolean;
  wasSuspended: boolean;
  handleAddStopAtSelected: () => void;
  handleClearStopAtIndex: (index: number) => void;
  handleDeleteDrawingEdge: (id: string) => void;
  handleDeletePointAtIndex: (index: number) => void;
  handleUndo: () => void;
  handleRedo: () => void;
  openNoticeManually: () => void;
  handleOpenSubmitDialog: () => void;
  editorSubmitting: boolean;
  showExitConfirm: boolean;
  setShowExitConfirm: (confirm: boolean) => void;
  onDiscard: () => void;
  endEditorDrawing: () => void;
};

const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
function shortcut(label: string, letter: string) {
  const key = 'Shift+' + letter;
  return { 'aria-keyshortcuts': key, 'data-key': key, title: label + '（' + key + '）' };
}

const editorControl = 'workspace-control rounded-xl bg-m3-surface-container px-3 py-2 text-sm font-bold text-m3-on-surface hover:bg-m3-primary-container disabled:opacity-40';
const toolGroup = 'inline-flex items-center gap-1 rounded-xl bg-m3-surface-container-low p-1 border border-m3-outline-variant/70';
const segBtn = (active: boolean, danger = false) =>
  `workspace-control inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-35 ${
    active
      ? danger
        ? 'bg-red-600 text-white shadow-sm'
        : 'bg-m3-primary text-m3-on-primary shadow-sm'
      : 'text-m3-on-surface hover:bg-m3-primary-container/70'
  }`;
const groupIconBtn = 'workspace-control inline-flex h-8 w-8 items-center justify-center rounded-lg text-m3-on-surface hover:bg-m3-primary-container/80 disabled:opacity-35';

export function DrawingTools({
  editorLineStatus, setEditorLineStatus, drawingSubMode, setDrawingSubMode, pointCount, edgeCount,
  selectedPointIdx, selectedEdgeId, isSelectedStop, canUndo, canRedo, hasExistingDirection, wasSuspended,
  handleAddStopAtSelected, handleClearStopAtIndex, handleDeleteDrawingEdge, handleDeletePointAtIndex,
  handleUndo, handleRedo, openNoticeManually, handleOpenSubmitDialog, editorSubmitting, showExitConfirm,
  setShowExitConfirm, onDiscard, endEditorDrawing,
}: DrawingToolsProps) {
  const isEditorDeleted = editorLineStatus === 'deleted';
  return <>
    <div className="editor-tool-row">
      <DrawingRail isEditorDeleted={isEditorDeleted} drawingSubMode={drawingSubMode} setDrawingSubMode={setDrawingSubMode} pointCount={pointCount} edgeCount={edgeCount} selectedPointIdx={selectedPointIdx} canUndo={canUndo} canRedo={canRedo} handleAddStopAtSelected={handleAddStopAtSelected} handleUndo={handleUndo} handleRedo={handleRedo} editorSubmitting={editorSubmitting}/>
      <div className="studio-actions">
      <details className="studio-more" key={selectedEdgeId ?? selectedPointIdx}
        hidden={showExitConfirm || (!hasExistingDirection && selectedPointIdx === null && !selectedEdgeId)}
        onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false; }}
        onKeyDown={event => { if (event.key === 'Escape') event.currentTarget.open = false; }}>
        <summary>
          {isEditorDeleted ? '不存在' : editorLineStatus === 'suspended' ? '停运' : '更多'}
        </summary>
        <div className="studio-options">
      <div hidden={selectedPointIdx === null && !selectedEdgeId} className={toolGroup} role="group" aria-label="删除站点或节点">
        <button
          type="button"
          onClick={() => selectedPointIdx !== null && handleClearStopAtIndex(selectedPointIdx)}
          disabled={isEditorDeleted || selectedPointIdx === null || !isSelectedStop}
          {...shortcut('删除站点：仅清空此点的站数据，保留节点和连线', 'R')}
          className="workspace-control inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-bold text-amber-800 transition hover:bg-amber-100/80 disabled:opacity-35"
        >
          <span>删除站点</span>
        </button>
        <button
          type="button"
          onClick={() => {
            if (selectedEdgeId) handleDeleteDrawingEdge(selectedEdgeId);
            else if (selectedPointIdx !== null) handleDeletePointAtIndex(selectedPointIdx);
          }}
          disabled={isEditorDeleted || (!selectedEdgeId && selectedPointIdx === null)}
          {...shortcut('删除所选节点或线段', 'D')}
          className="workspace-control inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-bold text-red-700 transition hover:bg-red-100/80 disabled:opacity-35"
        >
          <Trash2 size={13}/>
          <span>{selectedEdgeId ? '删除线段' : '删除节点'}</span>
        </button>
      </div>

      {/* Group 4: Route Status (existing route only) */}
      {hasExistingDirection && (
        <div className={toolGroup} role="group" aria-label="线路状态">
          <button
            type="button"
            disabled={isEditorDeleted}
            aria-pressed={editorLineStatus === 'suspended'}
            onClick={() => setEditorLineStatus(s => s === 'suspended' ? 'normal' : 'suspended')}
            className={`workspace-control rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-35 ${
              editorLineStatus === 'suspended'
                ? 'bg-slate-700 text-white shadow-sm'
                : 'text-slate-700 hover:bg-slate-200/80'
            }`}
          >停运线路</button>
          <button
            type="button"
            aria-pressed={isEditorDeleted}
            onClick={() => setEditorLineStatus(s => s === 'deleted' ? (wasSuspended ? 'suspended' : 'normal') : 'deleted')}
            className={`workspace-control rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
              isEditorDeleted
                ? 'bg-red-600 text-white shadow-sm'
                : 'text-red-700 hover:bg-red-100/80'
            }`}
          >不存在线路</button>
        </div>
      )}

        </div>
      </details>
      <div className="ml-auto inline-flex flex-wrap items-center justify-end gap-1.5">
        <button type="button" className={groupIconBtn + ' bg-m3-surface-container-low border border-m3-outline-variant/70'} onClick={openNoticeManually} disabled={isEditorDeleted} aria-label="绘制帮助" title="绘制帮助"><Info size={16}/></button>
        <button type="button" className="workspace-control rounded-xl bg-m3-primary px-3.5 py-2 text-xs font-bold text-m3-on-primary shadow-sm disabled:opacity-40"
          onClick={handleOpenSubmitDialog} disabled={editorSubmitting}>线路信息</button>
        {showExitConfirm ? <>
          <button type="button" className={editorControl + ' text-xs py-1.5'} onClick={onDiscard}>放弃</button>
          <button type="button" className={editorControl + ' text-xs py-1.5'} onClick={() => setShowExitConfirm(false)}>继续</button>
        </> : <button type="button" className={groupIconBtn + ' bg-m3-surface-container-low border border-m3-outline-variant/70'} onClick={() => pointCount ? setShowExitConfirm(true) : endEditorDrawing()} aria-label="退出编辑" title="退出编辑"><X size={16}/></button>}
      </div>
      </div>
    </div>
  </>;
}

type RailProps = Pick<DrawingToolsProps, 'drawingSubMode' | 'setDrawingSubMode' | 'pointCount' | 'edgeCount' | 'selectedPointIdx' | 'canUndo' | 'canRedo' | 'handleAddStopAtSelected' | 'handleUndo' | 'handleRedo' | 'editorSubmitting'> & {isEditorDeleted?: boolean};

export function DrawingRail({isEditorDeleted = false, drawingSubMode, setDrawingSubMode, pointCount, edgeCount, selectedPointIdx, canUndo, canRedo, handleAddStopAtSelected, handleUndo, handleRedo, editorSubmitting}: RailProps) {
  return <div className="studio-rail" role="group" aria-label="绘制工具">
        <button type="button" className={segBtn(!isEditorDeleted && drawingSubMode === 'select')} onClick={() => setDrawingSubMode('select')} disabled={isEditorDeleted || !pointCount} aria-pressed={!isEditorDeleted && drawingSubMode === 'select'} {...shortcut('选择节点或线段，长按站点可移动', 'V')}><MousePointer2 size={14}/><span>选择</span></button>
        <button type="button" className={segBtn(!isEditorDeleted && drawingSubMode === 'straight')} onClick={() => setDrawingSubMode('straight')} disabled={isEditorDeleted} aria-pressed={!isEditorDeleted && drawingSubMode === 'straight'} {...shortcut('直线连接', 'L')}><PenTool size={14}/><span>直线</span></button>
        <button type="button" className={segBtn(!isEditorDeleted && drawingSubMode === 'snap')} onClick={() => setDrawingSubMode('snap')} disabled={isEditorDeleted} aria-pressed={!isEditorDeleted && drawingSubMode === 'snap'} {...shortcut('智能吸附', 'S')}><Magnet size={14}/><span>吸附</span></button>
      <button type="button" className={segBtn(false) + ' min-h-10 whitespace-nowrap rounded-xl border border-m3-outline-variant/70 bg-m3-surface-container-low'}
        onClick={handleAddStopAtSelected} disabled={isEditorDeleted || editorSubmitting || selectedPointIdx === null}
        aria-label="添加站点" {...shortcut('添加站点', 'P')}>
        <MapPinPlus size={15}/><span>添加站点</span>
      </button>

      {/* Standalone: Cut Segment */}
      <button
        type="button"
        onClick={() => setDrawingSubMode(m => m === 'cut' ? 'snap' : 'cut')}
        disabled={isEditorDeleted || !edgeCount}
        aria-pressed={!isEditorDeleted && drawingSubMode === 'cut'}
        {...shortcut('切断两站间线路', 'X')}
        className={`workspace-control inline-flex items-center gap-1 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors disabled:opacity-35 ${
          !isEditorDeleted && drawingSubMode === 'cut'
            ? 'border-red-600 bg-red-600 text-white shadow-sm'
            : 'border-m3-outline-variant/70 bg-m3-surface-container-low text-m3-on-surface hover:bg-red-50 hover:text-red-700'
        }`}
      ><Scissors size={14}/><span>切断</span></button>

      {/* Group 3: History */}
      <div className={toolGroup} role="group" aria-label="撤销重做">
        <button type="button" className={groupIconBtn + ' w-auto gap-1 px-2'} data-key={mac ? '⌘Z' : 'Ctrl+Z'} onClick={handleUndo} disabled={isEditorDeleted || !canUndo} aria-label="撤销" aria-keyshortcuts="Control+Z Meta+Z" title="撤销（Ctrl/⌘ + Z）"><Undo2 size={16}/></button>
        <button type="button" className={groupIconBtn + ' w-auto gap-1 px-2'} data-key={mac ? '⇧⌘Z' : 'Ctrl+Y'} onClick={handleRedo} disabled={isEditorDeleted || !canRedo} aria-label="重做" aria-keyshortcuts="Control+Y Control+Shift+Z Meta+Shift+Z" title="重做（Ctrl + Y 或 Ctrl/⌘ + Shift + Z）"><Redo2 size={16}/></button>
      </div>

      </div>;
}
