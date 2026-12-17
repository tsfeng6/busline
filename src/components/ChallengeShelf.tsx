import { ArrowLeft, ArrowUpRight, ChevronLeft, ChevronRight, Trophy } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { gameNames, testChallenge } from '../utils/contestRules';
import { availableGroups, challengeCities, challengeExclusionFactor, challengeMultiplier, challengeProvinceLabel, challengeProvinces, cityLabel, dateText, names, phase, rounded,
  type Challenge, type Run, type Settings } from '../utils/provinceChallenge';
import { routeEditRequest } from '../utils/routeEditClient';
import type { PublishedCity } from '../utils/localTransit';
import { MaintenanceNotice, useMaintenance } from './MaintenanceGate';

type Props = {
  catalog: PublishedCity[]; children: ReactNode; onStart: (run: Run) => void;
  loggedIn: boolean; login: () => void; error: string; archive: boolean; review?: () => void;
};
const action = 'inline-flex items-center justify-center gap-2 rounded-full bg-m3-primary px-5 py-3 text-sm font-bold text-white disabled:opacity-50';
const chip = (on: boolean) => 'rounded-xl border px-3 py-2 text-sm font-semibold '+(on
  ? 'border-m3-primary bg-m3-primary-container text-m3-primary' : 'border-slate-200 bg-white hover:border-m3-primary');
function RouteMark() {
  return <svg viewBox="0 0 300 120" aria-hidden className="w-full" fill="none" stroke="currentColor" strokeWidth="5">
    <path opacity=".28" d="M-5 28H80Q90 28 100 38L166 104Q176 114 186 114H306M126 -5V50Q126 60 136 60H310"/>
    <path d="M-5 98H74Q84 98 94 88L152 30Q162 20 172 20H222Q232 20 242 30L306 94"/>
    {[[38,98],[126,56],[195,20],[268,56]].map(([x,y])=><circle key={x} cx={x} cy={y} r={x===126?10:6} fill="white" stroke="#7599bd" strokeWidth="3"/>)}
  </svg>;
}

function ChallengeSetup({ item, open, catalog, onStart, loggedIn, login }: Omit<Props,'children'|'archive'|'error'> & {item: Challenge; open:boolean}) {
  const [settings, set] = useState<Settings>({tags:[],excluded:[]});
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [board,setBoard] = useState<{name:string;score:number}[]>();
  const [failed,setFailed] = useState(false);
  const {closed} = useMaintenance();
  const blocked = item.modes.find(m => closed.includes(m));
  const provinces = challengeProvinces(item);
  const provinceText = challengeProvinceLabel(item);
  const allCities = challengeCities(item);
  const cities = [...new Set(catalog.filter(row=>provinces.includes(row.province)).map(row=>cityLabel(row.city)))];
  const exclusionFactor = challengeExclusionFactor(settings.excluded.length, allCities.length);
  const totalMultiplier = challengeMultiplier(item, settings, allCities.length);
  const missingCounty = item.modes.includes('county') && new Set(catalog
    .filter(row=>provinces.includes(row.province) && !settings.excluded.includes(cityLabel(row.city)))
    .flatMap(row=>row.countySeats.map(seat=>seat.name))).size<2;
  useEffect(()=>{
    const controller = new AbortController();
    routeEditRequest<{entries:typeof board}>('/challenges/'+item.id+'/board',undefined,controller.signal)
      .then(result=>setBoard(result.entries)).catch(()=>{if(!controller.signal.aborted)setFailed(true);});
    return ()=>controller.abort();
  },[item.id]);
  async function start(){
    if (!loggedIn) return login();
    setBusy(true);
    setError('');
    try {
      const run = await routeEditRequest<Run>('/challenges/'+item.id+'/start',{method:'POST',body:settings});
      onStart(run);
    } catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  return <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
    <section className="space-y-5 rounded-3xl border border-slate-200 bg-m3-surface p-5 sm:p-7">
      <div><h2 className="break-all text-xl font-black text-m3-primary">{item.name}</h2>
        <p className="mt-1 text-sm text-slate-600">{provinceText} · {dateText(item.start)} — {dateText(item.end)}（北京时间）</p></div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-lg bg-m3-primary px-3 py-2 text-sm font-black text-white">当前倍率 · {rounded(totalMultiplier)}×</span>
        {item.modes.map(m=><span key={m} className="rounded-lg bg-m3-primary-container px-3 py-2 text-sm font-bold text-m3-primary">{gameNames[m]}</span>)}
      </div>
      {open && (blocked ? <MaintenanceNotice feature={blocked}/> : <>
        <p className="text-sm text-slate-600">每题 5 分钟 · 答错或超时结束 · 统一按当前倍率计分（默认 1×）</p>
        {availableGroups(item).map(group=><fieldset key={group.label}>
          <legend className="mb-2 text-sm font-bold">{group.label}</legend>
          <div className="flex flex-wrap gap-2">{group.tags.map(t=>{
            const active=settings.tags.includes(t.id);
            const applicable=item.modes.filter(m=>t.applies.includes(m));
            return <button type="button" key={t.id} className={chip(active)} aria-pressed={active} onClick={()=>{
              const tags=settings.tags.filter(id=>!group.tags.some(tag=>tag.id===id));
              set({...settings,tags:active?tags:[...tags,t.id]});
            }}>{t.label} <strong className="text-m3-primary">{t.factor}×</strong>
              {applicable.length<item.modes.length && <span className="mt-1 block text-xs font-normal">{applicable.map(m=>gameNames[m]).join('、')}</span>}
            </button>;
          })}</div>
        </fieldset>)}
        {allCities.length>1 && cities.length>1 && <fieldset>
          <legend className="mb-2 text-sm font-bold">排除城市 · 按数量均分（最高 0.5×，当前 {rounded(exclusionFactor)}×） <span className="font-normal text-slate-500">剩余 {cities.length-settings.excluded.length} 城</span></legend>
          <div className="flex flex-wrap gap-2">{cities.map(city=>{
            const off=settings.excluded.includes(city);
            return <button key={city} type="button" aria-pressed={off} className={chip(off)+(off?' line-through':'')}
              disabled={!off&&settings.excluded.length===cities.length-1}
              onClick={()=>set({...settings,excluded:off?settings.excluded.filter(x=>x!==city):[...settings.excluded,city]})}>{city}</button>;
          })}</div>
        </fieldset>}
        {missingCounty && !!cities.length && <p className="text-sm text-amber-800">猜县城至少需要两个有数据的县城，请检查地区范围。</p>}
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <button type="button" className={action} disabled={busy||!cities.length||missingCounty} onClick={start}>{busy?'准备中…':loggedIn?'开始挑战':'登录参加挑战'}</button>
      </>)}
    </section>
    <aside className="rounded-3xl border border-slate-200 bg-m3-surface p-5">
      <h3 className="mb-3 flex items-center gap-2 font-bold"><Trophy size={18}/>{open?'挑战排行榜':'排行榜'}</h3>
      {board?.map((r,i)=><div key={i} className="flex items-center gap-3 border-t border-slate-200 py-3 text-sm tabular-nums">
        <span className="text-slate-500">{i+1}</span><span className="flex-1 truncate">{r.name}</span><strong>{r.score}</strong></div>)}
      {!board?.length && <p className="text-sm text-slate-500">{failed?'榜单读取失败':board?'暂无成绩':'正在读取…'}</p>}
    </aside>
  </div>;
}

export function ChallengeShelf(props: Props) {
  const [selected,select]=useState(props.archive?testChallenge.id as string:'');
  const [items,setItems]=useState<Challenge[]>([]);
  const [error,setError]=useState(false);
  const [clock,setClock]=useState(Date.now);
  const rail=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const controller=new AbortController();
    let offset=0;
    async function load(){
      try {
        const data=await routeEditRequest<{challenges:Challenge[];now:number}>('/challenges',undefined,controller.signal);
        offset=data.now-Date.now();
        setItems(data.challenges);
        setClock(data.now);
        setError(false);
      } catch { if(!controller.signal.aborted)setError(true); }
    }
    void load();
    const timer=setInterval(()=>setClock(Date.now()+offset),1000);
    const refresh=setInterval(()=>{if(!document.hidden)void load();},30000);
    return ()=>{controller.abort();clearInterval(timer);clearInterval(refresh);};
  },[]);
  const active=items.find(c=>c.id===selected);
  const old=selected===testChallenge.id;
  const order=['进行中','未开始','已结束'];
  const sorted=[...items].sort((a,b)=>order.indexOf(phase(a,clock))-order.indexOf(phase(b,clock))||b.start-a.start);
  return <>
    {props.error && <p role="alert" className="mb-3 text-red-700">{props.error}</p>}
    {error && <p role="alert" className="mb-3 text-amber-800">暂时无法更新挑战列表。</p>}
    {old||active ? <>
      {!props.archive && <button type="button" className="mb-5 flex items-center gap-2 text-sm font-bold text-m3-primary" onClick={()=>select('')}><ArrowLeft size={16}/>全部挑战</button>}
      {old ? props.children : active && <ChallengeSetup key={active.id+phase(active,clock)} {...props} item={active} open={phase(active,clock)==='进行中'}/>}
    </> : <>
      <div className="mb-5 flex items-center gap-2">
        <h2 className="mr-auto text-xl font-black">全部挑战</h2>
        {props.review && <button className="text-sm font-semibold text-m3-primary" onClick={props.review}>复盘上局</button>}
        {!!items.length && [-1,1].map(d=><button key={d} aria-label={d<0?'向左浏览':'向右浏览'} className="rounded-full border border-slate-200 bg-white p-2"
          onClick={()=>rail.current?.scrollBy({left:d*((rail.current.firstElementChild?.clientWidth??300)+16),behavior:'smooth'})}>
          {d<0?<ChevronLeft size={18}/>:<ChevronRight size={18}/>}</button>)}
      </div>
      <div ref={rail} className="flex snap-x snap-mandatory gap-4 overflow-x-auto pb-6">
        {[...sorted,null].map(c=>{
          const status=c?phase(c,clock):'已结束';
          const open=status==='进行中';
          return <button type="button" key={c?.id??testChallenge.id} onClick={()=>select(c?.id??testChallenge.id)}
            className={'group flex min-h-96 w-[min(82vw,20rem)] shrink-0 snap-start flex-col overflow-hidden rounded-[28px] border text-left shadow-sm transition hover:shadow-lg '+(open?'border-blue-700 bg-m3-primary text-white':'border-slate-200 bg-m3-surface text-slate-800')}>
            <span className="flex w-full items-center justify-between px-6 pt-6 text-xs font-bold">
              {c?challengeProvinceLabel(c)+' · 省级综合挑战赛':'巴士猜线 · 历史归档'}
              <span className={'rounded-full px-2.5 py-1 '+(open?'bg-white text-blue-800':status==='已结束'?'bg-slate-200 text-slate-600':'bg-blue-100 text-blue-800')}>{status}</span>
            </span>
            <span className="mt-6 break-all px-6 text-2xl font-black">{c?.name??testChallenge.title}</span>
            <span className="mt-2 px-6 text-sm opacity-80">{c?names(c):'北京 · 上海 · 全国 · 河北'}</span>
            <span className={'mt-auto w-full py-5 '+(open?'text-blue-200':'text-slate-400')}><RouteMark/></span>
            <span className="flex w-full items-center justify-between gap-1 border-t border-current/15 p-6 text-sm font-bold">
              {c?open?dateText(c.end)+' 截止':status==='未开始'?dateText(c.start)+' 开始':'查看历史排行榜':'4 个分区 · 8 张历史榜单'}
              <ArrowUpRight size={20}/></span>
          </button>;
        })}
      </div>
    </>}
  </>;
}
