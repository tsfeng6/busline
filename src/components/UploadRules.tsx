import { useEffect, useRef, useState } from 'react';
import { BookOpen, X } from 'lucide-react';
import documentText from '../content/route-upload.md?raw';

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

export function UploadRulesText() {
  return <article tabIndex={0} className="min-h-0 select-text break-words space-y-2 overflow-y-auto overscroll-contain border-y border-m3-outline-variant px-5 py-4 text-sm leading-6">{paragraphs}</article>;
}

function RulesDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} aria-label="线路上传规范" onClose={onClose}
    onKeyDown={event => event.stopPropagation()}
    className="m-auto w-[min(94vw,44rem)] rounded-3xl bg-m3-surface p-0 text-left text-m3-on-surface shadow-xl backdrop:bg-black/40">
    <div className="flex max-h-[90dvh] flex-col">
      <header className="flex shrink-0 items-center justify-between py-2 pl-5 pr-3">
        <h2 className="text-lg font-bold">线路上传规范</h2>
        <button type="button" aria-label="关闭线路上传规范" onClick={() => dialog.current?.close()}
          className="grid size-11 place-items-center rounded-xl text-m3-secondary hover:bg-m3-surface-container">
          <X size={18} />
        </button>
      </header>
      <UploadRulesText />
    </div>
  </dialog>;
}

export function UploadRulesButton({ compact = false }: { compact?: boolean }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" aria-haspopup="dialog" aria-label="线路上传规范" title="线路上传规范"
      onClick={() => setOpen(true)}
      className={compact ? 'workspace-control editor-navlink' :
        'workspace-control flex min-h-11 items-center gap-2 rounded-xl bg-m3-primary-container px-4 text-sm font-bold text-m3-on-primary-container'}>
      <BookOpen size={18} aria-hidden="true" />
      {compact ? <span className="hidden sm:inline">上传规范</span> : '线路上传规范'}
    </button>
    {open && <RulesDialog onClose={() => setOpen(false)} />}
  </>;
}
