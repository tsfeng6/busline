import { useEffect, useState } from 'react';
import { maintenanceNames, type MaintenanceKey, type MaintenanceState } from '../../maintenance';
import { routeEditRequest } from '../../utils/routeEditClient';
import { panel, button, primary } from './styles';

const groups: [string, MaintenanceKey[]][] = [
  ['页面', ['map', 'edit', 'game']],
  ['地图功能', ['planner', 'explore']],
  ['小游戏', ['line', 'station', 'accessibility', 'city', 'county', 'time']],
];

export function AdminMaintenance() {
  const [state, setState] = useState<MaintenanceState>();
  const [saving, setSaving] = useState<MaintenanceKey>();
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    routeEditRequest<MaintenanceState>('/maintenance', undefined, controller.signal)
      .then(data => { if (!controller.signal.aborted) setState(data); })
      .catch(() => { if (!controller.signal.aborted) setError('无法读取维护状态，请刷新重试。'); });
    return () => controller.abort();
  }, []);
  async function change(feature: MaintenanceKey, closed: boolean) {
    if (closed && !window.confirm(`开启“${maintenanceNames[feature]}”维护？访客将暂时无法使用。`)) return;
    setSaving(feature);
    setError('');
    try {
      setState(await routeEditRequest<MaintenanceState>('/admin/maintenance', { method: 'POST', body: { feature, closed } }));
    } catch (e) {
      setError(e instanceof Error ? e.message : '更新失败，请刷新重试。');
    } finally { setSaving(undefined); }
  }
  return <div className="space-y-4">
    <p className="text-sm text-[#506785]">已验证的后台管理员可正常访问。恢复页面时，单独维护的功能仍会关闭。</p>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {!state && !error && <p>正在读取维护状态…</p>}
    {state && groups.map(([title, keys]) => <section key={title} className={panel + ' px-4 py-2 sm:px-6'}>
      <h2 className="py-3 font-bold">{title}</h2>
      {keys.map(key => {
        const closed = state.closed.includes(key);
        return <div key={key} className="flex flex-wrap items-center gap-3 border-t border-[#ece7da] py-3 text-sm">
          <span className="font-semibold">{maintenanceNames[key]}</span>
          <span className={closed ? 'text-amber-800' : 'text-emerald-700'}>{closed ? '维护中' : '正常'}</span>
          <button type="button" disabled={!!saving} className={(closed ? primary : button) + ' ml-auto'}
            aria-label={maintenanceNames[key] + (closed ? '恢复开放' : '开启维护')}
            onClick={() => change(key, !closed)}>{saving === key ? '保存中…' : closed ? '恢复开放' : '开启维护'}</button>
        </div>;
      })}
    </section>)}
  </div>;
}
