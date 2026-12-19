import { useEffect, useRef, useState, type RefObject } from 'react';
import { ChevronDown, ListOrdered, Minus, Plus, X } from 'lucide-react';
import type { AMapMap } from '../../types/amap';
import { orderDrawingStopIndices } from '../../utils/routeDrawingGraph';
import { BUS_CATEGORIES, STOP_MODES } from '../../utils/routeTags';
import { DrawingTools } from './DrawingTools';
import { DrawingContextMenu } from './DrawingContextMenu';
import { StopNameDialog } from './StopNameDialog';
import { EditorStopList } from './EditorStopList';
import { usePracticeDrawing } from './usePracticeDrawing';
import { completedStep, practiceSteps, type PracticeSnapshot } from './practiceSteps';
import './practice.css';

type Props = { source: AMapMap; finish: () => void };

export default function MapPractice({ source, finish }: Props) {
  const surface = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<AMapMap>();
  const [error, setError] = useState(false);
  const [run, setRun] = useState(0);
  useEffect(() => {
    const sdk = window.AMap;
    if (!surface.current || !sdk) { setError(true); return; }
    const root = document.getElementById('root');
    const wasInert = root?.inert;
    const previous = document.activeElement;
    try {
      const current = new sdk.Map(surface.current, {
        center: source.getCenter(), zoom: Math.max(15, source.getZoom()), viewMode: '2D', mapStyle: 'busline-light',
      });
      if (root) root.inert = true;
      setMap(current);
      return () => {
        if (root) root.inert = Boolean(wasInert);
        current.destroy();
        if (previous instanceof HTMLElement) previous.focus();
      };
    } catch { setError(true); }
  }, [source]);
  return <section data-drawing-practice="" role="dialog" aria-modal="true" aria-label="地图练习" className="editor-workspace practice-screen">
    <div className="practice-map" ref={surface}/>
    <header className="editor-topbar">
      <strong>地图练习</strong>
      <span className="text-xs text-m3-secondary">不保存 · 不提交</span>
      <button className="ml-auto editor-navlink" onClick={finish}><X size={17}/>退出练习</button>
    </header>
    {error && <div className="practice-coach">地图未能加载，请退出后重试。</div>}
    {map && <Session key={run} map={map} surface={surface} restart={()=>setRun(run+1)} finish={finish}/>}
  </section>;
}

function Session({ map, surface, restart, finish }: {
  map: AMapMap; surface: RefObject<HTMLDivElement | null>; restart: () => void; finish: () => void;
}) {
  const d = usePracticeDrawing(map, surface);
  const { actions, menu, points, edges, selected, mode } = d;
  const [step, setStep] = useState(0);
  const [list,setList] = useState(false);
  const [index,setIndex] = useState(false);
  const [preview,setPreview] = useState(false);
  const [line,setLine] = useState('练习线路');
  const [category,setCategory] = useState<string>(BUS_CATEGORIES[0]);
  const [stopMode,setStopMode] = useState<string>(STOP_MODES[0]);
  const stops = points.filter(p=>p.isStop);
  const snapshot: PracticeSnapshot = {
    points: points.length, edges: edges.length, stops: stops.length, mode, history: d.historyAction,
    stationText: JSON.stringify(stops.map(p=>[p.name,p.stopType,p.timedNote])),
    locations: JSON.stringify(stops.map(p=>[p.lng,p.lat])), list, info: preview && d.info,
  };
  const previous = useRef(snapshot);
  useEffect(() => {
    if (completedStep(step, previous.current, snapshot)) setStep(step+1);
    previous.current = snapshot;
  });
  const [title, description, target] = practiceSteps[step];
  const free = step === practiceSteps.length-1;
  const naming = d.naming !== null || Boolean(d.insertion);
  function jump(i: number) {
    setIndex(false); setList(false); d.setInfo(false); setPreview(false); setStep(i);
  }
  const highlighted = target === 'P' && (selected === null || points[selected]?.isStop) ? 'V' : target;
  return <>
    <div className="practice-canvas" data-target={highlighted}>
      <DrawingTools editorLineStatus="normal" setEditorLineStatus={()=>{}} drawingSubMode={mode}
        setDrawingSubMode={d.setMode} pointCount={points.length} edgeCount={edges.length}
        selectedPointIdx={selected} selectedEdgeId={d.edge} isSelectedStop={selected!==null && !!points[selected]?.isStop}
        canUndo={d.canUndo} canRedo={d.canRedo} handleUndo={d.undo} handleRedo={d.redo}
        hasExistingDirection={false} wasSuspended={false} handleAddStopAtSelected={actions.handleAddStopAtSelected}
        handleClearStopAtIndex={actions.handleClearStopAtIndex} handleDeleteDrawingEdge={actions.handleDeleteDrawingEdge}
        handleDeletePointAtIndex={actions.handleDeletePointAtIndex} openNoticeManually={()=>setIndex(!index)}
        handleOpenSubmitDialog={()=>{setPreview(false);setList(false);d.setInfo(true);}} editorSubmitting={d.busy}
        showExitConfirm={false} setShowExitConfirm={finish} onDiscard={finish} endEditorDrawing={finish}/>
      <button className="practice-list" onClick={()=>{setList(!list);d.setInfo(false);}}><ListOrdered size={17}/>站序 {stops.length}</button>
      <div className="editor-zoom">
        <button aria-label="放大地图" onClick={()=>map.zoomIn()}><Plus size={18}/></button>
        <button aria-label="缩小地图" onClick={()=>map.zoomOut()}><Minus size={18}/></button>
      </div>
      <div className="practice-coach">
        <div className="flex items-center gap-2">
          <button className="flex items-center gap-1 font-bold text-m3-primary" aria-expanded={index} onClick={()=>setIndex(!index)}>
            {step+1} / {practiceSteps.length} <ChevronDown size={14}/>
          </button>
          <strong>{title}</strong>
          {free ? <button className="ml-auto" onClick={finish}>完成</button> :
            <button className="ml-auto text-xs text-m3-secondary" onClick={()=>jump(step+1)}>跳过</button>}
        </div>
        <p key={step} aria-live="polite">{d.busy ? '正在沿道路规划…' : d.hint || (mode==='cut' && d.cut!==null ? '再点另一个节点，切断两点之间的线路。' : description)}</p>
        {index && <nav aria-label="练习目录">
          {practiceSteps.map(([label],i)=><button key={label} aria-current={i===step?'step':undefined} onClick={()=>jump(i)}>{i+1}　{label}</button>)}
          <details className="p-2">
            <summary>正式绘制与审核</summary>
            <p>在工作区新建、导入，或搜索已有线路加入修改。修改前先核对城市和方向。</p>
            <p>在线路信息中填写运营时间和来源。若只在特定日期开行，选择分日期运营。</p>
            <p>检查站点类型和走向，按顺序提交。到「我的提交」查看审核结果和退回原因。</p>
          </details>
          <button disabled={d.busy} onClick={restart}>清空重练</button>
        </nav>}
      </div>
    </div>
    {(list || d.info) && <aside className="practice-panel">
      <div className="flex items-center justify-between border-b border-m3-outline-variant p-3">
        <strong>{list?'站序':preview?'提交预览':'线路信息'}</strong>
        <button aria-label="关闭面板" onClick={()=>{setList(false);d.setInfo(false);}}><X size={20}/></button>
      </div>
      {list ? <>
        {!stops.length && <p className="p-4">先在地图上点出起点。</p>}
        <EditorStopList drawnPoints={points} drawnEdges={edges} selectedPointIdx={selected} pendingPlatforms={0}
          onConfirmDirection={()=>{}} resolvePlatform={actions.resolvePlatform} onSwap={actions.swapEditorStops}
          handleClearStopAtIndex={actions.handleClearStopAtIndex} handleDeletePointAtIndex={actions.handleDeletePointAtIndex}
          onFocus={i=>{d.setEdge(null);d.setSelected(i);map.setCenter([points[i].lng,points[i].lat]);}}
          onRename={d.rename}/>
      </> : <div className="grid gap-3 overflow-auto p-4">
        {preview ? <>
          <strong>{line} · {stops.length} 站</strong>
          <p>{category} · {stopMode}</p>
          <p>{orderDrawingStopIndices(points, edges).map(i=>points[i].name).join(' → ')}</p>
          <p>正式绘制时，补充运营时间和资料来源后，在工作区按顺序提交。可在「我的提交」查看进度。</p>
          <p>审核员可切换修改前后。红虚线表示原走向，蓝实线表示新走向。</p>
          <button className="editor-primary rounded-lg p-2" onClick={()=>d.setInfo(false)}>继续练习</button>
        </> : <>
          <label>线路名称<input value={line} onChange={e=>setLine(e.target.value)}/></label>
          <label>线路类型<select value={category} onChange={e=>setCategory(e.target.value)}>{BUS_CATEGORIES.map(c=><option key={c}>{c}</option>)}</select></label>
          <label>停站方式<select value={stopMode} onChange={e=>setStopMode(e.target.value)}>{STOP_MODES.map(c=><option key={c}>{c}</option>)}</select></label>
          <button className="editor-primary rounded-lg p-2" disabled={!line.trim() || stops.length<2} onClick={()=>setPreview(true)}>预览提交（练习）</button>
          {stops.length<2 && <p>至少添加两个站点。</p>}
        </>}
      </div>}
    </aside>}
    {menu.drawingMenu && <DrawingContextMenu menu={menu.drawingMenu} menuRef={menu.drawingMenuRef} points={points}
      onClose={menu.closeDrawingMenu} onMove={actions.beginStationMove} onRename={d.rename} onInsert={d.setInsertion}
      onClearStop={actions.handleClearStopAtIndex} onDeleteEdge={actions.handleDeleteDrawingEdge} onDeletePoint={actions.handleDeletePointAtIndex}/>}
    {actions.stationMoveOverlay}
    {naming && <StopNameDialog editorPage inserting={!!d.insertion} {...d.namingProps}/>}
  </>;
}
