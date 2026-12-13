import { useEffect, useState } from 'react';
import { ArrowLeft, Minus, Plus } from 'lucide-react';
import { loadGameCity } from '../../utils/publishedTransit';
import { validTimelineCities } from '../../utils/transitTiles';
import { formatTimelineMinute as clock } from '../../utils/timeline';
import { drawTimes, gradeTime, pathsAt, prepareNetwork, slots, supportsTimeGame } from '../../utils/timeGame';

const panel = 'rounded-2xl border border-m3-outline-variant/40 bg-m3-surface p-4 text-m3-on-surface shadow-lg';
const action = 'rounded-xl bg-m3-primary px-5 py-3 font-semibold text-white disabled:opacity-50';

export function TimeGameSetup({city, start}: {city: string; start: (city: string) => void}) {
  const [cities, setCities] = useState<string[]>([]);
  const [selection, select] = useState(city);
  const [status, setStatus] = useState('正在读取城市…');
  useEffect(() => {
    const controller = new AbortController();
    fetch('/city-data/v1/transit-timeline.json', {signal: controller.signal}).then(async response => {
      const {timelineCities} = await response.json();
      if (!response.ok || !validTimelineCities(timelineCities)) throw Error();
      const names = timelineCities.filter(supportsTimeGame).map(item => item.city).sort((a,b) => a.localeCompare(b,'zh-CN'));
      setCities(names);
      select(current => names.includes(current) ? current : names[0]);
      setStatus(names.length ? '' : '暂无可用城市');
    }).catch(() => { if (!controller.signal.aborted) setStatus('城市加载失败，请重新选择项目。'); });
    return () => controller.abort();
  }, []);
  return <section className="grid gap-5 rounded-2xl border border-m3-outline-variant/40 bg-m3-surface p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-bold">看线网猜运营时间</h2>
      <span className="rounded-full bg-blue-50 px-3 py-1 text-sm font-semibold text-m3-primary">有底图 · ×1</span>
    </div>
    <p>观察运营中的线路，拖动时间轴猜时间。每 5 分钟一格，跳过 09:00 至 17:00。</p>
    {status ? <p role="status">{status}</p> : <label className="grid gap-2 font-semibold">城市
      <select className="rounded-xl border border-m3-outline-variant bg-transparent p-3" value={selection} onChange={e => select(e.target.value)}>
        {cities.map(name => <option key={name}>{name}</option>)}
      </select>
    </label>}
    <div className="grid grid-cols-5 rounded-xl bg-m3-surface-container-low py-3 text-center text-xs sm:text-sm">
      {['猜中','≤5 分钟','≤10 分钟','≤15 分钟','≤30 分钟'].map((label,i) => <div key={label}>{label}
        <strong className="mt-1 block text-m3-primary">{[5,3,2.5,2,1][i]} 分</strong></div>)}
    </div>
    <button className={action} disabled={!cities.length} onClick={() => start(selection)}>开始游戏</button>
  </section>;
}

export type TimeMap = {
  add(line: unknown): void;
  remove(line: unknown): void;
  setFitView(lines: unknown[], immediate: boolean, padding: number[]): void;
};
type Network = ReturnType<typeof prepareNetwork>;
type Session = {network: Network; times: number[]};

export function TimeGame({city, map, exit}: {city: string; map: TimeMap | null; exit: () => void}) {
  const [session, setSession] = useState<Session>();
  const [status, setStatus] = useState('正在加载线网…');
  const [game, setGame] = useState(0);
  const [round, setRound] = useState(0);
  const [score, setScore] = useState(0);
  useEffect(() => {
    let active = true;
    loadGameCity(city).then(data => {
      if (!active) return;
      const network = prepareNetwork(data.lines);
      const times = drawTimes(network);
      if (!times.length) setStatus('该城市暂无可出题的运营线路，请更换城市。');
      else setSession({network, times});
    }).catch(() => { if (active) setStatus('线网加载失败，请返回重试。'); });
    return () => { active = false; };
  }, [city]);
  return <>
    <div className={panel + ' absolute inset-x-3 top-3 z-20 mx-auto flex max-w-lg items-center justify-between gap-2 text-sm font-semibold'}>
      <button className="flex items-center gap-1 text-m3-primary" onClick={exit}><ArrowLeft size={18}/>返回</button>
      <span>{city} {session && '· 第 ' + (round+1) + '/' + session.times.length + ' 题'}</span>
      <span>{score} 分</span>
    </div>
    {session && map ? <Question key={game + '-' + round} map={map} network={session.network} answer={session.times[round]}
      last={round === session.times.length-1} add={points => setScore(score + points)}
      next={() => {
        if (round+1 < session.times.length) setRound(round+1);
        else {
          setGame(game+1);
          setRound(0);
          setScore(0);
          setSession({network: session.network, times: drawTimes(session.network)});
        }
      }} /> : <p role="status" className={panel + ' absolute left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2'}>{session ? '正在加载底图…' : status}</p>}
  </>;
}

function Question({map, network, answer, last, add, next}: {
  map: TimeMap; network: Network; answer: number; last: boolean; add: (points: number) => void; next: () => void;
}) {
  const [index, setIndex] = useState(slots.indexOf(0));
  const [locked, lock] = useState(false);
  const [failed, fail] = useState(false);
  useEffect(() => {
    const sdk = (window as Window & {AMap?: {Polyline: new (options: Record<string, unknown>) => object}}).AMap;
    if (!sdk) { fail(true); return; }
    let overlay: object | undefined;
    try {
      overlay = new sdk.Polyline({path: pathsAt(network, answer), strokeColor: '#346DB3', strokeWeight: 2,
        strokeOpacity: 0.88, lineJoin: 'round', lineCap: 'round', bubble: true, zIndex: 45});
      map.add(overlay);
      map.setFitView([overlay], true, [82, 175, 24, 24]);
    } catch { fail(true); }
    return () => { if (overlay) map.remove(overlay); };
  }, [map, network, answer]);
  const guess = slots[index];
  const {error, points} = gradeTime(answer, guess);
  const max = slots.length-1;
  return <div className={panel + ' absolute inset-x-3 bottom-4 z-20 mx-auto max-w-2xl tabular-nums'}>
    {failed ? <p role="alert">线网显示失败，请返回重试。</p> : <>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button className="p-2 disabled:opacity-30" aria-label="减五分钟" disabled={locked || !index} onClick={() => setIndex(index-1)}><Minus size={18}/></button>
          <output className="text-2xl font-bold text-m3-primary">{clock(guess)}</output>
          <button className="p-2 disabled:opacity-30" aria-label="加五分钟" disabled={locked || index===max} onClick={() => setIndex(index+1)}><Plus size={18}/></button>
        </div>
        <button className={action} onClick={() => {
          if (locked) next();
          else { lock(true); add(points); }
        }}>{locked ? last ? '再来一局' : '下一题' : '确认'}</button>
      </div>
      {locked && <p role="status" className="mt-2 text-center text-sm font-semibold">
        {last && '本局结束 · '}答案 {clock(answer)} · {error ? '相差 ' + error + ' 分钟' : '完全正确'} · +{points} 分
      </p>}
      <div className="relative mt-2">
        <input type="range" aria-label="猜测运营时间" aria-valuetext={clock(guess)} min={0} max={max} step={1}
          disabled={locked} value={index} onChange={e => setIndex(e.target.valueAsNumber)}
          className="block h-8 w-full cursor-pointer accent-m3-primary"/>
        {locked && <div className="pointer-events-none absolute inset-x-2 top-1">
          <span className="absolute h-6 w-1 rounded-full bg-emerald-600" style={{left: slots.indexOf(answer)/max*100+'%'}}/>
        </div>}
      </div>
      <div className="relative mx-2 h-4 text-xs text-m3-secondary">
        {[slots[0], 1260, 0, 240, slots[max]].map(time => <span key={time}
          className="absolute -translate-x-1/2 first:translate-x-0 last:-translate-x-full"
          style={{left: slots.indexOf(time)/max*100+'%'}}>{clock(time)}</span>)}
      </div>
    </>}
  </div>;
}
