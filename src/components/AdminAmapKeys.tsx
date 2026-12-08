import { useEffect, useState } from 'react';
import { routeEditRequest } from '../utils/routeEditClient';

type Kind = 'web' | 'service';
type KeyRow = { id: string; kind: Kind; label: string; suffix: string; active: boolean };
type Listing = { keys: KeyRow[] };
const options: { kind: Kind; label: string; usage: string }[] = [
  { kind: 'web', label: 'Web 端', usage: '网页地图刷新后使用。' },
  { kind: 'service', label: 'Web 服务', usage: '后续城市采集和采集诊断使用。' },
];
const action = 'rounded-lg border border-[#ddd9cb] px-3 py-2 text-sm font-semibold hover:bg-[#f4efde] disabled:opacity-50';
const field = 'block w-full rounded-lg border border-[#ddd9cb] bg-white px-3 py-2';
const path = '/admin/amap-keys';

export function AdminAmapKeys({ revision }: { revision: number }) {
  const [keys, setKeys] = useState<KeyRow[]>();
  const [kind, setKind] = useState<Kind>('web');
  const [label, setLabel] = useState('');
  const [key, setKey] = useState('');
  const [securityCode, setSecurityCode] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    routeEditRequest<Listing>(path, undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) setKeys(result.keys); })
      .catch(error => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [revision]);

  async function change(suffix: string, method: string, body?: unknown) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await routeEditRequest<Listing>(path + suffix, { method, body });
      setKeys(result.keys);
      setMessage(method === 'PUT' ? '已切换当前 Key。' : method === 'DELETE' ? '已移除 Key。' : '已添加 Key。');
      if (method === 'POST') { setKey(''); setSecurityCode(''); setLabel(''); }
    } catch (error) {
      setError(error instanceof Error ? error.message : '操作失败，请重试。');
    } finally {
      setBusy(false);
    }
  }

  return <section className="space-y-4">
    {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
    {message && <p role="status" className="text-sm text-m3-primary">{message}</p>}
    <form className="grid items-end gap-3 rounded-xl border border-[#e5e0d3] bg-[#fffdf8] p-4 sm:grid-cols-2"
      onSubmit={event => { event.preventDefault(); void change('', 'POST', { kind, label, key, securityCode: kind === 'web' ? securityCode : undefined }); }}>
      <label className="text-sm">类型<select className={field} value={kind} disabled={busy} onChange={event => { setKind(event.target.value as Kind); setKey(''); setSecurityCode(''); }}>
        {options.map(option => <option key={option.kind} value={option.kind}>{option.label}</option>)}
      </select></label>
      <label className="text-sm">名称<input className={field} value={label} maxLength={50} required onChange={event => setLabel(event.target.value)}/></label>
      <label className="text-sm">Key<input className={field} type="password" autoComplete="off" spellCheck={false} value={key} required onChange={event => setKey(event.target.value)}/></label>
      {kind === 'web' && <label className="text-sm">安全密钥<input className={field} type="password" autoComplete="off" spellCheck={false} value={securityCode} required onChange={event => setSecurityCode(event.target.value)}/></label>}
      <button className={action + ' w-fit bg-[#dceaff]'} disabled={busy || !keys}>添加 Key</button>
    </form>
    {!keys && !error && <p role="status" className="text-sm">正在读取 Key…</p>}
    {keys && options.map(option => {
      const rows = keys.filter(row => row.kind === option.kind);
      const active = rows.find(row => row.active);
      return <section key={option.kind} className="rounded-xl border border-[#e5e0d3] bg-[#fffdf8] p-4">
        <h2 className="font-bold">{option.label}</h2>
        <p className="mt-1 text-sm text-slate-600">{option.usage}</p>
        <ul className="mt-3 divide-y divide-slate-200">
          <li className="flex items-center justify-between gap-2 py-2 text-sm">
            <span>部署默认 Key {!active && '· 当前启用'}</span>
            {active && <button type="button" className={action} disabled={busy} onClick={() => void change('/active', 'PUT', { kind: option.kind, id: null })}>恢复默认</button>}
          </li>
          {rows.map(row => <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span className="break-all">{row.label} · 尾号 {row.suffix}{row.active && ' · 当前启用'}</span>
            {!row.active && <div className="flex gap-2">
              <button type="button" className={action} disabled={busy} onClick={() => void change('/active', 'PUT', { kind: row.kind, id: row.id })}>启用</button>
              <button type="button" className={action} disabled={busy} onClick={() => void change('/' + row.id, 'DELETE')}>移除</button>
            </div>}
          </li>)}
        </ul>
      </section>;
    })}
  </section>;
}
