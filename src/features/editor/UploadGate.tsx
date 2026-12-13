import { useEffect, useRef, useState, type ReactNode } from 'react';
import documentText from '../../content/route-upload.md?raw';
import { uploadVersion } from '../../utils/contributionAgreement';
import { routeEditRequest } from '../../utils/routeEditClient';

type Receipt = { account: string; version: string; acceptedAt: number | null };
const path = '/upload-consent';
// Only cache successful responses within this page. The server checks the database on submission.
const signedAccounts = new Set<string>();

// Render the bundled document as text, never as uploaded HTML.
const paragraphs = documentText.split('\n').map((raw, index) => {
  const line = raw.trim();
  if (!line || line.startsWith('# ') || line.startsWith('```')) return null;
  if (line.startsWith('## ')) return <h3 key={index} className="mt-6 border-t border-m3-outline-variant pt-4 text-base font-bold text-m3-primary">{line.slice(3)}</h3>;
  if (line.startsWith('### ')) return <h4 key={index} className="mt-4 font-bold">{line.slice(4)}</h4>;
  const text = line.replace(/^> /, '').replace(/^- \[ \] /, '□ ').replace(/^- /, '• ');
  return <p key={index} className={raw.startsWith('     ') ? 'pl-10' : raw.startsWith(' ') ? 'pl-5' : ''}>
    {text.split('**').map((part, i) => i % 2 ? <strong key={i}>{part}</strong> : part)}
  </p>;
});

export function UploadGate({ account, onBack, children }: {
  account: string; onBack?: () => void; children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);

  const [state, setState] = useState<'checking' | 'read' | 'saving' | 'failed' | 'signed'>(() => signedAccounts.has(account) ? 'signed' : 'checking');
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (state !== 'checking') {
      if (state !== 'signed' && !dialog.current?.open) dialog.current?.showModal();
      return;
    }
    const controller = new AbortController();
    routeEditRequest<Receipt>(path, undefined, controller.signal).then(receipt => {
      if (controller.signal.aborted) return;
      if (receipt.account !== account || receipt.version !== uploadVersion) throw Error('账号或规范版本已变化，请刷新页面。');
      if (receipt.acceptedAt) signedAccounts.add(account);
      setState(receipt.acceptedAt ? 'signed' : 'read');
    }).catch(reason => {
      if (controller.signal.aborted) return;
      setError(reason.message);
      setState('failed');
    });
    return () => controller.abort();
  }, [account, state]);

  async function sign() {
    if (!checked || state !== 'read') return;
    setState('saving');
    setError('');
    try {
      const receipt = await routeEditRequest<Receipt>(path, { method: 'POST', body: { account, version: uploadVersion, accepted: true } });
      if (receipt.account !== account || receipt.version !== uploadVersion || !receipt.acceptedAt) throw Error('签署未完成，请重试。');
      signedAccounts.add(account);
      setState('signed');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '签署失败，请重试。');
      setState('read');
    }
  }
  function leave() {
    if (state === 'saving') return;
    if (onBack) onBack();
    else window.location.assign('/');
  }
  if (state === 'checking') return null;
  if (state === 'signed') return children;
  const reading = state === 'read' || state === 'saving';
  return <dialog ref={dialog} aria-labelledby="upload-title" onCancel={event => { event.preventDefault(); leave(); }}
    className="m-auto w-[min(94vw,44rem)] rounded-3xl bg-m3-surface p-0 text-m3-on-surface shadow-xl backdrop:bg-black/40">
    <div className="flex max-h-[90dvh] flex-col">
      <header className="px-5 py-4">
        <h2 id="upload-title" className="text-lg font-bold">线路上传规范</h2>
        <p className="text-xs text-m3-secondary">含《贡献者协议》 · 同一账号每个版本只需签署一次</p>
      </header>
      {reading && <article tabIndex={0} className="min-h-0 select-text space-y-2 overflow-y-auto overscroll-contain border-y border-m3-outline-variant px-5 py-4 text-sm leading-6">{paragraphs}</article>}
      <footer className="space-y-3 p-5 text-sm">
        {error && <p role="alert" className="text-red-600">{error}</p>}
        {reading && <label className="flex items-start gap-2">
          <input className="mt-1" type="checkbox" checked={checked} disabled={state === 'saving'} onChange={e => setChecked(e.target.checked)} />
          我已阅读并同意《线路上传规范》及其中的《贡献者协议》，适用于本账号此后提交的贡献。
        </label>}
        <div className="flex justify-end gap-3">
          <button className="px-3" disabled={state === 'saving'} onClick={leave}>返回地图</button>
          {state === 'failed' && <button onClick={() => { setError(''); setState('checking'); }}>重试</button>}
          {reading && <button className="editor-primary rounded-xl px-4 py-2 font-bold disabled:opacity-40" disabled={!checked || state === 'saving'} onClick={sign}>
            {state === 'saving' ? '正在签署…' : '同意并签署'}
          </button>}
        </div>
      </footer>
    </div>
  </dialog>;
}
