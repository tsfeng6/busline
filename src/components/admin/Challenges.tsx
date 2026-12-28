import { isDrawing, drawingPass, challengeNames as gameNames } from '../../utils/provinceChallenge';
import { CommunityChallengeReview } from './CommunityChallengeReview';
import { DailyPlanner } from './DailyPlanner';
import {lobbyLabels} from '../../utils/lobbyGroups';
import {ChallengeLibrary,libraryRequest,type Entry} from './ChallengeLibrary';
import {ChallengeScope} from './ChallengeScope';
import {validScope} from '../../utils/challengeScope';
import {challengeCities} from '../../utils/provinceChallenge';
import { useEffect, useState } from 'react';
import { PROVINCE_CITIES } from '../../data/provinceCities';

import { challengeProvinceLabel, dateText, modes, names, phase, type Challenge } from '../../utils/provinceChallenge';
import { routeEditRequest } from '../../utils/routeEditClient';
import { ChallengeRegionMap } from '../ChallengeRegionMap';
import {
  availableGroups,
  stageAt,
  startingTags,
  cover,
  freshDesign,
  validChallenge,
  challengeProvinces,
  type Design,
  type Policy,
} from '../../utils/provinceChallenge';
import { panel, primary, input, button } from './styles';

type List = { challenges: Challenge[] };
const localDate = (days: number) => dateText(Date.now() + days * 86400000).replace(' ', 'T');
export function AdminChallenges() {
  const [items, setItems] = useState<Challenge[]>([]);
  const [error, setError] = useState('');
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(true);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const controller = new AbortController();
    routeEditRequest<List>('/challenges', undefined, controller.signal)
      .then((r) => setItems(r.challenges))
      .catch(() => {
        if (!controller.signal.aborted) setLoadFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    const timer = setInterval(() => setNow(Date.now()), 10000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, []);
  async function update(action: string, id?: string, config?: unknown) {
    setBusy(true);
    setError('');
    try {
      const result = await routeEditRequest<List>('/admin/challenges', { method: 'POST', body: { action, id, config, draft: action==="create" && entry?.kind==="draft" ? {id:entry.id,revision:entry.revision}:undefined } });
      setItems(result.challenges);
      setNow(Date.now());
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  const [draft, edit] = useState<Challenge>();
  const [section,show]=useState<'daily'|'community'|'published'|'draft'|'template'>('published');
  const [entry,selectEntry]=useState<Entry>();
  const [saved,markSaved]=useState<Challenge>();
  const [message,notify]=useState('');
  const [filter, setFilter] = useState('全部');
  const [query, search] = useState('');
  const [check,setCheck]=useState<{draft:Challenge;message:string;controller?:AbortController}>();
  useEffect(()=>()=>check?.controller?.abort(),[check?.controller]);
  const [tab, setTab] = useState(0);
  const current = items.find((c) => c.id === draft?.id);
  const locked = !!current && phase(current, now) !== '未开始';
  function open(c?: Challenge, options: {copy?: boolean; source?: Entry} = {}) {
    const {copy, source} = options;
    const reuse = copy && source;
    selectEntry(reuse?undefined:source);
    setCheck(undefined);
    notify('');
    const provinces = c ? challengeProvinces(c) : ['北京市'];
    const base: Challenge = {
      id: '',
      name: '',
      type: 'province',
      modes: ['line'],
      province: provinces[0],
      ended: false,
      start: Date.parse(localDate(0) + '+08:00'),
      end: Date.parse(localDate(30) + '+08:00'),
    };
    const normalizedLabels = lobbyLabels(c?.labels);
    const categoryLabel = normalizedLabels.includes('月度挑战') ? '月度挑战' : '社区挑战';
    const initial:Challenge={
      ...base,
      ...c,
      labels: [categoryLabel],
      provinces,
      design: c?.design ?? { ...freshDesign(), colors: c?.legacyColors ?? freshDesign().colors },
      ...(copy ? { id: '', name: (c!.name + ' 副本').slice(0, 48), ended: false, start: base.start, end: base.end } : {}),
      ...(reuse&&source?.kind==='template'?{name:source.config.name}:{}),
    };
    edit(initial);
    markSaved(initial);
    setError('');
    setTab(0);
  }
  const statuses = ['全部', '进行中', '未开始', '已结束'];
  const shown = items
    .filter((c) => !c.dailyCity && (filter === '全部' || phase(c, now) === filter) && (c.name + challengeProvinceLabel(c) + lobbyLabels(c.labels).join(' ')).includes(query.trim()))
    .sort((a, b) => statuses.indexOf(phase(a, now)) - statuses.indexOf(phase(b, now)) || b.start - a.start);
  const chip = (on: boolean) =>
    'rounded-lg px-3 py-2 text-sm font-semibold transition-colors ' +
    (on ? 'bg-[#245ca1] text-white' : 'bg-slate-100 text-slate-600 hover:bg-blue-100');
  const notice = (loadFailed || error) && (
    <p role="alert" className="text-sm text-red-700">
      {loadFailed ? '读取挑战失败，请刷新。' : error}
    </p>
  );
  if (!draft)
    return (
      <div className="space-y-5 text-[#162743]">
        <header className="flex items-center justify-between">
          <h2 className="text-xl font-bold">挑战管理</h2>
          <button className={primary} disabled={busy} onClick={() => open()}>
            ＋ 新建挑战
          </button>
        </header>
        <nav className="flex flex-wrap gap-2" aria-label="挑战分类">
          {(['published','community','daily','draft','template'] as const).map((key,i)=>
            <button key={key} className={chip(section===key)} aria-pressed={section===key} onClick={()=>{show(key);setError('')}}>
              {['已发布','社区管理','每日排期','我的草稿','我的模板'][i]}
            </button>)}
        </nav>
        {section==='community'?<>{notice}<CommunityChallengeReview busy={busy||loadFailed} onRefresh={()=>{
          void routeEditRequest<List>('/challenges').then(r=>{setItems(r.challenges);setNow(Date.now());}).catch(()=>{});
        }}/></>:section==='daily'?<>{notice}<DailyPlanner items={items} now={now} busy={busy||loadFailed} update={update}/></>:section!=='published'?<ChallengeLibrary kind={section} open={(source,reuse)=>open(source.config,{copy:reuse,source})}/>:<>
        <div className="flex flex-wrap items-center gap-2">
          {statuses.map((x) => (
            <button key={x} className={chip(filter === x)} onClick={() => setFilter(x)}>
              {x} {items.filter((c) => x === '全部' || phase(c, now) === x).length}
            </button>
          ))}
          <input
            className={input + ' sm:ml-auto'}
            placeholder="搜索挑战、省份或标签"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </div>
        {notice}
        <div className={panel + ' divide-y divide-slate-200/60 overflow-hidden'}>
          {!shown.length && <p className="p-10 text-center text-sm">{busy ? '正在读取…' : '暂无匹配的挑战'}</p>}
          {shown.map((c) => (
            <section key={c.id} className="flex flex-wrap items-center gap-4 p-4 text-sm">
              <div
                className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl font-bold text-white"
                style={{
                  background:
                    phase(c, now) === '已结束' ? '#64748b' : cover(c.design ?? { colors: c.legacyColors ?? freshDesign().colors }),
                }}
              >
                {c.province.slice(0, 2)}
                {challengeProvinces(c).length > 1 ? '⁺' : ''}
              </div>
              <div className="min-w-0 flex-1 basis-56 space-y-1">
                <strong className="break-all text-base">{c.name}</strong>{' '}
                <span className="ml-2 text-xs text-slate-500">{phase(c, now)}</span>
                <p className="text-xs">
                  {[names(c),...lobbyLabels(c.labels)].join(' · ')}
                  {c.design?.stages.length ? ' · 分阶段' : ''}
                </p>
                <p className="text-xs tabular-nums text-slate-500">
                  {dateText(c.start)} — {dateText(c.end)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button className={button} disabled={busy} onClick={() => open(c)}>
                  编辑
                </button>
                <button className={button} disabled={busy} onClick={() => open(c, {copy:true})}>
                  复制
                </button>
                {phase(c, now) !== '已结束' && (
                  <button disabled={busy} onClick={() => confirm('立即结束“' + c.name + '”并封榜？') && void update('end', c.id)}>
                    结束挑战
                  </button>
                )}
                <button
                  disabled={busy}
                  className="text-red-700"
                  onClick={() => confirm('删除“' + c.name + '”？挑战和榜单将不再展示。') && void update('delete', c.id)}
                >
                  删除
                </button>
              </div>
            </section>
          ))}
        </div>
        </>}
      </div>
    );

  const d = draft.design!;
  const patch = (fields: Partial<Design>) => edit({ ...draft, design: { ...d, ...fields } });
  const provinces = challengeProvinces(draft);
  const options = availableGroups({ ...draft, design: {...d,tags:{}} });
  const tags = options.flatMap((g) => g.tags);
  const preview = (n: number) => stageAt(draft, { tags: startingTags(draft), excluded: [] }, n).multiplier;
  const toggle = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);
  const stage = (i: number, v: Partial<Design['stages'][number]>) =>
    patch({ stages: d.stages.map((s, j) => (i === j ? { ...s, ...v } : s)) });
  const num = (label: string, value: number, change: (n: number) => void, min = 1, max = 1000, step = 1) => (
    <label className="grid min-w-0 gap-1 text-xs text-slate-600">
      {label}
      <input
        className={input + ' w-full min-w-0'}
        type="number"
        min={min}
        max={max}
        step={step}
        value={value || ''}
        placeholder={min === 0 ? '不限' : ''}
        onChange={(e) => change(+e.target.value)}
      />
    </label>
  );
  async function storeEntry(kind: Entry['kind']) {
    if(!draft)return;
    const target=entry?.kind===kind?entry:undefined;
    const template=kind==='template';
    const title=template?prompt('模板名称',target?.title??draft.name)?.trim():draft.name.trim()||'未命名草稿';
    if(title===undefined)return;
    if(!title||title.length>48)return setError('名称须为 1 至 48 字。');
    setBusy(true);setError('');notify('');
    try {
      const key=await libraryRequest<Pick<Entry,'id'|'revision'>>('saveEntry',{
        id:target?.id,revision:target?.revision,kind,title,config:draft
      });
      if(!template||target){
        selectEntry({...key,title,kind,config:draft,updated:Date.now()});
        markSaved(draft);
      }
      notify(template?'已保存模板「'+title+'」':'草稿已保存，可在「我的草稿」中继续编辑。');
    } catch(e){setError((e as Error).message)}
    finally{setBusy(false)}
  }
  async function save() {
    if (!draft) return;
    if(d.scope&&!validScope(d.scope,challengeCities({...draft,design:undefined})))return setError('请检查题库范围、线路特征、上下限和名单冲突。');
    if (!validChallenge(draft)) return setError('请检查名称、日期、地区、倍率和阶段起始题号。阶段须递增且不能超过总题数。');
    if(!locked && check?.draft!==draft){
      const controller=new AbortController();
      const report=(message:string)=>{if(!controller.signal.aborted)setCheck({draft,message,controller})};
      setError('');
      report('读取已发布城市…');
      try{
        const {preflight}=await import('../../utils/challengePreflight');
        const message=await preflight(draft,controller.signal,report);
        if(!controller.signal.aborted)setCheck({draft,message});
      }catch(e){if(!controller.signal.aborted){setCheck(undefined);setError((e as Error).message)}}
      return;
    }
    if (await update(current ? 'edit' : 'create', current?.id, draft)) {
      edit(undefined);
      show('published');
      search('');
      setFilter('全部');
    }
  }
  return (
    <div className="space-y-5 text-sm text-[#162743]">
      <header className="flex flex-wrap items-center gap-3">
        <button
          className={button}
          disabled={busy}
          onClick={() => {
            if(draft!==saved&&!confirm('还有未保存的改动，确定返回列表？'))return;
            if(entry)show(entry.kind);
            edit(undefined); setCheck(undefined);
            setError('');
          }}
        >
          ← 返回列表
        </button>
        <h2 className="text-lg font-bold">{current?'编辑挑战':entry?.kind==='template'?'编辑模板':entry?'编辑草稿':'新建挑战'}</h2>
        <button className={entry?.kind==='template'?primary:button} disabled={busy||!!check?.controller} onClick={()=>storeEntry('template')}>
          {entry?.kind==='template'?'保存模板':'存为模板'}
        </button>
        {entry?.kind!=='template'&&<>
        {!current&&<button className={button} disabled={busy||!!check?.controller} onClick={()=>storeEntry('draft')}>保存草稿</button>}
        <button className={primary + ' ml-auto'} disabled={busy||!!check?.controller} onClick={save}>
          {!locked&&check?.draft!==draft?'预检题库':current ? '保存修改' : '发布挑战'}
        </button>
        </>}
      </header>
      {entry?.kind==='template'&&<p>正在编辑「{entry.title}」。套用时重置起止时间，发布前需重新预检。</p>}
      {message&&<p className="text-emerald-700" role="status">{message}{draft!==saved&&entry?' 仍有未保存的修改。':''}</p>}
      {notice}
      {check&&(check.draft===draft||check.controller)&&<div role="status" className="rounded-xl bg-blue-50 p-3 text-sm text-blue-900">{check.message}
        {check.controller?<button className="ml-3 font-bold" onClick={()=>{check.controller?.abort();setCheck(undefined)}}>取消预检</button>:<p className="mt-1 text-xs">按每种模式和阶段抽样，不覆盖所有玩家标签组合。</p>}
      </div>}
      {locked && <p>已开赛的挑战仅可调整名称、类型标签和封面。如需更改规则，请复制挑战。</p>}
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_17rem]">
        <fieldset disabled={!!check?.controller||busy} className={panel + ' min-w-0 space-y-5 p-5'}>
          <nav className="flex flex-wrap gap-2">
            {['基本信息', '地区与题型', '标签与倍率', '难度推进','题库范围'].map((x, i) => (
              <button key={x} className={chip(tab === i)} onClick={() => setTab(i)}>
                {x}
              </button>
            ))}
          </nav>
          {tab === 0 && (
            <div className="grid gap-5">
              <label className="grid gap-2">
                挑战名称
                <input
                  className={input}
                  maxLength={48}
                  value={draft.name}
                  placeholder="例如 京津冀联合挑战"
                  onChange={(e) => edit({ ...draft, name: e.target.value })}
                />
              </label>

              <label className="grid gap-2">
                <span>挑战简介（选填，不超过 200 字 · {(draft.description ?? '').length}/200）</span>
                <textarea
                  className={input + ' resize-none'}
                  rows={2}
                  maxLength={200}
                  value={draft.description ?? ''}
                  placeholder="简单介绍挑战特色、难度或范围…"
                  onChange={(e) => edit({ ...draft, description: e.target.value })}
                />
              </label>

              <div className="space-y-2">
                <strong>所属分区（限时无限题）</strong>
                <div className="flex flex-wrap gap-2">
                  {(['月度挑战', '社区挑战'] as const).map((cat) => {
                    const active = draft.labels?.includes(cat);
                    return (
                      <button
                        key={cat}
                        type="button"
                        className={chip(Boolean(active))}
                        onClick={() => edit({ ...draft, labels: [cat], permanent: cat === '社区挑战' })}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="space-y-2">
                <strong>封面渐变</strong>
                <div className="flex flex-wrap items-center gap-3">
                  {[
                    ['经典蓝', '#2666ad', '#143766'],
                    ['松绿', '#078579', '#063c48'],
                    ['紫罗兰', '#7952bd', '#30215c'],
                    ['落日', '#dd6c2b', '#85273a'],
                    ['曜石', '#41526e', '#101625'],
                  ].map(([title, a, b]) => (
                    <button
                      key={a}
                      aria-label={title}
                      title={title}
                      style={{ background: `linear-gradient(135deg,${a},${b})` }}
                      className={
                        'size-8 rounded-full ' + (a === d.colors[0] && b === d.colors[1] ? 'ring-2 ring-blue-500 ring-offset-2' : '')
                      }
                      onClick={() => patch({ colors: [a, b] })}
                    />
                  ))}
                  {d.colors.map((color, i) => (
                    <label key={i} className="flex items-center gap-1 text-xs">
                      {i ? '终色' : '起色'}
                      <input
                        type="color"
                        value={color}
                        className="w-8"
                        onChange={(e) => patch({ colors: i ? [d.colors[0], e.target.value] : [e.target.value, d.colors[1]] })}
                      />
                    </label>
                  ))}
                </div>
              </div>
              <fieldset disabled={locked} className="grid min-w-0 gap-4 sm:grid-cols-2">
                {(['start', 'end'] as const).map((k) => (
                  <label key={k} className="grid min-w-0 gap-2">
                    {k === 'start' ? '开始' : '结束'}时间（北京时间）
                    <input
                      className={input + ' min-w-0'}
                      type="datetime-local"
                      value={dateText(draft[k]).replace(' ', 'T')}
                      onChange={(e) => {
                        if (e.target.value) edit({ ...draft, [k]: Date.parse(e.target.value + '+08:00') });
                      }}
                    />
                  </label>
                ))}
              </fieldset>
              <fieldset disabled={locked} className="grid grid-cols-3 gap-3">
                {num('整局（分钟）', d.minutes, (minutes) => patch({ minutes }), 1, 180)}
                {num('每题（秒）', d.seconds, (seconds) => patch({ seconds }), 5, 3600)}
                {num('最多题数', d.limit, (limit) => patch({ limit }), 0)}
              </fieldset>
            </div>
          )}
          {tab === 1 && (
            <fieldset disabled={locked} className="space-y-4">
              <strong>游戏模式 · 可多选</strong>
              {draft.modes.some(isDrawing) && <p className="text-xs">绘制题达到 {drawingPass} 分过关，时限沿用挑战设置。</p>}
              <div className="flex flex-wrap gap-2">
                {modes.map((m) => (
                  <button
                    className={chip(draft.modes.includes(m))}
                    key={m}
                    onClick={() => {
                      const selected = toggle(draft.modes, m);
                      if (!selected.length) return;
                      const ids = availableGroups({ ...draft, modes: selected, design: undefined }).flatMap((g) =>
                        g.tags.map((t) => t.id),
                      );
                      edit({
                        ...draft,
                        modes: selected,
                        design: {
                          ...d,
                          tags: Object.fromEntries(Object.entries(d.tags).filter(([id]) => ids.includes(id))),
                          stages: d.stages.map((s) => ({ ...s, force: s.force.filter((id) => ids.includes(id)) })),
                        },
                      });
                    }}
                  >
                    {gameNames[m]}
                  </button>
                ))}
              </div>
              <button className={button} onClick={()=>{const all=Object.keys(PROVINCE_CITIES);const list=provinces.length===all.length?[provinces[0]]:all;edit({...draft,province:list[0],provinces:list,design:{...d,scope:d.scope&&{...d.scope,omitted:[],districts:{},prefixes:{}}}})}}>{provinces.length===Object.keys(PROVINCE_CITIES).length?'仅保留首个地区':'选择全国'}</button>
              <p className="font-semibold">联合出题 · 已选 {provinces.length} 个省级地区</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {Object.keys(PROVINCE_CITIES).map((p) => (
                  <button
                    className={chip(provinces.includes(p))}
                    key={p}
                    onClick={() => {
                      const list = toggle(provinces, p);
                      if (list.length) {
                        const cities=list.flatMap(p=>PROVINCE_CITIES[p]);
                        const scope=d.scope&&{...d.scope,prefixes:Object.fromEntries(Object.entries(d.scope.prefixes??{}).filter(([x])=>cities.includes(x))),omitted:d.scope.omitted.filter(x=>cities.includes(x)),districts:Object.fromEntries(Object.entries(d.scope.districts).filter(([x])=>cities.includes(x)))};
                        if(scope&&scope.omitted.length===cities.length)scope.omitted=[];
                        edit({ ...draft, province: list[0], provinces: list,design:{...d,scope} });
                      }
                    }}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          {tab===4&&<ChallengeScope locked={locked} draft={draft} change={scope=>{
            const allowed=availableGroups({...draft,design:{...d,scope,tags:{}}}).flatMap(g=>g.tags.map(t=>t.id));
            patch({scope,tags:Object.fromEntries(Object.entries(d.tags).filter(([id])=>allowed.includes(id))),stages:d.stages.map(s=>({...s,force:s.force.filter(id=>allowed.includes(id))}))});
          }}/>}
          {tab === 2 && (
            <fieldset disabled={locked} className="space-y-5">
              <p className="text-xs text-slate-500">同组只能默认或固定一项。总倍率最高 50×。</p>
              {options.map((g) => (
                <div key={g.label} className="space-y-2">
                  <strong>{g.label}</strong>
                  {g.tags.map((t) => {
                    const policy: Policy = d.tags[t.id] ?? { state: 'optional', factor: t.factor };
                    function change(v: Partial<Policy>) {
                      const next = { ...d.tags, [t.id]: { ...policy, ...v } };
                      if (v.state === 'locked' || v.state === 'default')
                        for (const other of g.tags)
                          if (other.id !== t.id && ['locked', 'default'].includes(next[other.id]?.state))
                            next[other.id] = { ...next[other.id], state: 'optional' };
                      patch({
                        tags: next,
                        stages: d.stages.map((s) => ({
                          ...s,
                          force: s.force.filter((id) =>
                            v.state === 'off' ? id !== t.id : v.state !== 'locked' || !g.tags.some((x) => x.id === id),
                          ),
                        })),
                      });
                    }
                    return (
                      <div key={t.id} className="grid grid-cols-[1fr_7rem_5rem] items-center gap-2">
                        <span>{t.label}</span>
                        <select
                          aria-label={t.label + '状态'}
                          className={input}
                          value={policy.state}
                          onChange={(e) => change({ state: e.target.value as Policy['state'] })}
                        >
                          {Object.entries({ optional: '可选', off: '禁用', default: '默认开启', locked: '强制开启' }).map(
                            ([id, x]) => (
                              <option value={id} key={id}>
                                {x}
                              </option>
                            ),
                          )}
                        </select>
                        <input
                          aria-label={t.label + '倍率'}
                          disabled={policy.state === 'off'}
                          type="number"
                          min={1}
                          max={50}
                          step={0.1}
                          className={input + ' w-full'}
                          value={policy.factor || ''}
                          onChange={(e) => change({ factor: +e.target.value })}
                        />
                      </div>
                    );
                  })}
                </div>
              ))}
            </fieldset>
          )}
          {tab === 3 && (
            <fieldset disabled={locked} className="space-y-4">
              <label className="flex items-center gap-2 font-bold">
                <input
                  type="checkbox"
                  checked={!!d.stages.length}
                  onChange={(e) => {
                    if (e.target.checked && d.limit === 1) {
                      setError('只有一题时无法推进难度。');
                      return;
                    }
                    if (e.target.checked)
                      patch({
                        stages: [{ from: Math.min(d.limit || 6, 6), name: '进阶', seconds: d.seconds, factor: 1.5, force: [] }],
                      });
                    else if (confirm('关闭推进并移除所有阶段？')) patch({ stages: [] });
                  }}
                />
                按题号推进难度
              </label>
              <p className="text-xs leading-5 text-slate-500">
                从第 2 题起可切换阶段。追加标签持续生效，同组新标签替换旧标签。追加标签不另计倍率，阶段倍率不累乘。
              </p>
              {d.stages.map((s, i) => (
                <div key={i} className="space-y-3 border-l-2 border-blue-300 pl-4">
                  <div className="flex gap-2">
                    <input
                      className={input + ' min-w-0 flex-1'}
                      aria-label="阶段名称"
                      maxLength={24}
                      value={s.name}
                      onChange={(e) => stage(i, { name: e.target.value })}
                    />
                    <button onClick={() => patch({ stages: d.stages.filter((_, j) => j !== i) })}>移除</button>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {num('起始题号', s.from, (from) => stage(i, { from }), 2, d.limit || 1000)}
                    {num('每题秒数', s.seconds, (seconds) => stage(i, { seconds }), 5, 3600)}
                    {num('阶段倍率', s.factor, (factor) => stage(i, { factor }), 1, 50, 0.1)}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {options
                      .filter((g) => !g.tags.some((t) => d.tags[t.id]?.state === 'locked'))
                      .flatMap((g) =>
                        g.tags
                          .filter((t) => d.tags[t.id]?.state !== 'off')
                          .map((t) => (
                            <button
                              key={t.id}
                              className={chip(s.force.includes(t.id))}
                              onClick={() =>
                                stage(i, {
                                  force: s.force.includes(t.id)
                                    ? s.force.filter((id) => id !== t.id)
                                    : [...s.force.filter((id) => !g.tags.some((x) => x.id === id)), t.id],
                                })
                              }
                            >
                              {t.label}
                            </button>
                          )),
                      )}
                  </div>
                </div>
              ))}
              {!!d.stages.length && (
                <button
                  className={button}
                  disabled={d.stages.length >= 30 || d.stages.at(-1)!.from >= (d.limit || 1000)}
                  onClick={() => {
                    const last = d.stages.at(-1)!;
                    patch({
                      stages: [
                        ...d.stages,
                        { ...last, name: '阶段 ' + (d.stages.length + 2), from: Math.min(last.from + 5, d.limit || 1000), force: [] },
                      ],
                    });
                  }}
                >
                  ＋ 添加阶段
                </button>
              )}
            </fieldset>
          )}
        </fieldset>
        <aside className="space-y-4 xl:sticky xl:top-24">
          <div className="rounded-3xl p-6 text-white shadow-lg" style={{ background: cover(d) }}>
            <p className="text-xs">{challengeProvinceLabel(draft)}</p>
            <h3 className="mt-2 break-all text-2xl font-bold">{draft.name || '挑战名称'}</h3>
            <div className="my-5">
              <ChallengeRegionMap provinces={provinces} allowedCities={challengeCities(draft)} catalog={[]} variant="card" open compact />
            </div>
            <p className="text-xs">{names(draft)}</p>
          </div>
          <div className="space-y-2 px-2 text-xs text-slate-600">
            <strong>规则预览</strong>
            <p>
              每局 {d.minutes} 分钟 · {d.limit ? d.limit + ' 题' : '题数不限'}
            </p>
            <p>
              第 1 题 · {d.seconds} 秒 · {preview(1)}×
            </p>
            {d.stages.map((s, i) => (
              <p key={i}>
                第 {s.from} 题 · {s.name} · {s.seconds} 秒 · {preview(s.from)}×
              </p>
            ))}
            <p>
              {tags
                .filter((t) => d.tags[t.id]?.state === 'locked')
                .map((t) => t.label)
                .join(' · ')}
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
