import { lazy, Suspense, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CircleHelp } from 'lucide-react';
import type { AMapMap } from '../../types/amap';

const seenKey = 'busline.editor.guide.v2';
const Practice = lazy(() => import('./MapPractice'));

export function EditorGuide({ auto, map }: { auto: boolean; map: AMapMap | null }) {
  const [state, setState] = useState<'closed' | 'invite' | 'practice'>('closed');
  useEffect(() => {
    if (!auto) {
      setState(current => current === 'invite' ? 'closed' : current);
      return;
    }
    if (!map || document.querySelector('dialog[open]')) return;
    try {
      if (!localStorage.getItem(seenKey)) setState('invite');
    } catch { /* The manual entry is still available. */ }
  }, [auto, map]);

  function close() {
    setState('closed');
    try { localStorage.setItem(seenKey, '1'); } catch { /* Storage is optional. */ }
  }

  return <>
    <button type="button" className="workspace-control editor-navlink" onClick={() => setState(map ? 'practice' : 'invite')}
      aria-label="新手引导" title="地图练习">
      <CircleHelp size={17}/><span className="hidden sm:inline">引导</span>
    </button>
    {state === 'invite' && <div className="practice-invite" role="region" aria-label="地图练习">
      <strong>在地图上试画一条线路</strong>
      <p>练习不会保存或提交。</p>
      <div className="flex justify-between">
        <button type="button" onClick={close}>跳过</button>
        <button type="button" className="editor-primary rounded-lg px-3 py-2" disabled={!map}
          onClick={() => setState('practice')}>{map ? '开始练习' : '地图加载中…'}</button>
      </div>
    </div>}
    {state === 'practice' && map && createPortal(
      <Suspense fallback={<button className="practice-invite" onClick={close}>正在打开地图练习 · 取消</button>}>
        <Practice source={map} finish={close}/>
      </Suspense>, document.body)}
  </>;
}
