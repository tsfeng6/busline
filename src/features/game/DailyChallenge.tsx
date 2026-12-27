import { CalendarDays, ChevronRight, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { DailyPaper } from '../../server/routeEdit/dailyChallenge';
import { RankedGameDrawing } from '../../components/RankedGameDrawing';
import { routeEditRequest } from '../../utils/routeEditClient';
import { GameLoading } from './GameLoading';

const bestKey = 'busline-daily-best';
const today = () => Math.floor((Date.now()+28800000)/86400000);
function best(day:number) {
  try {
    const saved = JSON.parse(localStorage.getItem(bestKey) || 'null');
    if (saved?.day===day) return saved.score as number;
  } catch { /* Storage may be disabled. */ }
}
const primary = 'workspace-control inline-flex items-center justify-center gap-1 rounded-xl bg-m3-primary px-4 py-2.5 text-sm font-bold text-m3-on-primary';
export function DailyChallenge() {
  const [day,setDay] = useState(today);
  const [paper,setPaper] = useState<DailyPaper>();
  const [loading,setLoading] = useState(false);
  const [error,setError] = useState('');
  const request = useRef<AbortController | null>(null);
  function close() {
    request.current?.abort();
    const url = new URL(location.href);
    if (url.searchParams.has('daily')) {
      url.searchParams.delete('daily');
      history.replaceState(history.state,'',url);
    }
    setPaper(undefined);
    setLoading(false);
    setDay(today());
  }
  const start = useCallback(async () => {
    request.current?.abort();
    const controller = request.current = new AbortController();
    setError('');
    setLoading(true);
    try {
      const data = await routeEditRequest<DailyPaper>('/challenges/daily',undefined,controller.signal);
      if (!controller.signal.aborted) setPaper(data);
    } catch {
      if (!controller.signal.aborted) setError('题目加载失败，请重试');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  },[]);
  useEffect(()=>{
    if (new URLSearchParams(location.search).has('daily')) void start();
    const timer = window.setInterval(()=>setDay(today()),30000);
    return ()=>{clearInterval(timer);request.current?.abort();};
  },[start]);
  const score = best(day);
  return <>
    <button onClick={start} disabled={loading} className="workspace-control mb-5 flex w-full items-center gap-3 rounded-2xl border border-m3-outline-variant/40 bg-m3-surface px-4 py-3 text-left shadow-sm hover:border-m3-primary sm:px-5">
      <CalendarDays className="shrink-0 text-m3-primary" size={24}/>
      <span className="flex flex-1 flex-wrap items-center gap-x-4 gap-y-0.5">
        <strong>每日挑战</strong>
        <span className="text-xs font-semibold text-m3-on-surface-variant">{error || '猜线路 · 每天固定 5 题'}</span>
      </span>
      {score!==undefined && <span className="text-xs font-bold text-m3-primary">最佳 {score}/5</span>}
      <span className={primary}>{score===undefined?'开始':'再挑战'}<ChevronRight size={15}/></span>
    </button>
    {loading && <div className="fixed inset-0 z-[130] flex flex-col items-center justify-center gap-3 bg-slate-950/80 text-white backdrop-blur-md"><GameLoading icon={CalendarDays} label="正在加载每日挑战" exit={close}/></div>}
    {paper && <DailyRound paper={paper} exit={close}/>}
  </>;
}

function DailyRound({paper,exit}:{paper:DailyPaper;exit:()=>void}) {
  const [answers,setAnswers] = useState<string[]>([]);
  const [index,next] = useState(0);
  const {city,questions,day} = paper;
  const score = answers.filter((answer,i)=>answer===questions[i].name).length;
  const question = questions[index];
  const answer = answers[index];
  useEffect(()=>{
    if (answers.length!==questions.length) return;
    try {
      if (score>(best(day)??-1) && day===today()) localStorage.setItem(bestKey,JSON.stringify({day,score}));
    } catch { /* Completion does not require storage. */ }
  },[day,score,answers.length,questions.length]);
  return <section role="dialog" aria-modal="true" aria-label="每日挑战" className="fixed inset-0 z-[130] flex flex-col items-center gap-2 overflow-y-auto bg-m3-background p-3">
    <header className="flex w-full max-w-3xl items-center gap-3 rounded-2xl bg-m3-surface px-4 py-3 shadow-sm">
      <div className="flex-1"><h2 className="font-black">每日挑战 · {city}</h2>
        <p className="text-xs text-m3-on-surface-variant">{new Date(day*86400000).toISOString().slice(0,10)} · 猜线路</p></div>
      <strong className="text-sm text-m3-primary">{Math.min(index+1,5)} / 5</strong>
      <button className="rounded-full bg-m3-surface-container p-2" aria-label="退出每日挑战" onClick={exit}><X size={18}/></button>
    </header>
    {question ? <>
      <div className="relative min-h-40 w-full max-w-3xl flex-1 overflow-hidden rounded-2xl [&>div]:pb-3"><RankedGameDrawing key={index} drawing={question.drawing}/></div>
      <div className="w-full max-w-3xl space-y-3 rounded-2xl bg-m3-surface p-4 shadow-sm">
        <p className="text-center text-sm font-bold">{question.from} → {question.to}</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{question.options.map(option=>
          <button key={option} disabled={!!answer} onClick={()=>setAnswers([...answers,option])}
            className={'workspace-control rounded-xl p-3 font-bold '+(answer && option===question.name?'bg-emerald-100 text-emerald-900':answer===option?'bg-red-100 text-red-900':'bg-m3-surface-container text-m3-on-surface')}>{option}</button>)}</div>
        {answer && <div className="flex items-center justify-between"><strong role="status" className="text-sm">{answer===question.name?'回答正确':'正确答案是 '+question.name}</strong>
          <button className={primary} onClick={()=>next(index+1)}>{index===4?'查看成绩':'下一题'}</button></div>}
      </div>
    </> : <div className="my-auto w-full max-w-md space-y-4 rounded-3xl bg-m3-surface p-6 shadow-lg">
      <h2 className="text-center text-xl font-black">今日答对 {score} / 5 题</h2>
      {questions.map((q,i)=><div key={q.name} className="flex items-center gap-3 text-sm"><span className="flex-1">{q.from} → {q.to}</span>
        <strong className="text-m3-primary">{q.name}</strong><span>{answers[i]===q.name?'✓':'选了 '+answers[i]}</span></div>)}
      <button className={primary+' w-full'} onClick={exit}>返回大厅</button>
    </div>}
  </section>;
}
