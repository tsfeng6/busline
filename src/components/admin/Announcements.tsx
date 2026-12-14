import { useEffect, useState } from 'react';
import { Info, Send, Trash2 } from 'lucide-react';
import { routeEditRequest } from '../../utils/routeEditClient';
import { button, input, panel, primary } from './styles';

type GlobalAnnouncement = {
  id: number;
  title: string;
  body: string;
  created: number;
  sender: string | null;
  readCount: number;
};

export function AdminAnnouncements({ revision }: { revision: number }) {
  const [items, setItems] = useState<GlobalAnnouncement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [statusMessage, setStatusMessage] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    routeEditRequest<{ announcements: GlobalAnnouncement[] }>('/admin/announcements', undefined, controller.signal)
      .then(result => {
        if (!controller.signal.aborted) setItems(result.announcements);
      })
      .catch(failure => {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : '无法读取公告列表。');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [revision]);

  async function publish() {
    if (!title.trim() || !body.trim() || busy) return;
    setBusy(true);
    setError('');
    setStatusMessage('');
    try {
      const result = await routeEditRequest<{ announcement: GlobalAnnouncement }>('/admin/announcements', {
        method: 'POST',
        body: { title: title.trim(), body: body.trim() },
      });
      setItems(previous => [result.announcement, ...previous]);
      setTitle('');
      setBody('');
      setStatusMessage('已向所有用户发送全局公告。');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '发送公告失败。');
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: number) {
    setDeletingId(id);
    setError('');
    setStatusMessage('');
    try {
      await routeEditRequest('/admin/announcements/' + id, { method: 'DELETE' });
      setItems(previous => previous.filter(item => item.id !== id));
      setConfirmDeleteId(null);
      setStatusMessage('公告已撤回删除。');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '删除公告失败。');
    } finally {
      setDeletingId(null);
    }
  }

  return <div className="space-y-5" aria-busy={loading || busy}>
    <form className={panel + ' space-y-3 p-4 sm:p-5'} onSubmit={event => { event.preventDefault(); void publish(); }}>
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 shrink-0 text-blue-600" aria-hidden="true"><Info size={18} strokeWidth={2.2}/></span>
        <div>
          <h2 className="font-bold">发送全局公告</h2>
          <p className="mt-0.5 text-sm text-slate-600">公告会立即展示在所有登录用户的通知列表中，并计入未读红点提醒。</p>
        </div>
      </div>
      <label className="block space-y-1 text-sm font-semibold">公告标题
        <input required maxLength={100} className={input + ' block w-full'} placeholder="例如：系统维护通知 / 新功能上线"
          value={title} onChange={event => { setTitle(event.target.value); setStatusMessage(''); }} />
      </label>
      <label className="block space-y-1 text-sm font-semibold">公告正文
        <textarea required maxLength={2000} rows={4} className={input + ' block w-full'} placeholder="填写要发送给所有用户的通知内容…"
          value={body} onChange={event => { setBody(event.target.value); setStatusMessage(''); }} />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className={primary} disabled={busy || !title.trim() || !body.trim()}>
          <Send size={15}/>{busy ? '正在发送…' : '发送全局公告'}
        </button>
        {statusMessage && <p role="status" className="text-sm text-emerald-700">{statusMessage}</p>}
        {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
      </div>
    </form>

    <section className={panel + ' overflow-hidden'}>
      <header className="flex items-center justify-between border-b border-[#e5e0d3] px-4 py-3 sm:px-5">
        <h2 className="font-bold">已发送的全局公告</h2>
        <span className="text-xs text-slate-500">共 {items.length} 条</span>
      </header>
      {loading && <p role="status" className="p-4 text-sm text-slate-600 sm:p-5">正在读取公告…</p>}
      {!loading && items.length === 0 && <p className="p-4 text-sm text-slate-600 sm:p-5">暂未发送全局公告。</p>}
      {!loading && items.length > 0 && <div className="divide-y divide-[#eee9dc]">
        {items.map(item => <article key={item.id} className="space-y-2 p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Info size={16} strokeWidth={2.2} className="shrink-0 text-blue-600" aria-hidden="true"/>
              <h3 className="min-w-0 break-words font-bold">{item.title}</h3>
            </div>
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-[#eef3fb] px-2.5 py-0.5 text-xs font-semibold text-[#193b69]">
                已读 {item.readCount} 人
              </span>
              {confirmDeleteId === item.id ? <>
                <button type="button" disabled={deletingId === item.id}
                  onClick={() => void remove(item.id)}
                  className="rounded-lg bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50">
                  {deletingId === item.id ? '删除中…' : '确认撤回'}
                </button>
                <button type="button" disabled={deletingId === item.id}
                  onClick={() => setConfirmDeleteId(null)}
                  className={button + ' !px-2.5 !py-1 !text-xs'}>取消</button>
              </> : <button type="button" onClick={() => setConfirmDeleteId(item.id)}
                className={button + ' !px-2.5 !py-1 !text-xs text-red-700 hover:border-red-200 hover:bg-red-50'}>
                <Trash2 size={13}/>撤回
              </button>}
            </div>
          </div>
          <p className="whitespace-pre-wrap break-words text-sm text-slate-700">{item.body}</p>
          <time dateTime={new Date(item.created).toISOString()} className="block text-xs text-slate-500">
            {new Date(item.created).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}
          </time>
        </article>)}
      </div>}
    </section>
  </div>;
}
