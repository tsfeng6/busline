import {CityPrefixes} from './CityPrefixes';
import { useState } from 'react';
import { districtIndex, emptyScope, kinds, type Scope } from '../../utils/challengeScope';
import { challengeCities, type Challenge } from '../../utils/provinceChallenge';
import { BUS_CATEGORIES } from '../../utils/routeTags';
import { button, input } from './styles';

const toggle = (list: string[], name: string) => (list.includes(name) ? list.filter((x) => x !== name) : [...list, name]);
function Names({ label, values, change }: { label: string; values: string[]; change: (v: string[]) => void }) {
  return (
    <label className="grid gap-1">
      {label}
      <textarea
        className={input}
        rows={3}
        defaultValue={values.join('\n')}
        placeholder="每行一个完整线路名"
        onChange={(e) =>
          change([
            ...new Set(
              e.target.value
                .split(/[\n，,]/)
                .map((x) => x.trim())
                .filter(Boolean),
            ),
          ])
        }
      />
    </label>
  );
}
export function ChallengeScope({
  draft,
  change,
  locked,
}: {
  draft: Challenge;
  change: (s: Scope | undefined) => void;
  locked: boolean;
}) {
  const [search, setSearch] = useState('');
  const [focus, setFocus] = useState('');
  const cities = challengeCities({ ...draft, design: undefined });
  const s = draft.design?.scope ?? emptyScope();
  const patch = (p: Partial<Scope>) => change({ ...s, ...p });
  const selected = cities.filter((city) => !s.omitted.includes(city));
  const city = selected.includes(focus) ? focus : selected[0];
  const districts = districtIndex[city]?.[1] ?? [];
  const tokens = (choices: readonly string[], active: string[], set: (v: string[]) => void) => (
    <div className="flex flex-wrap gap-2">
      {choices.map((x) => (
        <button
          type="button"
          key={x}
          aria-pressed={active.includes(x)}
          className={
            'rounded-lg px-3 py-2 text-xs font-semibold ' +
            (active.includes(x) ? 'bg-[#245ca1] text-white' : 'bg-slate-100 text-slate-600')
          }
          onClick={() => set(toggle(active, x))}
        >
          {x}
        </button>
      ))}
    </div>
  );
  function restrict(remaining: string[]) {
    if (!remaining.length) return;
    patch({
      prefixes:Object.fromEntries(Object.entries(s.prefixes??{}).filter(([x])=>remaining.includes(x))),
      omitted: cities.filter((x) => !remaining.includes(x)),
      districts: Object.fromEntries(Object.entries(s.districts).filter(([x]) => remaining.includes(x))),
    });
  }
  return (
    <fieldset disabled={locked} className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>
          出题城市 · 已选 {selected.length} / {cities.length}
        </strong>
        <button className={button} onClick={() => change(undefined)}>
          恢复默认范围
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        <input
          className={input + ' min-w-0 flex-1'}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="搜索城市"
        />
        <button className={button} onClick={() => restrict(cities)}>
          全选
        </button>
      </div>
      <div className="grid max-h-52 grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">
        {cities
          .filter((x) => x.includes(search.trim()))
          .map((x) => (
            <label key={x} className="flex items-center gap-1 text-xs">
              <input type="checkbox" checked={selected.includes(x)} onChange={() => restrict(toggle(selected, x))} />
              {x}
              <button
                className="ml-1 text-blue-700"
                onClick={(e) => {
                  e.preventDefault();
                  restrict([x]);
                  setFocus(x);
                }}
              >
                仅此
              </button>
            </label>
          ))}
      </div>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={s.allowExclude} onChange={() => patch({ allowExclude: !s.allowExclude })} />
        允许玩家进一步排除城市
      </label>
      <div className="space-y-3">
        <label className="flex flex-wrap items-center gap-2">
          <strong>区县范围</strong>
          <select className={input} value={city} onChange={(e) => setFocus(e.target.value)}>
            {selected.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <p className="text-xs leading-5 text-slate-500">
          {districts.length
            ? '未指定时沿用市区规则，县域线路需开启加入郊区。指定后覆盖市区限制，线路全部站点须在范围内，站点题按目标站，县城题按驻地。'
            : '该市暂无可用区县边界，沿用市区规则。'}
        </p>
        {tokens(districts, s.districts[city] ?? [], (list) => {
          const map = { ...s.districts };
          if (list.length) map[city] = list;
          else delete map[city];
          patch({ districts: map });
        })}
        {Object.entries(s.districts).map(([k, v]) => (
          <button key={k} className="block text-xs text-blue-700" onClick={() => setFocus(k)}>
            {k} · {v.join('、')}
          </button>
        ))}
      </div>
      {draft.modes.some((m) => m !== 'county') && (
        <label className="flex items-center gap-2 font-bold">
          <input type="checkbox" checked={s.custom} onChange={() => patch({ custom: !s.custom })} />
          自定义线路库
        </label>
      )}
      {s.custom && draft.modes.some((m) => m !== 'county') && (
        <>
          <p className="text-xs leading-5 text-slate-500">
            替代猜线路的默认编号和 8 公里限制，同时筛选站点题的途经线路。猜县城仍使用完整线网。各条件同时满足，同一行多选取并集。
          </p>
          <label className="flex items-center gap-2">
            编号
            <select className={input} value={s.name} onChange={(e) => patch({ name: e.target.value as Scope['name'] })}>
              <option value="all">全部</option>
              <option value="numeric">纯数字</option>
              <option value="alpha">字母与数字组合</option>
            </select>
          </label>
          <strong className="block">线路特征 · 按名称识别</strong>
          {tokens(kinds, s.kinds, (v) => patch({ kinds: v }))}
          <CityPrefixes key={city} city={city} cities={selected} focus={setFocus} scope={s} change={prefixes=>patch({prefixes})}/>
          <strong className="block">数据分类 · 留空不限</strong>
          {tokens(BUS_CATEGORIES, s.categories, (v) => patch({ categories: v }))}
          <label className="flex gap-2">
            <input type="checkbox" checked={s.community} onChange={() => patch({ community: !s.community })} />
            仅社区绘制
          </label>
          <div className="grid grid-cols-2 gap-3">
            {(['minKm', 'maxKm', 'minStops', 'maxStops'] as const).map((k, i) => (
              <label className="grid min-w-0 gap-1" key={k}>
                {['最短公里数', '最长公里数', '最少站数', '最多站数'][i]}
                <input
                  className={input + ' min-w-0'}
                  type="number"
                  min={0}
                  step={i < 2 ? 0.1 : 1}
                  placeholder="不限"
                  value={s[k] || ''}
                  onChange={(e) => patch({ [k]: Number(e.target.value) })}
                />
              </label>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Names label="只考这些线路" values={s.allow} change={(allow) => patch({ allow })} />
            <Names label="排除这些线路" values={s.deny} change={(deny) => patch({ deny })} />
          </div>
        </>
      )}
    </fieldset>
  );
}
