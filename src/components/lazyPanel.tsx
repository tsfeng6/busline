import { lazy, Suspense, useState, type FunctionComponent } from 'react';

type Exit = { onClose: () => void } | { onBack: () => void };

function message(label: string, exit: Exit, retry?: () => void) {
  return <div className="fixed left-1/2 top-24 z-[120] flex max-w-[94vw] -translate-x-1/2 items-center gap-3 rounded-2xl bg-m3-surface px-4 py-3 text-sm shadow-lg">
    <span role="status">{label}{retry ? '加载失败' : '加载中…'}</span>
    {retry && <button type="button" className="font-semibold text-m3-primary" onClick={retry}>重试</button>}
    <button type="button" onClick={'onClose' in exit ? exit.onClose : exit.onBack}>返回</button>
  </div>;
}

// Keep the map mounted during a download. Only handle import failures here.
export function lazyPanel<P extends object>(label: string, load: () => Promise<FunctionComponent<P>>) {
  let cached: FunctionComponent<P> | undefined;
  return function Panel(props: P & Exit) {
    const createPanel = () => cached ?? lazy<FunctionComponent<P & Exit>>(async () => {
      try {
        cached = await load();
        return { default: cached };
      } catch {
        return { default: (current: P & Exit) => message(label, current, () => setPanel(createPanel)) };
      }
    });
    const [Loaded, setPanel] = useState(createPanel);
    return <Suspense fallback={message(label, props)}><Loaded {...props} /></Suspense>;
  };
}
