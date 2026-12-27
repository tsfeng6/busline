import {useEffect,useState} from 'react';
import {AnswerSearch,answerText,answerDetail} from '../AnswerSearch';
import {dailyTitles,dailySeconds,type DailyPick,type DailyPlan} from '../../utils/dailyPlan';
import {dateText,type Challenge} from '../../utils/provinceChallenge';
import {loadPublishedCities} from '../../utils/publishedTransit';
import {gameCityCenter} from '../../utils/gameUrbanArea';
import {provinceForCity} from '../../utils/localTransit';
import {routeEditRequest} from '../../utils/routeEditClient';
import {button,input,panel,primary} from './styles';

type Props={items:Challenge[];now:number;busy:boolean;update:(action:string,id?:string,config?:unknown)=>Promise<boolean>};
type Field={value:string;pick?:DailyPick};
const blank=()=>dailyTitles.map(():Field=>({value:''}));

export function DailyPlanner({items,now,busy,update}:Props){
  const today=dateText(now).slice(0,10);
  const [date,setDate]=useState(today);
  const [cities,setCities]=useState<string[]>([]);
  const [city,setCity]=useState('');
  const [fields,setFields]=useState(blank);
  const [message,notify]=useState('');
  const [loading,setLoading]=useState(false);
  const existing=items.find(c=>c.id==='daily-'+date);
  const locked=!!existing&&existing.start<=now;
  useEffect(()=>{
    loadPublishedCities().then(rows=>setCities(rows.filter(r=>provinceForCity(r.city)&&gameCityCenter(r.city))
      .map(r=>r.city).sort((a,b)=>a.localeCompare(b,'zh-CN')))).catch(()=>notify('城市目录加载失败，请刷新重试。'));
  },[]);
  useEffect(()=>{
    setFields(blank());setCity('');setLoading(!!existing);
    if(!existing)return;
    const controller=new AbortController();
    routeEditRequest<{plan:DailyPlan}>('/admin/challenges',{method:'POST',body:{action:'dailyRead',id:existing.id}},controller.signal)
      .then(({plan})=>{
        if(controller.signal.aborted)return;
        setCity(plan.city);setFields(plan.picks.map(pick=>({value:answerText(pick),pick})));
      }).catch(()=>{if(!controller.signal.aborted)notify('读取题目失败，请刷新。');})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return ()=>controller.abort();
  },[existing]);
  const choose=(value:string)=>{setDate(value);notify('');};
  const disabled=loading||busy||locked;
  return <div className="space-y-4">
    <div className={panel+' space-y-4 p-4 sm:p-6'}>
      <h3 className="font-bold">每日挑战 · 5 题</h3>
      <div className="flex flex-wrap gap-3">
        <label className="grid gap-1 text-xs font-semibold">日期（北京时间）
          <input type="date" className={input} value={date} min={today} disabled={busy} onChange={e=>choose(e.target.value)}/></label>
        <label className="grid gap-1 text-xs font-semibold">出题城市
          <select className={input} disabled={disabled} value={city} onChange={e=>{setCity(e.target.value);setFields(blank());notify('');}}>
            <option value="">选择城市</option>{cities.map(c=><option key={c}>{c}</option>)}
          </select></label>
      </div>
      {fields.map(({value,pick},i)=>{
        const stop=i===1||i===2;
        return <div key={date+city+i} className="grid gap-2 sm:grid-cols-[16rem_1fr] sm:items-center">
          <div className="text-sm font-semibold">{i+1}. {dailyTitles[i]}<small className="ml-2 text-slate-500">{dailySeconds[i]/60} 分钟</small></div>
          <div className="min-w-0"><div className="flex">
            <AnswerSearch city={city} stop={stop} label={'第 '+(i+1)+' 题答案'} value={value} disabled={disabled||!city}
              placeholder={stop?'搜索并选择站点':'搜索并选择线路方向'}
              change={(value,pick)=>{notify('');setFields(old=>old.map((f,j)=>i===j?{value,pick}:f));}}/>
          </div>
          {pick&&<p className="mt-1 text-xs text-slate-600">已选 · {answerDetail(pick)||pick.name}</p>}</div>
        </div>;
      })}
      <div className="flex flex-wrap items-center gap-3">
        <button className={primary} disabled={disabled||!date||!city||fields.some(f=>!f.pick)} onClick={async()=>{
          if(await update('dailyPublish',existing?.id,{date,city,picks:fields.map(f=>f.pick)}))notify('已发布 '+date+' 的每日挑战');
        }}>{locked?'题目已锁定':existing?'保存排期':'发布每日挑战'}</button>
        <span className="text-xs text-slate-500">当天发布立即生效，开赛后不可修改题目。</span>
      </div>
      {message&&<p role="status" className="text-sm">{message}</p>}
    </div>
    <div className="flex flex-wrap gap-2">{items.filter(c=>c.dailyCity&&c.end>now).sort((a,b)=>a.start-b.start).map(c=>
      <button key={c.id} disabled={busy} className={button} onClick={()=>choose(dateText(c.start).slice(0,10))}>{dateText(c.start).slice(0,10)} · {c.name}</button>)}</div>
  </div>;
}
