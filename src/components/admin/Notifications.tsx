import { useEffect, useState } from 'react';
import { routeEditRequest } from '../../utils/routeEditClient';
import { button, input, panel, primary } from './styles';

type NoticeTemplate = { type: string; label: string; title: string; body: string; variables: string[] };

export function NotificationTemplates({ revision }: { revision: number }) {
  const [templates, setTemplates] = useState<NoticeTemplate[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    routeEditRequest<{ templates: NoticeTemplate[] }>('/admin/notification-templates', undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) setTemplates(result.templates); })
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision]);
  return <div className="space-y-4" aria-busy={loading}>
    {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
    {loading && <p role="status" className="text-sm text-slate-600">正在读取通知模板…</p>}
    {!loading && !error && <>
      <p className="text-sm text-slate-600">模板用于之后发送的通知。审核或管理操作填写的理由会随通知显示。</p>
      {templates.map(template => <NotificationTemplateForm key={template.type} template={template}/>)}
    </>}
  </div>;
}

function NotificationTemplateForm({ template }: { template: NoticeTemplate }) {
  const [title, setTitle] = useState(template.title);
  const [body, setBody] = useState(template.body);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  async function save() {
    setBusy(true); setMessage(''); setError('');
    try {
      await routeEditRequest('/admin/notification-templates/' + template.type, { method: 'PUT', body: { title, body } });
      setMessage('已保存。');
    } catch (failure) { setError(failure instanceof Error ? failure.message : '无法保存模板。'); }
    finally { setBusy(false); }
  }
  return <form className={panel + ' space-y-3 p-4 sm:p-5'} onSubmit={event => { event.preventDefault(); void save(); }}>
    <h2 className="font-bold">{template.label}</h2>
    {template.variables.length > 0 && <p className="text-sm text-slate-600">
      {template.variables.map(variable => variable === 'city' ? '{city} 城市' : '{reference} 提交编号').join('　')}
    </p>}
    <label className="block space-y-1 text-sm font-semibold">标题
      <input required maxLength={100} className={input + ' block w-full'} value={title} onChange={event => { setTitle(event.target.value); setMessage(''); }} />
    </label>
    <label className="block space-y-1 text-sm font-semibold">正文
      <textarea required maxLength={2000} rows={3} className={input + ' block w-full'} value={body} onChange={event => { setBody(event.target.value); setMessage(''); }} />
    </label>
    <div className="flex items-center gap-3">
      <button className={primary} disabled={busy || !title.trim() || !body.trim()}>{busy ? '正在保存…' : '保存模板'}</button>
      {message && <p role="status" className="text-sm text-slate-600">{message}</p>}
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
    </div>
  </form>;
}
