import { useEffect, useState } from 'react';
import { PROVINCE_CITIES } from '../../data/provinceCities';
import { gameNames } from '../../utils/contestRules';
import { challengeProvinceLabel, dateText, modes, names, phase, type Challenge } from '../../utils/provinceChallenge';
import { routeEditRequest } from '../../utils/routeEditClient';
import { panel, primary, input, button } from './styles';

type List = { challenges: Challenge[] };
const localDate = (days: number) => dateText(Date.now()+days*86400000).replace(' ','T');
export function AdminChallenges() {
  const [items,setItems] = useState<Challenge[]>([]);
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(true);
  const [now,setNow] = useState(Date.now);
  useEffect(() => {
    const controller = new AbortController();
    routeEditRequest<List>('/challenges',undefined,controller.signal).then(r => setItems(r.challenges))
      .catch(() => { if (!controller.signal.aborted) setError('读取挑战失败，请刷新。'); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    const timer = setInterval(() => setNow(Date.now()),10000);
    return () => { controller.abort(); clearInterval(timer); };
  },[]);
  async function update(action: string, id?: string, config?: unknown) {
    setBusy(true);
    setError('');
    try {
      const result = await routeEditRequest<List>('/admin/challenges',{method:'POST',body:{action,id,config}});
      setItems(result.challenges);
      setNow(Date.now());
      return true;
    } catch (e) { setError((e as Error).message); return false; }
    finally { setBusy(false); }
  }
  return <div className="space-y-4">
    <form className={panel+' grid gap-4 p-5 text-sm sm:grid-cols-2'} onSubmit={async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const data = new FormData(form);
      const selectedProvinces = data.getAll('province').map(String).filter(Boolean);
      if (!selectedProvinces.length) { setError('请至少选择一个省份。'); return; }
      if (!data.has('mode')) { setError('请至少选择一个游戏模式。'); return; }
      const timestamp = (key:string) => Date.parse(data.get(key)+'+08:00');
      if (await update('create',undefined,{type:'province',name:data.get('name'),province:selectedProvinces[0],provinces:selectedProvinces,
        start:timestamp('start'),end:timestamp('end'),modes:data.getAll('mode')})) form.reset();
    }}>
      <h2 className="font-bold sm:col-span-2">新建挑战</h2>
      <label className="grid gap-2">挑战名称<input required name="name" maxLength={48} className={input}/></label>
      <label className="grid gap-2">挑战类型<select className={input}><option>省级综合挑战赛</option></select></label>
      <fieldset className="grid gap-2 sm:col-span-2">
        <legend className="mb-1">省份（可多选，联合出题）</legend>
        <div className="grid max-h-48 grid-cols-2 gap-2 overflow-y-auto rounded-xl border border-slate-200 bg-white/70 p-3 sm:grid-cols-4">
          {Object.keys(PROVINCE_CITIES).map((p, idx) => (
            <label key={p} className="flex items-center gap-1.5 text-xs">
              <input type="checkbox" name="province" value={p} defaultChecked={idx === 0} />
              <span className="truncate">{p}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className="grid min-w-0 gap-2">开始时间（北京时间）<input className={input+' min-w-0'} required type="datetime-local" name="start" defaultValue={localDate(0)}/></label>
      <label className="grid min-w-0 gap-2">结束时间（北京时间）<input className={input+' min-w-0'} required type="datetime-local" name="end" defaultValue={localDate(7)}/></label>
      <fieldset className="flex flex-wrap gap-4 sm:col-span-2"><legend className="mb-3">游戏模式（多选混合出题）</legend>
        {modes.map(m => <label key={m} className="flex items-center gap-1.5"><input type="checkbox" name="mode" value={m} defaultChecked={m==='line'}/>{gameNames[m]}</label>)}
      </fieldset>
      <button className={primary+' justify-self-start'} disabled={busy}>创建挑战</button>
    </form>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {[...items].sort((a,b)=>b.start-a.start).map(c => <section key={c.id} className={panel+' flex flex-wrap items-center justify-between gap-4 p-5 text-sm'}>
      <div className="grid gap-1"><strong className="break-all">{c.name} · {phase(c,now)}</strong>
        <span>{challengeProvinceLabel(c)} · {names(c)}</span><span className="text-slate-500">{dateText(c.start)} — {dateText(c.end)}</span></div>
      <div className="flex flex-wrap gap-2">
        <button disabled={busy} className={button} onClick={() => {
          const name = window.prompt('挑战名称',c.name);
          if (name !== null) void update('rename',c.id,{name});
        }}>改名</button>
        {phase(c,now)!=='已结束' && <button disabled={busy} className={button} onClick={() =>
          window.confirm('立即结束“'+c.name+'”并封榜？') && void update('end',c.id)}>结束挑战</button>}
        <button disabled={busy} className={button+' text-red-700'} onClick={() =>
          window.confirm('删除“'+c.name+'”？挑战及其榜单将不再展示。') && void update('delete',c.id)}>删除</button>
      </div>
    </section>)}
  </div>;
}
