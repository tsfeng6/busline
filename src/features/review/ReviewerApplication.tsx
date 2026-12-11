import { useEffect, useState } from 'react';
import type { PublishedCity } from '../../utils/localTransit';
import { routeEditRequest } from '../../utils/routeEditClient';

const input = 'w-full rounded-xl border border-m3-outline-variant bg-m3-surface px-3 py-2 text-sm';
const errorMessage = (error: unknown) => error instanceof Error ? error.message : '操作失败，请稍后重试。';
const primary = 'workspace-control editor-primary inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-bold';

type Application = { id: string; city: string; status: 'pending' | 'approved' | 'rejected' };
const applicationStatus = { pending: '待处理', approved: '已通过', rejected: '未通过' };

export function ReviewerApplication({ catalog, catalogError, reviewerCities }: {
  catalog?: PublishedCity[]; catalogError: string; reviewerCities: string[];
}) {
  const [email, setEmail] = useState('');
  const [province, setProvince] = useState('');
  const [city, setCity] = useState('');
  const [reason, setReason] = useState('');
  const [applications, setApplications] = useState<Application[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const groups = new Map<string, Map<string, string>>();
  for (const { city: name, province: region } of catalog ?? []) {
    const key = name.trim().replace(/市$/, '');
    const group = region || '其他地区';
    const options = groups.get(group) ?? new Map<string, string>();
    options.set(key, name);
    groups.set(group, options);
  }
  const cityOptions = [...(groups.get(province) ?? [])].sort((a, b) => a[1].localeCompare(b[1], 'zh-CN'));
  const provinces = [...groups.keys()].filter(group => group !== '其他地区').sort((a, b) => a.localeCompare(b, 'zh-CN'));
  if (groups.has('其他地区')) provinces.push('其他地区');
  const pendingCities = new Set(applications.filter(row => row.status === 'pending').map(row => row.city));
  const unavailable = (key: string) => reviewerCities.includes(key) ? '已有审核权限' : pendingCities.has(key) ? '待处理' : '';
  const canSubmit = Boolean(city && groups.get(province)?.has(city) && !unavailable(city));
  useEffect(() => {
    const controller = new AbortController();
    routeEditRequest<{ applications: Application[] }>('/applications', undefined, controller.signal)
      .then(result => setApplications(result.applications)).catch(error => {
        if (!controller.signal.aborted) setMessage(errorMessage(error));
      });
    return () => controller.abort();
  }, []);
  return <form className="space-y-3" onSubmit={async event => {
    event.preventDefault();
    if (busy || !canSubmit) return;
    setBusy(true); setMessage('');
    try {
      const { id } = await routeEditRequest<{ id: string }>('/applications', { method: 'POST', body: { city, email, reason } });
      setApplications(rows => [{ id, city, status: 'pending' }, ...rows]);
      setCity(''); setReason(''); setMessage(`${city}的申请已提交，可继续申请其他城市。`);
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  }}>
    <label className="block text-sm font-semibold">联系邮箱<input className={input} type="email" required maxLength={254} value={email} onChange={e => setEmail(e.target.value)}/></label>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block text-sm font-semibold">省级地区
        <select className={input} required disabled={busy || !provinces.length} value={province}
          onChange={e => { setProvince(e.target.value); setCity(''); }}>
          <option value="">请选择省级地区</option>
          {provinces.map(name => <option key={name} value={name}>{name}</option>)}
        </select>
      </label>
      <label className="block text-sm font-semibold">申请城市
        <select className={input} required disabled={busy || !province} value={city} onChange={e => setCity(e.target.value)}>
          <option value="">请选择城市</option>
          {cityOptions.map(([key, name]) => {
            const status = unavailable(key);
            return <option key={key} value={key} disabled={Boolean(status)}>{name}{status ? `（${status}）` : ''}</option>;
          })}
        </select>
      </label>
    </div>
    {catalogError ? <p role="alert" className="editor-feedback">{catalogError}</p>
      : !catalog ? <p role="status" className="text-sm text-m3-secondary">正在读取城市目录…</p>
      : !provinces.length && <p className="text-sm text-m3-secondary">暂无可申请的城市。</p>}
    <label className="block text-sm font-semibold">理由与证据
      <textarea className={input} rows={4} required maxLength={2000} value={reason} onChange={e => setReason(e.target.value)}
        placeholder="请填写相关的理由与证据，以证明您属于该城市且高度关注该城市的公交动态"/>
    </label>
    <p className="text-sm text-m3-secondary">巴士线路图管理员将会侦测审核员的审核行为，若出现审核滥用行为，将被撤销审核权限。</p>
    <button className={primary} disabled={busy || !canSubmit}>{busy ? '正在提交…' : '提交申请'}</button>
    {message && <p role="status" className="editor-feedback">{message}</p>}
    {!!applications.length && <ul className="space-y-1 text-sm">{applications.map(row =>
      <li key={row.id}>{row.city} · {applicationStatus[row.status]}</li>)}</ul>}
  </form>;
}
