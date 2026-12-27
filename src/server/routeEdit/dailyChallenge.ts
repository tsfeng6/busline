import type { DatabaseSync } from 'node:sqlite';
import type { RouteEditBaseline } from '../routeEditBaseline';
import { drawContestQuestion } from '../../utils/contestDrawing';
import { shuffle } from '../../utils/offlineGame';
import { fullContestRouteName as routeName } from '../../utils/contestRouteName';
import { fail } from './auth';

const cities = ['北京市','上海市','广州市','深圳市','成都市','杭州市','武汉市','南京市','青岛市','天津市','长沙市','西安市'];
export const dailyDay = (now:number) => Math.floor((now+28800000)/86400000);

export async function dailyPaper(baseline:Pick<RouteEditBaseline,'get'>,day:number) {
  for (let i=0;i<cities.length;i++) {
    const city = cities[(day+i)%cities.length];
    const catalog = await baseline.get(city,{needHashes:false}).catch(()=>null);
    if (!catalog) continue;
    const names = new Set<string>();
    const questions = [];
    for (const entry of shuffle([...catalog.byTarget.values()].filter(e=>!e.suspended && /^\d+路?$/.test(routeName(e.name))))) {
      const name = routeName(entry.name);
      const id = name.replace(/路$/,'');
      if (names.has(id)) continue;
      const line = (await catalog.readPart(entry.part)).lines[entry.index];
      const stops = line.via_stops;
      if (!stops || stops.length < 5 || !stops[0].name || !stops.at(-1).name || line.path?.length < 5 ||
          !line.path?.every(p=>p.every(Number.isFinite))) continue;
      names.add(id);
      const drawing = drawContestQuestion({targetCity:city,correctAnswer:name,options:[],promptText:'',isFillIn:false,lineInfos:[line],showStops:true,
        networkStops: stops.filter(s=>Number.isFinite(s.location?.lng)&&Number.isFinite(s.location?.lat))
          .map(s=>({name:s.name,lngLat:[s.location.lng,s.location.lat]}))},'line');
      questions.push({name,drawing,from:stops[0].name,to:stops.at(-1).name});
      if (questions.length===5) break;
    }
    if (questions.length!==5) continue;
    const choices = [...new Set([...catalog.byTarget.values()].filter(e=>!e.suspended).map(e=>routeName(e.name))
      .filter(n=>/^\d+路?$/.test(n) && !names.has(n.replace(/路$/,''))))];
    if (choices.length<3) continue;
    return {day,city,questions:questions.map(q=>({...q,options:shuffle([q.name,...shuffle(choices).slice(0,3)])}))};
  }
  throw fail(503,'今日题目暂时不可用，请稍后重试。');
}
export type DailyPaper = Awaited<ReturnType<typeof dailyPaper>>;

// Freeze the entire paper, including geometry and option order, across restarts and data updates.
export function dailyStore(db:DatabaseSync,generate:(day:number)=>Promise<DailyPaper>) {
  db.exec('CREATE TABLE IF NOT EXISTS daily_papers(day INTEGER PRIMARY KEY,paper TEXT NOT NULL)');
  const pending = new Map<number,Promise<DailyPaper>>();
  const read = (day:number)=>db.prepare('SELECT paper FROM daily_papers WHERE day=?').get(day)?.paper;
  return (now:number)=>{
    const day = dailyDay(now);
    const cached = read(day);
    if (cached) return Promise.resolve(JSON.parse(String(cached)) as DailyPaper);
    if (!pending.has(day)) pending.set(day,generate(day).then(paper=>{
      db.prepare('INSERT OR IGNORE INTO daily_papers VALUES(?,?)').run(day,JSON.stringify(paper));
      return JSON.parse(String(read(day))) as DailyPaper;
    }).finally(()=>pending.delete(day)));
    return pending.get(day)!;
  };
}
