import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Ellipsis } from 'lucide-react';

const item = 'block w-full rounded-lg px-3 py-2 text-left text-xs font-semibold hover:bg-m3-primary-container';

type Props = {
  name: string;
  disabled: boolean;
  onOpen: () => void;
  onCreate: (reverse: boolean) => void;
  onExport: () => void;
  onRemove: () => void;
};

export function WorkspaceRouteMenu({ name, disabled, onOpen, onCreate, onExport, onRemove }: Props) {
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    const trigger = button.current, menu = panel.current;
    if (!open || !trigger || !menu) return;
    const rect = trigger.getBoundingClientRect();
    const gap = 6;
    const top = rect.bottom + gap + menu.offsetHeight <= window.innerHeight - gap
      ? rect.bottom + gap : rect.top - gap - menu.offsetHeight;
    menu.style.top = Math.max(gap, top) + 'px';
    menu.style.left = Math.max(gap, Math.min(rect.right, window.innerWidth - gap) - menu.offsetWidth) + 'px';
    menu.querySelector('button')?.focus({ preventScroll: true });

    const close = () => setOpen(false);
    const outside = (event: Event) => {
      if (!menu.contains(event.target as Node) && !trigger.contains(event.target as Node)) close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      close();
      trigger.focus({ preventScroll: true });
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside, true);
    document.addEventListener('scroll', outside, true);
    document.addEventListener('keydown', escape, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside, true);
      document.removeEventListener('scroll', outside, true);
      document.removeEventListener('keydown', escape, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  const run = (action: () => void) => {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
    action();
  };
  return <>
    <button ref={button} type="button" disabled={disabled} title="更多操作"
      aria-label={`线路更多操作 · ${name}`} aria-expanded={open}
      className="workspace-control relative z-20 shrink-0 rounded-lg p-1.5 hover:bg-m3-primary-container text-m3-secondary group-data-[active=true]:text-m3-on-primary-container"
      onClick={() => { if (!open) onOpen(); setOpen(!open); }}><Ellipsis size={16}/></button>
    {open && createPortal(<div ref={panel} role="group" aria-label={`线路操作 · ${name}`}
      className="fixed z-[205] max-h-[calc(100dvh-12px)] min-w-40 overflow-y-auto rounded-xl border border-m3-outline-variant bg-m3-surface p-1 text-m3-on-surface shadow-lg">
      <button className={item} type="button" disabled={disabled} onClick={() => run(() => onCreate(true))}>生成反向交路</button>
      <button className={item} type="button" disabled={disabled} onClick={() => run(() => onCreate(false))}>基于此线路新建</button>
      <button className={item} type="button" disabled={disabled} onClick={() => run(onExport)}>导出 CSV</button>
      <button className={item + ' text-red-700'} type="button" disabled={disabled} onClick={() => run(onRemove)}>从工作区移除</button>
    </div>, document.body)}
  </>;
}
