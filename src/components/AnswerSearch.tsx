import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { DailyPick } from '../utils/dailyPlan';
import type { SearchResponse } from '../server/searchIndex';
import { routeEditRequest } from '../utils/routeEditClient';
import { rankRouteHits, routeNumber } from '../utils/routeSearchRank';
import { fullContestRouteName } from '../utils/contestRouteName';
import { canonicalCity } from '../utils/challengeScope';

export const answerText=(hit:DailyPick)=>hit.type==='busline'?fullContestRouteName(hit.name):hit.name;
export const answerDetail=(hit:DailyPick)=>hit.type==='busline'?[hit.startStop,hit.endStop].filter(Boolean).join(' → '):hit.sampleLines;

async function search(city:string,q:string,stop:boolean,signal:AbortSignal) {
  const query=(value:string)=>routeEditRequest<SearchResponse>('/search?'+new URLSearchParams({
    q:value,city,scope:'city',...(stop?{type:'busstop'}:{})
  }),undefined,signal).then(r=>r.results.filter((hit):hit is DailyPick=>hit.type!=='city'&&
    canonicalCity(hit.city)===canonicalCity(city)&&(stop?hit.type==='busstop':hit.type==='busline'&&!hit.suspended)));
  const number=!stop && routeNumber(q);
  const [hits,extra]=await Promise.all([query(q),number?query(number+'路').catch(()=>[]):[]]);
  return rankRouteHits(q,hits,extra);
}

type Option={name:string;detail?:string;hit?:DailyPick};
type Props={city:string;stop:boolean;value:string;disabled?:boolean;placeholder:string;label:string;
  change:(text:string,hit?:DailyPick)=>void;submit?:(text:string)=>void;local?:string[]};

export function AnswerSearch({city,stop,value,change,disabled,placeholder,label,submit,local}:Props) {
  const input=useRef<HTMLInputElement>(null);
  const [open,setOpen]=useState(false);
  const [composing,setComposing]=useState(false);
  const [rows,setRows]=useState<Option[]>([]);
  const [status,setStatus]=useState('');
  const [active,select]=useState(-1);
  const [box,place]=useState<DOMRect>();
  const id=useId();
  const playing=!!submit;
  const q=value.trim();
  const visible=open&&!disabled&&!composing&&!!q;
  useEffect(()=>{
    if(!visible)return;
    const measure=()=>place(input.current?.getBoundingClientRect());
    measure();
    window.addEventListener('scroll',measure,true);
    window.addEventListener('resize',measure);
    return ()=>{window.removeEventListener('scroll',measure,true);window.removeEventListener('resize',measure);};
  },[visible]);
  useEffect(()=>{
    setRows([]);select(-1);setStatus('');
    if(!visible)return;
    if(local){
      setRows([...new Set(local)].filter(name=>name.includes(q)).slice(0,8).map(name=>({name})));
      return;
    }
    const controller=new AbortController();
    const timer=setTimeout(()=>{
      setStatus('正在搜索…');
      search(city,q,stop,controller.signal).then(hits=>{
        if(controller.signal.aborted)return;
        const options=hits.map(hit=>({name:answerText(hit),detail:playing?undefined:answerDetail(hit),hit}));
        setRows((playing?options.filter((o,i)=>options.findIndex(x=>x.name===o.name)===i):options).slice(0,12));
        setStatus(options.length?'':'未找到匹配结果');
      }).catch(()=>{if(!controller.signal.aborted)setStatus('搜索暂时不可用');});
    },200);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[city,q,stop,visible,local,playing]);
  function choose(row:Option){change(row.name,row.hit);setOpen(false);}
  const above=box && box.top>window.innerHeight-box.bottom;
  return <>
    <input ref={input} role="combobox" aria-label={label} aria-expanded={visible&&!!rows.length} aria-controls={id}
      aria-autocomplete="list" aria-activedescendant={active>=0?id+'-'+active:undefined}
      className="min-w-0 flex-1 rounded-xl border border-m3-outline-variant/40 bg-m3-surface px-3 py-2 text-sm font-semibold text-m3-on-surface outline-none focus:border-m3-primary"
      autoComplete="off" value={value} disabled={disabled} placeholder={placeholder}
      onFocus={()=>setOpen(true)} onBlur={()=>setOpen(false)}
      onCompositionStart={()=>setComposing(true)} onCompositionEnd={()=>setComposing(false)}
      onChange={e=>{setOpen(true);select(-1);change(e.target.value);}}
      onKeyDown={e=>{
        if(composing||e.nativeEvent.isComposing)return;
        if(e.key==='Escape'){setOpen(false);select(-1);return;}
        if(visible&&rows.length&&(e.key==='ArrowDown'||e.key==='ArrowUp')){
          e.preventDefault();
          const n=e.key==='ArrowDown'?(active+1)%rows.length:active<=0?rows.length-1:active-1;
          select(n);document.getElementById(id+'-'+n)?.scrollIntoView({block:'nearest'});
        }
        if(e.key==='Enter'){
          e.preventDefault();
          if(visible&&rows[active])choose(rows[active]);
          else if(q)submit?.(q);
        }
      }}/>
    {visible&&box&&(rows.length>0||status)&&createPortal(
      <div id={id} role="listbox" className="fixed z-[10000] overflow-y-auto rounded-xl border border-m3-outline-variant/40 bg-m3-surface p-1 text-m3-on-surface shadow-xl"
        style={{left:box.left,width:box.width,maxHeight:Math.min(230,Math.max(box.top,window.innerHeight-box.bottom)-12),
          ...(above?{bottom:window.innerHeight-box.top+5}:{top:box.bottom+5})}}>
        {status&&<p className="p-2 text-xs">{status}</p>}
        {rows.map((row,i)=><button type="button" key={i} role="option" aria-selected={i===active} id={id+'-'+i}
          tabIndex={-1} className="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-m3-surface-container aria-selected:bg-m3-primary-container"
          onMouseDown={e=>e.preventDefault()} onClick={()=>choose(row)}>
          <strong>{row.name}</strong>{row.detail&&<span className="block truncate text-xs opacity-75">{row.detail}</span>}
        </button>)}
      </div>,document.body)}
  </>;
}
