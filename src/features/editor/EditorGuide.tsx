import { useCallback, useEffect, useRef, useState } from 'react';
import { CircleHelp, Magnet, MapPinPlus, MousePointer2, PenTool, Scissors, Undo2, Redo2 } from 'lucide-react';

const seenKey = 'busline.editor.guide.v1';
const lessons = [
  ['试着画一段线路', '跟着亮点连接三站，熟悉绘制和提交。练习不会写入工作区。'],
  ['连接三站', '依次点击亮点，画出两段线路。'],
  ['编辑站点', '用选择工具点选节点，再点加站。站序里可以改名、改类型或拖动排序。长按站点可移站。'],
  ['绘制工具', '从左到右是选择、直线、吸附、加站、切断、撤销和重做。删除站点保留节点，删除节点会影响连线。'],
  ['管理工作区', '登录后可新建、导入或搜索线路修改。有站点后，可在站序和工作区之间切换。'],
  ['查看地图', '拖动平移，滚轮或双指缩放。点击站序中的站名可定位，收起工作区可扩大地图。'],
  ['检查与提交', '在线路信息里核对标签、运营时间和走向。回到工作区处理提示，按顺序提交，在「我的提交」查看进度。'],
  ['核对变更', '审核员可在队列中对比修改前后的线路。红色虚线是原走向，蓝色实线是新走向。'],
] as const;

const points = [[16, 73], [49, 48], [84, 23]];
function Practice({ count, advance }: { count: number; advance: () => void }) {
  return <div className="guide-practice">
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 22H100M0 74H100M16 0V100M84 0V100M49 0V100M0 48H100" stroke="white" strokeWidth="6" fill="none"/>
      {['M16 73H30L49 48', 'M49 48H66L84 23'].map((d, i) =>
        <path key={d} d={d} stroke={count > i+1 ? 'currentColor' : '#a0b4c9'} strokeWidth="4" vectorEffect="non-scaling-stroke"
          strokeDasharray={count > i+1 ? undefined : '4 6'} strokeLinejoin="round" fill="none"/>)}
    </svg>
    {points.map(([x,y],i) => <button key={x} type="button" style={{left:x+'%',top:y+'%'}}
      aria-label={'绘制第'+(i+1)+'站'} disabled={count !== i} data-done={count > i} onClick={advance}>{i+1}</button>)}
  </div>;
}

export function EditorGuide({ auto }: { auto: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [step,setStep] = useState(0);
  const [count,setCount] = useState(0);
  const [title,body] = lessons[step];
  const open = useCallback(() => {
    setStep(0);
    setCount(0);
    dialog.current?.showModal();
  }, []);
  function finish() {
    dialog.current?.close();
    try { localStorage.setItem(seenKey,'1'); } catch { /* Private browsing */ }
  }
  useEffect(() => {
    if (!auto || document.querySelector('dialog[open]')) return;
    try { if (localStorage.getItem(seenKey)) return; } catch { return; }
    open();
  }, [auto, open]);
  return <>
    <button type="button" className="workspace-control editor-navlink" onClick={open} aria-label="新手引导" title="新手引导">
      <CircleHelp size={17}/><span className="hidden sm:inline">引导</span>
    </button>
    <dialog ref={dialog} onCancel={finish} className="studio-guide workspace-dialog" aria-labelledby="guide-title">
      <div key={step} className="guide-step">
        {step===0 && <svg viewBox="0 0 320 66" aria-hidden="true" className="mb-4 w-full text-m3-primary">
          <path d="M0 51H122L164 15H320" fill="none" stroke="currentColor" strokeWidth="4"/>
          {[[48,51],[143,33],[263,15]].map(([x,y])=><circle key={x} cx={x} cy={y} r="7" fill="white" stroke="currentColor" strokeWidth="4"/>)}
        </svg>}
        <div className="flex items-center justify-between">
          <h2 id="guide-title" className="text-lg font-bold">{title}</h2>
          <span className="text-xs text-m3-secondary">{step ? step+' / 7' : '新手引导'}</span>
        </div>
        {step===1 && <Practice count={count} advance={()=>setCount(count+1)}/>}
        {step===3 && <div className="my-4 flex justify-between text-m3-primary">
          {[MousePointer2,PenTool,Magnet,MapPinPlus,Scissors,Undo2,Redo2].map(Icon=><Icon key={Icon.displayName} size={20}/>)}
        </div>}
        {step===2 && <div className="guide-sample"><b>02　沙凤一路</b><span className="text-teal-700">招呼站</span></div>}
        {step===4 && <div className="guide-sample"><b>站序 27</b><span className="text-m3-primary">工作区 2</span></div>}
        {step===5 && <div className="guide-sample"><b>广州</b><span>−　　＋</span></div>}
        {step===6 && <div className="guide-sample"><b>线路信息</b><span>→</span><span className="text-m3-primary">按顺序提交审核</span></div>}
        {step===7 && <div className="guide-sample">
          <span className="border-b-2 border-dashed border-red-600 pb-1">修改前</span>
          <span className="border-b-2 border-m3-primary pb-1">修改后</span>
        </div>}
        <p aria-live="polite" className="mt-3 mb-5 text-sm leading-6 text-m3-secondary">{step===1 && count===3 ? '三站已连成线。接下来看看怎样编辑站点。' : body}</p>
      </div>
      <div className="flex items-center gap-3 text-sm">
        <button type="button" onClick={finish}>{step ? '退出引导' : '跳过'}</button>
        <div className="flex-1"/>
        {step>0 && <button type="button" onClick={()=>step===1 && count ? setCount(count-1) : setStep(step-1)}>
          {step===1 && count ? '撤销' : '上一步'}</button>}
        <button type="button" className="workspace-control editor-primary rounded-lg px-3 py-2 font-bold"
          onClick={()=>step===7 ? finish() : setStep(step+1)}>{step===0?'开始练习':step===7?'完成':step===1 && count<3?'跳过练习':'下一步'}</button>
      </div>
    </dialog>
  </>;
}
