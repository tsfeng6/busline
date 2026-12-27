import { challengeNames as gameNames } from '../utils/provinceChallenge';
import './lobbyGrid.css';
import { useEffect, useState, type CSSProperties } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowUpRight, Plus, Search } from 'lucide-react';
import { ChallengeRegionMap } from './ChallengeRegionMap';
import { categories, groupChallenges, lobbyLabels, prefixText } from '../utils/lobbyGroups';
import { testChallenge } from '../utils/contestRules';
import { challengeCities, challengeProvinces, dateText, phase, type Challenge } from '../utils/provinceChallenge';
import type { PublishedCity } from '../utils/localTransit';
import { routeEditRequest } from '../utils/routeEditClient';

type GridProps = {
  items: Challenge[]; catalog: PublishedCity[]; clock:number;
  category:string; choose:(value:string)=>void;
  search:string; setSearch:(value:string)=>void;
  select:(id:string,board?:boolean)=>void; review?:()=>void;
  onCreateCommunity?:()=>void;
};
type BoardEntry = { name: string; score: number };

function useChallengeBoard(id?: string) {
  const [board, setBoard] = useState<BoardEntry[]>();

  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!id) {
      setBoard(undefined);
      setFailed(false);
      return;
    }
    const controller = new AbortController();
    setBoard(undefined);
    setFailed(false);
    routeEditRequest<{ entries: BoardEntry[];total:number }>(`/challenges/${id}/board`, undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) {setBoard(result.entries);} })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [id]);
  return { board, failed };
}

function Podium({id}:{id:string}) {
  const {board,failed}=useChallengeBoard(id);
  return <span className="lg-podium" aria-label="前三名">
    {failed?'榜单暂不可用':!board?'正在读取榜单…':[0,1,2].map(i=>{
      const row=board[i];
      return <span key={i}><i>{i+1}</i><span title={row?.name}>{row?.name??'虚位以待'}</span><b>{row?Math.ceil(row.score):'—'}</b></span>;
    })}
  </span>;
}

const tones = ['#493654', '#e6be82', '#854136', '#b7cad8', '#514367'];

function cardInk(hex: string) {
  const [r,g,b] = [1,3,5].map(offset => {
    const channel = parseInt(hex.slice(offset,offset+2),16)/255;
    return channel <= .04045 ? channel/12.92 : ((channel+.055)/1.055)**2.4;
  });
  const luminance = .2126*r + .7152*g + .0722*b;
  return luminance > .25 ? '#10233c' : luminance > .178 ? '#000' : '#fff';
}
function Card({item:c,clock,catalog,select,hero=false,index}:Pick<GridProps,'clock'|'catalog'|'select'>&{item:Challenge;hero?:boolean;index:number}){
  const reduced=useReducedMotion();
  const status=phase(c,clock);
  const open=status==='进行中';
  const colors=c.design?.colors??c.legacyColors;
  const custom=colors&&colors.join().toLowerCase()!=='#2666ad,#143766';
  const fill = custom ? colors[1] : tones[index%tones.length];
  const style = {'--card-fill': fill, '--card-ink': cardInk(fill)} as CSSProperties;
  const prefixes=prefixText(c);
  const longTerm=c.permanent || (c.end-c.start>365*86400000);
  const timing=open?(longTerm?(c.communityAuthor?`社区 · ${c.communityAuthor}`:'长期开放'):dateText(c.end).slice(5)+' 截止'):status==='未开始'?dateText(c.start).slice(5)+' 开始':'已结束';
  const percent=Math.max(0,Math.min(100,100*(clock-c.start)/Math.max(1,c.end-c.start)));
  const link=reduced?undefined:'challenge-';
  return <motion.article className={'lg-card'+(hero?' lg-week':'')+(!open?' lg-inactive':'')} style={style}
    layoutId={link&&link+'card-'+c.id} transition={{type:'spring',stiffness:330,damping:34}}>
    <button type="button" className="lg-enter" onClick={()=>select(c.id)} aria-label={(c.dailyCity?'每日挑战 · ':'')+c.name+'，'+timing}>
      <motion.span className="lg-map" layoutId={link&&link+'map-'+c.id}>
        <ChallengeRegionMap provinces={challengeProvinces(c)} catalog={catalog}
          allowedCities={c.dailyCity||c.design?.scope?challengeCities(c):undefined} variant="card" open compact
          featured={hero} districts={c.design?.scope?.districts}/>
      </motion.span>
      {hero&&<span className="lg-kicker">{c.dailyCity?'每日挑战':'周度挑战'} {c.name.match(/^\d{2,4}W\d{1,2}\s+/i)?.[0]}</span>}
      <strong title={c.name}>{hero?c.name.replace(/^\d{2,4}W\d{1,2}\s+/i,''):c.name}</strong>
      {hero&&<span className="lg-modes">{c.modes.map(m=>gameNames[m]).join('、')}</span>}
      {prefixes&&<span className="lg-prefix" title={prefixes}>限定前缀 · {prefixes}</span>}
      <span className="lg-action">
        {hero&&<span className="lg-play">{open?"立即挑战":"查看详情"} <ArrowUpRight size={16}/></span>}
        <span>{timing}{open&&!longTerm&&<span role="progressbar" aria-label="挑战时间已过" aria-valuenow={Math.floor(percent)}
          className="lg-time"><span style={{width:percent+'%'}}/></span>}</span>
      </span>
    </button>
    <button type="button" className="lg-board" onClick={()=>select(c.id,true)} aria-label={c.name+'完整排行榜'}>
      {hero&&<span className="lg-week-title">{c.dailyCity?'今日':'本周'}前三名 <span>完整排行 ↗</span></span>}
      <Podium id={c.id}/>
    </button>
  </motion.article>
}

export function LobbyGrid({items,catalog,clock,category,choose,search,setSearch,select,review,onCreateCommunity}:GridProps){
  const labels=[...new Set(items.flatMap(c=>lobbyLabels(c.labels)))];
  const filter=labels.includes(category)?category:'';
  const {daily,weekly,groups,names}=groupChallenges(items,clock,filter,search);
  const upcoming=groups.get('即将开始');
  const featured=weekly??upcoming?.find(c=>c.labels?.includes('周度挑战'));
  if(!weekly&&featured)groups.set('即将开始',upcoming!.filter(c=>c!==featured));
  const history=!filter&&testChallenge.title.includes(search.trim());
  const card=(c:Challenge,i:number,hero=false)=><Card key={c.id} item={c} hero={hero} clock={clock} catalog={catalog} index={i} select={select}/>;
  const section=(label:string)=>{
    const rows=groups.get(label)??[];
    if(!rows.length&&!(history&&label==='历史档案'))return null;
    return <section key={label}><h3>{label}</h3><div className="lg-grid">
      {rows.map((c,i)=>card(c,i))}
      {history&&label==='历史档案'&&<button className="lg-archive" onClick={()=>select(testChallenge.id)}>
        <strong>{testChallenge.title}</strong><span>查看归档 ↗</span>
      </button>}
    </div></section>;
  };
  const split=names.includes("月度挑战")&&names.includes("专项挑战");
  const other=labels.filter(x=>!categories.includes(x));
  return <div className="lg-hall">
    <div className="lg-featured">
      {daily?card(daily,0,true):!filter&&!search.trim()&&<article className="lg-card lg-week lg-pending">
        <div className="lg-enter"><span className="lg-kicker">每日挑战</span>
          <strong>待出题</strong><span className="lg-modes">猜线路、猜站点、看通达度猜站点、记忆默绘、记忆手绘</span>
        </div>
      </article>}
      {featured?card(featured,0,true):!filter&&!search.trim()&&<article className="lg-card lg-week lg-pending">
        <div className="lg-enter"><span className="lg-kicker">周度挑战</span><strong>待排期</strong></div>
      </article>}
    </div>
    <div className="lg-tools">
      <h2>挑战分区</h2>
      {onCreateCommunity&&<button type="button" onClick={onCreateCommunity} className="inline-flex items-center gap-1 !bg-[#2b5fa3] !text-white hover:!bg-[#234f89]"><Plus size={14}/>发起 / 投稿挑战</button>}
      {review&&<button onClick={review}>复盘上局</button>}
      <label><Search size={15}/><input aria-label="搜索挑战" type="search" value={search} placeholder="搜索挑战、地区或前缀" onChange={e=>setSearch(e.target.value)}/></label>
    </div>
    <nav aria-label="挑战类型" className="lg-filters">
      {['',...categories.filter(x=>labels.includes(x))].map(x=><button key={x} aria-pressed={filter===x} onClick={()=>choose(x)}>{x||'全部'}</button>)}
      {!!other.length&&<select aria-label="更多分类" value={other.includes(filter)?filter:''} onChange={e=>choose(e.target.value)}>
        <option value="">更多分类</option>{other.map(x=><option key={x}>{x}</option>)}
      </select>}
    </nav>
    <div className={'lg-sections'+(split?' lg-split':'')}>
      {split && section('月度挑战')}
      <div className="lg-rest">
        {names.filter(name=>!split||name!=='月度挑战').map(section)}
        {section('即将开始')}
        {section('历史档案')}
      </div>
    </div>
    {!daily&&!featured&&!groups.size&&!history&&<p role="status">没有匹配的挑战</p>}
  </div>;
}
