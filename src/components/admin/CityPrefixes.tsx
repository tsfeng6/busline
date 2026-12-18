import { useState } from 'react';
import { canonicalCity, type Scope } from '../../utils/challengeScope';
import { button, input } from './styles';

type Group = { prefix: string; names: string[] };
async function readGroups(city: string) {
  const [{ loadGameCity, loadPublishedCities }, { challengePrefixes }] = await Promise.all([
    import('../../utils/publishedTransit'),
    import('../../utils/challengePrefixes'),
  ]);
  const row = (await loadPublishedCities()).find((c) => canonicalCity(c.city) === canonicalCity(city));
  if (!row) throw Error('该城市暂无已发布的线路数据。');
  const data = await loadGameCity(row.city);
  return challengePrefixes(data).map(({ prefix, routes }) => ({ prefix, names: routes.map((r) => r.baseName) }));
}

export function CityPrefixes({
  city,
  cities,
  focus,
  scope,
  change,
}: {
  city: string;
  cities: string[];
  focus: (city: string) => void;
  scope: Scope;
  change: (value: Record<string, string[]>) => void;
}) {
  const [groups, setGroups] = useState<Group[]>();
  const [query, search] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const selected = scope.prefixes?.[city] ?? [];
  function update(values: string[]) {
    const next = { ...scope.prefixes };
    if (values.length) next[city] = values;
    else delete next[city];
    change(next);
  }
  async function load() {
    setBusy(true);
    setError('');
    try {
      setGroups(await readGroups(city));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const shown = groups?.filter((g) => g.prefix.includes(query.trim()) || g.names.some((n) => n.includes(query.trim())));
  return (
    <section className="min-w-0 space-y-3 rounded-2xl bg-blue-50/60 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <strong>按城市指定线路前缀</strong>
        <select aria-label="前缀所属城市" className={input + ' max-w-full'} value={city} onChange={(e) => focus(e.target.value)}>
          {cities.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <button className={button} disabled={busy} onClick={load}>
          {busy ? '读取中…' : groups ? '重新读取' : '查看本市前缀'}
        </button>
      </div>
      <p className="text-xs leading-5 text-slate-600">
        与线路探索分类一致。可多选，选大类包含全部子类。线路特征、地区等条件仍生效。清空后不限前缀。
      </p>
      {Object.entries(scope.prefixes ?? {}).map(([key, list]) => (
        <div key={key} className="flex flex-wrap items-center gap-2 text-xs">
          <button className="font-bold text-blue-800" onClick={() => focus(key)}>
            {key}
          </button>
          {list.map((item) => (
            <button
              key={item}
              aria-label={'移除' + key + item}
              className="max-w-full break-all rounded-lg bg-blue-100 px-2 py-1 text-blue-900"
              onClick={() => {
                const next = { ...scope.prefixes };
                next[key] = list.filter((x) => x !== item);
                if (!next[key].length) delete next[key];
                change(next);
              }}
            >
              {item} ×
            </button>
          ))}
        </div>
      ))}
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      {groups && (
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input
              className={input + ' min-w-0 max-w-full'}
              placeholder="搜索前缀或线路名"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <span>
              {groups.length} 组 · 本市已选 {selected.length} 组
            </span>
            {!!selected.length && (
              <button className="text-blue-700" onClick={() => update([])}>
                清空本市
              </button>
            )}
          </div>
          <p className="text-xs text-slate-600">按线路探索统计，尚未应用其他筛选条件。前缀不另加倍率。</p>
          <div className="grid max-h-72 gap-2 overflow-auto sm:grid-cols-2">
            {!shown?.length && <p>没有匹配的线路</p>}
            {shown?.map(({ prefix, names }) => {
              const on = selected.includes(prefix);
              return (
                <button
                  key={prefix}
                  aria-pressed={on}
                  className={
                    'min-w-0 rounded-xl p-3 text-left ' + (on ? 'bg-blue-700 text-white' : 'bg-white text-slate-800 hover:bg-blue-100')
                  }
                  onClick={() => update(on ? selected.filter((x) => x !== prefix) : [...selected, prefix])}
                >
                  <span className="flex items-start justify-between gap-2">
                    <strong className="break-all">
                      {on ? '✓ ' : ''}
                      {prefix}
                    </strong>
                    <span className="shrink-0 text-xs">{names.length} 条</span>
                  </span>
                  <span className="mt-1 block truncate text-xs opacity-80" title={names.slice(0, 5).join('、')}>
                    {names.slice(0, 3).join('、')}
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
