import { useEffect, useMemo, useState } from 'react';
import { PROVINCE_CITIES } from '../data/provinceCities';
import { ContributionFields } from '../features/review/ContributionFields';
import { cityDataKey, normalizeCityDataset } from '../utils/cityDataset';
import { cleanupRow, deletionItem, type CleanupRow } from '../utils/cityCleanup';
import { contributionForSubmit, emptyContribution } from '../utils/contributionAgreement';
import { provinceForCity } from '../utils/localTransit';
import { routeEditRequest, submitRouteEdit, type EditableLine, type RouteSubmissionItem } from '../utils/routeEditClient';
import { readCityJSON, sharedCityStaticURL } from '../utils/sharedCityRead';

type City = { cityKey: string; city: string; current: { id: string; lineDirections: number } };
const field = 'rounded-xl border border-black/10 bg-white px-3 py-2 text-sm';
const message = (error: unknown) => error instanceof Error ? error.message : '操作失败，请重试。';
const PROVINCE_ORDER = Object.keys(PROVINCE_CITIES);

function resolveProvince(cityName: string) {
  return provinceForCity(cityName) || (cityName.startsWith('台湾') ? '台湾省' : '其他');
}

export function AdminCityCleanup() {
  const [cities, setCities] = useState<City[]>([]);
  const [province, setProvince] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('正在读取城市…');
  useEffect(() => {
    const controller = new AbortController();
    routeEditRequest<{ cities: (Omit<City, 'current'> & { current: City['current'] | null })[] }>(
      '/admin/snapshots', undefined, controller.signal,
    ).then(result => {
      const list = result.cities.filter((c): c is City => !!c.current);
      setCities(list.sort((a, b) => a.city.localeCompare(b.city, 'zh-CN')));
      setStatus(list.length ? '' : '暂无城市数据');
    }).catch(error => { if (!controller.signal.aborted) setStatus(message(error)); });
    return () => controller.abort();
  }, []);

  const provinceGroups = useMemo(() => {
    const map = new Map<string, City[]>();
    for (const item of cities) {
      const group = resolveProvince(item.city);
      const list = map.get(group);
      if (list) list.push(item); else map.set(group, [item]);
    }
    return [...map.entries()]
      .sort(([a], [b]) => {
        const ia = PROVINCE_ORDER.indexOf(a);
        const ib = PROVINCE_ORDER.indexOf(b);
        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;
        return a.localeCompare(b, 'zh-CN');
      })
      .map(([name, list]) => ({
        name,
        cities: list.sort((a, b) => {
          const order = PROVINCE_CITIES[name];
          if (order) {
            const ia = order.indexOf(a.city);
            const ib = order.indexOf(b.city);
            if (ia !== -1 && ib !== -1) return ia - ib;
            if (ia !== -1) return -1;
            if (ib !== -1) return 1;
          }
          return a.city.localeCompare(b.city, 'zh-CN');
        }),
      }));
  }, [cities]);

  const provinceCities = provinceGroups.find(g => g.name === province)?.cities ?? [];
  const city = provinceCities.find(c => c.cityKey === key) ?? cities.find(c => c.cityKey === key);

  return <section className="space-y-4 rounded-2xl bg-[#fffdf6] p-5 text-[#162743]">
    <div className="flex flex-wrap items-center gap-3">
      <h2 className="font-bold">按城市清理非公交线路</h2>
      <select aria-label="省份" className={field} disabled={busy || !provinceGroups.length} value={province} onChange={e => {
        const nextProvince = e.target.value;
        setProvince(nextProvince);
        const list = provinceGroups.find(g => g.name === nextProvince)?.cities ?? [];
        setKey(list.length === 1 ? list[0].cityKey : '');
      }}>
        <option value="">{status || '请选择省份'}</option>
        {provinceGroups.map(g => <option key={g.name} value={g.name}>{g.name} · {g.cities.length} 个</option>)}
      </select>
      <select aria-label="城市" className={field} disabled={busy || !province} value={key} onChange={e => setKey(e.target.value)}>
        <option value="">{province ? '请选择城市' : '请先选择省份'}</option>
        {provinceCities.map(c => <option key={c.cityKey} value={c.cityKey}>{c.city} · {c.current.lineDirections} 个方向</option>)}
      </select>
    </div>
    <p className="text-sm text-slate-600">仅检查所选城市。逐方向核对后提交删除申请，审核通过后生效。</p>
    {city && <CityScan key={key} city={city} busy={busy} setBusy={setBusy}/>}
  </section>;
}

function CityScan({ city, busy, setBusy }: { city: City; busy: boolean; setBusy: (value: boolean) => void }) {
  const [rows, setRows] = useState<CleanupRow[]>([]);
  const [status, setStatus] = useState('正在读取线路…');
  const [filter, setFilter] = useState('');
  const [query, setQuery] = useState('');
  const [selected, select] = useState(new Set<CleanupRow>());
  const [form, setForm] = useState(emptyContribution);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState('');
  const [sent, setSent] = useState(0);
  const revision = city.current.id;
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    readCityJSON(sharedCityStaticURL(city.cityKey, '', revision),
      (url, init) => fetch(url, { ...init, signal: AbortSignal.any([signal, init!.signal!]) }), {
        expectedSnapshotId: revision, partConcurrency: 2,
        onPart: (n, total) => { if (!signal.aborted) setStatus('读取线路 ' + n + ' / ' + total); },
      }).then(raw => {
        if (signal.aborted) return;
        const data = normalizeCityDataset(raw);
        if (cityDataKey(data.city) !== city.cityKey) throw Error('城市数据不匹配。');
        setRows(data.lines.map(cleanupRow));
        setStatus('');
      }).catch(err => { if (!signal.aborted) setStatus(message(err)); });
    return () => controller.abort();
  }, [city, revision]);

  if (status) return <p role="status">{status}</p>;
  if (sent) return <p role="status">{city.city} 已送审 {sent} 个方向。<a className="text-blue-700 underline" href="/admin/orders/">查看审核队列</a></p>;
  const candidates = rows.filter(r => r.category !== '手动查找');
  const categories = [...new Set(candidates.map(r => r.category)), '手动查找'];
  const term = query.trim().toLowerCase();
  const visible = (filter ? rows : candidates).filter(r =>
    (!filter || r.category === filter) && (filter !== '手动查找' || term) && r.name.toLowerCase().includes(term));
  const contribution = contributionForSubmit(form);
  function reset() { select(new Set()); setError(''); setForm(emptyContribution); }
  async function submit() {
    if (!contribution || busy || !selected.size || !window.confirm(city.city + ' · 确认提交删除 ' + selected.size + ' 个方向？')) return;
    setBusy(true);
    setError('');
    try {
      const items: RouteSubmissionItem[] = [];
      const targets = new Set<string>();
      for (const row of selected) {
        setProgress('核对方向 ' + (items.length + 1) + ' / ' + selected.size);
        const params = new URLSearchParams({ city: city.cityKey, id: row.id || '', name: row.name });
        const current = await routeEditRequest<EditableLine>('/line?' + params);
        const item = deletionItem(row, current, revision);
        if (targets.has(current.target)) throw Error(row.name + ' 方向重复，请重新核对。');
        targets.add(current.target);
        items.push(item);
      }
      setProgress('正在提交…');
      await submitRouteEdit(city.cityKey, 'mixed', items, contribution, revision);
      setSent(items.length);
    } catch (err) { setError(message(err)); }
    finally { setBusy(false); setProgress(''); }
  }
  return <fieldset disabled={busy} className="min-w-0 space-y-3 text-sm">
    <div className="flex flex-wrap gap-2">
      <select className={field} aria-label="线路分类" value={filter} onChange={e => { reset(); setFilter(e.target.value); setQuery(''); }}>
        <option value="">全部候选 · {candidates.length}</option>
        {categories.map(c => <option key={c} value={c}>{c === '手动查找' ? '查找未命中线路' : c + ' · ' + candidates.filter(r => r.category === c).length}</option>)}
      </select>
      <input className={field} type="search" value={query} placeholder="搜索线路名" onChange={e => { reset(); setQuery(e.target.value); }}/>
    </div>
    {filter && !['手动查找', '待核实'].includes(filter) && visible.length > 0 &&
      <label><input type="checkbox" checked={selected.size === visible.length} onChange={e => select(new Set(e.target.checked ? visible : []))}/> 全选当前结果（{visible.length}）</label>}
    <div className="max-h-[45vh] divide-y divide-black/5 overflow-auto rounded-xl bg-[#f6f4ec]">
      {!visible.length && <p className="p-4">{filter === '手动查找' && !term ? '输入线路名查找遗漏项' : '没有匹配的线路'}</p>}
      {visible.map((row, index) => <label key={index} className="flex cursor-pointer items-center gap-3 p-3 hover:bg-blue-50">
        <input type="checkbox" checked={selected.has(row)} onChange={e => {
          const next = new Set(selected);
          if (e.target.checked) next.add(row); else next.delete(row);
          select(next);
        }}/>
        <span className="flex-1"><strong>{row.name}</strong><span className="block text-xs text-slate-600">{row.from} → {row.to} · {row.count} 站</span></span>
        <span className="text-xs">{row.category}{row.match && ' · ' + row.match}</span>
      </label>)}
    </div>
    {selected.size > 0 && <>
      <ContributionFields value={form} onChange={setForm} multiple disabled={busy}/>
      <button className="rounded-xl bg-red-700 px-4 py-2 font-bold text-white disabled:opacity-50" disabled={!contribution || busy} onClick={submit}>
        {progress || city.city + ' · 提交删除审核（' + selected.size + '）'}
      </button>
      {error && <p role="alert" className="text-red-700">{error}</p>}
    </>}
  </fieldset>;
}
