import { useEffect, useRef, useState } from 'react';
import { Bell, X } from 'lucide-react';
import { routeEditRequest } from '../utils/routeEditClient';

type Notice = {
  id: number;
  title: string;
  body: string;
  reason: string;
  created: number;
  readAt: number | null;
};
type Inbox = { messages: Notice[]; next: number | null; unread: number };

export function NotificationBell() {
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef<AbortController | null>(null);
  const [open, setOpen] = useState(false);
  const [inbox, setInbox] = useState<Inbox>();
  const [unread, setUnread] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (open) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      clearTimeout(timer);
      if (document.hidden || controller.signal.aborted) return;
      try {
        const result = await routeEditRequest<{ unread: number }>('/notifications/unread', undefined, controller.signal);
        if (!controller.signal.aborted) setUnread(result.unread);
      } catch { /* The inbox shows connection errors when opened. */ }
      if (!controller.signal.aborted) {
        clearTimeout(timer);
        timer = setTimeout(refresh, 120_000);
      }
    };
    void refresh();
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [open]);

  async function load(before?: number) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    try {
      const page = await routeEditRequest<Inbox>(before ? '/notifications?before=' + before : '/notifications', undefined, controller.signal);
      if (controller.signal.aborted) return;
      setInbox(previous => before && previous ? { ...page, messages: [...previous.messages, ...page.messages] } : page);
      setUnread(page.unread);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : '通知暂时无法读取。');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  async function markRead(id?: number) {
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    try {
      const result = await routeEditRequest<{ unread: number }>('/notifications/read',
        { method: 'POST', body: id === undefined ? { all: true } : { id } }, controller.signal);
      if (controller.signal.aborted) return;
      const now = Date.now();
      setInbox(previous => previous && ({
        ...previous, messages: previous.messages.map(message =>
          !message.readAt && (id === undefined || id === message.id) ? { ...message, readAt: now } : message),
      }));
      setUnread(result.unread);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : '无法标记已读。');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <>
    <button type="button" aria-label={unread ? `通知，${unread} 条未读` : '通知'} title="通知"
      onClick={() => {
        setInbox(undefined);
        dialog.current?.showModal();
        setOpen(true);
        void load();
      }}
      className="workspace-control pointer-events-auto fixed right-4 top-5 z-[60] grid h-[46px] w-[46px] place-items-center rounded-full border border-m3-outline-variant/50 bg-m3-surface text-m3-primary shadow-md hover:bg-m3-primary-container md:right-[72px]">
      <Bell size={20} aria-hidden="true" />
      {unread > 0 && <span aria-hidden="true" className="absolute -right-1 -top-1 min-w-5 rounded-full bg-red-700 px-1 text-center text-xs font-bold leading-5 text-white">{unread > 99 ? '99+' : unread}</span>}
    </button>
    <dialog ref={dialog} onClose={() => { request.current?.abort(); setOpen(false); }} aria-labelledby="notifications-title"
      className="workspace-dialog m-auto max-h-[85dvh] w-[min(92vw,32rem)] overflow-hidden rounded-3xl border border-m3-outline-variant/50 bg-m3-surface p-0 text-m3-on-surface shadow-xl backdrop:bg-slate-950/30">
      <div className="flex max-h-[85dvh] flex-col">
        <header className="flex shrink-0 items-center gap-3 border-b border-m3-outline-variant/50 px-5 py-4">
          <h2 id="notifications-title" className="mr-auto text-lg font-black">通知</h2>
          {unread > 0 && <button type="button" disabled={busy} onClick={() => void markRead()} className="text-sm font-semibold text-m3-primary disabled:opacity-50">全部标为已读</button>}
          <button type="button" aria-label="关闭通知" onClick={() => dialog.current?.close()} className="grid h-9 w-9 place-items-center rounded-full hover:bg-m3-primary-container"><X size={19}/></button>
        </header>
        <div className="min-h-0 overflow-y-auto overscroll-contain">
          {error && <p role="alert" className="px-5 py-3 text-sm text-red-800">{error}</p>}
          {!error && !inbox && <p role="status" className="p-5 text-sm text-slate-600">正在读取通知…</p>}
          {inbox?.messages.length === 0 && <p className="p-5 text-sm text-slate-600">暂无通知。</p>}
          {inbox?.messages.map(message => <article key={message.id}
            className={`border-b border-m3-outline-variant/30 px-5 py-4 ${message.readAt ? '' : 'bg-m3-primary-container/25'}`}>
            <div className="flex items-start justify-between gap-2">
              <h3 className="min-w-0 break-words font-bold">{message.title}</h3>
              {!message.readAt && <button type="button" disabled={busy} onClick={() => void markRead(message.id)}
                className="shrink-0 text-xs font-semibold text-m3-primary disabled:opacity-50">标为已读</button>}
            </div>
            <p className="mt-2 whitespace-pre-wrap break-words text-sm">{message.body}</p>
            {message.reason && <p className="mt-2 whitespace-pre-wrap break-words rounded-xl bg-m3-surface-container p-3 text-sm"><strong>理由</strong>{'\n'}{message.reason}</p>}
            <time dateTime={new Date(message.created).toISOString()} className="mt-2 block text-xs text-slate-600">{new Date(message.created).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}</time>
          </article>)}
          {(inbox?.next || (error && !inbox)) && <button type="button" disabled={busy} onClick={() => void load(inbox?.next ?? undefined)}
            className="block w-full px-5 py-3 text-sm font-semibold text-m3-primary disabled:opacity-50">{busy ? '正在读取…' : inbox ? '加载更早通知' : '重试'}</button>}
        </div>
      </div>
    </dialog>
  </>;
}
